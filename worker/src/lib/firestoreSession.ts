import type { KVNamespaceBinding } from '../types/env';
import {
  firestoreBatchDeleteDocs,
  firestoreBatchGetDocs,
  firestoreBatchSetDocs,
  firestoreDeleteDoc,
  firestoreGetDoc,
  firestoreListCollection,
  firestorePatchDoc,
  firestoreQueryByField,
  firestoreQueryFieldOp,
  firestoreSetDoc,
  type FirestoreBatchSetDocument,
  type FirestoreQueryOp,
} from './firebaseRestAdmin';

export interface FirestoreSessionMetrics {
  requestId: string;
  jobId: string | null;
  startedAtMs: number;
  reads: number;
  writes: number;
  deletes: number;
  queries: number;
  cacheHits: number;
  cacheMisses: number;
  duplicateLookupsAvoided: number;
  errors429: number;
  concurrentSyncAttempts: number;
}

interface IsolateCacheEntry<T> {
  value: T;
  expiresAtMs: number;
}

const isolateReferenceCache = new Map<string, IsolateCacheEntry<unknown>>();
const isolateReferenceInFlight = new Map<string, Promise<unknown>>();
const activeLocalSyncLocks = new Map<string, string>();

const KV_REF_PREFIX = 'ref_cache:v1:';
const KV_SYNC_LOCK_PREFIX = 'sync_lock:source:';
const KV_SYNC_STATUS_PREFIX = 'sync_status:source:';

/**
 * Request- and sync-scoped Firestore repository cache + telemetry collector.
 * Guarantees each document is read at most once per request/sync execution,
 * deduplicates concurrent in-flight fetches, and keeps writes coherent.
 */
export class FirestoreRequestSession {
  readonly metrics: FirestoreSessionMetrics;
  private readonly docCache = new Map<string, unknown | null>();
  private readonly inFlightGets = new Map<string, Promise<unknown | null>>();
  private readonly listCache = new Map<string, unknown[]>();

  constructor(
    public readonly saJson: string,
    options: { requestId?: string; jobId?: string | null } = {}
  ) {
    const now = Date.now();
    this.metrics = {
      requestId: options.requestId || `req_${now}_${Math.random().toString(36).slice(2, 7)}`,
      jobId: options.jobId ?? null,
      startedAtMs: now,
      reads: 0,
      writes: 0,
      deletes: 0,
      queries: 0,
      cacheHits: 0,
      cacheMisses: 0,
      duplicateLookupsAvoided: 0,
      errors429: 0,
      concurrentSyncAttempts: 0,
    };
  }

  private key(collectionPath: string, docId: string): string {
    return `${collectionPath}/${docId}`;
  }

  getCachedDoc<T>(collectionPath: string, docId: string): T | null | undefined {
    const k = this.key(collectionPath, docId);
    return this.docCache.has(k) ? (this.docCache.get(k) as T | null) : undefined;
  }

  primeDoc<T>(collectionPath: string, docId: string, value: T | null): void {
    this.docCache.set(this.key(collectionPath, docId), value);
  }

  invalidateDoc(collectionPath: string, docId: string): void {
    this.docCache.delete(this.key(collectionPath, docId));
  }

  invalidateCollectionPrefix(collectionPath: string): void {
    for (const k of this.listCache.keys()) {
      if (k.startsWith(`${collectionPath}:`)) {
        this.listCache.delete(k);
      }
    }
  }

  record429(): void {
    this.metrics.errors429 += 1;
  }

  recordConcurrentSyncAttempt(): void {
    this.metrics.concurrentSyncAttempts += 1;
  }

  async getDoc<T>(collectionPath: string, docId: string): Promise<T | null> {
    const k = this.key(collectionPath, docId);
    if (this.docCache.has(k)) {
      this.metrics.cacheHits += 1;
      this.metrics.duplicateLookupsAvoided += 1;
      return (this.docCache.get(k) as T | null) ?? null;
    }

    const existingFlight = this.inFlightGets.get(k);
    if (existingFlight) {
      this.metrics.cacheHits += 1;
      this.metrics.duplicateLookupsAvoided += 1;
      return (await existingFlight) as T | null;
    }

    this.metrics.cacheMisses += 1;
    const promise = (async () => {
      try {
        const res = await firestoreGetDoc<T>(this.saJson, collectionPath, docId, {
          on429: () => this.record429(),
        });
        this.metrics.reads += 1;
        this.docCache.set(k, res);
        return res;
      } finally {
        this.inFlightGets.delete(k);
      }
    })();

    this.inFlightGets.set(k, promise);
    return promise;
  }

  async batchGetDocs<T>(collectionPath: string, docIds: readonly string[]): Promise<Array<T | null>> {
    if (docIds.length === 0) return [];
    const uniqueMissing: string[] = [];
    const seenMissing = new Set<string>();

    for (const id of docIds) {
      const k = this.key(collectionPath, id);
      if (this.docCache.has(k)) {
        this.metrics.cacheHits += 1;
        this.metrics.duplicateLookupsAvoided += 1;
      } else if (!seenMissing.has(id)) {
        seenMissing.add(id);
        uniqueMissing.push(id);
      } else {
        this.metrics.duplicateLookupsAvoided += 1;
      }
    }

    if (uniqueMissing.length > 0) {
      this.metrics.cacheMisses += uniqueMissing.length;
      const fetched = await firestoreBatchGetDocs<T>(
        this.saJson,
        collectionPath,
        uniqueMissing,
        { on429: () => this.record429() }
      );
      this.metrics.reads += Math.max(1, uniqueMissing.length);
      for (let i = 0; i < uniqueMissing.length; i += 1) {
        const id = uniqueMissing[i]!;
        this.docCache.set(this.key(collectionPath, id), fetched[i] ?? null);
      }
    }

    return docIds.map((id) => (this.docCache.get(this.key(collectionPath, id)) as T | null) ?? null);
  }

  async listCollection<T>(collectionPath: string, limitCount = 150): Promise<T[]> {
    const cacheKey = `${collectionPath}:list:${limitCount}`;
    const existing = this.listCache.get(cacheKey);
    if (existing) {
      this.metrics.cacheHits += 1;
      this.metrics.duplicateLookupsAvoided += 1;
      return existing as T[];
    }
    this.metrics.cacheMisses += 1;
    this.metrics.queries += 1;
    const rows = await firestoreListCollection<T>(this.saJson, collectionPath, limitCount, {
      on429: () => this.record429(),
    });
    this.metrics.reads += Math.max(1, rows.length);
    this.listCache.set(cacheKey, rows);
    return rows;
  }

  async queryByField<T>(
    collectionId: string,
    fieldPath: string,
    value: unknown,
    limitCount = 100
  ): Promise<T[]> {
    this.metrics.queries += 1;
    const rows = await firestoreQueryByField<T>(
      this.saJson,
      collectionId,
      fieldPath,
      value,
      limitCount,
      { on429: () => this.record429() }
    );
    this.metrics.reads += Math.max(1, rows.length);
    return rows;
  }

  async queryFieldOp<T>(
    collectionId: string,
    fieldPath: string,
    op: FirestoreQueryOp,
    value: unknown,
    limitCount = 100
  ): Promise<T[]> {
    this.metrics.queries += 1;
    const rows = await firestoreQueryFieldOp<T>(
      this.saJson,
      collectionId,
      fieldPath,
      op,
      value,
      limitCount,
      { on429: () => this.record429() }
    );
    this.metrics.reads += Math.max(1, rows.length);
    return rows;
  }

  async setDoc(collectionPath: string, docId: string, data: object): Promise<void> {
    await firestoreSetDoc(this.saJson, collectionPath, docId, data, {
      on429: () => this.record429(),
    });
    this.metrics.writes += 1;
    this.docCache.set(this.key(collectionPath, docId), data);
    this.invalidateCollectionPrefix(collectionPath);
  }

  async patchDoc(
    collectionPath: string,
    docId: string,
    partial: Record<string, unknown>
  ): Promise<void> {
    await firestorePatchDoc(this.saJson, collectionPath, docId, partial, {
      on429: () => this.record429(),
    });
    this.metrics.writes += 1;
    const k = this.key(collectionPath, docId);
    const prev = this.docCache.get(k);
    if (prev && typeof prev === 'object') {
      this.docCache.set(k, { ...(prev as Record<string, unknown>), ...partial });
    } else {
      this.docCache.delete(k);
    }
    this.invalidateCollectionPrefix(collectionPath);
  }

  async deleteDoc(collectionPath: string, docId: string): Promise<void> {
    await firestoreDeleteDoc(this.saJson, collectionPath, docId, {
      on429: () => this.record429(),
    });
    this.metrics.deletes += 1;
    this.docCache.set(this.key(collectionPath, docId), null);
    this.invalidateCollectionPrefix(collectionPath);
  }

  async batchSetDocs(documents: readonly FirestoreBatchSetDocument[]): Promise<void> {
    if (documents.length === 0) return;
    await firestoreBatchSetDocs(this.saJson, documents, {
      on429: () => this.record429(),
    });
    this.metrics.writes += documents.length;
    for (const d of documents) {
      this.docCache.set(this.key(d.collectionPath, d.docId), d.data);
      this.invalidateCollectionPrefix(d.collectionPath);
    }
  }

  async batchDeleteDocs(
    documents: readonly { collectionPath: string; docId: string }[]
  ): Promise<void> {
    if (documents.length === 0) return;
    await firestoreBatchDeleteDocs(this.saJson, documents, {
      on429: () => this.record429(),
    });
    this.metrics.deletes += documents.length;
    for (const d of documents) {
      this.docCache.set(this.key(d.collectionPath, d.docId), null);
      this.invalidateCollectionPrefix(d.collectionPath);
    }
  }

  summary(nowMs = Date.now()): FirestoreSessionMetrics & { durationMs: number } {
    return {
      ...this.metrics,
      durationMs: Math.max(0, nowMs - this.metrics.startedAtMs),
    };
  }
}

/**
 * Shared non-user reference metadata cache (categories, location aliases,
 * publisher types, publishing settings) backed by Worker isolate memory + optional KV.
 */
export async function getCachedSharedReference<T>(params: {
  cacheKey: string;
  ttlMs: number;
  kv?: KVNamespaceBinding;
  session?: FirestoreRequestSession;
  loader: () => Promise<T>;
}): Promise<T> {
  const now = Date.now();
  const mem = isolateReferenceCache.get(params.cacheKey);
  if (mem && now < mem.expiresAtMs) {
    if (params.session) {
      params.session.metrics.cacheHits += 1;
      params.session.metrics.duplicateLookupsAvoided += 1;
    }
    return mem.value as T;
  }

  const inFlight = isolateReferenceInFlight.get(params.cacheKey);
  if (inFlight) {
    if (params.session) {
      params.session.metrics.cacheHits += 1;
      params.session.metrics.duplicateLookupsAvoided += 1;
    }
    return (await inFlight) as T;
  }

  const promise = (async () => {
    try {
      if (params.kv) {
        try {
          const kvRaw = await params.kv.get(`${KV_REF_PREFIX}${params.cacheKey}`);
          if (kvRaw) {
            const parsed = JSON.parse(kvRaw) as T;
            isolateReferenceCache.set(params.cacheKey, {
              value: parsed,
              expiresAtMs: Date.now() + params.ttlMs,
            });
            if (params.session) {
              params.session.metrics.cacheHits += 1;
            }
            return parsed;
          }
        } catch {
          // Ignore KV transient read issues and fall back to loader.
        }
      }

      const loaded = await params.loader();
      isolateReferenceCache.set(params.cacheKey, {
        value: loaded,
        expiresAtMs: Date.now() + params.ttlMs,
      });
      if (params.kv) {
        const ttlSec = Math.max(60, Math.round(params.ttlMs / 1000));
        await params.kv
          .put(`${KV_REF_PREFIX}${params.cacheKey}`, JSON.stringify(loaded), {
            expirationTtl: ttlSec,
          })
          .catch(() => undefined);
      }
      return loaded;
    } finally {
      isolateReferenceInFlight.delete(params.cacheKey);
    }
  })();

  isolateReferenceInFlight.set(params.cacheKey, promise);
  return promise;
}

export async function invalidateSharedReferenceCache(
  cacheKey: string,
  kv?: KVNamespaceBinding
): Promise<void> {
  isolateReferenceCache.delete(cacheKey);
  if (kv) {
    await kv
      .put(`${KV_REF_PREFIX}${cacheKey}`, '', { expirationTtl: 60 })
      .catch(() => undefined);
  }
}

export function clearIsolateReferenceCachesForTest(): void {
  isolateReferenceCache.clear();
  isolateReferenceInFlight.clear();
  activeLocalSyncLocks.clear();
}

export async function acquireSourceSyncLock(params: {
  sourceId: string;
  jobId: string;
  kv?: KVNamespaceBinding;
  ttlSeconds?: number;
}): Promise<boolean> {
  if (activeLocalSyncLocks.has(params.sourceId)) {
    return false;
  }
  activeLocalSyncLocks.set(params.sourceId, params.jobId);

  if (!params.kv) {
    return true;
  }

  const lockKey = `${KV_SYNC_LOCK_PREFIX}${params.sourceId}`;
  try {
    const existing = await params.kv.get(lockKey);
    if (existing) {
      try {
        const parsed = JSON.parse(existing) as { released?: boolean; expiresAtMs?: number };
        if (
          parsed.released !== true &&
          (typeof parsed.expiresAtMs !== 'number' || Date.now() < parsed.expiresAtMs)
        ) {
          activeLocalSyncLocks.delete(params.sourceId);
          return false;
        }
      } catch {
        activeLocalSyncLocks.delete(params.sourceId);
        return false;
      }
    }
    const ttlSeconds = Math.max(60, params.ttlSeconds ?? 120);
    await params.kv.put(
      lockKey,
      JSON.stringify({
        jobId: params.jobId,
        acquiredAtMs: Date.now(),
        expiresAtMs: Date.now() + ttlSeconds * 1000,
      }),
      { expirationTtl: ttlSeconds }
    );
    return true;
  } catch {
    return true;
  }
}

export async function releaseSourceSyncLock(params: {
  sourceId: string;
  jobId: string;
  kv?: KVNamespaceBinding;
}): Promise<void> {
  if (activeLocalSyncLocks.get(params.sourceId) === params.jobId) {
    activeLocalSyncLocks.delete(params.sourceId);
  }
  if (!params.kv) return;
  const lockKey = `${KV_SYNC_LOCK_PREFIX}${params.sourceId}`;
  try {
    await params.kv.put(
      lockKey,
      JSON.stringify({ jobId: params.jobId, released: true, releasedAtMs: Date.now(), expiresAtMs: 0 }),
      { expirationTtl: 60 }
    );
  } catch {
    // Ignore KV release failure; lock expires automatically after TTL.
  }
}

export async function cacheShortSyncStatus(params: {
  sourceId: string;
  kv?: KVNamespaceBinding;
  status: Record<string, unknown>;
  ttlSeconds?: number;
}): Promise<void> {
  if (!params.kv) return;
  try {
    await params.kv.put(
      `${KV_SYNC_STATUS_PREFIX}${params.sourceId}`,
      JSON.stringify(params.status),
      { expirationTtl: Math.max(60, params.ttlSeconds ?? 90) }
    );
  } catch {
    // Non-fatal short-lived telemetry cache.
  }
}
