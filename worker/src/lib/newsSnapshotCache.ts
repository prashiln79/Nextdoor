import type { WorkerEnv } from '../types/env';
import { firestoreListCollection } from './firebaseRestAdmin';
import {
  getNewsD1,
  listNewsArticlesD1,
  listPublishedNewsD1,
} from './newsD1Repository';

export const PUBLISHED_NEWS_SNAPSHOT_KEY = 'snapshots/news-published.json';
export const QUEUE_NEWS_SNAPSHOT_KEY = 'snapshots/news-queue.json';

export interface NewsSnapshotEnvelope<T = Record<string, unknown>> {
  version: 1;
  generatedAt: number;
  count: number;
  items: T[];
}

function isPublicPublishedNewsDoc(doc: Record<string, unknown>): boolean {
  const status = String(doc.status ?? '');
  if (status !== 'published' && status !== 'corrected') return false;
  if (doc.isWithdrawn === true) return false;
  const expiresAt = doc.expiresAt;
  if (typeof expiresAt === 'number' && expiresAt > 0 && expiresAt <= Date.now()) {
    return false;
  }
  return true;
}

function sortByPublishedDesc<T extends Record<string, unknown>>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const tA = Number(a.sourcePublishedAt ?? a.ingestedAt ?? a.updatedAt ?? 0);
    const tB = Number(b.sourcePublishedAt ?? b.ingestedAt ?? b.updatedAt ?? 0);
    if (tB !== tA) return tB - tA;
    return String(a.id ?? '').localeCompare(String(b.id ?? ''));
  });
}

function sortByImportedDesc<T extends Record<string, unknown>>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const tA = Number(a.importedAt ?? a.updatedAt ?? 0);
    const tB = Number(b.importedAt ?? b.updatedAt ?? 0);
    if (tB !== tA) return tB - tA;
    return String(a.id ?? '').localeCompare(String(b.id ?? ''));
  });
}

export async function getPublishedNewsSnapshot(
  env: WorkerEnv
): Promise<NewsSnapshotEnvelope | null> {
  const bucket = env.R2_PUBLIC;
  if (!bucket?.get) return null;
  try {
    const obj = await bucket.get(PUBLISHED_NEWS_SNAPSHOT_KEY);
    if (!obj) return null;
    const data = await obj.json<NewsSnapshotEnvelope>();
    if (!data || !Array.isArray(data.items)) return null;
    return data;
  } catch {
    return null;
  }
}

export async function getQueueNewsSnapshot(
  env: WorkerEnv
): Promise<NewsSnapshotEnvelope | null> {
  const bucket = env.R2_PRIVATE;
  if (!bucket?.get) return null;
  try {
    const obj = await bucket.get(QUEUE_NEWS_SNAPSHOT_KEY);
    if (!obj) return null;
    const data = await obj.json<NewsSnapshotEnvelope>();
    if (!data || !Array.isArray(data.items)) return null;
    return data;
  } catch {
    return null;
  }
}

export async function rebuildPublishedNewsSnapshot(
  env: WorkerEnv,
  saJson: string,
  maxItems = 250
): Promise<NewsSnapshotEnvelope> {
  const d1 = getNewsD1(env);
  let items: Record<string, unknown>[] = [];
  if (d1) {
    try {
      items = await listPublishedNewsD1(d1, { maxItems });
    } catch (err) {
      console.warn('[newsSnapshotCache] D1 published read failed, falling back to Firestore:', err instanceof Error ? err.message : err);
    }
  }
  if (items.length === 0) {
    const raw = await firestoreListCollection<Record<string, unknown>>(saJson, 'news', maxItems);
    items = sortByPublishedDesc(raw.filter(isPublicPublishedNewsDoc)).slice(0, maxItems);
  }
  const snapshot: NewsSnapshotEnvelope = {
    version: 1,
    generatedAt: Date.now(),
    count: items.length,
    items,
  };
  if (env.R2_PUBLIC?.put) {
    await env.R2_PUBLIC.put(PUBLISHED_NEWS_SNAPSHOT_KEY, JSON.stringify(snapshot), {
      httpMetadata: {
        contentType: 'application/json; charset=utf-8',
        cacheControl: 'public, max-age=120, s-maxage=300',
      },
    });
  }
  return snapshot;
}

export async function rebuildQueueNewsSnapshot(
  env: WorkerEnv,
  saJson: string,
  maxItems = 250
): Promise<NewsSnapshotEnvelope> {
  const d1 = getNewsD1(env);
  let items: Record<string, unknown>[] = [];
  if (d1) {
    try {
      items = await listNewsArticlesD1(d1, { maxItems });
    } catch (err) {
      console.warn('[newsSnapshotCache] D1 queue read failed, falling back to Firestore:', err instanceof Error ? err.message : err);
    }
  }
  if (items.length === 0) {
    const raw = await firestoreListCollection<Record<string, unknown>>(
      saJson,
      'newsArticles',
      maxItems
    );
    items = sortByImportedDesc(raw).slice(0, maxItems);
  }
  const snapshot: NewsSnapshotEnvelope = {
    version: 1,
    generatedAt: Date.now(),
    count: items.length,
    items,
  };
  if (env.R2_PRIVATE?.put) {
    await env.R2_PRIVATE.put(QUEUE_NEWS_SNAPSHOT_KEY, JSON.stringify(snapshot), {
      httpMetadata: {
        contentType: 'application/json; charset=utf-8',
        cacheControl: 'private, max-age=30',
      },
    });
  }
  return snapshot;
}

/**
 * Best-effort rebuild of R2 JSON snapshots after news sync, publish, or moderation mutations.
 * Never throws so primary mutations succeed even if R2 or Firestore quota is temporarily hit.
 */
export async function refreshNewsSnapshotsBestEffort(
  env: WorkerEnv,
  saJson: string | undefined,
  scope: 'published' | 'queue' | 'both' = 'both'
): Promise<void> {
  if (!saJson) return;
  const tasks: Array<Promise<unknown>> = [];
  if (scope === 'published' || scope === 'both') {
    tasks.push(
      rebuildPublishedNewsSnapshot(env, saJson).catch((err) => {
        console.warn('[newsSnapshotCache] published rebuild skipped:', err instanceof Error ? err.message : err);
      })
    );
  }
  if (scope === 'queue' || scope === 'both') {
    tasks.push(
      rebuildQueueNewsSnapshot(env, saJson).catch((err) => {
        console.warn('[newsSnapshotCache] queue rebuild skipped:', err instanceof Error ? err.message : err);
      })
    );
  }
  await Promise.allSettled(tasks);
}
