import {
  isExpiredTimestamp,
  resolveCanonicalLocalityId,
  type NewsCategory,
  type NewsItem,
  type NewsLabel,
  type NewsSourceType,
} from '../../../shared';

export const NEWS_CATEGORY_LABELS: Record<NewsCategory, string> = {
  goa_news: 'Goa News',
  local_news: 'Local News',
  government: 'Politics & Govt',
  infrastructure: 'Infrastructure',
  roads: 'Roads & Transport',
  education: 'Education',
  health: 'Health',
  tourism: 'Tourism',
  food: 'Food & Dining',
  environment: 'Environment',
  business: 'Business',
  agriculture: 'Agriculture',
  sports: 'Sports',
  events: 'Events',
  global_emergency: 'Global & Health Emergency',
};

export function formatNewsCategoryLabel(
  category: string | null | undefined,
  rawLabel?: string | null
): string {
  const key = (category ?? '').trim() as NewsCategory;
  if (key && Object.prototype.hasOwnProperty.call(NEWS_CATEGORY_LABELS, key)) {
    return NEWS_CATEGORY_LABELS[key];
  }
  const fallback = (rawLabel ?? key).trim();
  if (!fallback) return NEWS_CATEGORY_LABELS.goa_news;
  return fallback.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export interface NewsLabelMeta {
  title: string;
  tone: 'success' | 'brand' | 'warning' | 'error' | 'neutral';
  explanation: string;
  requiresEditorialDisclaimer: boolean;
}

export const NEWS_LABEL_META: Record<NewsLabel, NewsLabelMeta> = {
  verified_news: {
    title: 'Verified News',
    tone: 'success',
    explanation: 'Reported by an approved Goa Connect publisher or journalist with source attribution.',
    requiresEditorialDisclaimer: false,
  },
  official_update: {
    title: 'Official Update',
    tone: 'brand',
    explanation: 'Official civic or administrative announcement published with verified attribution.',
    requiresEditorialDisclaimer: false,
  },
  global_advisory: {
    title: 'Global Advisory',
    tone: 'error',
    explanation:
      'Important national or global health, disaster, or travel emergency advisory relevant to Goa residents.',
    requiresEditorialDisclaimer: false,
  },
  citizen_report: {
    title: 'Citizen Report',
    tone: 'warning',
    explanation:
      'Submitted by a community member and not yet verified as confirmed journalism.',
    requiresEditorialDisclaimer: true,
  },
  under_review: {
    title: 'Under Review',
    tone: 'warning',
    explanation: 'Currently under editorial verification by Goa Connect moderators.',
    requiresEditorialDisclaimer: true,
  },
  sponsored: {
    title: 'Sponsored Content',
    tone: 'neutral',
    explanation: 'Paid or promotional partner story clearly separated from independent news.',
    requiresEditorialDisclaimer: false,
  },
};

export const NEWS_SOURCE_TYPE_LABELS: Record<NewsSourceType, string> = {
  publisher: 'Approved Publisher',
  journalist: 'Local Journalist',
  official: 'Official Government Source',
  admin: 'Goa Connect Editorial',
  citizen: 'Citizen Submission',
};

export function shouldShowNewsInPublicFeed(
  article: Pick<NewsItem, 'status' | 'isWithdrawn' | 'expiresAt'>,
  nowMs = Date.now()
): boolean {
  return (
    !article.isWithdrawn &&
    !isExpiredTimestamp(article.expiresAt, nowMs) &&
    (article.status === 'published' || article.status === 'corrected')
  );
}

export function sortNewsArticles(items: readonly NewsItem[]): NewsItem[] {
  return [...items].sort((a, b) => {
    const timeDiff = (b.sourcePublishedAt || b.ingestedAt) - (a.sourcePublishedAt || a.ingestedAt);
    if (timeDiff !== 0) return timeDiff;
    return a.id.localeCompare(b.id);
  });
}

/**
 * Interleaves already-relevant news items across publishers (round-robin pass order,
 * newest-first within each publisher and newest-publisher-first per pass) so one
 * high-volume feed like Herald Goa never crowds every other publisher off page 1.
 */
export function interleaveNewsByPublisher<
  T extends {
    id: string;
    publisherId?: string | null;
    sourceName?: string | null;
    publisherSnapshot?: { name?: string | null } | null;
    sourcePublishedAt: number;
    ingestedAt?: number;
  },
>(items: readonly T[]): T[] {
  if (items.length <= 1) return [...items];

  const sorted = [...items].sort((a, b) => {
    const timeDiff =
      (b.sourcePublishedAt || b.ingestedAt || 0) - (a.sourcePublishedAt || a.ingestedAt || 0);
    if (timeDiff !== 0) return timeDiff;
    return a.id.localeCompare(b.id);
  });

  const byPublisher = new Map<string, T[]>();
  for (const item of sorted) {
    const key =
      item.publisherId?.trim() ||
      item.publisherSnapshot?.name?.trim().toLowerCase() ||
      item.sourceName?.trim().toLowerCase() ||
      `single:${item.id}`;
    const bucket = byPublisher.get(key);
    if (bucket) bucket.push(item);
    else byPublisher.set(key, [item]);
  }

  const queues = Array.from(byPublisher.values());
  const out: T[] = [];
  let index = 0;
  let remaining = true;
  while (remaining) {
    remaining = false;
    for (const queue of queues) {
      if (index < queue.length) {
        out.push(queue[index]!);
        if (index + 1 < queue.length) remaining = true;
      }
    }
    index += 1;
  }
  return out;
}

export function formatNewsShareText(article: NewsItem): string {
  const sourcePart = article.sourceUrl ? `\nRead original: ${article.sourceUrl}` : '';
  return `${article.headline}\n— ${article.publisherSnapshot.name} (${article.localitySnapshot.name})${sourcePart}\n\nShared via Goa Connect`;
}

export function isNewsRelevantToLocality(
  article: Pick<NewsItem, 'category' | 'localityId' | 'localityAncestors'>,
  activeLocalityId: string,
  activeAncestors: readonly string[]
): boolean {
  if (activeLocalityId === 'loc_in_ga') return true;
  if (article.category === 'goa_news' || article.category === 'tourism') return true;
  if (article.localityId === activeLocalityId) return true;
  if (article.localityAncestors.includes(activeLocalityId)) return true;
  if (activeAncestors.includes(article.localityId)) return true;
  // Share district / taluka stories gracefully when nearby locality is selected
  const activeDistrict = activeAncestors.find(
    (id) => id.includes('_ng') || id.includes('_sg') || id.includes('_kv')
  );
  if (activeDistrict && article.localityAncestors.includes(activeDistrict)) {
    return true;
  }
  return false;
}

/**
 * Matches items for the "Local News" chip: includes explicit `local_news` category
 * items AND locality-specific stories (any non-statewide `localityId`) relevant to the user's area.
 */
export function matchesLocalNewsFilter(
  article: Pick<NewsItem, 'category' | 'localityId' | 'localityAncestors'>,
  activeLocalityId: string,
  activeAncestors: readonly string[]
): boolean {
  if (article.category === 'local_news') return true;
  if (!article.localityId || article.localityId === 'loc_in_ga') return false;
  if (article.localityId === activeLocalityId) return true;
  if (article.localityAncestors.includes(activeLocalityId)) return true;
  if (activeAncestors.includes(article.localityId)) return true;
  const activeDistrict = activeAncestors.find(
    (id) => id.includes('_ng') || id.includes('_sg') || id.includes('_kv')
  );
  if (activeDistrict && article.localityAncestors.includes(activeDistrict)) {
    return true;
  }
  return false;
}

export const NEWS_RANKING_WEIGHTS = {
  freshness: {
    within1h: 30,
    within3h: 25,
    within6h: 20,
    within12h: 15,
    within24h: 10,
    within48h: 5,
    older: 0,
  },
  locality: {
    exact: 30,
    taluka: 20,
    district: 10,
    goaWide: 5,
  },
  editorial: {
    verifiedBreaking: 50,
    officialAnnouncement: 30,
  },
} as const;

export type NewsSortMode = 'for_you' | 'latest';

export interface RankableNewsMeta {
  isBreaking?: boolean;
  importance?: string | null;
  canonicalUrl?: string | null;
}

export function isVerifiedBreakingNews(article: NewsItem): boolean {
  const meta = article as NewsItem & RankableNewsMeta;
  return (
    meta.isBreaking === true ||
    String(meta.importance ?? '').trim().toLowerCase() === 'breaking'
  );
}

export function isImportantOfficialNews(article: NewsItem): boolean {
  const meta = article as NewsItem & RankableNewsMeta;
  const importance = String(meta.importance ?? '').trim().toLowerCase();
  return (
    article.label === 'official_update' ||
    article.label === 'global_advisory' ||
    article.category === 'global_emergency' ||
    importance === 'high' ||
    importance === 'official'
  );
}

export function computeNewsFreshnessScore(
  publishedAt: number | undefined | null,
  nowMs = Date.now()
): number {
  if (typeof publishedAt !== 'number' || !Number.isFinite(publishedAt) || publishedAt <= 0) {
    return NEWS_RANKING_WEIGHTS.freshness.older;
  }
  // Clamp future-dated timestamps so they do not unfairly beat valid fresh articles.
  const effectiveTs = publishedAt > nowMs ? nowMs : publishedAt;
  const ageHours = Math.max(0, (nowMs - effectiveTs) / 3_600_000);
  if (ageHours <= 1) return NEWS_RANKING_WEIGHTS.freshness.within1h;
  if (ageHours <= 3) return NEWS_RANKING_WEIGHTS.freshness.within3h;
  if (ageHours <= 6) return NEWS_RANKING_WEIGHTS.freshness.within6h;
  if (ageHours <= 12) return NEWS_RANKING_WEIGHTS.freshness.within12h;
  if (ageHours <= 24) return NEWS_RANKING_WEIGHTS.freshness.within24h;
  if (ageHours <= 48) return NEWS_RANKING_WEIGHTS.freshness.within48h;
  return NEWS_RANKING_WEIGHTS.freshness.older;
}

export function normalizeCanonicalNewsUrl(rawUrl: string | null | undefined): string | null {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    const trackingParams = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'fbclid', 'gclid', 'ref'];
    for (const p of trackingParams) {
      u.searchParams.delete(p);
    }
    u.hash = '';
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const path = u.pathname.replace(/\/+$/, '') || '/';
    const qs = u.searchParams.toString();
    return `${u.protocol}//${host}${path}${qs ? `?${qs}` : ''}`;
  } catch {
    return trimmed.toLowerCase().replace(/\/+$/, '');
  }
}

/**
 * Deduplicates news articles using:
 *   1. Stable article ID
 *   2. Canonical URL (tracking params removed)
 *   3. Normalized publisher + headline fallback
 */
export function dedupeNewsArticles<T extends NewsItem>(items: readonly T[]): T[] {
  const seenIds = new Set<string>();
  const seenUrls = new Set<string>();
  const seenPublisherHeadline = new Set<string>();
  const out: T[] = [];

  for (const item of items) {
    if (seenIds.has(item.id)) continue;

    const meta = item as T & RankableNewsMeta;
    const canonUrl = normalizeCanonicalNewsUrl(meta.canonicalUrl || item.sourceUrl);
    if (canonUrl && seenUrls.has(canonUrl)) continue;

    // Use publisher + normalized headline fallback only when canonical URL is absent
    // so distinct URLs are never accidentally collapsed.
    const pubKey = String(item.publisherId || item.publisherSnapshot?.name || item.sourceName || '')
      .trim()
      .toLowerCase();
    const titleKey = String(item.headline || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
    const compositeKey = !canonUrl && pubKey && titleKey ? `${pubKey}::${titleKey}` : '';
    if (compositeKey && seenPublisherHeadline.has(compositeKey)) continue;

    seenIds.add(item.id);
    if (canonUrl) seenUrls.add(canonUrl);
    if (compositeKey) seenPublisherHeadline.add(compositeKey);
    out.push(item);
  }
  return out;
}

export function getNewsPublisherKey(article: NewsItem): string {
  return (
    article.publisherId?.trim() ||
    article.publisherSnapshot?.name?.trim().toLowerCase() ||
    article.sourceName?.trim().toLowerCase() ||
    `single:${article.id}`
  );
}

/**
 * Scores and orders news articles deterministically with:
 *   - 'latest': strict publication timestamp desc (verified breaking hoisted only when designated)
 *   - 'for_you': freshness + locality + verified breaking + official/important + publisher diversity
 */
export function rankNewsArticles<T extends NewsItem>(
  items: readonly T[],
  options: {
    sortMode?: NewsSortMode;
    activeLocalityId: string;
    activeAncestors: readonly string[];
    ignoreLocalityWeight?: boolean;
    nowMs?: number;
  }
): T[] {
  const nowMs = options.nowMs ?? Date.now();
  const sortMode = options.sortMode ?? 'for_you';
  const deduped = dedupeNewsArticles(items);
  if (deduped.length <= 1) return deduped;

  const getSafePublishedAt = (art: T): number => {
    const raw = art.sourcePublishedAt || art.ingestedAt || 0;
    if (!Number.isFinite(raw) || raw <= 0) return 0;
    return raw > nowMs ? nowMs : raw;
  };

  if (sortMode === 'latest') {
    return [...deduped].sort((a, b) => {
      const aBreaking = isVerifiedBreakingNews(a) ? 1 : 0;
      const bBreaking = isVerifiedBreakingNews(b) ? 1 : 0;
      if (bBreaking !== aBreaking) return bBreaking - aBreaking;
      const timeDiff = getSafePublishedAt(b) - getSafePublishedAt(a);
      if (timeDiff !== 0) return timeDiff;
      return a.id.localeCompare(b.id);
    });
  }

  const canonicalId = resolveCanonicalLocalityId(options.activeLocalityId);
  const canonicalAncestors = options.activeAncestors.map((id) => resolveCanonicalLocalityId(id));
  const districtId =
    canonicalAncestors.find((id) => id.includes('_ng') || id.includes('_sg') || id.includes('_kv')) ??
    null;
  const talukaId =
    canonicalAncestors[3] && canonicalAncestors[3] !== canonicalId
      ? canonicalAncestors[3]
      : null;

  const computeLocalityScore = (item: T): number => {
    if (options.ignoreLocalityWeight || canonicalId === 'loc_in_ga') {
      return NEWS_RANKING_WEIGHTS.locality.goaWide;
    }
    const itemLoc = resolveCanonicalLocalityId(item.localityId || 'loc_in_ga');
    const itemAncs = (item.localityAncestors ?? []).map((id) => resolveCanonicalLocalityId(id));
    if (
      itemLoc === canonicalId ||
      item.localityId === options.activeLocalityId ||
      itemLoc.startsWith(`${canonicalId}_`) ||
      itemAncs.includes(canonicalId)
    ) {
      return NEWS_RANKING_WEIGHTS.locality.exact;
    }
    if (talukaId && (itemLoc === talukaId || itemAncs.includes(talukaId))) {
      return NEWS_RANKING_WEIGHTS.locality.taluka;
    }
    if (districtId && (itemLoc === districtId || itemAncs.includes(districtId))) {
      return NEWS_RANKING_WEIGHTS.locality.district;
    }
    return NEWS_RANKING_WEIGHTS.locality.goaWide;
  };

  const scored = deduped
    .map((item) => {
      const breaking = isVerifiedBreakingNews(item);
      const score =
        computeNewsFreshnessScore(item.sourcePublishedAt || item.ingestedAt, nowMs) +
        computeLocalityScore(item) +
        (breaking ? NEWS_RANKING_WEIGHTS.editorial.verifiedBreaking : 0) +
        (isImportantOfficialNews(item) ? NEWS_RANKING_WEIGHTS.editorial.officialAnnouncement : 0);
      return {
        item,
        score,
        breaking,
        pubKey: getNewsPublisherKey(item),
        publishedAt: getSafePublishedAt(item),
      };
    })
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.publishedAt !== a.publishedAt) return b.publishedAt - a.publishedAt;
      return a.item.id.localeCompare(b.item.id);
    });

  // Soft publisher diversity: avoid consecutive articles from same publisher
  // unless the next item is a verified breaking story.
  const remaining = [...scored];
  const out: T[] = [];
  while (remaining.length > 0) {
    const prev = out[out.length - 1];
    const prevPubKey = prev ? getNewsPublisherKey(prev) : null;
    let pickIdx = 0;

    if (prevPubKey && !remaining[0]!.breaking) {
      const limit = Math.min(remaining.length, 6);
      for (let i = 0; i < limit; i += 1) {
        if (remaining[i]!.pubKey !== prevPubKey) {
          pickIdx = i;
          break;
        }
      }
    }
    out.push(remaining.splice(pickIdx, 1)[0]!.item);
  }
  return out;
}

/**
 * Prioritizes news items by proximity to the user's active locality:
 *   0. Exact locality (or child locality)
 *   1. Same taluka
 *   2. Same district
 *   3. Other / statewide fallback
 * Within each tier, stories are interleaved across publishers (newest first).
 */
export function prioritizeNewsByLocality<T extends NewsItem>(
  items: readonly T[],
  activeLocalityId: string,
  activeAncestors: readonly string[]
): T[] {
  const canonicalId = resolveCanonicalLocalityId(activeLocalityId);
  if (canonicalId === 'loc_in_ga') {
    return interleaveNewsByPublisher(items);
  }

  const canonicalAncestors = activeAncestors.map((id) => resolveCanonicalLocalityId(id));
  const districtId =
    canonicalAncestors.find((id) => id.includes('_ng') || id.includes('_sg') || id.includes('_kv')) ??
    null;
  const talukaId =
    canonicalAncestors[3] && canonicalAncestors[3] !== canonicalId
      ? canonicalAncestors[3]
      : null;

  const exactAndChild: T[] = [];
  const sameTaluka: T[] = [];
  const sameDistrict: T[] = [];
  const other: T[] = [];

  for (const item of items) {
    const itemLoc = resolveCanonicalLocalityId(item.localityId);
    const itemAncs = (item.localityAncestors ?? []).map((id) => resolveCanonicalLocalityId(id));
    if (
      itemLoc === canonicalId ||
      item.localityId === activeLocalityId ||
      itemLoc.startsWith(`${canonicalId}_`) ||
      itemAncs.includes(canonicalId)
    ) {
      exactAndChild.push(item);
    } else if (talukaId && (itemLoc === talukaId || itemAncs.includes(talukaId))) {
      sameTaluka.push(item);
    } else if (districtId && (itemLoc === districtId || itemAncs.includes(districtId))) {
      sameDistrict.push(item);
    } else {
      other.push(item);
    }
  }

  return [
    ...interleaveNewsByPublisher(exactAndChild),
    ...interleaveNewsByPublisher(sameTaluka),
    ...interleaveNewsByPublisher(sameDistrict),
    ...interleaveNewsByPublisher(other),
  ];
}

/**
 * Selects up to `maxItems` for the Home "Today's Local News" carousel, strictly
 * prioritizing exact locality -> same taluka -> same district before falling back
 * to statewide Goa news only when no local/district stories exist.
 */
export function selectLocalCarouselNews(
  items: readonly NewsItem[],
  activeLocalityId: string,
  activeAncestors: readonly string[],
  maxItems = 6
): NewsItem[] {
  const active = sortNewsArticles(items.filter((item) => shouldShowNewsInPublicFeed(item)));
  const canonicalId = resolveCanonicalLocalityId(activeLocalityId);
  if (canonicalId === 'loc_in_ga') {
    return interleaveNewsByPublisher(active).slice(0, maxItems);
  }

  const districtId = activeAncestors[2] && activeAncestors[2] !== canonicalId ? activeAncestors[2] : null;
  const talukaId = activeAncestors[3] && activeAncestors[3] !== canonicalId ? activeAncestors[3] : null;

  const exactAndChild: NewsItem[] = [];
  const sameTaluka: NewsItem[] = [];
  const sameDistrict: NewsItem[] = [];
  const stateFallback: NewsItem[] = [];

  for (const item of active) {
    const itemLoc = resolveCanonicalLocalityId(item.localityId);
    const itemAncs = item.localityAncestors ?? [];
    if (
      itemLoc === canonicalId ||
      item.localityId === activeLocalityId ||
      itemAncs.includes(canonicalId) ||
      itemAncs.includes(activeLocalityId)
    ) {
      exactAndChild.push(item);
    } else if (talukaId && (itemLoc === talukaId || itemAncs.includes(talukaId))) {
      sameTaluka.push(item);
    } else if (districtId && (itemLoc === districtId || itemAncs.includes(districtId))) {
      sameDistrict.push(item);
    } else {
      stateFallback.push(item);
    }
  }

  const localTaluka = [
    ...interleaveNewsByPublisher(exactAndChild),
    ...interleaveNewsByPublisher(sameTaluka),
  ];
  if (localTaluka.length > 0) {
    return localTaluka.slice(0, maxItems);
  }
  if (sameDistrict.length > 0) {
    return interleaveNewsByPublisher(sameDistrict).slice(0, maxItems);
  }
  return interleaveNewsByPublisher(stateFallback).slice(0, maxItems);
}
