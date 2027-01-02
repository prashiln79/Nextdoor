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
  options: { maxItems?: number; offset?: number; nowMs?: number } = {}
): Promise<Record<string, unknown>[]> {
  const maxItems = Math.min(Math.max(1, options.maxItems ?? 250), 500);
  const offset = Math.max(0, options.offset ?? 0);
  const nowMs = options.nowMs ?? Date.now();
  const res = await db
    .prepare(
      `SELECT data_json FROM news_published
       WHERE status IN ('published', 'corrected')
         AND is_withdrawn = 0
         AND (expires_at IS NULL OR expires_at > ?)
       ORDER BY source_published_at DESC, id ASC
       LIMIT ? OFFSET ?`
    )
    .bind(nowMs, maxItems, offset)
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
  options: { publishingStatus?: string | null; maxItems?: number; offset?: number } = {}
): Promise<Record<string, unknown>[]> {
  const maxItems = Math.min(Math.max(1, options.maxItems ?? 250), 500);
  const offset = Math.max(0, options.offset ?? 0);
  const res = options.publishingStatus
    ? await db
        .prepare(
          `SELECT data_json FROM news_articles
           WHERE publishing_status = ?
           ORDER BY imported_at DESC, id ASC
           LIMIT ? OFFSET ?`
        )
        .bind(options.publishingStatus, maxItems, offset)
        .all<{ data_json: string }>()
    : await db
        .prepare(
          `SELECT data_json FROM news_articles
           ORDER BY imported_at DESC, id ASC
           LIMIT ? OFFSET ?`
        )
        .bind(maxItems, offset)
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

export async function insertPublisherAuditLogD1(
  db: D1DatabaseBinding,
  payload: Record<string, unknown>
): Promise<void> {
  const id = String(payload.id ?? '').trim();
  if (!id) throw new Error('publisher_audit_logs.id is required');
  await db
    .prepare(
      `INSERT INTO publisher_audit_logs (
         id, action, actor_uid, publisher_id, source_id, created_at, data_json
       ) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET data_json = excluded.data_json`
    )
    .bind(
      id,
      String(payload.action ?? ''),
      payload.actorId ? String(payload.actorId) : null,
      payload.publisherId ? String(payload.publisherId) : null,
      payload.targetType === 'source' && payload.targetId ? String(payload.targetId) : null,
      Number(payload.createdAt ?? Date.now()),
      JSON.stringify(payload)
    )
    .run();
}

export async function insertPublisherNotificationD1(
  db: D1DatabaseBinding,
  payload: Record<string, unknown>
): Promise<void> {
  const id = String(payload.id ?? '').trim();
  if (!id) throw new Error('publisher_notifications.id is required');
  await db
    .prepare(
      `INSERT INTO publisher_notifications (
         id, type, severity, publisher_id, source_id, is_read, created_at, data_json
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         is_read = excluded.is_read,
         data_json = excluded.data_json`
    )
    .bind(
      id,
      String(payload.type ?? 'review_needed'),
      String(payload.severity ?? 'info'),
      payload.publisherId ? String(payload.publisherId) : null,
      payload.sourceId ? String(payload.sourceId) : null,
      payload.isRead === true ? 1 : 0,
      Number(payload.createdAt ?? Date.now()),
      JSON.stringify(payload)
    )
    .run();
}

export async function listLocationAliasesD1<T = Record<string, unknown>>(
  db: D1DatabaseBinding,
  maxItems = 200
): Promise<T[]> {
  const limitVal = Math.min(Math.max(1, maxItems), 500);
  const res = await db
    .prepare(`SELECT data_json FROM cms_location_aliases ORDER BY alias ASC LIMIT ?`)
    .bind(limitVal)
    .all<{ data_json: string }>();
  const out: T[] = [];
  for (const row of res.results ?? []) {
    const parsed = safeParseJson<T>(row.data_json);
    if (parsed) out.push(parsed);
  }
  return out;
}

export async function upsertLocationAliasD1(
  db: D1DatabaseBinding,
  doc: Record<string, unknown>
): Promise<void> {
  const id = String(doc.id ?? '').trim();
  if (!id) throw new Error('cms_location_aliases.id is required');
  await db
    .prepare(
      `INSERT INTO cms_location_aliases (id, alias, locality_id, updated_at, data_json)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         alias = excluded.alias,
         locality_id = excluded.locality_id,
         updated_at = excluded.updated_at,
         data_json = excluded.data_json`
    )
    .bind(
      id,
      String(doc.alias ?? doc.name ?? id).trim().toLowerCase(),
      String(doc.localityId ?? doc.canonicalLocalityId ?? 'loc_in_ga'),
      Number(doc.updatedAt ?? Date.now()),
      JSON.stringify(doc)
    )
    .run();
}

export async function getPublishingSettingsD1<T = Record<string, unknown>>(
  db: D1DatabaseBinding
): Promise<T | null> {
  const row = await db
    .prepare(`SELECT data_json FROM news_publishing_settings WHERE id = 'global' LIMIT 1`)
    .first<{ data_json: string }>();
  return row?.data_json ? safeParseJson<T>(row.data_json) : null;
}

export async function upsertPublishingSettingsD1(
  db: D1DatabaseBinding,
  doc: Record<string, unknown>
): Promise<void> {
  const now = Date.now();
  await db
    .prepare(
      `INSERT INTO news_publishing_settings (id, updated_at, data_json)
       VALUES ('global', ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         updated_at = excluded.updated_at,
         data_json = excluded.data_json`
    )
    .bind(Number(doc.updatedAt ?? now), JSON.stringify(doc))
    .run();
}

export async function listSourcesD1<T = Record<string, unknown>>(
  db: D1DatabaseBinding,
  maxItems = 300,
  offset = 0,
  publisherId?: string | null
): Promise<T[]> {
  const limitVal = Math.min(Math.max(1, maxItems), 500);
  const offsetVal = Math.max(0, offset);
  const res = publisherId
    ? await db
        .prepare(
          `SELECT data_json FROM news_sources WHERE publisher_id = ? ORDER BY updated_at DESC LIMIT ? OFFSET ?`
        )
        .bind(publisherId, limitVal, offsetVal)
        .all<{ data_json: string }>()
    : await db
        .prepare(`SELECT data_json FROM news_sources ORDER BY updated_at DESC LIMIT ? OFFSET ?`)
        .bind(limitVal, offsetVal)
        .all<{ data_json: string }>();
  const out: T[] = [];
  for (const row of res.results ?? []) {
    const parsed = safeParseJson<T>(row.data_json);
    if (parsed) out.push(parsed);
  }
  return out;
}

export async function listPublishersD1<T = Record<string, unknown>>(
  db: D1DatabaseBinding,
  maxItems = 300,
  offset = 0
): Promise<T[]> {
  const limitVal = Math.min(Math.max(1, maxItems), 500);
  const offsetVal = Math.max(0, offset);
  const res = await db
    .prepare(`SELECT data_json FROM news_publishers ORDER BY updated_at DESC LIMIT ? OFFSET ?`)
    .bind(limitVal, offsetVal)
    .all<{ data_json: string }>();
  const out: T[] = [];
  for (const row of res.results ?? []) {
    const parsed = safeParseJson<T>(row.data_json);
    if (parsed) out.push(parsed);
  }
  return out;
}

export async function listNewsFetchLogsD1<T = Record<string, unknown>>(
  db: D1DatabaseBinding,
  maxItems = 120,
  offset = 0
): Promise<T[]> {
  const limitVal = Math.min(Math.max(1, maxItems), 500);
  const offsetVal = Math.max(0, offset);
  const res = await db
    .prepare(`SELECT data_json FROM news_fetch_logs ORDER BY started_at DESC LIMIT ? OFFSET ?`)
    .bind(limitVal, offsetVal)
    .all<{ data_json: string }>();
  const out: T[] = [];
  for (const row of res.results ?? []) {
    const parsed = safeParseJson<T>(row.data_json);
    if (parsed) out.push(parsed);
  }
  return out;
}

export async function listPublisherAuditLogsD1<T = Record<string, unknown>>(
  db: D1DatabaseBinding,
  maxItems = 120,
  offset = 0
): Promise<T[]> {
  const limitVal = Math.min(Math.max(1, maxItems), 500);
  const offsetVal = Math.max(0, offset);
  const res = await db
    .prepare(`SELECT data_json FROM publisher_audit_logs ORDER BY created_at DESC LIMIT ? OFFSET ?`)
    .bind(limitVal, offsetVal)
    .all<{ data_json: string }>();
  const out: T[] = [];
  for (const row of res.results ?? []) {
    const parsed = safeParseJson<T>(row.data_json);
    if (parsed) out.push(parsed);
  }
  return out;
}

export async function listPublisherNotificationsD1<T = Record<string, unknown>>(
  db: D1DatabaseBinding,
  options: { maxItems?: number; offset?: number; unreadOnly?: boolean } = {}
): Promise<T[]> {
  const limitVal = Math.min(Math.max(1, options.maxItems ?? 80), 500);
  const offsetVal = Math.max(0, options.offset ?? 0);
  const res = options.unreadOnly
    ? await db
        .prepare(
          `SELECT data_json FROM publisher_notifications WHERE is_read = 0 ORDER BY created_at DESC LIMIT ? OFFSET ?`
        )
        .bind(limitVal, offsetVal)
        .all<{ data_json: string }>()
    : await db
        .prepare(
          `SELECT data_json FROM publisher_notifications ORDER BY created_at DESC LIMIT ? OFFSET ?`
        )
        .bind(limitVal, offsetVal)
        .all<{ data_json: string }>();
  const out: T[] = [];
  for (const row of res.results ?? []) {
    const parsed = safeParseJson<T>(row.data_json);
    if (parsed) out.push(parsed);
  }
  return out;
}

export async function batchGetPublishersD1<T = Record<string, unknown>>(
  db: D1DatabaseBinding,
  ids: readonly string[]
): Promise<Array<T | null>> {
  if (ids.length === 0) return [];
  const results = await Promise.all(
    ids.map(async (id) => {
      const row = await db
        .prepare(`SELECT data_json FROM news_publishers WHERE id = ? LIMIT 1`)
        .bind(id)
        .first<{ data_json: string }>();
      return row?.data_json ? safeParseJson<T>(row.data_json) : null;
    })
  );
  return results;
}

export async function insertNewsFetchLogD1(
  db: D1DatabaseBinding,
  log: Record<string, unknown>
): Promise<void> {
  const id = String(log.id ?? '').trim();
  if (!id) throw new Error('news_fetch_logs.id is required');
  await db
    .prepare(
      `INSERT INTO news_fetch_logs (
         id, source_id, publisher_id, ok, started_at, data_json
       ) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         ok = excluded.ok,
         data_json = excluded.data_json`
    )
    .bind(
      id,
      log.sourceId ? String(log.sourceId) : null,
      log.publisherId ? String(log.publisherId) : null,
      log.status === 'failed' ? 0 : 1,
      Number(log.startedAt ?? log.completedAt ?? Date.now()),
      JSON.stringify(log)
    )
    .run();
}

export async function deleteNewsArticleD1(
  db: D1DatabaseBinding,
  articleId: string
): Promise<void> {
  await db.prepare(`DELETE FROM news_articles WHERE id = ?`).bind(articleId).run();
}

export async function deletePublisherD1(
  db: D1DatabaseBinding,
  publisherId: string
): Promise<void> {
  await db.prepare(`DELETE FROM news_sources WHERE publisher_id = ?`).bind(publisherId).run();
  await db.prepare(`DELETE FROM news_publishers WHERE id = ?`).bind(publisherId).run();
}

export async function deleteSourceD1(
  db: D1DatabaseBinding,
  sourceId: string
): Promise<void> {
  await db.prepare(`DELETE FROM news_sources WHERE id = ?`).bind(sourceId).run();
}

export async function markPublisherNotificationReadD1(
  db: D1DatabaseBinding,
  notificationId: string,
  readAt = Date.now()
): Promise<void> {
  const existing = await db
    .prepare(`SELECT data_json FROM publisher_notifications WHERE id = ? LIMIT 1`)
    .bind(notificationId)
    .first<{ data_json: string }>();
  if (!existing) return;
  const parsed = safeParseJson<Record<string, unknown>>(existing.data_json) ?? { id: notificationId };
  const next = { ...parsed, isRead: true, readAt };
  await db
    .prepare(
      `UPDATE publisher_notifications SET is_read = 1, data_json = ? WHERE id = ?`
    )
    .bind(JSON.stringify(next), notificationId)
    .run();
}
