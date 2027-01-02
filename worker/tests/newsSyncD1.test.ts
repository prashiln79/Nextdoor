import assert from 'node:assert/strict';
import {
  getPublishingSettingsD1,
  insertPublisherAuditLogD1,
  insertPublisherNotificationD1,
  listLocationAliasesD1,
  upsertPublishingSettingsD1,
} from '../src/lib/newsD1Repository';
import {
  createPublisherAdminAlert,
  getLocationAliasesCached,
  getPublishingSettings,
  invalidateLocationAliasesCache,
  invalidatePublishingSettingsCache,
  recordPublisherAuditLog,
} from '../src/lib/newsEngine';
import type { D1DatabaseBinding } from '../src/types/env';
import type { FirestoreRequestSession } from '../src/lib/firestoreSession';

function createMockNewsSyncD1() {
  const auditLogs = new Map<string, Record<string, unknown>>();
  const notifications = new Map<string, Record<string, unknown>>();
  const aliases = new Map<string, Record<string, unknown>>();
  const settings = new Map<string, Record<string, unknown>>();

  const makeStmt = (sql: string, args: unknown[] = []) => ({
    bind: (...nextArgs: unknown[]) => makeStmt(sql, nextArgs),
    run: async () => {
      if (sql.includes('INSERT INTO publisher_audit_logs')) {
        auditLogs.set(String(args[0]), JSON.parse(String(args[6])));
      } else if (sql.includes('INSERT INTO publisher_notifications')) {
        notifications.set(String(args[0]), JSON.parse(String(args[7])));
      } else if (sql.includes('INSERT INTO news_publishing_settings')) {
        settings.set('global', JSON.parse(String(args[1])));
      }
      return { success: true };
    },
    first: async <T,>() => {
      if (sql.includes('FROM news_publishing_settings')) {
        const doc = settings.get('global');
        return (doc ? { data_json: JSON.stringify(doc) } : null) as T | null;
      }
      return null as T | null;
    },
    all: async <T,>() => {
      if (sql.includes('FROM cms_location_aliases')) {
        const rows = Array.from(aliases.values()).map((d) => ({ data_json: JSON.stringify(d) }));
        return { results: rows } as unknown as { results: T[] };
      }
      return { results: [] } as { results: T[] };
    },
  });

  const db = {
    prepare: (sql: string) => makeStmt(sql),
  } as unknown as D1DatabaseBinding;

  return { db, auditLogs, notifications, aliases, settings };
}

async function run() {
  const mock = createMockNewsSyncD1();
  const fsWrites: string[] = [];
  const fsReads: string[] = [];

  const mockSession = {
    setDoc: async (col: string, id: string) => {
      fsWrites.push(`${col}/${id}`);
    },
    getDoc: async (col: string, id: string) => {
      fsReads.push(`${col}/${id}`);
      if (col === 'newsPublishingSettings' && id === 'global') {
        return { id: 'global', defaultMaxArticlesPerSync: 12, updatedAt: Date.now() };
      }
      return null;
    },
    listCollection: async (col: string) => {
      fsReads.push(`${col}/*`);
      if (col === 'cmsLocationAliases') {
        return [{ id: 'fs_alias_1', alias: 'panjim', localityId: 'loc_in_ga_ng_panaji' }];
      }
      return [];
    },
  } as unknown as FirestoreRequestSession;

  // 1. Audit log writes to D1 and preserves Firestore write
  await recordPublisherAuditLog(
    '{}',
    {
      actorId: 'system:cron',
      actorRole: 'system_cron',
      action: 'trust_deterioration',
      targetType: 'publisher',
      targetId: 'pub_1',
      publisherId: 'pub_1',
      details: 'Trust score dropped',
    },
    mockSession,
    mock.db
  );
  assert.equal(mock.auditLogs.size, 1, 'Expected 1 D1 publisher_audit_logs row');
  assert.ok(fsWrites.some((w) => w.startsWith('publisherAuditLogs/')));

  // 2. Notification writes to D1 and preserves Firestore write
  await createPublisherAdminAlert(
    '{}',
    {
      type: 'connection_failure',
      severity: 'warning',
      publisherId: 'pub_1',
      sourceId: 'src_1',
      title: 'Feed unreachable',
      message: 'HTTP 503',
    },
    mockSession,
    mock.db
  );
  assert.equal(mock.notifications.size, 1, 'Expected 1 D1 publisher_notifications row');
  assert.ok(fsWrites.some((w) => w.startsWith('publisherNotifications/')));

  // 3. Location aliases: D1 empty -> falls back to Firestore
  await invalidateLocationAliasesCache();
  const fsAliases = await getLocationAliasesCached('{}', { session: mockSession, db: mock.db });
  assert.equal(fsAliases.length, 1);
  assert.ok(fsReads.includes('cmsLocationAliases/*'));

  // 4. Location aliases: D1 populated -> skips Firestore read
  fsReads.length = 0;
  await invalidateLocationAliasesCache();
  mock.aliases.set('d1_alias_1', { id: 'd1_alias_1', alias: 'margao', localityId: 'loc_in_ga_sg_margao' });
  const d1Aliases = await getLocationAliasesCached('{}', { session: mockSession, db: mock.db });
  assert.equal(d1Aliases.length, 1);
  assert.equal(d1Aliases[0]?.alias, 'margao');
  assert.equal(fsReads.length, 0, 'Expected 0 Firestore reads when D1 aliases exist');

  // 5. Publishing settings: D1 empty -> falls back to Firestore
  await invalidatePublishingSettingsCache();
  const fsSettings = await getPublishingSettings('{}', { session: mockSession, db: mock.db });
  assert.equal(fsSettings.defaultMaxArticlesPerSync, 12);
  assert.ok(fsReads.includes('newsPublishingSettings/global'));

  // 6. Publishing settings: D1 populated -> skips Firestore read
  fsReads.length = 0;
  await invalidatePublishingSettingsCache();
  await upsertPublishingSettingsD1(mock.db, {
    id: 'global',
    defaultMaxArticlesPerSync: 25,
    updatedAt: Date.now(),
  });
  const d1Settings = await getPublishingSettings('{}', { session: mockSession, db: mock.db });
  assert.equal(d1Settings.defaultMaxArticlesPerSync, 25);
  assert.equal(fsReads.length, 0, 'Expected 0 Firestore reads when D1 settings exist');

  // Direct repository roundtrip sanity checks
  assert.ok(await getPublishingSettingsD1(mock.db));
  assert.equal((await listLocationAliasesD1(mock.db)).length, 1);
  await insertPublisherAuditLogD1(mock.db, { id: 'paud_direct', action: 'test', createdAt: Date.now() });
  await insertPublisherNotificationD1(mock.db, { id: 'palert_direct', type: 'review_needed', createdAt: Date.now() });
  assert.equal(mock.auditLogs.size, 2);
  assert.equal(mock.notifications.size, 2);

  console.log('newsSyncD1.test.ts: ALL CHECKS PASSED');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
