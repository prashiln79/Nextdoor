import type { D1DatabaseBinding, WorkerEnv } from '../types/env';

export const BUSINESSES_SNAPSHOT_R2_KEY = 'snapshots/businesses-active.json';

function safeParse<T>(raw: string): T | null {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function upsertBusinessD1(
  db: D1DatabaseBinding,
  business: Record<string, unknown>
): Promise<void> {
  const id = String(business['id'] ?? '').trim();
  if (!id) return;
  const name = String(business['name'] ?? id).trim();
  const category = String(business['category'] ?? 'shops').trim();
  const localityId = String(business['localityId'] ?? 'loc_in_ga').trim() || 'loc_in_ga';
  const status = String(business['status'] ?? 'active').trim();
  const isVerified = business['isVerified'] ? 1 : 0;
  const recommendationCount = Number(business['recommendationCount'] ?? 0) || 0;
  const ratingAverage =
    typeof business['ratingAverage'] === 'number' ? business['ratingAverage'] : null;
  const ratingCount = Number(business['ratingCount'] ?? 0) || 0;
  const updatedAt = Number(business['updatedAt'] ?? Date.now()) || Date.now();

  await db
    .prepare(
      `INSERT INTO businesses (
         id, name, category, locality_id, status, is_verified,
         recommendation_count, rating_average, rating_count, updated_at, data_json
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         category = excluded.category,
         locality_id = excluded.locality_id,
         status = excluded.status,
         is_verified = excluded.is_verified,
         recommendation_count = excluded.recommendation_count,
         rating_average = excluded.rating_average,
         rating_count = excluded.rating_count,
         updated_at = excluded.updated_at,
         data_json = excluded.data_json`
    )
    .bind(
      id,
      name,
      category,
      localityId,
      status,
      isVerified,
      recommendationCount,
      ratingAverage,
      ratingCount,
      updatedAt,
      JSON.stringify(business)
    )
    .run();
}

export async function upsertBusinessRecommendationD1(
  db: D1DatabaseBinding,
  businessId: string,
  recommendation: Record<string, unknown>
): Promise<void> {
  const userId = String(recommendation['userId'] ?? recommendation['id'] ?? '').trim();
  if (!businessId || !userId) return;
  const rating =
    typeof recommendation['rating'] === 'number' ? recommendation['rating'] : null;
  const status = String(recommendation['status'] ?? 'active').trim();
  const updatedAt = Number(recommendation['updatedAt'] ?? Date.now()) || Date.now();

  await db
    .prepare(
      `INSERT INTO business_recommendations (
         business_id, user_id, rating, status, updated_at, data_json
       ) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(business_id, user_id) DO UPDATE SET
         rating = excluded.rating,
         status = excluded.status,
         updated_at = excluded.updated_at,
         data_json = excluded.data_json`
    )
    .bind(businessId, userId, rating, status, updatedAt, JSON.stringify(recommendation))
    .run();
}

export async function deleteBusinessD1(
  db: D1DatabaseBinding,
  businessId: string
): Promise<{ deleted: boolean }> {
  const existing = await db
    .prepare(`SELECT id FROM businesses WHERE id = ?`)
    .bind(businessId)
    .first<{ id: string }>();
  if (!existing) {
    return { deleted: false };
  }
  await db
    .prepare(`DELETE FROM business_recommendations WHERE business_id = ?`)
    .bind(businessId)
    .run();
  await db.prepare(`DELETE FROM businesses WHERE id = ?`).bind(businessId).run();
  return { deleted: true };
}

export async function listAllBusinessesD1(
  db: D1DatabaseBinding,
  opts?: { maxItems?: number }
): Promise<Record<string, unknown>[]> {
  const limit = Math.min(1000, Math.max(1, opts?.maxItems ?? 500));
  const res = await db
    .prepare(`SELECT data_json FROM businesses ORDER BY updated_at DESC LIMIT ?`)
    .bind(limit)
    .all<{ data_json: string }>();
  const out: Record<string, unknown>[] = [];
  for (const row of res.results ?? []) {
    const parsed = safeParse<Record<string, unknown>>(row.data_json);
    if (parsed) out.push(parsed);
  }
  return out;
}

export async function listActiveBusinessesD1(
  db: D1DatabaseBinding,
  opts?: { localityId?: string; category?: string; maxItems?: number }
): Promise<Record<string, unknown>[]> {
  const limit = Math.min(1000, Math.max(1, opts?.maxItems ?? 1000));
  const where: string[] = [`status = 'active'`];
  const binds: unknown[] = [];
  if (opts?.localityId && opts.localityId !== 'loc_in_ga') {
    where.push(`locality_id = ?`);
    binds.push(opts.localityId);
  }
  if (opts?.category && opts.category !== 'all') {
    where.push(`category = ?`);
    binds.push(opts.category);
  }
  const sql = `SELECT data_json FROM businesses WHERE ${where.join(' AND ')} ORDER BY recommendation_count DESC, updated_at DESC LIMIT ?`;
  binds.push(limit);
  const res = await db
    .prepare(sql)
    .bind(...binds)
    .all<{ data_json: string }>();
  const out: Record<string, unknown>[] = [];
  for (const row of res.results ?? []) {
    const parsed = safeParse<Record<string, unknown>>(row.data_json);
    if (parsed) out.push(parsed);
  }
  return out;
}

export async function countBusinessesD1(
  db: D1DatabaseBinding
): Promise<{ total: number; active: number; recommendations: number }> {
  const [total, active, recs] = await Promise.all([
    db.prepare(`SELECT COUNT(*) AS cnt FROM businesses`).first<{ cnt: number }>(),
    db.prepare(`SELECT COUNT(*) AS cnt FROM businesses WHERE status = 'active'`).first<{ cnt: number }>(),
    db.prepare(`SELECT COUNT(*) AS cnt FROM business_recommendations`).first<{ cnt: number }>(),
  ]);
  return {
    total: Number(total?.cnt ?? 0),
    active: Number(active?.cnt ?? 0),
    recommendations: Number(recs?.cnt ?? 0),
  };
}

export function validateBusinessesSnapshotJson(
  raw: string
): { valid: boolean; etag?: string } {
  const parsed = safeParse<{
    version?: number;
    source?: string;
    updatedAt?: number;
    count?: number;
    items?: unknown;
  }>(raw);
  if (
    !parsed ||
    parsed.source !== 'd1' ||
    typeof parsed.updatedAt !== 'number' ||
    !Array.isArray(parsed.items)
  ) {
    return { valid: false };
  }
  const count = typeof parsed.count === 'number' ? parsed.count : parsed.items.length;
  return { valid: true, etag: `W/"biz-${parsed.updatedAt}-${count}"` };
}

export async function rebuildBusinessesSnapshotR2(
  env: WorkerEnv,
  db: D1DatabaseBinding
): Promise<{ key: string; count: number; updatedAt: number; payload: string; etag: string }> {
  const items = await listActiveBusinessesD1(db, { maxItems: 1000 });
  const updatedAt = Date.now();
  const payload = JSON.stringify({
    version: 1,
    source: 'd1',
    updatedAt,
    count: items.length,
    items,
  });
  const etag = `W/"biz-${updatedAt}-${items.length}"`;
  if (env.R2_PUBLIC?.put) {
    await env.R2_PUBLIC.put(BUSINESSES_SNAPSHOT_R2_KEY, payload, {
      httpMetadata: {
        contentType: 'application/json; charset=utf-8',
        cacheControl: 'public, max-age=120',
      },
    });
  }
  return { key: BUSINESSES_SNAPSHOT_R2_KEY, count: items.length, updatedAt, payload, etag };
}
