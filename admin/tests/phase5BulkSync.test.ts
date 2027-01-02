import assert from 'node:assert/strict';
import {
  formatPhase5PartialSyncError,
  hasPhase5PartialSyncFailure,
  runPhase5BulkSync,
} from '../src/app/core/services/phase5-bulk-sync.helper';

async function testEmptyImport() {
  const calls: Array<{ path: string; body: unknown; method?: string }> = [];
  const res = await runPhase5BulkSync(
    async (path, body, method) => {
      calls.push({ path, body, method });
      return { ok: true } as never;
    },
    [{ type: 'cms_content', records: [] }],
    { rebuildSnapshot: 'events' }
  );

  assert.equal(res.syncedCount, 0);
  assert.equal(res.failedCount, 0);
  assert.equal(res.skippedDuplicateCount, 0);
  assert.equal(res.snapshotRebuilt, false);
  assert.equal(res.snapshotError, null);
  assert.equal(calls.length, 0);
  assert.equal(hasPhase5PartialSyncFailure(res), false);
}

async function testDuplicateIdsDedupeLastWriteWins() {
  const upserts: Array<{ type: string; id: string; title: unknown; rebuild: unknown }> = [];
  const res = await runPhase5BulkSync(
    async (path, body) => {
      if (path === '/v1/admin/phase5/d1/upsert') {
        const b = body as { type: string; record: Record<string, unknown>; rebuild: boolean };
        upserts.push({
          type: b.type,
          id: String(b.record['id']),
          title: b.record['title'],
          rebuild: b.rebuild,
        });
      }
      return { ok: true } as never;
    },
    [
      {
        type: 'marketplace',
        records: [
          { id: 'mkt_1', title: 'Old Title' },
          { id: 'mkt_2', title: 'Item 2' },
          { id: 'mkt_1', title: 'New Title' },
        ],
      },
    ],
    { rebuildSnapshot: 'marketplace' }
  );

  assert.equal(res.syncedCount, 2);
  assert.equal(res.failedCount, 0);
  assert.equal(res.skippedDuplicateCount, 1);
  assert.equal(res.snapshotRebuilt, true);
  assert.equal(upserts.length, 2);
  assert.equal(upserts[0]!.id, 'mkt_1');
  assert.equal(upserts[0]!.title, 'New Title');
  assert.equal(upserts[0]!.rebuild, false);
  assert.equal(upserts[1]!.id, 'mkt_2');
  assert.equal(upserts[1]!.rebuild, false);
}

async function testBatchBoundariesAndSingleSnapshotRebuild() {
  let activeInFlight = 0;
  let maxInFlight = 0;
  let upsertCount = 0;
  let rebuildCalls: unknown[] = [];

  const records = Array.from({ length: 25 }, (_, i) => ({
    id: `cms_${i + 1}`,
    title: `Item ${i + 1}`,
  }));

  const res = await runPhase5BulkSync(
    async (path, body) => {
      if (path === '/v1/admin/phase5/d1/upsert') {
        upsertCount += 1;
        activeInFlight += 1;
        maxInFlight = Math.max(maxInFlight, activeInFlight);
        await new Promise((r) => setTimeout(r, 5));
        activeInFlight -= 1;
        const b = body as { rebuild: boolean };
        assert.equal(b.rebuild, false, 'per-record upsert must not rebuild snapshot');
      } else if (path === '/v1/admin/phase5/snapshots/rebuild') {
        rebuildCalls.push(body);
      }
      return { ok: true } as never;
    },
    [{ type: 'cms_event', records }],
    { chunkSize: 10, rebuildSnapshot: 'events' }
  );

  assert.equal(upsertCount, 25);
  assert.equal(maxInFlight, 10, 'concurrency must stay bounded to chunkSize');
  assert.equal(rebuildCalls.length, 1, 'snapshot must be rebuilt exactly once');
  assert.deepEqual(rebuildCalls[0], { target: 'events' });
  assert.equal(res.syncedCount, 25);
  assert.equal(res.failedCount, 0);
  assert.equal(res.snapshotRebuilt, true);
}

async function testEventsAndOccurrencesSingleRebuild() {
  const seenTypes: string[] = [];
  let rebuildCount = 0;

  const res = await runPhase5BulkSync(
    async (path, body) => {
      if (path === '/v1/admin/phase5/d1/upsert') {
        seenTypes.push((body as { type: string }).type);
      } else if (path === '/v1/admin/phase5/snapshots/rebuild') {
        rebuildCount += 1;
        assert.deepEqual(body, { target: 'events' });
      }
      return { ok: true } as never;
    },
    [
      { type: 'cms_event', records: [{ id: 'evt_1' }, { id: 'evt_2' }] },
      { type: 'cms_occurrence', records: [{ id: 'occ_1' }] },
    ],
    { rebuildSnapshot: 'events' }
  );

  assert.equal(res.syncedCount, 3);
  assert.equal(res.failedCount, 0);
  assert.deepEqual(seenTypes, ['cms_event', 'cms_event', 'cms_occurrence']);
  assert.equal(rebuildCount, 1);
}

async function testPartialD1FailureAndMissingId() {
  const res = await runPhase5BulkSync(
    async (path, body) => {
      if (path === '/v1/admin/phase5/d1/upsert') {
        const id = String((body as { record: Record<string, unknown> }).record['id']);
        if (id === 'mkt_bad') throw new Error('D1 SQLITE_BUSY');
      }
      return { ok: true } as never;
    },
    [
      {
        type: 'marketplace',
        records: [
          { id: 'mkt_ok_1' },
          { title: 'no id here' },
          { id: 'mkt_bad' },
          { id: 'mkt_ok_2' },
        ],
      },
    ],
    { rebuildSnapshot: 'marketplace' }
  );

  assert.equal(res.syncedCount, 2);
  assert.equal(res.failedCount, 2);
  assert.equal(res.snapshotRebuilt, true);
  assert.equal(hasPhase5PartialSyncFailure(res), true);
  assert.equal(res.failures[0]!.id, '(missing-id)');
  assert.equal(res.failures[1]!.id, 'mkt_bad');
  assert.match(res.errors[1]!, /mkt_bad/);
  assert.match(res.errors[1]!, /D1 SQLITE_BUSY/);

  const err = formatPhase5PartialSyncError(res, 'Marketplace bulk import');
  assert.match(err.message, /saved in Firestore/i);
  assert.match(err.message, /synced=2, failed=2/);
  assert.match(err.message, /marketplace\/mkt_bad/);
  assert.match(err.message, /\/v1\/admin\/phase5\/d1\/backfill/);
}

async function testSnapshotRebuildFailure() {
  const res = await runPhase5BulkSync(
    async (path) => {
      if (path === '/v1/admin/phase5/snapshots/rebuild') {
        throw new Error('R2 write timeout');
      }
      return { ok: true } as never;
    },
    [{ type: 'marketplace', records: [{ id: 'mkt_1' }] }],
    { rebuildSnapshot: 'marketplace' }
  );

  assert.equal(res.syncedCount, 1);
  assert.equal(res.failedCount, 0);
  assert.equal(res.snapshotRebuilt, false);
  assert.equal(res.snapshotError, 'R2 write timeout');
  assert.equal(hasPhase5PartialSyncFailure(res), true);
  assert.equal(res.errors.length, 1);
  assert.match(res.errors[0]!, /R2 write timeout/);
  assert.match(res.errors[0]!, /snapshots\/rebuild/);
}

async function testAllUpsertsFailSkipsSnapshotRebuild() {
  let rebuildCalled = false;
  const res = await runPhase5BulkSync(
    async (path) => {
      if (path === '/v1/admin/phase5/snapshots/rebuild') {
        rebuildCalled = true;
      }
      throw new Error('D1 unavailable');
    },
    [{ type: 'cms_event', records: [{ id: 'evt_1' }, { id: 'evt_2' }] }],
    { rebuildSnapshot: 'events' }
  );

  assert.equal(res.syncedCount, 0);
  assert.equal(res.failedCount, 2);
  assert.equal(res.snapshotRebuilt, false);
  assert.equal(rebuildCalled, false, 'should not rebuild snapshot when 0 records synced');
  assert.equal(hasPhase5PartialSyncFailure(res), true);
}

async function main() {
  const tests: Array<[string, () => Promise<void>]> = [
    ['empty import', testEmptyImport],
    ['duplicate IDs dedupe (last write wins)', testDuplicateIdsDedupeLastWriteWins],
    ['batch boundaries & single snapshot rebuild', testBatchBoundariesAndSingleSnapshotRebuild],
    ['events + occurrences single rebuild', testEventsAndOccurrencesSingleRebuild],
    ['partial D1 failure & missing ID', testPartialD1FailureAndMissingId],
    ['snapshot rebuild failure', testSnapshotRebuildFailure],
    ['all upserts fail skips snapshot rebuild', testAllUpsertsFailSkipsSnapshotRebuild],
  ];

  for (const [name, fn] of tests) {
    await fn();
    console.log(`PASS: ${name}`);
  }
  console.log(`\n${tests.length}/${tests.length} Phase 5 bulk D1 sync tests passed.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
