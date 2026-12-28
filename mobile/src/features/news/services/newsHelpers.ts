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
