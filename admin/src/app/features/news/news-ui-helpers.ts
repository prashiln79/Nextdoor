import {
  GOA_LOCALITIES_SEED,
  NEWS_CATEGORIES,
  formatIndianDateTime,
  type NewsCategory,
  type PublisherSourceType,
  type PublisherType,
} from '../../shared';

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
  { value: 'goa_news', label: 'Goa News' },
  { value: 'local_news', label: 'Local News' },
  { value: 'government', label: 'Politics & Government' },
  { value: 'infrastructure', label: 'Infrastructure' },
  { value: 'roads', label: 'Roads & Transport' },
  { value: 'education', label: 'Education' },
  { value: 'tourism', label: 'Tourism' },
  { value: 'environment', label: 'Environment & Weather' },
  { value: 'business', label: 'Business' },
  { value: 'agriculture', label: 'Agriculture' },
  { value: 'sports', label: 'Sports' },
  { value: 'events', label: 'Events & Entertainment' },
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
