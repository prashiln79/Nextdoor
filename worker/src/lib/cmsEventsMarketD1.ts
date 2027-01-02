import type { D1DatabaseBinding, WorkerEnv } from '../types/env';

export const EVENTS_SNAPSHOT_R2_KEY = 'snapshots/events-active.json';
export const MARKETPLACE_SNAPSHOT_R2_KEY = 'snapshots/marketplace-active.json';

function safeParse<T>(raw: string): T | null {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function upsertCmsContentD1(
  db: D1DatabaseBinding,
  doc: Record<string, unknown>
): Promise<void> {
  const id = String(doc['id'] ?? '').trim();
  if (!id) return;
  await db
    .prepare(
      `INSERT INTO cms_content (id, content_type, workflow_state, locality_id, updated_at, data_json)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         content_type = excluded.content_type,
         workflow_state = excluded.workflow_state,
         locality_id = excluded.locality_id,
         updated_at = excluded.updated_at,
         data_json = excluded.data_json`
    )
    .bind(
      id,
      String(doc['contentType'] ?? doc['type'] ?? 'article').trim(),
      String(doc['workflowState'] ?? doc['status'] ?? 'draft').trim(),
      String(doc['localityId'] ?? 'loc_in_ga').trim() || 'loc_in_ga',
      Number(doc['updatedAt'] ?? Date.now()) || Date.now(),
      JSON.stringify(doc)
    )
    .run();
}

export async function upsertCmsEventD1(
  db: D1DatabaseBinding,
  doc: Record<string, unknown>
): Promise<void> {
  const id = String(doc['id'] ?? '').trim();
  if (!id) return;
  await db
    .prepare(
      `INSERT INTO cms_events (id, category, status, locality_id, updated_at, data_json)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         category = excluded.category,
         status = excluded.status,
         locality_id = excluded.locality_id,
         updated_at = excluded.updated_at,
         data_json = excluded.data_json`
    )
    .bind(
      id,
      String(doc['category'] ?? 'festival').trim(),
      String(doc['status'] ?? 'active').trim(),
      String(doc['localityId'] ?? 'loc_in_ga').trim() || 'loc_in_ga',
      Number(doc['updatedAt'] ?? Date.now()) || Date.now(),
      JSON.stringify(doc)
    )
    .run();
}

export async function upsertCmsOccurrenceD1(
  db: D1DatabaseBinding,
  doc: Record<string, unknown>
): Promise<void> {
  const id = String(doc['id'] ?? '').trim();
  if (!id) return;
  await db
    .prepare(
      `INSERT INTO cms_event_occurrences (id, event_id, start_at, status, locality_id, updated_at, data_json)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         event_id = excluded.event_id,
         start_at = excluded.start_at,
         status = excluded.status,
         locality_id = excluded.locality_id,
         updated_at = excluded.updated_at,
         data_json = excluded.data_json`
    )
    .bind(
      id,
      String(doc['eventId'] ?? doc['seriesId'] ?? '').trim(),
      Number(doc['startAt'] ?? 0) || 0,
      String(doc['status'] ?? 'scheduled').trim(),
      String(doc['localityId'] ?? 'loc_in_ga').trim() || 'loc_in_ga',
      Number(doc['updatedAt'] ?? Date.now()) || Date.now(),
      JSON.stringify(doc)
    )
    .run();
}

export async function upsertMarketplaceListingD1(
  db: D1DatabaseBinding,
  doc: Record<string, unknown>
): Promise<void> {
  const id = String(doc['id'] ?? '').trim();
  if (!id) return;
  await db
    .prepare(
      `INSERT INTO marketplace_listings (id, seller_id, category, status, locality_id, price_inr, updated_at, data_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         seller_id = excluded.seller_id,
         category = excluded.category,
         status = excluded.status,
         locality_id = excluded.locality_id,
         price_inr = excluded.price_inr,
         updated_at = excluded.updated_at,
         data_json = excluded.data_json`
    )
    .bind(
      id,
      String(doc['sellerId'] ?? '').trim(),
      String(doc['category'] ?? 'other').trim(),
      String(doc['status'] ?? 'active').trim(),
      String(doc['localityId'] ?? 'loc_in_ga').trim() || 'loc_in_ga',
      Number(doc['priceInr'] ?? doc['price'] ?? 0) || 0,
      Number(doc['updatedAt'] ?? Date.now()) || Date.now(),
      JSON.stringify(doc)
    )
    .run();
}

export async function getMarketplaceListingD1(
  db: D1DatabaseBinding,
  listingId: string
): Promise<Record<string, unknown> | null> {
  const row = await db
    .prepare(`SELECT data_json FROM marketplace_listings WHERE id = ?`)
    .bind(listingId)
    .first<{ data_json: string }>();
  return row?.data_json ? safeParse<Record<string, unknown>>(row.data_json) : null;
}

export async function deleteMarketplaceListingD1(
  db: D1DatabaseBinding,
  listingId: string
): Promise<boolean> {
  const existing = await db
    .prepare(`SELECT id FROM marketplace_listings WHERE id = ?`)
    .bind(listingId)
    .first<{ id: string }>();
  if (!existing) return false;
  await db.prepare(`DELETE FROM marketplace_listings WHERE id = ?`).bind(listingId).run();
  return true;
}

async function safeCount(db: D1DatabaseBinding, sql: string): Promise<number> {
  try {
    const row = await db.prepare(sql).first<{ cnt: number }>();
    return Number(row?.cnt ?? 0);
  } catch {
    return 0;
  }
}

export async function countPhase5D1(db: D1DatabaseBinding) {
  const [cmsContent, cmsEvents, cmsOccurrences, marketplaceListings, marketplaceActive] =
    await Promise.all([
      safeCount(db, `SELECT COUNT(*) AS cnt FROM cms_content`),
      safeCount(db, `SELECT COUNT(*) AS cnt FROM cms_events`),
      safeCount(db, `SELECT COUNT(*) AS cnt FROM cms_event_occurrences`),
      safeCount(db, `SELECT COUNT(*) AS cnt FROM marketplace_listings`),
      safeCount(db, `SELECT COUNT(*) AS cnt FROM marketplace_listings WHERE status = 'active'`),
    ]);
  return {
    cmsContent,
    cmsEvents,
    cmsOccurrences,
    marketplaceListings,
    marketplaceActive,
  };
}

export async function rebuildEventsSnapshotR2(
  env: WorkerEnv,
  db: D1DatabaseBinding
): Promise<{ key: string; count: number; updatedAt: number; payload: string; etag: string }> {
  const res = await db
    .prepare(
      `SELECT data_json FROM cms_event_occurrences
       WHERE status IN ('scheduled', 'active', 'upcoming', 'published')
       ORDER BY start_at ASC LIMIT 500`
    )
    .all<{ data_json: string }>();
  const items = (res.results ?? [])
    .map((r) => safeParse<Record<string, unknown>>(r.data_json))
    .filter((v): v is Record<string, unknown> => Boolean(v));
  const updatedAt = Date.now();
  const payload = JSON.stringify({
    version: 1,
    source: 'd1',
    updatedAt,
    count: items.length,
    items,
  });
  const etag = `W/"evt-${updatedAt}-${items.length}"`;
  if (env.R2_PUBLIC?.put) {
    await env.R2_PUBLIC.put(EVENTS_SNAPSHOT_R2_KEY, payload, {
      httpMetadata: { contentType: 'application/json; charset=utf-8', cacheControl: 'public, max-age=120' },
    });
  }
  return { key: EVENTS_SNAPSHOT_R2_KEY, count: items.length, updatedAt, payload, etag };
}

export async function rebuildMarketplaceSnapshotR2(
  env: WorkerEnv,
  db: D1DatabaseBinding
): Promise<{ key: string; count: number; updatedAt: number; payload: string; etag: string }> {
  const res = await db
    .prepare(
      `SELECT data_json FROM marketplace_listings
       WHERE status = 'active'
       ORDER BY updated_at DESC LIMIT 500`
    )
    .all<{ data_json: string }>();
  const items = (res.results ?? [])
    .map((r) => safeParse<Record<string, unknown>>(r.data_json))
    .filter((v): v is Record<string, unknown> => Boolean(v));
  const updatedAt = Date.now();
  const payload = JSON.stringify({
    version: 1,
    source: 'd1',
    updatedAt,
    count: items.length,
    items,
  });
  const etag = `W/"mkt-${updatedAt}-${items.length}"`;
  if (env.R2_PUBLIC?.put) {
    await env.R2_PUBLIC.put(MARKETPLACE_SNAPSHOT_R2_KEY, payload, {
      httpMetadata: { contentType: 'application/json; charset=utf-8', cacheControl: 'public, max-age=120' },
    });
  }
  return { key: MARKETPLACE_SNAPSHOT_R2_KEY, count: items.length, updatedAt, payload, etag };
}

export async function rebuildPhase5SnapshotsR2(env: WorkerEnv, db: D1DatabaseBinding) {
  const [events, marketplace] = await Promise.all([
    rebuildEventsSnapshotR2(env, db),
    rebuildMarketplaceSnapshotR2(env, db),
  ]);
  return {
    events: { key: events.key, count: events.count, updatedAt: events.updatedAt },
    marketplace: { key: marketplace.key, count: marketplace.count, updatedAt: marketplace.updatedAt },
  };
}

export async function listCmsContentAdminD1(
  db: D1DatabaseBinding,
  options: { maxItems?: number; offset?: number; workflowState?: string | null; contentType?: string | null } = {}
): Promise<Record<string, unknown>[]> {
  const limitVal = Math.min(Math.max(1, options.maxItems ?? 500), 500);
  const offsetVal = Math.max(0, options.offset ?? 0);
  const clauses: string[] = [];
  const binds: unknown[] = [];
  if (options.workflowState) {
    clauses.push('workflow_state = ?');
    binds.push(options.workflowState);
  }
  if (options.contentType) {
    clauses.push('content_type = ?');
    binds.push(options.contentType);
  }
  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const stmt = db.prepare(
    `SELECT data_json FROM cms_content ${whereSql} ORDER BY updated_at DESC LIMIT ? OFFSET ?`
  );
  const res = await stmt.bind(...binds, limitVal, offsetVal).all<{ data_json: string }>();
  const out: Record<string, unknown>[] = [];
  for (const row of res.results ?? []) {
    try {
      out.push(JSON.parse(row.data_json) as Record<string, unknown>);
    } catch {
      // skip corrupt row
    }
  }
  return out;
}

export async function listCmsEventsAdminD1(
  db: D1DatabaseBinding,
  options: { maxItems?: number; offset?: number; status?: string | null } = {}
): Promise<Record<string, unknown>[]> {
  const limitVal = Math.min(Math.max(1, options.maxItems ?? 500), 500);
  const offsetVal = Math.max(0, options.offset ?? 0);
  const res = options.status
    ? await db
        .prepare(`SELECT data_json FROM cms_events WHERE status = ? ORDER BY updated_at DESC LIMIT ? OFFSET ?`)
        .bind(options.status, limitVal, offsetVal)
        .all<{ data_json: string }>()
    : await db
        .prepare(`SELECT data_json FROM cms_events ORDER BY updated_at DESC LIMIT ? OFFSET ?`)
        .bind(limitVal, offsetVal)
        .all<{ data_json: string }>();
  const out: Record<string, unknown>[] = [];
  for (const row of res.results ?? []) {
    try {
      out.push(JSON.parse(row.data_json) as Record<string, unknown>);
    } catch {
      // skip corrupt row
    }
  }
  return out;
}

export async function listCmsOccurrencesAdminD1(
  db: D1DatabaseBinding,
  options: { maxItems?: number; offset?: number } = {}
): Promise<Record<string, unknown>[]> {
  const limitVal = Math.min(Math.max(1, options.maxItems ?? 500), 500);
  const offsetVal = Math.max(0, options.offset ?? 0);
  const res = await db
    .prepare(`SELECT data_json FROM cms_event_occurrences ORDER BY start_at DESC LIMIT ? OFFSET ?`)
    .bind(limitVal, offsetVal)
    .all<{ data_json: string }>();
  const out: Record<string, unknown>[] = [];
  for (const row of res.results ?? []) {
    try {
      out.push(JSON.parse(row.data_json) as Record<string, unknown>);
    } catch {
      // skip corrupt row
    }
  }
  return out;
}

export async function listMarketplaceListingsAdminD1(
  db: D1DatabaseBinding,
  options: { maxItems?: number; offset?: number; status?: string | null; category?: string | null } = {}
): Promise<Record<string, unknown>[]> {
  const limitVal = Math.min(Math.max(1, options.maxItems ?? 500), 500);
  const offsetVal = Math.max(0, options.offset ?? 0);
  const clauses: string[] = [];
  const binds: unknown[] = [];
  if (options.status) {
    clauses.push('status = ?');
    binds.push(options.status);
  }
  if (options.category) {
    clauses.push('category = ?');
    binds.push(options.category);
  }
  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const stmt = db.prepare(
    `SELECT data_json FROM marketplace_listings ${whereSql} ORDER BY updated_at DESC LIMIT ? OFFSET ?`
  );
  const res = await stmt.bind(...binds, limitVal, offsetVal).all<{ data_json: string }>();
  const out: Record<string, unknown>[] = [];
  for (const row of res.results ?? []) {
    try {
      out.push(JSON.parse(row.data_json) as Record<string, unknown>);
    } catch {
      // skip corrupt row
    }
  }
  return out;
}

export async function deleteCmsContentD1(
  db: D1DatabaseBinding,
  id: string
): Promise<void> {
  await db.prepare(`DELETE FROM cms_content WHERE id = ?`).bind(id).run();
}

export async function deleteCmsEventD1(
  db: D1DatabaseBinding,
  eventId: string
): Promise<void> {
  await db.prepare(`DELETE FROM cms_event_occurrences WHERE event_id = ?`).bind(eventId).run();
  await db.prepare(`DELETE FROM cms_events WHERE id = ?`).bind(eventId).run();
}
