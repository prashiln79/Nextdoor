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
  rankSourcesForSync,
  recordPublisherAuditLog,
  type PublisherSourceRecord,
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

  // 7. Priority-based source scheduling
  const now = 1_800_000_000_000;
  const makeSrc = (overrides: Partial<PublisherSourceRecord> & { id: string }): PublisherSourceRecord => ({
    publisherId: 'pub_1',
    sourceType: 'rss',
    feedUrl: 'https://example.com/feed.xml',
    contentClassification: 'news_article',
    isActive: true,
    autoSyncEnabled: true,
    syncFrequencyMinutes: 1440,
    consecutiveFailures: 0,
    lastSuccessfulSyncAt: now - 3600_000,
    lastAttemptedSyncAt: now - 3600_000,
    ...overrides,
  } as PublisherSourceRecord);

  const ranked = rankSourcesForSync(
    [
      makeSrc({ id: 'waited_short', lastAttemptedSyncAt: now - 1000 }),
      makeSrc({ id: 'waited_long', lastAttemptedSyncAt: now - 5000 }),
      makeSrc({ id: 'recent_fail', consecutiveFailures: 2, backoffUntil: now - 100, lastAttemptedSyncAt: now - 500 }),
      makeSrc({ id: 'never_synced', lastSuccessfulSyncAt: null, lastAttemptedSyncAt: now - 100, createdAt: now - 600_000 }),
      makeSrc({ id: 'overdue_1h', nextSyncAt: now - 3600_000, lastAttemptedSyncAt: now - 200 }),
      makeSrc({ id: 'overdue_3h', nextSyncAt: now - 10_800_000, lastAttemptedSyncAt: now - 100 }),
      makeSrc({ id: 'in_backoff', consecutiveFailures: 3, backoffUntil: now + 60_000 }),
      makeSrc({ id: 'not_due_yet', nextSyncAt: now + 60_000 }),
      makeSrc({ id: 'manual_only', autoSyncEnabled: false }),
      makeSrc({ id: 'paused', isActive: false }),
    ],
    now,
    'cron'
  );
  assert.deepEqual(
    ranked.map((r) => r.source.id),
    ['overdue_3h', 'overdue_1h', 'never_synced', 'recent_fail', 'waited_long', 'waited_short']
  );

  // 8. Fairness regression tests: 18 overdue + 3 never-synced (no indefinite starvation)
  const CRON_STEP_MS = 2 * 60 * 60_000;
  const DAY_MS = 24 * 60 * 60_000;
  const runFairnessSimulation = (freqMinutes: number) => {
    const simSources: PublisherSourceRecord[] = [];
    for (let i = 0; i < 18; i++) {
      simSources.push(
        makeSrc({
          id: `overdue_${String(i + 1).padStart(2, '0')}`,
          syncFrequencyMinutes: freqMinutes,
          lastSuccessfulSyncAt: now - DAY_MS - (18 - i) * 60_000,
          lastAttemptedSyncAt: now - DAY_MS - (18 - i) * 60_000,
          nextSyncAt: now - (18 - i) * 60_000,
        })
      );
    }
    for (let i = 0; i < 3; i++) {
      simSources.push(
        makeSrc({
          id: `never_${String(i + 1).padStart(2, '0')}`,
          syncFrequencyMinutes: 1440,
          lastSuccessfulSyncAt: null,
          lastAttemptedSyncAt: null,
          nextSyncAt: null,
          createdAt: now,
        })
      );
    }
    const firstPickedRun = new Map<string, number>();
    for (let runIdx = 1; runIdx <= 24; runIdx++) {
      const tick = now + (runIdx - 1) * CRON_STEP_MS;
      const picked = rankSourcesForSync(simSources, tick, 'cron').slice(0, 3).map((r) => r.source);
      for (const s of picked) {
        if (!firstPickedRun.has(s.id)) firstPickedRun.set(s.id, runIdx);
        s.lastAttemptedSyncAt = tick;
        s.lastSuccessfulSyncAt = tick;
        s.nextSyncAt = tick + (s.syncFrequencyMinutes ?? 1440) * 60_000;
      }
    }
    return { simSources, firstPickedRun };
  };

  for (const freq of [1440, 240]) {
    const { simSources, firstPickedRun } = runFairnessSimulation(freq);
    const missing = simSources.filter((s) => !firstPickedRun.has(s.id)).map((s) => s.id);
    assert.deepEqual(missing, [], `Expected zero starved sources for freq=${freq}m, missing=${missing.join(',')}`);
    assert.equal(firstPickedRun.size, 21, `Expected all 21 sources selected for freq=${freq}m`);
  }

  console.log('newsSyncD1.test.ts: ALL CHECKS PASSED');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
