import type { D1DatabaseBinding, WorkerEnv } from '../types/env';

export function getNewsD1(env: WorkerEnv): D1DatabaseBinding | null {
  return env.NEWS_DB ?? null;
}

function safeParseJson<T = Record<string, unknown>>(raw: unknown): T | null {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function upsertPublishedNewsD1(
  db: D1DatabaseBinding,
  doc: Record<string, unknown>
): Promise<void> {
  const id = String(doc.id ?? '').trim();
  if (!id) throw new Error('news_published.id is required');
  const now = Date.now();
  await db
    .prepare(
      `INSERT INTO news_published (
         id, status, category, locality_id, publisher_id, source_name,
         canonical_url, source_published_at, ingested_at, expires_at,
         is_withdrawn, is_breaking, updated_at, data_json
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         status = excluded.status,
         category = excluded.category,
         locality_id = excluded.locality_id,
         publisher_id = excluded.publisher_id,
         source_name = excluded.source_name,
         canonical_url = excluded.canonical_url,
         source_published_at = excluded.source_published_at,
         ingested_at = excluded.ingested_at,
         expires_at = excluded.expires_at,
         is_withdrawn = excluded.is_withdrawn,
         is_breaking = excluded.is_breaking,
         updated_at = excluded.updated_at,
         data_json = excluded.data_json`
    )
    .bind(
      id,
      String(doc.status ?? 'published'),
      String(doc.category ?? 'goa_news'),
      String(doc.localityId ?? 'loc_in_ga'),
      doc.publisherId ? String(doc.publisherId) : null,
      doc.sourceName ? String(doc.sourceName) : null,
      doc.canonicalUrl ? String(doc.canonicalUrl) : doc.sourceUrl ? String(doc.sourceUrl) : null,
      Number(doc.sourcePublishedAt ?? doc.ingestedAt ?? now),
      Number(doc.ingestedAt ?? now),
      typeof doc.expiresAt === 'number' ? doc.expiresAt : null,
      doc.isWithdrawn === true ? 1 : 0,
      doc.isBreaking === true ? 1 : 0,
      Number(doc.updatedAt ?? now),
      JSON.stringify(doc)
    )
    .run();
}

export async function listPublishedNewsD1(
  db: D1DatabaseBinding,
  options: { maxItems?: number; nowMs?: number } = {}
): Promise<Record<string, unknown>[]> {
  const maxItems = Math.min(Math.max(1, options.maxItems ?? 250), 500);
  const nowMs = options.nowMs ?? Date.now();
  const res = await db
    .prepare(
      `SELECT data_json FROM news_published
       WHERE status IN ('published', 'corrected')
         AND is_withdrawn = 0
         AND (expires_at IS NULL OR expires_at > ?)
       ORDER BY source_published_at DESC, id ASC
       LIMIT ?`
    )
    .bind(nowMs, maxItems)
    .all<{ data_json: string }>();

  const out: Record<string, unknown>[] = [];
  for (const row of res.results ?? []) {
    const parsed = safeParseJson<Record<string, unknown>>(row.data_json);
    if (parsed) out.push(parsed);
  }
  return out;
}

export async function upsertNewsArticleD1(
  db: D1DatabaseBinding,
  doc: Record<string, unknown>
): Promise<void> {
  const id = String(doc.id ?? '').trim();
  if (!id) throw new Error('news_articles.id is required');
  const now = Date.now();
  await db
    .prepare(
      `INSERT INTO news_articles (
         id, publisher_id, source_id, canonical_url_hash, canonical_url,
         publishing_status, category_id, is_withdrawn, is_breaking,
         original_published_at, imported_at, published_at, expires_at,
         updated_at, data_json
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         publisher_id = excluded.publisher_id,
         source_id = excluded.source_id,
         canonical_url_hash = excluded.canonical_url_hash,
         canonical_url = excluded.canonical_url,
         publishing_status = excluded.publishing_status,
         category_id = excluded.category_id,
         is_withdrawn = excluded.is_withdrawn,
         is_breaking = excluded.is_breaking,
         original_published_at = excluded.original_published_at,
         imported_at = excluded.imported_at,
         published_at = excluded.published_at,
         expires_at = excluded.expires_at,
         updated_at = excluded.updated_at,
         data_json = excluded.data_json`
    )
    .bind(
      id,
      String(doc.publisherId ?? 'unknown'),
      doc.sourceId ? String(doc.sourceId) : null,
      doc.canonicalUrlHash ? String(doc.canonicalUrlHash) : null,
      doc.canonicalUrl ? String(doc.canonicalUrl) : null,
      String(doc.publishingStatus ?? 'queued'),
      String(doc.categoryId ?? 'goa_news'),
      doc.isWithdrawn === true ? 1 : 0,
      doc.isBreaking === true ? 1 : 0,
      Number(doc.originalPublishedAt ?? doc.importedAt ?? now),
      Number(doc.importedAt ?? now),
      typeof doc.publishedAt === 'number' ? doc.publishedAt : null,
      typeof doc.expiresAt === 'number' ? doc.expiresAt : null,
      Number(doc.updatedAt ?? now),
      JSON.stringify(doc)
    )
    .run();
}

export async function listNewsArticlesD1(
  db: D1DatabaseBinding,
  options: { publishingStatus?: string | null; maxItems?: number } = {}
): Promise<Record<string, unknown>[]> {
  const maxItems = Math.min(Math.max(1, options.maxItems ?? 250), 500);
  const res = options.publishingStatus
    ? await db
        .prepare(
          `SELECT data_json FROM news_articles
           WHERE publishing_status = ?
           ORDER BY imported_at DESC, id ASC
           LIMIT ?`
        )
        .bind(options.publishingStatus, maxItems)
        .all<{ data_json: string }>()
    : await db
        .prepare(
          `SELECT data_json FROM news_articles
           ORDER BY imported_at DESC, id ASC
           LIMIT ?`
        )
        .bind(maxItems)
        .all<{ data_json: string }>();

  const out: Record<string, unknown>[] = [];
  for (const row of res.results ?? []) {
    const parsed = safeParseJson<Record<string, unknown>>(row.data_json);
    if (parsed) out.push(parsed);
  }
  return out;
}

export async function getNewsArticleByIdD1(
  db: D1DatabaseBinding,
  id: string
): Promise<Record<string, unknown> | null> {
  const row = await db
    .prepare(`SELECT data_json FROM news_articles WHERE id = ? LIMIT 1`)
    .bind(id)
    .first<{ data_json: string }>();
  return row ? safeParseJson<Record<string, unknown>>(row.data_json) : null;
}

export async function countNewsRowsD1(
  db: D1DatabaseBinding
): Promise<{ published: number; articles: number }> {
  const pub = await db
    .prepare(`SELECT COUNT(*) AS cnt FROM news_published`)
    .first<{ cnt: number }>();
  const art = await db
    .prepare(`SELECT COUNT(*) AS cnt FROM news_articles`)
    .first<{ cnt: number }>();
  return {
    published: Number(pub?.cnt ?? 0),
    articles: Number(art?.cnt ?? 0),
  };
}

export async function upsertPublisherD1(
  db: D1DatabaseBinding,
  publisher: Record<string, unknown>
): Promise<void> {
  const id = String(publisher['id'] ?? '').trim();
  if (!id) return;
  const name = String(publisher['name'] ?? id).trim();
  const status = String(publisher['status'] ?? 'active');
  const isVerified = publisher['isVerified'] ? 1 : 0;
  const updatedAt = Number(publisher['updatedAt'] ?? Date.now()) || Date.now();
  await db
    .prepare(
      `INSERT INTO news_publishers (id, name, status, is_verified, updated_at, data_json)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         status = excluded.status,
         is_verified = excluded.is_verified,
         updated_at = excluded.updated_at,
         data_json = excluded.data_json`
    )
    .bind(id, name, status, isVerified, updatedAt, JSON.stringify(publisher))
    .run();
}

export async function upsertSourceD1(
  db: D1DatabaseBinding,
  source: Record<string, unknown>
): Promise<void> {
  const id = String(source['id'] ?? '').trim();
  if (!id) return;
  const publisherId = String(source['publisherId'] ?? '').trim();
  const sourceType = String(source['sourceType'] ?? 'rss');
  const feedUrl = String(source['feedUrl'] ?? '').trim();
  const autoSyncEnabled = source['autoSyncEnabled'] === false ? 0 : 1;
  const status = String(source['status'] ?? 'active');
  const lastSyncedAt =
    typeof source['lastSyncedAt'] === 'number' ? source['lastSyncedAt'] : null;
  const nextSyncAt =
    typeof source['nextSyncAt'] === 'number' ? source['nextSyncAt'] : null;
  const updatedAt = Number(source['updatedAt'] ?? Date.now()) || Date.now();
  await db
    .prepare(
      `INSERT INTO news_sources (
         id, publisher_id, source_type, feed_url, auto_sync_enabled,
         status, last_synced_at, next_sync_at, updated_at, data_json
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         publisher_id = excluded.publisher_id,
         source_type = excluded.source_type,
         feed_url = excluded.feed_url,
         auto_sync_enabled = excluded.auto_sync_enabled,
         status = excluded.status,
         last_synced_at = excluded.last_synced_at,
         next_sync_at = excluded.next_sync_at,
         updated_at = excluded.updated_at,
         data_json = excluded.data_json`
    )
    .bind(
      id,
      publisherId,
      sourceType,
      feedUrl,
      autoSyncEnabled,
      status,
      lastSyncedAt,
      nextSyncAt,
      updatedAt,
      JSON.stringify(source)
    )
    .run();
}

export async function countAllNewsD1Tables(
  db: D1DatabaseBinding
): Promise<{
  published: number;
  articles: number;
  publishers: number;
  sources: number;
  fetchLogs: number;
}> {
  const [pub, art, pubs, srcs, logs] = await Promise.all([
    db.prepare(`SELECT COUNT(*) AS cnt FROM news_published`).first<{ cnt: number }>(),
    db.prepare(`SELECT COUNT(*) AS cnt FROM news_articles`).first<{ cnt: number }>(),
    db.prepare(`SELECT COUNT(*) AS cnt FROM news_publishers`).first<{ cnt: number }>(),
    db.prepare(`SELECT COUNT(*) AS cnt FROM news_sources`).first<{ cnt: number }>(),
    db.prepare(`SELECT COUNT(*) AS cnt FROM news_fetch_logs`).first<{ cnt: number }>(),
  ]);
  return {
    published: Number(pub?.cnt ?? 0),
    articles: Number(art?.cnt ?? 0),
    publishers: Number(pubs?.cnt ?? 0),
    sources: Number(srcs?.cnt ?? 0),
    fetchLogs: Number(logs?.cnt ?? 0),
  };
}

export async function getNewsSourceByIdD1<T = Record<string, unknown>>(
  db: D1DatabaseBinding,
  id: string
): Promise<T | null> {
  const row = await db
    .prepare(`SELECT data_json FROM news_sources WHERE id = ? LIMIT 1`)
    .bind(id)
    .first<{ data_json: string }>();
  return row ? safeParseJson<T>(row.data_json) : null;
}

export async function listNewsSourcesD1<T = Record<string, unknown>>(
  db: D1DatabaseBinding,
  maxItems = 300
): Promise<T[]> {
  const limit = Math.min(Math.max(1, maxItems), 500);
  const res = await db
    .prepare(`SELECT data_json FROM news_sources ORDER BY updated_at DESC LIMIT ?`)
    .bind(limit)
    .all<{ data_json: string }>();
  const out: T[] = [];
  for (const row of res.results ?? []) {
    const parsed = safeParseJson<T>(row.data_json);
    if (parsed) out.push(parsed);
  }
  return out;
}

export async function getNewsPublisherByIdD1<T = Record<string, unknown>>(
  db: D1DatabaseBinding,
  id: string
): Promise<T | null> {
  const row = await db
    .prepare(`SELECT data_json FROM news_publishers WHERE id = ? LIMIT 1`)
    .bind(id)
    .first<{ data_json: string }>();
  return row ? safeParseJson<T>(row.data_json) : null;
}

export async function getNewsPublishersByIdsD1<T = Record<string, unknown>>(
  db: D1DatabaseBinding,
  ids: string[]
): Promise<Array<T | null>> {
  if (ids.length === 0) return [];
  const results = await Promise.all(ids.map((id) => getNewsPublisherByIdD1<T>(db, id)));
  return results;
}

export async function getNewsArticlesByIdsD1<T = Record<string, unknown>>(
  db: D1DatabaseBinding,
  ids: string[]
): Promise<Array<T | null>> {
  if (ids.length === 0) return [];
  const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
  const byId = new Map<string, T>();
  for (let i = 0; i < uniqueIds.length; i += 40) {
    const chunk = uniqueIds.slice(i, i + 40);
    const placeholders = chunk.map(() => '?').join(', ');
    const res = await db
      .prepare(`SELECT id, data_json FROM news_articles WHERE id IN (${placeholders})`)
      .bind(...chunk)
      .all<{ id: string; data_json: string }>();
    for (const row of res.results ?? []) {
      const parsed = safeParseJson<T>(row.data_json);
      if (parsed) byId.set(row.id, parsed);
    }
  }
  return ids.map((id) => byId.get(id) ?? null);
}

export async function getNewsArticleByFingerprintD1<T extends { contentFingerprint?: string } = Record<string, unknown> & { contentFingerprint?: string }>(
  db: D1DatabaseBinding,
  publisherId: string,
  fingerprint: string
): Promise<T | null> {
  const res = await db
    .prepare(
      `SELECT data_json FROM news_articles
       WHERE publisher_id = ?
       ORDER BY imported_at DESC
       LIMIT 200`
    )
    .bind(publisherId)
    .all<{ data_json: string }>();
  for (const row of res.results ?? []) {
    const parsed = safeParseJson<T>(row.data_json);
    if (parsed && parsed.contentFingerprint === fingerprint) {
      return parsed;
    }
  }
  return null;
}

export async function insertNewsFetchLogD1(
  db: D1DatabaseBinding,
  logDoc: Record<string, unknown>
): Promise<void> {
  const id = String(logDoc.id ?? '').trim();
  if (!id) throw new Error('news_fetch_logs.id is required');
  await db
    .prepare(
      `INSERT INTO news_fetch_logs (id, source_id, publisher_id, ok, started_at, data_json)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         source_id = excluded.source_id,
         publisher_id = excluded.publisher_id,
         ok = excluded.ok,
         started_at = excluded.started_at,
         data_json = excluded.data_json`
    )
    .bind(
      id,
      logDoc.sourceId ? String(logDoc.sourceId) : null,
      logDoc.publisherId ? String(logDoc.publisherId) : null,
      logDoc.executionStatus === 'success' || logDoc.ok === true ? 1 : 0,
      Number(logDoc.startedAt ?? Date.now()) || Date.now(),
      JSON.stringify(logDoc)
    )
    .run();
}
