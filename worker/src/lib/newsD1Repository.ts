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
