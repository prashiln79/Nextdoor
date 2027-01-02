export type Phase5SyncType = 'cms_content' | 'cms_event' | 'cms_occurrence' | 'marketplace';
export type Phase5SnapshotTarget = 'events' | 'marketplace';

export interface Phase5SyncFailure {
  type: Phase5SyncType;
  id: string;
  error: string;
}

export interface Phase5BulkSyncBatch {
  type: Phase5SyncType;
  records: ReadonlyArray<Record<string, unknown>>;
}

export interface Phase5BulkSyncResult {
  syncedCount: number;
  failedCount: number;
  skippedDuplicateCount: number;
  failures: Phase5SyncFailure[];
  snapshotRebuilt: boolean;
  snapshotError: string | null;
  errors: string[];
}

export type Phase5WorkerCaller = <T = unknown>(
  path: string,
  body?: unknown,
  method?: 'GET' | 'POST' | 'DELETE'
) => Promise<T>;

export interface Phase5BulkSyncOptions {
  chunkSize?: number;
  rebuildSnapshot?: Phase5SnapshotTarget;
}

export const DEFAULT_PHASE5_BULK_CHUNK_SIZE = 10;

/**
 * Deduplicates records by `(type, id)` (last write wins), upserts them to D1 in
 * bounded chunks with `rebuild: false`, and rebuilds the affected R2 snapshot
 * at most once after the full batch completes.
 *
 * Never silently swallows failures: returns explicit failed record IDs and
 * snapshot error details so callers can report a partial-sync error instead of
 * claiming full success.
 */
export async function runPhase5BulkSync(
  callWorker: Phase5WorkerCaller,
  batches: ReadonlyArray<Phase5BulkSyncBatch>,
  options: Phase5BulkSyncOptions = {}
): Promise<Phase5BulkSyncResult> {
  const chunkSize = Math.max(1, Math.min(50, Math.floor(options.chunkSize ?? DEFAULT_PHASE5_BULK_CHUNK_SIZE)));
  const failures: Phase5SyncFailure[] = [];
  const errors: string[] = [];
  const dedupedItems: Array<{ type: Phase5SyncType; id: string; record: Record<string, unknown> }> = [];
  const keyToIndex = new Map<string, number>();
  let skippedDuplicateCount = 0;

  for (const batch of batches) {
    for (const raw of batch.records) {
      const id = String(raw['id'] ?? '').trim();
      if (!id) {
        failures.push({
          type: batch.type,
          id: '(missing-id)',
          error: `Cannot sync ${batch.type} to D1 without a non-empty id.`,
        });
        continue;
      }
      const key = `${batch.type}::${id}`;
      const existingIdx = keyToIndex.get(key);
      if (existingIdx !== undefined) {
        // Keep the latest payload for idempotent upserts without redundant requests.
        dedupedItems[existingIdx] = { type: batch.type, id, record: { ...raw, id } };
        skippedDuplicateCount += 1;
      } else {
        keyToIndex.set(key, dedupedItems.length);
        dedupedItems.push({ type: batch.type, id, record: { ...raw, id } });
      }
    }
  }

  let syncedCount = 0;
  for (let i = 0; i < dedupedItems.length; i += chunkSize) {
    const chunk = dedupedItems.slice(i, i + chunkSize);
    await Promise.all(
      chunk.map(async (item) => {
        try {
          await callWorker(
            '/v1/admin/phase5/d1/upsert',
            { type: item.type, record: item.record, rebuild: false },
            'POST'
          );
          syncedCount += 1;
        } catch (err) {
          failures.push({
            type: item.type,
            id: item.id,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      })
    );
  }

  for (const failure of failures) {
    errors.push(
      `[D1 sync] Saved in Firestore, but Cloudflare D1 sync failed for ${failure.type}/${failure.id}: ${failure.error}`
    );
  }

  let snapshotRebuilt = false;
  let snapshotError: string | null = null;
  if (options.rebuildSnapshot && syncedCount > 0) {
    try {
      await callWorker(
        '/v1/admin/phase5/snapshots/rebuild',
        { target: options.rebuildSnapshot },
        'POST'
      );
      snapshotRebuilt = true;
    } catch (err) {
      snapshotError = err instanceof Error ? err.message : String(err);
      errors.push(
        `[D1 snapshot] Saved in Firestore and synced ${syncedCount} record(s) to D1, but ${options.rebuildSnapshot} R2 snapshot rebuild failed: ${snapshotError}. Safe retry: POST /v1/admin/phase5/snapshots/rebuild {"target":"${options.rebuildSnapshot}"}`
      );
    }
  }

  return {
    syncedCount,
    failedCount: failures.length,
    skippedDuplicateCount,
    failures,
    snapshotRebuilt,
    snapshotError,
    errors,
  };
}

export function hasPhase5PartialSyncFailure(result: Phase5BulkSyncResult): boolean {
  return result.failedCount > 0 || result.snapshotError !== null;
}

export function formatPhase5PartialSyncError(
  result: Phase5BulkSyncResult,
  label: string
): Error {
  const parts: string[] = [
    `${label} saved in Firestore, but Cloudflare D1 sync was incomplete (synced=${result.syncedCount}, failed=${result.failedCount}).`,
  ];
  if (result.failures.length > 0) {
    const sampleIds = result.failures
      .slice(0, 10)
      .map((f) => `${f.type}/${f.id}`)
      .join(', ');
    const more = result.failures.length > 10 ? ` (+${result.failures.length - 10} more)` : '';
    parts.push(`Failed IDs: ${sampleIds}${more}.`);
  }
  if (result.snapshotError) {
    parts.push(`Snapshot rebuild failed: ${result.snapshotError}.`);
  }
  parts.push('Retry safely via POST /v1/admin/phase5/d1/backfill or POST /v1/admin/phase5/snapshots/rebuild.');
  return new Error(parts.join(' '));
}
