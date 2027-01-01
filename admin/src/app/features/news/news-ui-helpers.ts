import {
  GOA_LOCALITIES_SEED,
  NEWS_CATEGORIES,
  NEWS_CATEGORY_LABELS,
  formatIndianDateTime,
  getDeterministicPublisherAlertId,
  getDeterministicPublisherEventId,
  isExpiredTimestamp,
  isYouTubeSourceRecord,
  type EventCategory,
  type EventItem,
  type LocalityAlert,
  type NewsArticle,
  type NewsCategory,
  type PublisherSourceType,
  type PublisherType,
} from '../../shared';

export const EVENT_CATEGORY_OPTIONS: ReadonlyArray<{ value: EventCategory; label: string }> = [
  { value: 'festivals', label: 'Festivals & Zatras' },
  { value: 'cultural', label: 'Cultural' },
  { value: 'music', label: 'Music & Shows' },
  { value: 'sports', label: 'Sports' },
  { value: 'workshops', label: 'Workshops & Training' },
  { value: 'community_meetings', label: 'Community Meetings' },
  { value: 'religious_social', label: 'Religious & Social' },
  { value: 'educational', label: 'Educational' },
];

export interface SuggestedGoaPublisherPreset {
  key: string;
  name: string;
  websiteUrl: string;
  feedUrl: string;
  sourceType: PublisherSourceType;
  type: PublisherType;
  description: string;
  defaultCategories: NewsCategory[];
}

export const SUGGESTED_GOA_PUBLISHERS: readonly SuggestedGoaPublisherPreset[] = [
  {
    key: 'herald_goa',
    name: 'O Heraldo (Herald Goa)',
    websiteUrl: 'https://www.heraldgoa.in',
    feedUrl: 'https://www.heraldgoa.in/feed/',
    sourceType: 'rss',
    type: 'news_agency',
    description: 'Goa regional daily newspaper reporting across Panaji, Margao, Mapusa and coastal wards.',
    defaultCategories: ['goa_news', 'local_news', 'government', 'infrastructure', 'roads'],
  },
  {
    key: 'digital_goa',
    name: 'Digital Goa',
    websiteUrl: 'https://digitalgoa.com',
    feedUrl: 'https://digitalgoa.com/feed/',
    sourceType: 'rss',
    type: 'news_agency',
    description: 'Goa state news updates, civic advisories, government notices, and public alerts.',
    defaultCategories: ['goa_news', 'local_news', 'government', 'education', 'business'],
  },
  {
    key: 'prudent_media',
    name: 'Prudent Media Goa',
    websiteUrl: 'https://www.prudentmedia.in',
    feedUrl: 'https://www.prudentmedia.in/news-sitemap.xml',
    sourceType: 'sitemap',
    type: 'news_agency',
    description: 'Goa regional news desk (written article news-sitemap source kept separate from podcasts).',
    defaultCategories: ['goa_news', 'local_news', 'government', 'tourism', 'environment'],
  },
  {
    key: 'gomantak_times',
    name: 'Gomantak Times',
    websiteUrl: 'https://www.gomantaktimes.com',
    feedUrl: 'https://www.gomantaktimes.com/news_sitemap.xml',
    sourceType: 'sitemap',
    type: 'news_agency',
    description: 'Goa English daily covering local governance, culture, environment, and transport.',
    defaultCategories: ['goa_news', 'local_news', 'tourism', 'environment', 'events'],
  },
  {
    key: 'goa_news',
    name: 'Goa News',
    websiteUrl: 'https://goanews.com',
    feedUrl: 'https://goanews.com/feed/',
    sourceType: 'rss',
    type: 'news_agency',
    description: 'Independent Goa news portal covering state politics, mining, and Konkan regional affairs.',
    defaultCategories: ['goa_news', 'local_news', 'government', 'environment'],
  },
  {
    key: 'goa_chronicle',
    name: 'Goa Chronicle',
    websiteUrl: 'https://goachronicle.com',
    feedUrl: 'https://goachronicle.com/feed/',
    sourceType: 'rss',
    type: 'news_agency',
    description: 'Goa-based news agency and opinion outlet.',
    defaultCategories: ['goa_news', 'local_news', 'government', 'business'],
  },
];

export const NEWS_CATEGORY_OPTIONS: Array<{ value: NewsCategory; label: string }> = [
  { value: 'goa_news', label: NEWS_CATEGORY_LABELS.goa_news },
  { value: 'local_news', label: NEWS_CATEGORY_LABELS.local_news },
  { value: 'government', label: NEWS_CATEGORY_LABELS.government },
  { value: 'infrastructure', label: NEWS_CATEGORY_LABELS.infrastructure },
  { value: 'roads', label: NEWS_CATEGORY_LABELS.roads },
  { value: 'education', label: NEWS_CATEGORY_LABELS.education },
  { value: 'health', label: NEWS_CATEGORY_LABELS.health },
  { value: 'tourism', label: NEWS_CATEGORY_LABELS.tourism },
  { value: 'food', label: NEWS_CATEGORY_LABELS.food },
  { value: 'environment', label: NEWS_CATEGORY_LABELS.environment },
  { value: 'business', label: NEWS_CATEGORY_LABELS.business },
  { value: 'agriculture', label: NEWS_CATEGORY_LABELS.agriculture },
  { value: 'sports', label: NEWS_CATEGORY_LABELS.sports },
  { value: 'events', label: NEWS_CATEGORY_LABELS.events },
  { value: 'global_emergency', label: NEWS_CATEGORY_LABELS.global_emergency },
];

export const NEWS_ONBOARDING_CATEGORIES: Array<{ value: NewsCategory; label: string }> = [
  { value: 'local_news', label: 'Local News' },
  { value: 'global_emergency', label: 'Global & Health Emergency' },
  { value: 'government', label: 'Politics' },
  { value: 'business', label: 'Business' },
  { value: 'goa_news', label: 'Goa News / Crime' },
  { value: 'education', label: 'Education' },
  { value: 'health', label: 'Health' },
  { value: 'sports', label: 'Sports' },
  { value: 'events', label: 'Entertainment & Events' },
  { value: 'environment', label: 'Weather & Environment' },
  { value: 'roads', label: 'Roads & Transport' },
  { value: 'tourism', label: 'Tourism' },
  { value: 'food', label: 'Food & Dining' },
  { value: 'infrastructure', label: 'Infrastructure' },
  { value: 'agriculture', label: 'Agriculture' },
];

export const GOA_ASSIGNABLE_LOCALITIES = GOA_LOCALITIES_SEED.filter(
  (loc) =>
    loc.isActive &&
    (loc.level === 'state' ||
      loc.level === 'district' ||
      loc.level === 'taluka' ||
      loc.level === 'city_village' ||
      loc.level === 'ward')
);

const locMap = new Map(GOA_LOCALITIES_SEED.map((l) => [l.id, l]));

export function formatLocalityLabel(localityId: string | undefined | null): string {
  if (!localityId) return 'Goa (Unassigned)';
  const node = locMap.get(localityId);
  if (!node) return localityId;
  return `${node.name} (${node.level})`;
}

export function formatTimestampSafe(ts: number | null | undefined): string {
  if (!ts || !Number.isFinite(ts)) return 'Never';
  return formatIndianDateTime(ts);
}

export function listSupportedCategoryIds(): readonly NewsCategory[] {
  return NEWS_CATEGORIES;
}

export interface SyncFrequencyOption {
  minutes: number;
  label: string;
}

export const SYNC_FREQUENCY_OPTIONS: readonly SyncFrequencyOption[] = [
  { minutes: 1440, label: '1 day (Daily)' },
  { minutes: 2880, label: '2 days' },
  { minutes: 4320, label: '3 days' },
  { minutes: 5760, label: '4 days' },
  { minutes: 7200, label: '5 days' },
  { minutes: 10080, label: '7 days (Weekly)' },
  { minutes: 20160, label: '14 days' },
  { minutes: 43200, label: '30 days (Monthly)' },
  { minutes: 720, label: '12 hours' },
  { minutes: 360, label: '6 hours' },
  { minutes: 60, label: '1 hour' },
  { minutes: 30, label: '30 minutes' },
  { minutes: 15, label: '15 minutes' },
];

export function hasPresetSyncFrequency(minutes: number | null | undefined): boolean {
  const m = Math.round(Number(minutes ?? 1440));
  return SYNC_FREQUENCY_OPTIONS.some((o) => o.minutes === m);
}

export function formatSyncFrequencyLabel(minutes: number | null | undefined): string {
  const mins = Math.max(5, Math.round(Number(minutes ?? 1440)));
  if (mins % 1440 === 0) {
    const days = mins / 1440;
    return days === 1 ? '1 day' : `${days} days`;
  }
  if (mins >= 1440) {
    const days = Math.round((mins / 1440) * 10) / 10;
    return `${days} days`;
  }
  if (mins % 60 === 0) {
    const hours = mins / 60;
    return hours === 1 ? '1 hour' : `${hours} hours`;
  }
  return `${mins}m`;
}

export type PublishedNewsStatusTab =
  | 'LIVE'
  | 'ALL'
  | 'expired'
  | 'unpublished'
  | 'archived'
  | 'withdrawn';

export type PublishedNewsSortBy =
  | 'published_desc'
  | 'original_desc'
  | 'expiring_asc'
  | 'oldest_asc'
  | 'publisher_asc';

export type PublishedNewsGroupBy = 'none' | 'category' | 'publisher' | 'day';

export type PublishedNewsMediaFilter = 'ALL' | 'article' | 'youtube';

export type PublishedNewsLinkedFilter =
  | 'ALL'
  | 'with_alert'
  | 'with_event'
  | 'with_alert_or_event';

export interface PublishedNewsFilterQuery {
  searchText: string;
  statusFilter: PublishedNewsStatusTab;
  categoryFilter: 'ALL' | NewsCategory;
  localityFilter: 'ALL' | string;
  publisherFilter: 'ALL' | string;
  mediaFormat: PublishedNewsMediaFilter;
  linkedFilter: PublishedNewsLinkedFilter;
  hideExpired: boolean;
  sortBy: PublishedNewsSortBy;
}

export interface PublishedNewsSummaryStats {
  total: number;
  liveCount: number;
  expiredCount: number;
  unpublishedOrArchivedCount: number;
  withdrawnCount: number;
  youtubeCount: number;
  withAlertCount: number;
  withEventCount: number;
}

export interface PublishedNewsGroup {
  key: string;
  label: string;
  articles: NewsArticle[];
}

export function isArticleLiveOnFeed(art: NewsArticle, nowMs = Date.now()): boolean {
  return (
    art.publishingStatus === 'published' &&
    !art.isWithdrawn &&
    !isExpiredTimestamp(art.expiresAt, nowMs)
  );
}

export function summarizePublishedArticles(
  articles: readonly NewsArticle[],
  linkedAlerts: Record<string, LocalityAlert>,
  linkedEvents: Record<string, EventItem>,
  nowMs = Date.now()
): PublishedNewsSummaryStats {
  let liveCount = 0;
  let expiredCount = 0;
  let unpublishedOrArchivedCount = 0;
  let withdrawnCount = 0;
  let youtubeCount = 0;
  let withAlertCount = 0;
  let withEventCount = 0;

  for (const art of articles) {
    const expired = isExpiredTimestamp(art.expiresAt, nowMs);
    if (expired) expiredCount += 1;
    if (art.isWithdrawn || art.publishingStatus === 'withdrawn') withdrawnCount += 1;
    else if (art.publishingStatus === 'unpublished' || art.publishingStatus === 'archived') {
      unpublishedOrArchivedCount += 1;
    } else if (isArticleLiveOnFeed(art, nowMs)) {
      liveCount += 1;
    }
    if (isYouTubeSourceRecord({ originalUrl: art.originalUrl, canonicalUrl: art.canonicalUrl })) {
      youtubeCount += 1;
    }
    const alert = linkedAlerts[getDeterministicPublisherAlertId(art.id)];
    if (alert && alert.active && !isExpiredTimestamp(alert.expiresAt, nowMs)) {
      withAlertCount += 1;
    }
    const evt = linkedEvents[getDeterministicPublisherEventId(art.id)];
    if (evt && evt.status !== 'cancelled') {
      withEventCount += 1;
    }
  }

  return {
    total: articles.length,
    liveCount,
    expiredCount,
    unpublishedOrArchivedCount,
    withdrawnCount,
    youtubeCount,
    withAlertCount,
    withEventCount,
  };
}

export function filterAndSortPublishedArticles(
  articles: readonly NewsArticle[],
  q: PublishedNewsFilterQuery,
  linkedAlerts: Record<string, LocalityAlert>,
  linkedEvents: Record<string, EventItem>,
  nowMs = Date.now()
): NewsArticle[] {
  const cleanSearch = q.searchText.trim().toLowerCase();
  const filtered = articles.filter((a) => {
    const expired = isExpiredTimestamp(a.expiresAt, nowMs);
    if (q.hideExpired && expired) return false;

    switch (q.statusFilter) {
      case 'LIVE':
        if (!isArticleLiveOnFeed(a, nowMs)) return false;
        break;
      case 'expired':
        if (!expired) return false;
        break;
      case 'unpublished':
        if (a.publishingStatus !== 'unpublished') return false;
        break;
      case 'archived':
        if (a.publishingStatus !== 'archived') return false;
        break;
      case 'withdrawn':
        if (a.publishingStatus !== 'withdrawn' && !a.isWithdrawn) return false;
        break;
      case 'ALL':
        break;
    }

    if (q.categoryFilter !== 'ALL' && a.categoryId !== q.categoryFilter) {
      return false;
    }
    if (q.publisherFilter !== 'ALL' && a.publisherId !== q.publisherFilter) {
      return false;
    }
    if (q.localityFilter !== 'ALL') {
      const locs = Array.isArray(a.localityIds) ? a.localityIds : [];
      if (!locs.includes(q.localityFilter)) return false;
    }

    const isYt = isYouTubeSourceRecord({
      originalUrl: a.originalUrl,
      canonicalUrl: a.canonicalUrl,
    });
    if (q.mediaFormat === 'youtube' && !isYt) return false;
    if (q.mediaFormat === 'article' && isYt) return false;

    if (q.linkedFilter !== 'ALL') {
      const hasAlert = Boolean(linkedAlerts[getDeterministicPublisherAlertId(a.id)]?.active);
      const evt = linkedEvents[getDeterministicPublisherEventId(a.id)];
      const hasEvent = Boolean(evt && evt.status !== 'cancelled');
      if (q.linkedFilter === 'with_alert' && !hasAlert) return false;
      if (q.linkedFilter === 'with_event' && !hasEvent) return false;
      if (q.linkedFilter === 'with_alert_or_event' && !hasAlert && !hasEvent) return false;
    }

    if (!cleanSearch) return true;
    const locNames = (a.localityIds ?? []).map((id) => formatLocalityLabel(id)).join(' ');
    const hay =
      `${a.title} ${a.description ?? ''} ${a.publisherName} ${a.categoryLabel ?? ''} ${a.originalUrl} ${locNames}`.toLowerCase();
    return hay.includes(cleanSearch);
  });

  const pubTime = (a: NewsArticle) => a.publishedAt ?? a.originalPublishedAt ?? 0;
  const origTime = (a: NewsArticle) => a.originalPublishedAt ?? a.publishedAt ?? 0;

  return filtered.slice().sort((a, b) => {
    switch (q.sortBy) {
      case 'original_desc':
        return origTime(b) - origTime(a);
      case 'oldest_asc':
        return pubTime(a) - pubTime(b);
      case 'publisher_asc': {
        const cmp = a.publisherName.localeCompare(b.publisherName);
        return cmp !== 0 ? cmp : pubTime(b) - pubTime(a);
      }
      case 'expiring_asc': {
        const expA = typeof a.expiresAt === 'number' && a.expiresAt > nowMs ? a.expiresAt : Number.MAX_SAFE_INTEGER;
        const expB = typeof b.expiresAt === 'number' && b.expiresAt > nowMs ? b.expiresAt : Number.MAX_SAFE_INTEGER;
        return expA !== expB ? expA - expB : pubTime(b) - pubTime(a);
      }
      case 'published_desc':
      default:
        return pubTime(b) - pubTime(a);
    }
  });
}

function startOfUtcOrLocalDayMs(ts: number): number {
  const d = new Date(ts);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

export function groupPublishedArticles(
  articles: readonly NewsArticle[],
  groupBy: PublishedNewsGroupBy,
  nowMs = Date.now()
): PublishedNewsGroup[] {
  if (articles.length === 0) return [];
  if (groupBy === 'none') {
    return [{ key: 'all', label: `Matching Stories (${articles.length})`, articles: [...articles] }];
  }

  if (groupBy === 'day') {
    const todayStart = startOfUtcOrLocalDayMs(nowMs);
    const yesterdayStart = todayStart - 86_400_000;
    const weekStart = todayStart - 6 * 86_400_000;
    const buckets: Array<{ key: string; label: string; articles: NewsArticle[] }> = [
      { key: 'today', label: 'Published Today', articles: [] },
      { key: 'yesterday', label: 'Yesterday', articles: [] },
      { key: 'week', label: 'Earlier This Week', articles: [] },
      { key: 'earlier', label: 'Earlier Archives', articles: [] },
    ];
    for (const art of articles) {
      const ts = art.publishedAt ?? art.originalPublishedAt ?? 0;
      if (ts >= todayStart) buckets[0]!.articles.push(art);
      else if (ts >= yesterdayStart) buckets[1]!.articles.push(art);
      else if (ts >= weekStart) buckets[2]!.articles.push(art);
      else buckets[3]!.articles.push(art);
    }
    return buckets.filter((b) => b.articles.length > 0);
  }

  const map = new Map<string, PublishedNewsGroup>();
  for (const art of articles) {
    let key: string;
    let label: string;
    if (groupBy === 'category') {
      key = art.categoryId || 'goa_news';
      label = NEWS_CATEGORY_LABELS[key as NewsCategory] || art.categoryLabel || 'Goa News';
    } else {
      key = art.publisherId || art.publisherName || 'unknown';
      label = art.publisherName || 'Unknown Publisher';
    }
    const existing = map.get(key);
    if (existing) {
      existing.articles.push(art);
    } else {
      map.set(key, { key, label, articles: [art] });
    }
  }
  return Array.from(map.values()).sort((a, b) => b.articles.length - a.articles.length);
}
