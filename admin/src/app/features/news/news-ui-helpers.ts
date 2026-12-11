import {
  GOA_LOCALITIES_SEED,
  NEWS_CATEGORIES,
  formatIndianDateTime,
  type NewsCategory,
} from '../../shared';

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
