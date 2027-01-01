import type { D1DatabaseBinding, WorkerEnv } from '../types/env';

export const OVERVIEW_CACHE_KV_KEY = 'admin_overview_stats_v1';
export const OVERVIEW_CACHE_TTL_SECONDS = 300; // 5 minutes

export interface AdminOverviewD1Counts {
  businessesTotal: number;
  businessesActive: number;
  businessRecommendations: number;
  newsArticlesTotal: number;
  newsPublished: number;
  newsQueued: number;
  newsDraft: number;
  newsRejected: number;
}

export interface AdminOverviewStatsResponse {
  source: 'd1';
  cache: 'KV-HIT' | 'D1-FRESH';
  generatedAt: number;
  dateKey: string;
  d1Counts: AdminOverviewD1Counts;
  yesterday: AdminOverviewD1Counts | null;
}

function safeDateKey(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

async function safeCount(
  db: D1DatabaseBinding,
  sql: string
): Promise<number> {
  try {
    const row = await db.prepare(sql).first<{ cnt: number }>();
    return Number(row?.cnt ?? 0);
  } catch {
    return 0;
  }
}

export async function computeAdminOverviewD1Counts(
  db: D1DatabaseBinding
): Promise<AdminOverviewD1Counts> {
  const [
    businessesTotal,
    businessesActive,
    businessRecommendations,
    newsArticlesTotal,
    newsPublished,
    newsQueued,
    newsDraft,
    newsRejected,
  ] = await Promise.all([
    safeCount(db, `SELECT COUNT(*) AS cnt FROM businesses`),
    safeCount(db, `SELECT COUNT(*) AS cnt FROM businesses WHERE status = 'active'`),
    safeCount(db, `SELECT COUNT(*) AS cnt FROM business_recommendations`),
    safeCount(db, `SELECT COUNT(*) AS cnt FROM news_articles`),
    safeCount(db, `SELECT COUNT(*) AS cnt FROM news_articles WHERE publishing_status = 'published'`),
    safeCount(db, `SELECT COUNT(*) AS cnt FROM news_articles WHERE publishing_status = 'queued'`),
    safeCount(db, `SELECT COUNT(*) AS cnt FROM news_articles WHERE publishing_status = 'imported_draft'`),
    safeCount(db, `SELECT COUNT(*) AS cnt FROM news_articles WHERE publishing_status = 'rejected'`),
  ]);

  return {
    businessesTotal,
    businessesActive,
    businessRecommendations,
    newsArticlesTotal,
    newsPublished,
    newsQueued,
    newsDraft,
    newsRejected,
  };
}

export async function getAdminOverviewStats(
  env: WorkerEnv,
  db: D1DatabaseBinding,
  forceRefresh = false
): Promise<AdminOverviewStatsResponse> {
  if (!forceRefresh && env.RATE_LIMIT_KV) {
    try {
      const cached = await env.RATE_LIMIT_KV.get(OVERVIEW_CACHE_KV_KEY);
      if (cached) {
        const parsed = JSON.parse(cached) as AdminOverviewStatsResponse;
        if (parsed && parsed.d1Counts && typeof parsed.generatedAt === 'number') {
          return { ...parsed, cache: 'KV-HIT' };
        }
      }
    } catch {
      // Ignore corrupt KV cache entry
    }
  }

  const now = Date.now();
  const dateKey = safeDateKey(now);
  const d1Counts = await computeAdminOverviewD1Counts(db);

  // Best-effort snapshot save + yesterday lookup (safe if migration 0003 hasn't run yet)
  let yesterday: AdminOverviewD1Counts | null = null;
  try {
    await db
      .prepare(
        `INSERT INTO admin_overview_snapshots (date_key, captured_at, data_json)
         VALUES (?, ?, ?)
         ON CONFLICT(date_key) DO UPDATE SET
           captured_at = excluded.captured_at,
           data_json = excluded.data_json`
      )
      .bind(dateKey, now, JSON.stringify(d1Counts))
      .run();
    const prev = await db
      .prepare(
        `SELECT data_json FROM admin_overview_snapshots
         WHERE date_key < ?
         ORDER BY date_key DESC
         LIMIT 1`
      )
      .bind(dateKey)
      .first<{ data_json: string }>();
    if (prev?.data_json) {
      yesterday = JSON.parse(prev.data_json) as AdminOverviewD1Counts;
    }
  } catch {
    // Non-fatal before 0003_admin_overview_d1.sql is applied
  }

  const response: AdminOverviewStatsResponse = {
    source: 'd1',
    cache: 'D1-FRESH',
    generatedAt: now,
    dateKey,
    d1Counts,
    yesterday,
  };

  if (env.RATE_LIMIT_KV) {
    await env.RATE_LIMIT_KV.put(OVERVIEW_CACHE_KV_KEY, JSON.stringify(response), {
      expirationTtl: OVERVIEW_CACHE_TTL_SECONDS,
    }).catch(() => undefined);
  }

  return response;
}
