import {
  GOA_LOCALITIES_SEED,
  NEWS_CATEGORIES,
  NEWS_CATEGORY_LABELS,
  formatIndianDateTime,
  type EventCategory,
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
  { value: 'tourism', label: NEWS_CATEGORY_LABELS.tourism },
  { value: 'food', label: NEWS_CATEGORY_LABELS.food },
  { value: 'environment', label: NEWS_CATEGORY_LABELS.environment },
  { value: 'business', label: NEWS_CATEGORY_LABELS.business },
  { value: 'agriculture', label: NEWS_CATEGORY_LABELS.agriculture },
  { value: 'sports', label: NEWS_CATEGORY_LABELS.sports },
  { value: 'events', label: NEWS_CATEGORY_LABELS.events },
];

export const NEWS_ONBOARDING_CATEGORIES: Array<{ value: NewsCategory; label: string }> = [
  { value: 'local_news', label: 'Local News' },
  { value: 'government', label: 'Politics' },
  { value: 'business', label: 'Business' },
  { value: 'goa_news', label: 'Goa News / Crime' },
  { value: 'education', label: 'Education' },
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
