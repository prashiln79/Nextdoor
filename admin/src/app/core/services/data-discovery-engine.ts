import {
  BUSINESS_CATEGORIES,
  GOA_LOCALITIES_SEED,
  MARKETPLACE_CATEGORIES,
  NEWS_CATEGORIES,
  buildYouTubeThumbnailUrl,
  detectGoaLocalities,
  detectNewsCategory,
  extractYouTubeVideoId,
  resolveCanonicalLocalityId,
  type BusinessCategory,
  type BusinessProfile,
  type CmsContentType,
  type MarketplaceListing,
  type NewsCategory,
  type NewsLabel,
  type SupportedLanguage,
} from '../../shared';
import {
  buildCmsContentDedupeKeys,
  buildCmsEventSeriesDedupeKeys,
  buildCmsEventSeriesRecordLocal,
  buildLocalFavBusinessProfileLocal,
  buildLocalFavDedupeKeys,
  buildMarketplaceDedupeKeys,
  buildSeededMarketplaceListingLocal,
  findDuplicateMatch,
  normalizeSeedingText,
} from './admin-firestore-helpers';

export type DataCollectorId =
  | 'local_faves'
  | 'events'
  | 'public_info'
  | 'cms_content'
  | 'marketplace'
  | 'news';

export type DataCollectorMode = 'auto' | DataCollectorId;

export interface DataCollectorMeta {
  id: DataCollectorId;
  label: string;
  shortLabel: string;
  targetCollection: string;
  description: string;
  accentTone: 'ok' | 'warn' | 'neutral';
}

export const DATA_COLLECTOR_CATALOG: readonly DataCollectorMeta[] = [
  {
    id: 'local_faves',
    label: 'Local Faves & Goa Places',
    shortLabel: 'Local Faves',
    targetCollection: 'businesses',
    description:
      'Beaches, waterfalls, fort/heritage spots, Goan cafes, bakeries, clinics, homestays & local services.',
    accentTone: 'ok',
  },
  {
    id: 'events',
    label: 'Goa Events & Festivals',
    shortLabel: 'Events',
    targetCollection: 'cmsEvents',
    description:
      'Shigmo, Carnival, São João, music gigs, village zatras, workshops, and community meetups.',
    accentTone: 'ok',
  },
  {
    id: 'public_info',
    label: 'Public Info, Notices & Alerts',
    shortLabel: 'Public Info',
    targetCollection: 'cmsContent / localityAlerts',
    description:
      'Panchayat/municipal circulars, PWD/electricity/water service updates, public safety alerts & agency notices.',
    accentTone: 'warn',
  },
  {
    id: 'cms_content',
    label: 'Local Guides & Heritage Stories',
    shortLabel: 'Guides & Stories',
    targetCollection: 'cmsContent',
    description:
      'Neighbourhood guides, transport/market explainers, seasonal travel tips & original Goa stories.',
    accentTone: 'neutral',
  },
  {
    id: 'marketplace',
    label: 'Marketplace Listings',
    shortLabel: 'Marketplace',
    targetCollection: 'marketplaceListings',
    description: 'Pre-launch Goa For Sale & Free listings across localities.',
    accentTone: 'neutral',
  },
  {
    id: 'news',
    label: 'News & YouTube Videos',
    shortLabel: 'News & Video',
    targetCollection: 'news',
    description:
      'Individual Goa news articles or YouTube videos with optional breaking status and locality targeting.',
    accentTone: 'ok',
  },
];

const COLLECTOR_META_MAP = new Map<DataCollectorId, DataCollectorMeta>(
  DATA_COLLECTOR_CATALOG.map((item) => [item.id, item])
);

const VALID_LANGUAGES = new Set<SupportedLanguage>(['en', 'kok', 'mr', 'hi']);
const VALID_LOCALITY_IDS = new Set(GOA_LOCALITIES_SEED.map((loc) => loc.id));

const PUBLIC_INFO_CONTENT_TYPES = new Set<CmsContentType>([
  'official_notice',
  'public_alert',
  'service_update',
  'community_update',
]);

const CMS_GUIDE_CONTENT_TYPES = new Set<CmsContentType>([
  'local_guide',
  'editorial_original',
  'guide',
]);

export interface DiscoveryCmsNormalizedPayload {
  id?: string;
  title: string;
  contentType: CmsContentType;
  mappedFeedCategory: NewsCategory;
  language: SupportedLanguage;
  summary: string;
  body: string;
  primaryLocalityId: string;
  localityIds: string[];
  sourceAttribution: string;
  sourceUrl: string | null;
  department: string | null;
  referenceNumber: string | null;
  helpline: string | null;
  severity: string | null;
  verificationChecklist: {
    sourceCrossChecked: boolean;
    localityConfirmed: boolean;
    safetyReviewed: boolean;
  };
}

export interface DiscoveryNewsNormalizedPayload {
  id?: string;
  headline: string;
  excerpt: string;
  category: NewsCategory;
  label: NewsLabel;
  sourceName: string;
  sourceUrl: string;
  canonicalUrl: string;
  thumbnailUrl: string | null;
  localityId: string;
  localityIds: string[];
  localityAncestors: string[];
  localitySnapshot: {
    id: string;
    name: string;
    level: string;
  };
  sourcePublishedAt: number;
  isBreaking?: boolean;
  importance?: string;
}

export interface DiscoveryPreviewRow {
  rowKey: string;
  index: number;
  collector: DataCollectorId;
  collectorLabel: string;
  subTypeLabel: string;
  title: string;
  localityIds: string[];
  localityDisplay: string;
  categoryLabel: string;
  status: 'ready' | 'duplicate' | 'error';
  valid: boolean;
  error?: string;
  duplicateOf?: string;
  duplicateSource?: 'existing' | 'batch';
  explicitId?: string;
  dedupeKeys: string[];
  rawEntry: Record<string, unknown>;
  localFavProfile?: BusinessProfile;
  eventRaw?: Record<string, unknown>;
  eventSummary?: {
    id: string;
    name: string;
    category: string;
    typicalMonth: number;
    startDateIso: string | null;
  };
  cmsPayload?: DiscoveryCmsNormalizedPayload;
  marketplaceListing?: MarketplaceListing;
  newsPayload?: DiscoveryNewsNormalizedPayload;
}

export interface DiscoveryExistingIndex {
  localFavKeys: ReadonlyMap<string, string>;
  eventKeys: ReadonlyMap<string, string>;
  cmsKeys: ReadonlyMap<string, string>;
  marketplaceKeys: ReadonlyMap<string, string>;
  newsKeys?: ReadonlyMap<string, string>;
}

export interface DiscoveryParseSummary {
  totalParsed: number;
  readyCount: number;
  duplicateCount: number;
  errorCount: number;
  byCollector: Record<
    DataCollectorId,
    { total: number; ready: number; duplicate: number; error: number }
  >;
}

export interface DiscoveryParseResult {
  error: string | null;
  rows: DiscoveryPreviewRow[];
  summary: DiscoveryParseSummary;
}

const LOCALITY_NAME_BY_ID = new Map(GOA_LOCALITIES_SEED.map((l) => [l.id, l.name]));

const BUNDLE_KEY_MAP: ReadonlyArray<{
  keys: readonly string[];
  collector: DataCollectorId;
}> = [
  { keys: ['local_faves', 'localFaves', 'businesses', 'places'], collector: 'local_faves' },
  { keys: ['events', 'cmsEvents', 'festivals'], collector: 'events' },
  {
    keys: ['public_info', 'publicInfo', 'notices', 'alerts', 'public_agencies', 'publicAgencies'],
    collector: 'public_info',
  },
  { keys: ['cms_content', 'cmsContent', 'guides', 'stories'], collector: 'cms_content' },
  { keys: ['marketplace', 'marketplaceListings', 'listings'], collector: 'marketplace' },
  {
    keys: ['news', 'news_articles', 'newsArticles', 'articles', 'youtube', 'videos'],
    collector: 'news',
  },
];

export function formatLocalityIdsLabel(localityIds: readonly string[]): string {
  if (!localityIds.length) return 'All Goa';
  return localityIds
    .slice(0, 3)
    .map((id) => LOCALITY_NAME_BY_ID.get(id) ?? id.replace(/^loc_in_ga_?/, ''))
    .join(', ');
}

function normalizeCollectorAlias(raw: unknown): DataCollectorId | null {
  const value = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (!value) return null;
  if (
    value === 'local_faves' ||
    value === 'local_fav' ||
    value === 'business' ||
    value === 'businesses' ||
    value === 'place' ||
    value === 'places'
  ) {
    return 'local_faves';
  }
  if (value === 'events' || value === 'event' || value === 'festival' || value === 'festivals') {
    return 'events';
  }
  if (
    value === 'public_info' ||
    value === 'official_notice' ||
    value === 'public_alert' ||
    value === 'service_update' ||
    value === 'community_update' ||
    value === 'govt_notice' ||
    value === 'government_notice' ||
    value === 'public_agency' ||
    value === 'alert' ||
    value === 'notice'
  ) {
    return 'public_info';
  }
  if (
    value === 'cms_content' ||
    value === 'local_guide' ||
    value === 'guide' ||
    value === 'editorial_original' ||
    value === 'history_culture' ||
    value === 'seasonal_travel' ||
    value === 'tourism_spotlight'
  ) {
    return 'cms_content';
  }
  if (value === 'marketplace' || value === 'listing' || value === 'for_sale' || value === 'free_item') {
    return 'marketplace';
  }
  if (
    value === 'news' ||
    value === 'news_article' ||
    value === 'article' ||
    value === 'youtube' ||
    value === 'youtube_video' ||
    value === 'video' ||
    value === 'videos'
  ) {
    return 'news';
  }
  return null;
}

/**
 * Determines which collector owns a raw JSON record when importing in `auto` mode.
 */
export function classifyJsonRecordToCollector(entry: Record<string, unknown>): DataCollectorId {
  for (const hintField of [
    'collector',
    'collectorId',
    'collectorType',
    'targetCollector',
    'entityType',
    'kind',
    'contentType',
    'type',
  ]) {
    const mapped = normalizeCollectorAlias(entry[hintField]);
    if (mapped) return mapped;
  }

  if (
    entry['priceInr'] !== undefined ||
    entry['originalPriceInr'] !== undefined ||
    entry['isFree'] !== undefined ||
    entry['condition'] !== undefined ||
    entry['contactPreference'] !== undefined
  ) {
    return 'marketplace';
  }

  if (
    entry['startDateIso'] !== undefined ||
    entry['typicalMonth'] !== undefined ||
    entry['recurrencePattern'] !== undefined ||
    entry['venue'] !== undefined ||
    entry['eventName'] !== undefined
  ) {
    return 'events';
  }

  if (
    entry['department'] !== undefined ||
    entry['referenceNumber'] !== undefined ||
    entry['severity'] !== undefined ||
    entry['advisory'] !== undefined ||
    entry['helpline'] !== undefined ||
    entry['agencyType'] !== undefined ||
    entry['officialDocumentUrl'] !== undefined
  ) {
    return 'public_info';
  }

  const businessCatSet = new Set<string>(BUSINESS_CATEGORIES);
  const rawCategory = String(entry['category'] ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (
    entry['serviceAreaText'] !== undefined ||
    entry['openingHours'] !== undefined ||
    entry['hours'] !== undefined ||
    entry['contactPhone'] !== undefined ||
    entry['phone'] !== undefined ||
    entry['services'] !== undefined ||
    entry['websiteUrl'] !== undefined ||
    (businessCatSet.has(rawCategory) && !entry['body']) ||
    (typeof entry['name'] === 'string' && !entry['title'] && !entry['body'])
  ) {
    return 'local_faves';
  }

  const mktCatSet = new Set<string>(MARKETPLACE_CATEGORIES);
  if (mktCatSet.has(rawCategory) && typeof entry['title'] === 'string') {
    return 'marketplace';
  }

  if (
    entry['headline'] !== undefined ||
    (typeof entry['sourceUrl'] === 'string' &&
      (Boolean(extractYouTubeVideoId(entry['sourceUrl'])) ||
        entry['publisherName'] !== undefined ||
        entry['sourceName'] !== undefined))
  ) {
    return 'news';
  }

  return 'cms_content';
}

function resolveItemLocalities(
  obj: Record<string, unknown>,
  fallbackLocalityId: string,
  textHintForAutoDetect: string
): string[] {
  const collected: string[] = [];
  if (Array.isArray(obj['localityIds'])) {
    for (const item of obj['localityIds']) {
      if (typeof item === 'string' && item.trim()) {
        const canonical = resolveCanonicalLocalityId(item.trim());
        if (VALID_LOCALITY_IDS.has(canonical)) {
          collected.push(canonical);
        }
      }
    }
  }
  if (typeof obj['localityId'] === 'string' && obj['localityId'].trim()) {
    const canonical = resolveCanonicalLocalityId(obj['localityId'].trim());
    if (VALID_LOCALITY_IDS.has(canonical)) {
      collected.unshift(canonical);
    }
  }
  if (typeof obj['primaryLocalityId'] === 'string' && obj['primaryLocalityId'].trim()) {
    const canonical = resolveCanonicalLocalityId(obj['primaryLocalityId'].trim());
    if (VALID_LOCALITY_IDS.has(canonical)) {
      collected.unshift(canonical);
    }
  }
  if (collected.length > 0) {
    return [...new Set(collected)];
  }
  if (fallbackLocalityId === 'all') {
    const detected = detectGoaLocalities({
      title: textHintForAutoDetect.slice(0, 180),
      description: textHintForAutoDetect,
    });
    return detected.localityIds.length > 0 ? detected.localityIds : ['loc_in_ga'];
  }
  const canonicalFallback = resolveCanonicalLocalityId(fallbackLocalityId);
  return [VALID_LOCALITY_IDS.has(canonicalFallback) ? canonicalFallback : 'loc_in_ga'];
}

function inferPublicInfoContentType(obj: Record<string, unknown>): CmsContentType {
  const rawType = String(obj['contentType'] ?? obj['type'] ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (PUBLIC_INFO_CONTENT_TYPES.has(rawType as CmsContentType)) {
    return rawType as CmsContentType;
  }
  if (
    rawType === 'alert' ||
    rawType === 'advisory' ||
    typeof obj['severity'] === 'string' ||
    typeof obj['advisory'] === 'string'
  ) {
    return 'public_alert';
  }
  if (
    rawType === 'power' ||
    rawType === 'water' ||
    rawType === 'utility' ||
    rawType === 'service' ||
    rawType === 'outage' ||
    /water supply|power outage|feeder|electricity|road closure|ferry/i.test(
      `${String(obj['title'] ?? '')} ${String(obj['summary'] ?? '')}`
    )
  ) {
    return 'service_update';
  }
  if (rawType === 'community' || rawType === 'announcement') {
    return 'community_update';
  }
  return 'official_notice';
}

function inferCmsGuideContentType(obj: Record<string, unknown>): CmsContentType {
  const rawType = String(obj['contentType'] ?? obj['type'] ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (CMS_GUIDE_CONTENT_TYPES.has(rawType as CmsContentType)) {
    return rawType as CmsContentType;
  }
  if (rawType === 'story' || rawType === 'history_culture') return 'editorial_original';
  return 'local_guide';
}

function mapPublicInfoFeedCategory(
  obj: Record<string, unknown>,
  contentType: CmsContentType
): NewsCategory {
  const rawCat = String(obj['mappedFeedCategory'] ?? obj['category'] ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if ((NEWS_CATEGORIES as readonly string[]).includes(rawCat)) {
    return rawCat as NewsCategory;
  }
  const titleText = String(obj['title'] ?? '');
  const descText = `${String(obj['summary'] ?? '')} ${String(obj['body'] ?? '')}`;
  const detected = detectNewsCategory({ title: titleText, description: descText }).categoryId;
  if (detected !== 'local_news') return detected;
  if (contentType === 'public_alert' || contentType === 'official_notice') return 'government';
  if (contentType === 'service_update') return 'infrastructure';
  return 'local_news';
}

export function buildDiscoveryNewsDedupeKeys(input: {
  id?: unknown;
  sourceUrl?: unknown;
  canonicalUrl?: unknown;
  headline?: unknown;
  sourceName?: unknown;
}): string[] {
  const keys: string[] = [];
  const id = String(input.id ?? '').trim();
  if (id) keys.push(`news_id:${id}`);

  const rawUrl = String(input.canonicalUrl || input.sourceUrl || '').trim();
  if (rawUrl) {
    try {
      const u = new URL(rawUrl);
      for (const p of ['utm_source', 'utm_medium', 'utm_campaign', 'fbclid', 'gclid']) {
        u.searchParams.delete(p);
      }
      u.hash = '';
      const host = u.hostname.toLowerCase().replace(/^www\./, '');
      const path = u.pathname.replace(/\/+$/, '') || '/';
      keys.push(`news_url:${host}${path}${u.search}`);
    } catch {
      keys.push(`news_url:${rawUrl.toLowerCase()}`);
    }
  }

  const headline = normalizeSeedingText(String(input.headline ?? ''));
  const source = normalizeSeedingText(String(input.sourceName ?? ''));
  if (headline && source) {
    keys.push(`news_pub_title:${source}:${headline}`);
  }
  return keys;
}

export function buildDiscoveryExistingIndex(params: {
  businesses?: readonly BusinessProfile[];
  events?: readonly Record<string, unknown>[];
  cmsContent?: readonly Record<string, unknown>[];
  marketplaceListings?: readonly MarketplaceListing[];
  newsItems?: readonly Record<string, unknown>[];
}): DiscoveryExistingIndex {
  const localFavKeys = new Map<string, string>();
  for (const biz of params.businesses ?? []) {
    const label = `${biz.name} (${biz.localitySnapshot?.name || biz.localityId})`;
    for (const k of buildLocalFavDedupeKeys({
      id: biz.id,
      name: biz.name,
      localityId: biz.localityId,
      contactPhone: biz.contactPhone,
    })) {
      if (!localFavKeys.has(k)) localFavKeys.set(k, label);
    }
  }

  const eventKeys = new Map<string, string>();
  for (const evt of params.events ?? []) {
    const label = String(evt['name'] ?? evt['title'] ?? evt['id'] ?? 'Existing Event');
    for (const k of buildCmsEventSeriesDedupeKeys({
      id: evt['id'],
      name: evt['name'],
      title: evt['title'],
      typicalMonth: evt['typicalMonth'],
      startDateIso: evt['startDateIso'],
    })) {
      if (!eventKeys.has(k)) eventKeys.set(k, label);
    }
  }

  const cmsKeys = new Map<string, string>();
  for (const item of params.cmsContent ?? []) {
    const label = `${String(item['title'] ?? item['id'] ?? 'Existing Content')} [${String(
      item['contentType'] ?? 'cmsContent'
    )}]`;
    for (const k of buildCmsContentDedupeKeys({
      id: item['id'],
      title: item['title'],
      contentType: item['contentType'],
      primaryLocalityId: item['primaryLocalityId'],
      localityIds: item['localityIds'],
      sourceUrl: item['sourceUrl'],
    })) {
      if (!cmsKeys.has(k)) cmsKeys.set(k, label);
    }
  }

  const marketplaceKeys = new Map<string, string>();
  for (const item of params.marketplaceListings ?? []) {
    const label = `${item.title} (${item.localitySnapshot?.name || item.localityId})`;
    for (const k of buildMarketplaceDedupeKeys({
      id: item.id,
      title: item.title,
      localityId: item.localityId,
      priceInr: item.priceInr,
      isFree: item.isFree,
      description: item.description,
    })) {
      if (!marketplaceKeys.has(k)) marketplaceKeys.set(k, label);
    }
  }

  const newsKeys = new Map<string, string>();
  for (const item of params.newsItems ?? []) {
    const label = String(item['headline'] ?? item['title'] ?? item['id'] ?? 'Existing News');
    for (const k of buildDiscoveryNewsDedupeKeys({
      id: item['id'],
      sourceUrl: item['sourceUrl'],
      canonicalUrl: item['canonicalUrl'],
      headline: item['headline'] ?? item['title'],
      sourceName: item['sourceName'],
    })) {
      if (!newsKeys.has(k)) newsKeys.set(k, label);
    }
  }

  return { localFavKeys, eventKeys, cmsKeys, marketplaceKeys, newsKeys };
}

function emptySummary(): DiscoveryParseSummary {
  return {
    totalParsed: 0,
    readyCount: 0,
    duplicateCount: 0,
    errorCount: 0,
    byCollector: {
      local_faves: { total: 0, ready: 0, duplicate: 0, error: 0 },
      events: { total: 0, ready: 0, duplicate: 0, error: 0 },
      public_info: { total: 0, ready: 0, duplicate: 0, error: 0 },
      cms_content: { total: 0, ready: 0, duplicate: 0, error: 0 },
      marketplace: { total: 0, ready: 0, duplicate: 0, error: 0 },
      news: { total: 0, ready: 0, duplicate: 0, error: 0 },
    },
  };
}

/**
 * Parses either:
 * - A flat JSON array (single collector or mixed entities in auto mode)
 * - `{ items: [...] }`
 * - A structured multi-collector Goa bundle `{ local_faves: [...], events: [...], public_info: [...], cms_content: [...], marketplace: [...] }`
 */
export function parseDataDiscoveryJson(params: {
  rawJson: string;
  mode: DataCollectorMode;
  defaultLocalityId: string;
  existingIndex: DiscoveryExistingIndex;
}): DiscoveryParseResult {
  const summary = emptySummary();
  const trimmed = params.rawJson.trim();
  if (!trimmed) {
    return { error: 'Paste or upload a JSON file to discover and preview items.', rows: [], summary };
  }
  if (trimmed.length > 500_000) {
    return { error: 'JSON payload must be 500 KB or smaller.', rows: [], summary };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    return {
      error: `Invalid JSON: ${err instanceof Error ? err.message : 'parse error'}`,
      rows: [],
      summary,
    };
  }

  const queuedEntries: Array<{ collector: DataCollectorId; raw: unknown }> = [];

  if (Array.isArray(parsed)) {
    for (const item of parsed) {
      const obj = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
      const collector =
        params.mode === 'auto' ? classifyJsonRecordToCollector(obj) : params.mode;
      queuedEntries.push({ collector, raw: item });
    }
  } else if (parsed && typeof parsed === 'object') {
    const root = parsed as Record<string, unknown>;
    let matchedBundle = false;
    for (const group of BUNDLE_KEY_MAP) {
      for (const key of group.keys) {
        const val = root[key];
        if (Array.isArray(val) && val.length > 0) {
          matchedBundle = true;
          const collector = params.mode === 'auto' ? group.collector : params.mode;
          for (const entry of val) {
            queuedEntries.push({ collector, raw: entry });
          }
        }
      }
    }
    if (!matchedBundle && Array.isArray(root['items'])) {
      for (const item of root['items']) {
        const obj = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
        const collector =
          params.mode === 'auto' ? classifyJsonRecordToCollector(obj) : params.mode;
        queuedEntries.push({ collector, raw: item });
      }
    } else if (!matchedBundle) {
      const collector =
        params.mode === 'auto' ? classifyJsonRecordToCollector(root) : params.mode;
      if (
        typeof root['title'] === 'string' ||
        typeof root['name'] === 'string' ||
        typeof root['eventName'] === 'string'
      ) {
        queuedEntries.push({ collector, raw: root });
      }
    }
  }

  if (queuedEntries.length === 0) {
    return {
      error:
        'JSON must be an array of items, an object with "items", or a multi-collector bundle ({ local_faves, events, public_info, cms_content, marketplace }).',
      rows: [],
      summary,
    };
  }
  if (queuedEntries.length > 400) {
    return {
      error: 'Please import at most 400 items per discovery batch.',
      rows: [],
      summary,
    };
  }

  const batchKeysByCollector: Record<DataCollectorId, Map<string, string>> = {
    local_faves: new Map(),
    events: new Map(),
    public_info: new Map(),
    cms_content: new Map(),
    marketplace: new Map(),
    news: new Map(),
  };

  const rows: DiscoveryPreviewRow[] = queuedEntries.map((item, idx) =>
    normalizeDiscoveryEntry({
      collector: item.collector,
      entry: item.raw,
      index: idx,
      defaultLocalityId: params.defaultLocalityId,
      existingIndex: params.existingIndex,
      batchKeysByCollector,
    })
  );

  for (const row of rows) {
    summary.totalParsed += 1;
    summary.byCollector[row.collector].total += 1;
    if (row.status === 'ready') {
      summary.readyCount += 1;
      summary.byCollector[row.collector].ready += 1;
    } else if (row.status === 'duplicate') {
      summary.duplicateCount += 1;
      summary.byCollector[row.collector].duplicate += 1;
    } else {
      summary.errorCount += 1;
      summary.byCollector[row.collector].error += 1;
    }
  }

  return { error: null, rows, summary };
}

function normalizeDiscoveryEntry(params: {
  collector: DataCollectorId;
  entry: unknown;
  index: number;
  defaultLocalityId: string;
  existingIndex: DiscoveryExistingIndex;
  batchKeysByCollector: Record<DataCollectorId, Map<string, string>>;
}): DiscoveryPreviewRow {
  const { collector, entry, index, defaultLocalityId, existingIndex, batchKeysByCollector } = params;
  const meta = COLLECTOR_META_MAP.get(collector)!;
  const obj = entry && typeof entry === 'object' && !Array.isArray(entry)
    ? (entry as Record<string, unknown>)
    : {};
  const explicitId =
    typeof obj['id'] === 'string' && obj['id'].trim().length >= 3 ? obj['id'].trim() : undefined;
  const fallbackLoc =
    defaultLocalityId === 'all' ? 'loc_in_ga_sg_ponda' : resolveCanonicalLocalityId(defaultLocalityId);

  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
    return {
      rowKey: `${collector}_${index}`,
      index,
      collector,
      collectorLabel: meta.shortLabel,
      subTypeLabel: 'Invalid',
      title: `Row #${index + 1}`,
      localityIds: [],
      localityDisplay: '—',
      categoryLabel: '—',
      status: 'error',
      valid: false,
      error: 'Item must be a JSON object.',
      explicitId,
      dedupeKeys: [],
      rawEntry: obj,
    };
  }

  try {
    if (collector === 'local_faves') {
      const hintText = `${String(obj['name'] ?? obj['title'] ?? '')} ${String(
        obj['address'] ?? ''
      )} ${String(obj['serviceAreaText'] ?? '')} ${String(obj['description'] ?? '')}`;
      const localityIds = resolveItemLocalities(obj, defaultLocalityId, hintText);
      const profile = buildLocalFavBusinessProfileLocal({
        id: explicitId,
        ownerId: 'staff_preview',
        name: obj['name'] ?? obj['title'],
        category: obj['category'] ?? 'local_professionals',
        description: obj['description'] ?? obj['summary'],
        serviceAreaText: obj['serviceAreaText'] ?? obj['address'],
        address: obj['address'],
        services: obj['services'],
        localityId: localityIds[0] ?? fallbackLoc,
        contactPhone: obj['contactPhone'] ?? obj['phone'],
        websiteUrl: obj['websiteUrl'],
        openingHours: obj['openingHours'] ?? obj['hours'],
        logoUrl: obj['logoUrl'],
        coverUrl: obj['coverUrl'],
        isVerified: obj['isVerified'],
        status: obj['status'],
      });
      const dedupeKeys = buildLocalFavDedupeKeys({
        id: explicitId,
        name: profile.name,
        localityId: profile.localityId,
        contactPhone: profile.contactPhone,
      });
      const dup = findDuplicateMatch(
        dedupeKeys,
        existingIndex.localFavKeys,
        batchKeysByCollector.local_faves
      );
      if (!dup) {
        const label = `row #${index + 1} (${profile.name})`;
        for (const k of dedupeKeys) batchKeysByCollector.local_faves.set(k, label);
      }
      return {
        rowKey: `${collector}_${index}`,
        index,
        collector,
        collectorLabel: meta.shortLabel,
        subTypeLabel: 'business',
        title: profile.name,
        localityIds: [profile.localityId],
        localityDisplay: profile.localitySnapshot?.name || formatLocalityIdsLabel([profile.localityId]),
        categoryLabel: profile.category,
        status: dup ? 'duplicate' : 'ready',
        valid: true,
        duplicateOf: dup?.matchedLabel,
        duplicateSource: dup?.source,
        explicitId,
        dedupeKeys,
        rawEntry: obj,
        localFavProfile: profile,
      };
    }

    if (collector === 'events') {
      const hintText = `${String(obj['name'] ?? obj['title'] ?? '')} ${String(
        obj['venue'] ?? ''
      )} ${String(obj['description'] ?? '')}`;
      const localityIds = resolveItemLocalities(obj, defaultLocalityId, hintText);
      const normalized = buildCmsEventSeriesRecordLocal({
        ...obj,
        id: explicitId,
        localityIds,
        createdBy: 'staff_preview',
      });
      const dedupeKeys = buildCmsEventSeriesDedupeKeys({
        id: explicitId ?? normalized.series.id,
        name: normalized.series.name,
        typicalMonth: normalized.series.typicalMonth,
        startDateIso: normalized.occurrence?.startDateIso,
      });
      const dup = findDuplicateMatch(
        dedupeKeys,
        existingIndex.eventKeys,
        batchKeysByCollector.events
      );
      if (!dup) {
        const label = `row #${index + 1} (${normalized.series.name})`;
        for (const k of dedupeKeys) batchKeysByCollector.events.set(k, label);
      }
      return {
        rowKey: `${collector}_${index}`,
        index,
        collector,
        collectorLabel: meta.shortLabel,
        subTypeLabel: normalized.series.recurrencePattern,
        title: normalized.series.name,
        localityIds: normalized.series.localityIds,
        localityDisplay: formatLocalityIdsLabel(normalized.series.localityIds),
        categoryLabel: normalized.series.category,
        status: dup ? 'duplicate' : 'ready',
        valid: true,
        duplicateOf: dup?.matchedLabel,
        duplicateSource: dup?.source,
        explicitId,
        dedupeKeys,
        rawEntry: obj,
        eventRaw: { ...obj, ...(explicitId ? { id: explicitId } : {}), localityIds },
        eventSummary: {
          id: normalized.series.id,
          name: normalized.series.name,
          category: normalized.series.category,
          typicalMonth: normalized.series.typicalMonth,
          startDateIso: normalized.occurrence?.startDateIso ?? null,
        },
      };
    }

    if (collector === 'marketplace') {
      const hintText = `${String(obj['title'] ?? '')} ${String(obj['description'] ?? '')}`;
      const localityIds = resolveItemLocalities(obj, defaultLocalityId, hintText);
      const listing = buildSeededMarketplaceListingLocal({
        id: explicitId,
        sellerId: 'staff_preview',
        sellerName:
          typeof obj['sellerName'] === 'string' ? obj['sellerName'] : 'Goa Connect Local Seller',
        title: obj['title'] ?? obj['name'],
        description: obj['description'] ?? obj['summary'],
        category: obj['category'] ?? 'household',
        priceInr: obj['priceInr'],
        originalPriceInr: obj['originalPriceInr'],
        isFree: obj['isFree'],
        condition: obj['condition'],
        contactPreference: obj['contactPreference'],
        localityId: localityIds[0] ?? fallbackLoc,
        imageUrl: obj['imageUrl'],
        status: obj['status'],
      });
      const dedupeKeys = buildMarketplaceDedupeKeys({
        id: explicitId,
        title: listing.title,
        localityId: listing.localityId,
        priceInr: listing.priceInr,
        isFree: listing.isFree,
        description: listing.description,
      });
      const dup = findDuplicateMatch(
        dedupeKeys,
        existingIndex.marketplaceKeys,
        batchKeysByCollector.marketplace
      );
      if (!dup) {
        const label = `row #${index + 1} (${listing.title})`;
        for (const k of dedupeKeys) batchKeysByCollector.marketplace.set(k, label);
      }
      return {
        rowKey: `${collector}_${index}`,
        index,
        collector,
        collectorLabel: meta.shortLabel,
        subTypeLabel: listing.isFree ? 'free_item' : `₹${listing.priceInr}`,
        title: listing.title,
        localityIds: [listing.localityId],
        localityDisplay: listing.localitySnapshot?.name || formatLocalityIdsLabel([listing.localityId]),
        categoryLabel: listing.category,
        status: dup ? 'duplicate' : 'ready',
        valid: true,
        duplicateOf: dup?.matchedLabel,
        duplicateSource: dup?.source,
        explicitId,
        dedupeKeys,
        rawEntry: obj,
        marketplaceListing: listing,
      };
    }

    if (collector === 'news') {
      const headline = String(obj['headline'] ?? obj['title'] ?? '').trim();
      const sourceUrl = String(obj['sourceUrl'] ?? obj['url'] ?? '').trim();
      const excerpt = String(obj['excerpt'] ?? obj['summary'] ?? obj['description'] ?? headline).trim();
      const sourceName = String(obj['sourceName'] ?? obj['publisherName'] ?? 'Goa Connect News').trim();

      if (!headline || headline.length < 4) {
        return {
          rowKey: `${collector}_${index}`,
          index,
          collector,
          collectorLabel: meta.shortLabel,
          subTypeLabel: 'News / Video',
          title: headline || `Row #${index + 1}`,
          localityIds: [params.defaultLocalityId],
          localityDisplay: formatLocalityIdsLabel([params.defaultLocalityId]),
          categoryLabel: 'news',
          status: 'error',
          valid: false,
          error: 'headline (or title) is required (min 4 chars).',
          explicitId,
          dedupeKeys: [],
          rawEntry: obj,
        };
      }
      if (!sourceUrl || !/^https?:\/\//i.test(sourceUrl)) {
        return {
          rowKey: `${collector}_${index}`,
          index,
          collector,
          collectorLabel: meta.shortLabel,
          subTypeLabel: 'News / Video',
          title: headline,
          localityIds: [params.defaultLocalityId],
          localityDisplay: formatLocalityIdsLabel([params.defaultLocalityId]),
          categoryLabel: 'news',
          status: 'error',
          valid: false,
          error: 'A valid http(s) sourceUrl (or url) is required.',
          explicitId,
          dedupeKeys: [],
          rawEntry: obj,
        };
      }

      const localityIds = resolveItemLocalities(
        obj,
        params.defaultLocalityId,
        `${headline} ${excerpt}`
      );
      const primaryLocalityId = localityIds[0] || params.defaultLocalityId || 'loc_in_ga';
      const locMeta = GOA_LOCALITIES_SEED.find((l) => l.id === primaryLocalityId);
      const localityAncestors = locMeta?.ancestors?.length
        ? [...locMeta.ancestors]
        : ['loc_in', 'loc_in_ga', primaryLocalityId];
      const ytId = extractYouTubeVideoId(sourceUrl);
      const rawThumb = String(obj['thumbnailUrl'] ?? obj['imageUrl'] ?? '').trim();
      const thumbnailUrl =
        rawThumb && /^https?:\/\//i.test(rawThumb)
          ? rawThumb
          : ytId
            ? buildYouTubeThumbnailUrl(ytId)
            : null;
      const rawCategory = String(obj['category'] ?? '').trim().toLowerCase();
      const validNewsCategories = new Set<string>(NEWS_CATEGORIES);
      const detected = detectNewsCategory({
        title: headline,
        description: excerpt,
        url: sourceUrl,
      });
      const category: NewsCategory = validNewsCategories.has(rawCategory)
        ? (rawCategory as NewsCategory)
        : (detected?.categoryId as NewsCategory) || 'goa_news';

      const publishedRaw = obj['sourcePublishedAt'] ?? obj['publishedAt'];
      const parsedDate =
        typeof publishedRaw === 'number' && Number.isFinite(publishedRaw)
          ? publishedRaw
          : typeof publishedRaw === 'string' && !Number.isNaN(Date.parse(publishedRaw))
            ? Date.parse(publishedRaw)
            : Date.now();

      const dedupeKeys = buildDiscoveryNewsDedupeKeys({
        id: explicitId,
        sourceUrl,
        headline,
        sourceName,
      });
      const existingMap = existingIndex.newsKeys ?? new Map<string, string>();
      const dup = findDuplicateMatch(dedupeKeys, existingMap, batchKeysByCollector.news);
      if (!dup) {
        const label = `row #${index + 1} (${headline})`;
        for (const k of dedupeKeys) batchKeysByCollector.news.set(k, label);
      }

      const newsPayload: DiscoveryNewsNormalizedPayload = {
        ...(explicitId ? { id: explicitId } : {}),
        headline,
        excerpt: excerpt.slice(0, 420),
        category,
        label: obj['label'] === 'official_update' ? 'official_update' : 'verified_news',
        sourceName,
        sourceUrl,
        canonicalUrl: sourceUrl,
        thumbnailUrl,
        localityId: primaryLocalityId,
        localityIds,
        localityAncestors,
        localitySnapshot: {
          id: primaryLocalityId,
          name: locMeta?.name ?? formatLocalityIdsLabel([primaryLocalityId]),
          level: locMeta?.level ?? 'state',
        },
        sourcePublishedAt: parsedDate,
        ...(obj['isBreaking'] === true ? { isBreaking: true } : {}),
        ...(typeof obj['importance'] === 'string' ? { importance: obj['importance'] } : {}),
      };

      return {
        rowKey: `${collector}_${index}`,
        index,
        collector,
        collectorLabel: meta.shortLabel,
        subTypeLabel: ytId ? 'YouTube Video' : 'News Article',
        title: headline,
        localityIds,
        localityDisplay: formatLocalityIdsLabel(localityIds),
        categoryLabel: category,
        status: dup ? 'duplicate' : 'ready',
        valid: true,
        duplicateOf: dup?.matchedLabel,
        duplicateSource: dup?.source,
        explicitId,
        dedupeKeys,
        rawEntry: obj,
        newsPayload,
      };
    }

    // public_info OR cms_content -> unified cmsContent record
    const rawTitle = String(obj['title'] ?? obj['name'] ?? '').trim();
    if (rawTitle.length < 3) {
      throw new Error('Title/name must be at least 3 characters.');
    }
    const contentType =
      collector === 'public_info'
        ? inferPublicInfoContentType(obj)
        : inferCmsGuideContentType(obj);
    const summaryText = String(obj['summary'] ?? obj['advisory'] ?? '').trim();
    const bodyText = String(
      obj['body'] ?? obj['description'] ?? obj['content'] ?? obj['text'] ?? summaryText
    ).trim();
    if (bodyText.length < 10) {
      throw new Error('Description/body must be at least 10 characters.');
    }
    const localityIds = resolveItemLocalities(
      obj,
      defaultLocalityId,
      `${rawTitle} ${summaryText} ${bodyText}`
    );
    const mappedFeedCategory = mapPublicInfoFeedCategory(obj, contentType);
    const rawLang = String(obj['language'] ?? 'en').trim() as SupportedLanguage;
    const language: SupportedLanguage = VALID_LANGUAGES.has(rawLang) ? rawLang : 'en';
    const sourceUrl =
      typeof obj['sourceUrl'] === 'string' && obj['sourceUrl'].trim()
        ? obj['sourceUrl'].trim()
        : null;
    if (sourceUrl) {
      const parsedUrl = new URL(sourceUrl);
      if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
        throw new Error('sourceUrl must use http:// or https://');
      }
    }
    const department =
      typeof obj['department'] === 'string' && obj['department'].trim()
        ? obj['department'].trim()
        : typeof obj['agencyName'] === 'string' && obj['agencyName'].trim()
          ? obj['agencyName'].trim()
          : null;
    const referenceNumber =
      typeof obj['referenceNumber'] === 'string' && obj['referenceNumber'].trim()
        ? obj['referenceNumber'].trim()
        : null;
    const helpline =
      typeof obj['helpline'] === 'string' && obj['helpline'].trim()
        ? obj['helpline'].trim()
        : typeof obj['contactPhone'] === 'string' && obj['contactPhone'].trim()
          ? obj['contactPhone'].trim()
          : null;
    const severity =
      typeof obj['severity'] === 'string' && obj['severity'].trim()
        ? obj['severity'].trim()
        : null;
    const sourceAttribution =
      typeof obj['sourceAttribution'] === 'string' && obj['sourceAttribution'].trim()
        ? obj['sourceAttribution'].trim()
        : department ?? (collector === 'public_info' ? 'Goa Public Info Desk' : 'Goa Connect Editorial');

    const cmsPayload: DiscoveryCmsNormalizedPayload = {
      id: explicitId,
      title: rawTitle.slice(0, 180),
      contentType,
      mappedFeedCategory,
      language,
      summary: (summaryText || bodyText).slice(0, 500),
      body: bodyText.slice(0, 15000),
      primaryLocalityId: localityIds[0] ?? 'loc_in_ga',
      localityIds,
      sourceAttribution,
      sourceUrl,
      department,
      referenceNumber,
      helpline,
      severity,
      verificationChecklist: {
        sourceCrossChecked: true,
        localityConfirmed: true,
        safetyReviewed: true,
      },
    };

    const dedupeKeys = buildCmsContentDedupeKeys({
      id: explicitId,
      title: cmsPayload.title,
      contentType: cmsPayload.contentType,
      primaryLocalityId: cmsPayload.primaryLocalityId,
      localityIds: cmsPayload.localityIds,
      sourceUrl: cmsPayload.sourceUrl,
    });
    const dup = findDuplicateMatch(
      dedupeKeys,
      existingIndex.cmsKeys,
      batchKeysByCollector[collector]
    );
    if (!dup) {
      const label = `row #${index + 1} (${cmsPayload.title})`;
      for (const k of dedupeKeys) batchKeysByCollector[collector].set(k, label);
    }

    return {
      rowKey: `${collector}_${index}`,
      index,
      collector,
      collectorLabel: meta.shortLabel,
      subTypeLabel: contentType,
      title: cmsPayload.title,
      localityIds: cmsPayload.localityIds,
      localityDisplay: formatLocalityIdsLabel(cmsPayload.localityIds),
      categoryLabel: cmsPayload.mappedFeedCategory,
      status: dup ? 'duplicate' : 'ready',
      valid: true,
      duplicateOf: dup?.matchedLabel,
      duplicateSource: dup?.source,
      explicitId,
      dedupeKeys,
      rawEntry: obj,
      cmsPayload,
    };
  } catch (err) {
    return {
      rowKey: `${collector}_${index}`,
      index,
      collector,
      collectorLabel: meta.shortLabel,
      subTypeLabel: 'Error',
      title: String(obj['title'] ?? obj['name'] ?? `Row #${index + 1}`),
      localityIds: [],
      localityDisplay: '—',
      categoryLabel: '—',
      status: 'error',
      valid: false,
      error: err instanceof Error ? err.message : 'Validation failed',
      explicitId,
      dedupeKeys: [],
      rawEntry: obj,
    };
  }
}

export function buildDiscoverySampleJson(mode: DataCollectorMode): string {
  const localFavesSample: Array<Record<string, unknown>> = [
    {
      collector: 'local_faves',
      name: 'Bondla Wildlife Sanctuary',
      category: 'parks_zoos' satisfies BusinessCategory,
      localityId: 'loc_in_ga_sg_ponda',
      address: 'Usgao-Ganjem, Ponda Taluka, South Goa',
      description: 'Goa eco-tourism zoo, botanical garden, deer safari park, and nature trails near Usgao.',
      openingHours: '9:00 AM - 5:00 PM (Closed Mondays)',
      services: ['Zoo', 'Deer Safari', 'Nature Trails'],
    },
    {
      collector: 'local_faves',
      name: 'Confeitaria 31 de Janeiro',
      category: 'restaurants' satisfies BusinessCategory,
      localityId: 'loc_in_ga_ng_panaji',
      address: 'Fontainhas Latin Quarter, Panaji, North Goa',
      description: 'Historic wood-fired Goan bakery famous for bebinca, bolinhas, and patty snacks.',
      openingHours: '8:30 AM - 7:30 PM',
      services: ['Bakery', 'Goan Sweets', 'Takeaway'],
    },
  ];

  const eventsSample: Array<Record<string, unknown>> = [
    {
      collector: 'events',
      name: 'Ponda Shigmo Cultural Float Parade',
      category: 'festivals',
      recurrencePattern: 'annual_lunar',
      typicalMonth: 3,
      startDateIso: '2026-03-18',
      localityId: 'loc_in_ga_sg_ponda',
      venue: 'Tisk Ponda Main Junction',
      description: 'Traditional Romta Mel, folk dances, and illuminated mythology floats in Ponda.',
    },
  ];

  const publicInfoSample: Array<Record<string, unknown>> = [
    {
      collector: 'public_info',
      contentType: 'service_update',
      title: 'Planned 11kV Feeder Maintenance — Ponda & Farmagudi',
      summary: 'Electricity Department shutdown between 9:00 AM and 1:00 PM on Sunday for pre-monsoon line clearing.',
      body: 'Goa Electricity Department has scheduled preventive 11kV feeder maintenance across Ponda Town, Curti, and Farmagudi Hill from 09:00 to 13:00.',
      localityId: 'loc_in_ga_sg_ponda',
      mappedFeedCategory: 'infrastructure',
      department: 'Electricity Department Goa (Division VII)',
      referenceNumber: 'EDG/PND/2026/114',
      helpline: '1912',
    },
    {
      collector: 'public_info',
      contentType: 'public_alert',
      title: 'High Tide & Rough Sea Advisory — Calangute to Baga',
      summary: 'Lifeguard agencies advise caution near rocky headlands during peak evening high tide.',
      body: 'Beach safety teams have posted red flags near rocky stretches from Calangute to Baga until 8:00 PM today due to swell surge.',
      localityId: 'loc_in_ga_ng_calangute',
      mappedFeedCategory: 'government',
      department: 'Goa Coastal Safety & Disaster Management',
      severity: 'advisory',
    },
  ];

  const cmsContentSample: Array<Record<string, unknown>> = [
    {
      collector: 'cms_content',
      contentType: 'local_guide',
      title: 'Fontainhas Heritage Walk & Morning Bakery Trail',
      summary: 'Self-guided walking loop covering St. Sebastian Chapel, Wishing Well, and historic bakeries.',
      body: 'Start early before 9 AM near Mala Lake, walk south along Rua 31 de Janeiro, stop for warm pao, and continue past Sao Tome Chapel.',
      localityId: 'loc_in_ga_ng_panaji',
      mappedFeedCategory: 'tourism',
    },
  ];

  const marketplaceSample: Array<Record<string, unknown>> = [
    {
      collector: 'marketplace',
      title: 'Solid Teak Veranda Balcao Chair (Pair)',
      description: 'Restored Goan teak veranda chairs with woven cane seats in good condition.',
      category: 'furniture',
      priceInr: 7500,
      condition: 'good',
      localityId: 'loc_in_ga_sg_margao',
    },
  ];

  const newsSample: Array<Record<string, unknown>> = [
    {
      collector: 'news',
      headline: 'New Panaji–Ponda Electric Shuttle Service Launched',
      excerpt: 'KTCL introduces 12 daily low-floor electric shuttle trips linking Panaji KTC stand with Ponda bus stand.',
      sourceUrl: 'https://example.com/goa/ktcl-electric-shuttle-panaji-ponda',
      sourceName: 'Goa Connect News',
      category: 'roads',
      localityId: 'loc_in_ga_sg_ponda',
      isBreaking: false,
    },
    {
      collector: 'news',
      headline: 'Goa Coastal Sunset Walk & Monsoon Safety Briefing',
      excerpt: 'Video report on beach safety advisories across North Goa.',
      sourceUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      sourceName: 'Prudent Media',
      category: 'local_news',
      localityId: 'loc_in_ga_ng_panaji',
    },
  ];

  if (mode === 'local_faves') return JSON.stringify(localFavesSample, null, 2);
  if (mode === 'events') return JSON.stringify(eventsSample, null, 2);
  if (mode === 'public_info') return JSON.stringify(publicInfoSample, null, 2);
  if (mode === 'cms_content') return JSON.stringify(cmsContentSample, null, 2);
  if (mode === 'marketplace') return JSON.stringify(marketplaceSample, null, 2);
  if (mode === 'news') return JSON.stringify(newsSample, null, 2);

  return JSON.stringify(
    {
      local_faves: localFavesSample,
      events: eventsSample,
      public_info: publicInfoSample,
      cms_content: cmsContentSample,
      marketplace: marketplaceSample,
      news: newsSample,
    },
    null,
    2
  );
}

/**
 * Helper to avoid unused import warnings if tests reference normalizeSeedingText cleanly.
 */
export function normalizeDiscoveryTitleKey(title: string): string {
  return normalizeSeedingText(title);
}
