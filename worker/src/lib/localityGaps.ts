import type { D1DatabaseBinding, WorkerEnv } from '../types/env';
import { firestoreListCollection } from './firebaseRestAdmin';

export const LOCALITY_GAPS_CACHE_KEY = 'admin_locality_gaps_v1';
export const LOCALITY_GAPS_CACHE_TTL_SECONDS = 1800; // 30 minutes
export const SMALL_USER_GROUP_THRESHOLD = 5;

export interface LocalityGapItem {
  key: 'healthcare' | 'businesses' | 'events' | 'public_info' | 'heritage' | 'news' | 'marketplace';
  label: string;
  collector: 'local_faves' | 'events' | 'public_info' | 'news' | 'marketplace';
  current: number;
  target: number;
  needed: number;
}

export interface LocalityGapSummary {
  localityId: string;
  userCount: number;
  userCountBand: 'none' | 'low' | 'normal';
  counts: {
    businesses: number;
    healthcare: number;
    events: number;
    publicInfo: number;
    heritage: number;
    news: number;
    marketplace: number;
  };
  gaps: LocalityGapItem[];
  missingCount: number;
  priorityScore: number;
}

export interface LocalityGapsResponse {
  source: 'd1+firestore_agg';
  cache: 'KV-HIT' | 'FRESH';
  generatedAt: number;
  totalUsers: number;
  localities: LocalityGapSummary[];
}

export const SIMPLE_CATEGORY_TARGETS: ReadonlyArray<{
  key: LocalityGapItem['key'];
  label: string;
  collector: LocalityGapItem['collector'];
  target: number;
}> = [
  { key: 'healthcare', label: 'Healthcare', collector: 'local_faves', target: 2 },
  { key: 'businesses', label: 'Local Businesses', collector: 'local_faves', target: 5 },
  { key: 'events', label: 'Events', collector: 'events', target: 2 },
  { key: 'public_info', label: 'Public Info', collector: 'public_info', target: 2 },
  { key: 'heritage', label: 'Heritage & Culture', collector: 'local_faves', target: 1 },
  { key: 'news', label: 'News', collector: 'news', target: 2 },
  { key: 'marketplace', label: 'Marketplace', collector: 'marketplace', target: 2 },
];

export function computeLocalityGapSummary(params: {
  localityId: string;
  userCount: number;
  counts: LocalityGapSummary['counts'];
}): LocalityGapSummary {
  const userCount = Math.max(0, Math.floor(params.userCount));
  const userCountBand: LocalityGapSummary['userCountBand'] =
    userCount === 0 ? 'none' : userCount < SMALL_USER_GROUP_THRESHOLD ? 'low' : 'normal';

  const countMap: Record<LocalityGapItem['key'], number> = {
    healthcare: params.counts.healthcare,
    businesses: params.counts.businesses,
    events: params.counts.events,
    public_info: params.counts.publicInfo,
    heritage: params.counts.heritage,
    news: params.counts.news,
    marketplace: params.counts.marketplace,
  };

  const gaps: LocalityGapItem[] = [];
  for (const spec of SIMPLE_CATEGORY_TARGETS) {
    const current = Math.max(0, countMap[spec.key] ?? 0);
    if (current < spec.target) {
      gaps.push({
        key: spec.key,
        label: spec.label,
        collector: spec.collector,
        current,
        target: spec.target,
        needed: spec.target - current,
      });
    }
  }

  // Simple, transparent priority: registered users first, weighted with missing categories.
  const priorityScore = userCount * 10 + gaps.length * 3;

  return {
    localityId: params.localityId,
    userCount,
    userCountBand,
    counts: params.counts,
    gaps,
    missingCount: gaps.length,
    priorityScore,
  };
}

export function sortLocalityGaps(items: LocalityGapSummary[]): LocalityGapSummary[] {
  return [...items].sort((a, b) => {
    if (b.priorityScore !== a.priorityScore) return b.priorityScore - a.priorityScore;
    if (b.userCount !== a.userCount) return b.userCount - a.userCount;
    if (b.missingCount !== a.missingCount) return b.missingCount - a.missingCount;
    return a.localityId.localeCompare(b.localityId);
  });
}

async function safeAll<T>(
  db: D1DatabaseBinding,
  sql: string,
  bindings: unknown[] = []
): Promise<T[]> {
  try {
    const stmt = db.prepare(sql);
    const res = bindings.length > 0 ? await stmt.bind(...bindings).all<T>() : await stmt.all<T>();
    return res.results ?? [];
  } catch {
    return [];
  }
}

export function formatUserDemandBandForAi(
  userCount: number | undefined,
  explicitBand?: string
): string | undefined {
  if (explicitBand === 'low' || explicitBand === 'none' || explicitBand === 'normal') {
    if (explicitBand === 'none') return 'New locality with no registered app users yet (baseline directory coverage).';
    if (explicitBand === 'low') return 'Emerging locality with a small group of registered app users.';
    return 'Active locality with multiple registered app users requesting local coverage.';
  }
  if (typeof userCount !== 'number' || !Number.isFinite(userCount) || userCount <= 0) {
    return undefined;
  }
  if (userCount < SMALL_USER_GROUP_THRESHOLD) {
    return 'Emerging locality with a small group of registered app users.';
  }
  return `Active locality with roughly ${userCount} registered app users.`;
}

function emptyCounts(): LocalityGapSummary['counts'] {
  return {
    businesses: 0,
    healthcare: 0,
    events: 0,
    publicInfo: 0,
    heritage: 0,
    news: 0,
    marketplace: 0,
  };
}

export async function getLocalityGaps(params: {
  env: WorkerEnv;
  db: D1DatabaseBinding;
  saJson: string;
  forceRefresh?: boolean;
}): Promise<LocalityGapsResponse> {
  const { env, db, saJson, forceRefresh = false } = params;

  if (!forceRefresh && env.RATE_LIMIT_KV) {
    try {
      const cached = await env.RATE_LIMIT_KV.get(LOCALITY_GAPS_CACHE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached) as LocalityGapsResponse;
        if (parsed && Array.isArray(parsed.localities)) {
          return { ...parsed, cache: 'KV-HIT' };
        }
      }
    } catch {
      // Ignore corrupt KV cache entry
    }
  }

  const byLocality = new Map<string, { userCount: number; counts: LocalityGapSummary['counts'] }>();
  const ensure = (localityId: string) => {
    const clean = localityId.trim();
    if (!clean || !clean.startsWith('loc_in_ga')) return null;
    let entry = byLocality.get(clean);
    if (!entry) {
      entry = { userCount: 0, counts: emptyCounts() };
      byLocality.set(clean, entry);
    }
    return entry;
  };

  // Run bounded, indexed GROUP BY D1 queries in parallel
  const [bizRows, eventRows, contentRows, mktRows, newsRows, userDocs] = await Promise.all([
    safeAll<{ locality_id: string; category: string; cnt: number }>(
      db,
      `SELECT locality_id, category, COUNT(*) AS cnt
       FROM businesses
       WHERE status = 'active'
       GROUP BY locality_id, category
       LIMIT 1000`
    ),
    safeAll<{ locality_id: string; cnt: number }>(
      db,
      `SELECT locality_id, COUNT(*) AS cnt
       FROM cms_events
       WHERE status = 'active'
       GROUP BY locality_id
       LIMIT 500`
    ),
    safeAll<{ locality_id: string; cnt: number }>(
      db,
      `SELECT locality_id, COUNT(*) AS cnt
       FROM cms_content
       WHERE workflow_state IN ('published', 'active')
       GROUP BY locality_id
       LIMIT 500`
    ),
    safeAll<{ locality_id: string; cnt: number }>(
      db,
      `SELECT locality_id, COUNT(*) AS cnt
       FROM marketplace_listings
       WHERE status = 'active'
       GROUP BY locality_id
       LIMIT 500`
    ),
    safeAll<{ locality_id: string; cnt: number }>(
      db,
      `SELECT locality_id, COUNT(*) AS cnt
       FROM news_published
       WHERE status = 'published' AND is_withdrawn = 0
       GROUP BY locality_id
       LIMIT 500`
    ),
    firestoreListCollection<{
      localityId?: string;
      primaryLocalityId?: string;
      locationId?: string;
    }>(saJson, 'users', 2000).catch(() => []),
  ]);

  for (const row of bizRows) {
    const entry = ensure(row.locality_id);
    if (!entry) continue;
    const cnt = Number(row.cnt ?? 0);
    entry.counts.businesses += cnt;
    const cat = String(row.category ?? '').toLowerCase();
    if (cat === 'healthcare') entry.counts.healthcare += cnt;
    if (cat === 'heritage_landmarks' || cat === 'museums_culture') entry.counts.heritage += cnt;
  }
  for (const row of eventRows) {
    const entry = ensure(row.locality_id);
    if (entry) entry.counts.events += Number(row.cnt ?? 0);
  }
  for (const row of contentRows) {
    const entry = ensure(row.locality_id);
    if (entry) entry.counts.publicInfo += Number(row.cnt ?? 0);
  }
  for (const row of mktRows) {
    const entry = ensure(row.locality_id);
    if (entry) entry.counts.marketplace += Number(row.cnt ?? 0);
  }
  for (const row of newsRows) {
    const entry = ensure(row.locality_id);
    if (entry) entry.counts.news += Number(row.cnt ?? 0);
  }

  let totalUsers = 0;
  for (const user of userDocs) {
    const locId = String(
      user.localityId || user.primaryLocalityId || user.locationId || ''
    ).trim();
    if (!locId || !locId.startsWith('loc_in_ga')) continue;
    const entry = ensure(locId);
    if (entry) {
      entry.userCount += 1;
      totalUsers += 1;
    }
  }

  const localities = sortLocalityGaps(
    Array.from(byLocality.entries()).map(([localityId, data]) =>
      computeLocalityGapSummary({
        localityId,
        userCount: data.userCount,
        counts: data.counts,
      })
    )
  );

  const response: LocalityGapsResponse = {
    source: 'd1+firestore_agg',
    cache: 'FRESH',
    generatedAt: Date.now(),
    totalUsers,
    localities,
  };

  if (env.RATE_LIMIT_KV) {
    await env.RATE_LIMIT_KV.put(LOCALITY_GAPS_CACHE_KEY, JSON.stringify(response), {
      expirationTtl: LOCALITY_GAPS_CACHE_TTL_SECONDS,
    }).catch(() => undefined);
  }

  return response;
}

/**
 * Fetches normalized existing titles & URLs for a locality from D1
 * so AI discovery can skip duplicates BEFORE running external HTTP checks.
 */
export async function fetchExistingKeysForDedupe(
  db: D1DatabaseBinding | undefined,
  localityId: string
): Promise<{ existingUrls: Set<string>; existingTitles: Set<string> }> {
  const existingUrls = new Set<string>();
  const existingTitles = new Set<string>();
  if (!db) return { existingUrls, existingTitles };

  const cleanLoc = localityId.trim() || 'loc_in_ga';
  const norm = (v: unknown) =>
    String(v ?? '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();

  const [bizRows, eventRows, contentRows, mktRows, newsRows] = await Promise.all([
    safeAll<{ name: string; data_json: string }>(
      db,
      `SELECT name, data_json FROM businesses WHERE locality_id = ? LIMIT 250`,
      [cleanLoc]
    ),
    safeAll<{ data_json: string }>(
      db,
      `SELECT data_json FROM cms_events WHERE locality_id = ? LIMIT 100`,
      [cleanLoc]
    ),
    safeAll<{ data_json: string }>(
      db,
      `SELECT data_json FROM cms_content WHERE locality_id = ? LIMIT 100`,
      [cleanLoc]
    ),
    safeAll<{ data_json: string }>(
      db,
      `SELECT data_json FROM marketplace_listings WHERE locality_id = ? LIMIT 100`,
      [cleanLoc]
    ),
    safeAll<{ canonical_url: string | null; data_json: string }>(
      db,
      `SELECT canonical_url, data_json FROM news_published WHERE locality_id = ? OR locality_id = 'loc_in_ga' ORDER BY source_published_at DESC LIMIT 150`,
      [cleanLoc]
    ),
  ]);

  const addRecord = (rawJson: string, fallbackTitle?: string) => {
    if (fallbackTitle) {
      const t = norm(fallbackTitle);
      if (t.length >= 4) existingTitles.add(t);
    }
    try {
      const obj = JSON.parse(rawJson) as Record<string, unknown>;
      const t = norm(obj.title ?? obj.name ?? obj.headline ?? '');
      if (t.length >= 4) existingTitles.add(t);
      const u = String(obj.websiteUrl ?? obj.sourceUrl ?? obj.canonicalUrl ?? '').trim().toLowerCase();
      if (u.startsWith('http')) existingUrls.add(u.replace(/\/+$/, ''));
    } catch {
      // ignore invalid JSON row
    }
  };

  for (const r of bizRows) addRecord(r.data_json, r.name);
  for (const r of eventRows) addRecord(r.data_json);
  for (const r of contentRows) addRecord(r.data_json);
  for (const r of mktRows) addRecord(r.data_json);
  for (const r of newsRows) {
    if (r.canonical_url) existingUrls.add(r.canonical_url.trim().toLowerCase().replace(/\/+$/, ''));
    addRecord(r.data_json);
  }

  return { existingUrls, existingTitles };
}
