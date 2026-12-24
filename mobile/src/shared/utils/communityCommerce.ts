import {
  MARKETPLACE_LISTING_EXPIRY_DAYS,
  type BusinessCategory,
} from '../constants/enums';
import { GOA_LOCALITIES_SEED } from '../constants/goaLocalitiesSeed';
import type {
  BusinessProfile,
  MarketplaceListing,
  TimestampMillis,
} from '../types/models';

export const GOA_LOCALITY_COORDS: Record<string, [number, number]> = {
  loc_in_ga: [15.4909, 73.8278],
  loc_in_ga_ng: [15.55, 73.81],
  loc_in_ga_sg: [15.27, 74.05],
  loc_in_ga_kv: [15.24, 74.12],
  loc_in_ga_sg_ponda: [15.4034, 74.0152],
  loc_in_ga_sg_ponda_ponda_town: [15.4034, 74.0152],
  loc_in_ga_ng_tiswadi: [15.4909, 73.8278],
  loc_in_ga_ng_tiswadi_panaji: [15.4909, 73.8278],
  loc_in_ga_ng_bardez: [15.5553, 73.8112],
  loc_in_ga_ng_bardez_mapusa: [15.5916, 73.809],
  loc_in_ga_sg_salcete: [15.2736, 73.9581],
  loc_in_ga_sg_salcete_margao: [15.2736, 73.9581],
  loc_in_ga_sg_mormugao: [15.3982, 73.8113],
  loc_in_ga_sg_mormugao_vasco: [15.3982, 73.8113],
  loc_in_ga_ng_pernem: [15.722, 73.797],
  loc_in_ga_ng_bicholim: [15.599, 73.946],
  loc_in_ga_ng_sattari: [15.533, 74.133],
  loc_in_ga_sg_quepem: [15.212, 74.072],
  loc_in_ga_sg_sanguem: [15.228, 74.152],
  loc_in_ga_sg_canacona: [15.018, 74.045],
  loc_in_ga_sg_dharbandora: [15.41, 74.16],
};

const localityById = new Map(GOA_LOCALITIES_SEED.map((loc) => [loc.id, loc]));

function resolveLocalityCoords(localityId: string): [number, number] | null {
  if (GOA_LOCALITY_COORDS[localityId]) return GOA_LOCALITY_COORDS[localityId];
  const node = localityById.get(localityId);
  if (!node) return null;
  for (let i = node.ancestors.length - 1; i >= 0; i--) {
    const ancestorId = node.ancestors[i];
    if (GOA_LOCALITY_COORDS[ancestorId]) {
      return GOA_LOCALITY_COORDS[ancestorId];
    }
  }
  return null;
}

export function estimateLocalityDistanceKm(
  fromLocalityId: string,
  toLocalityId: string
): number | null {
  if (!fromLocalityId || !toLocalityId) return null;
  if (fromLocalityId === toLocalityId) return 0;
  const a = resolveLocalityCoords(fromLocalityId);
  const b = resolveLocalityCoords(toLocalityId);
  if (!a || !b) return null;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b[0] - a[0]);
  const dLon = toRad(b[1] - a[1]);
  const sinLat = Math.sin(dLat / 2);
  const sinLon = Math.sin(dLon / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * sinLon * sinLon;
  return Math.round(2 * 6371 * Math.asin(Math.sqrt(h)) * 10) / 10;
}

export function computeDefaultListingExpiry(
  createdAtMs: TimestampMillis,
  days: number = MARKETPLACE_LISTING_EXPIRY_DAYS
): TimestampMillis {
  return createdAtMs + Math.max(1, days) * 86_400_000;
}

export function isMarketplaceListingExpired(
  listing: Pick<MarketplaceListing, 'expiresAt'>,
  nowMs: number = Date.now()
): boolean {
  return (
    typeof listing.expiresAt === 'number' &&
    listing.expiresAt > 0 &&
    listing.expiresAt <= nowMs
  );
}

export function getMarketplaceDiscountPercent(
  listing: Pick<MarketplaceListing, 'priceInr' | 'originalPriceInr' | 'isFree'>
): number {
  if (listing.isFree || listing.priceInr <= 0) return 0;
  const orig = listing.originalPriceInr;
  if (typeof orig !== 'number' || !Number.isFinite(orig) || orig <= listing.priceInr) {
    return 0;
  }
  return Math.max(1, Math.round(((orig - listing.priceInr) / orig) * 100));
}

export function isDiscountedListing(
  listing: Pick<MarketplaceListing, 'priceInr' | 'originalPriceInr' | 'isFree'>
): boolean {
  return getMarketplaceDiscountPercent(listing) > 0;
}

export interface MarketplaceFilterOptions {
  tab: 'all' | 'mine' | 'saved';
  currentUserId?: string | null;
  savedIds?: Set<string>;
  searchText?: string;
  category?: string;
  freeOnly?: boolean;
  discountedOnly?: boolean;
  distanceKm?: number | 'all';
  minPriceInr?: number | null;
  maxPriceInr?: number | null;
  includeExpired?: boolean;
  sortBy?: 'relevant' | 'newest' | 'price_asc' | 'price_desc' | 'nearest';
  activeLocalityId: string;
  nowMs?: number;
}

export function filterAndSortMarketplaceListings(
  listings: MarketplaceListing[],
  options: MarketplaceFilterOptions
): MarketplaceListing[] {
  const nowMs = options.nowMs ?? Date.now();
  const needle = (options.searchText ?? '').trim().toLowerCase();
  const cat = options.category ?? 'all';
  const savedIds = options.savedIds ?? new Set<string>();
  const activeLoc = options.activeLocalityId;

  const filtered = listings.filter((item) => {
    if (item.status === 'removed') return false;

    if (options.tab === 'mine') {
      if (!options.currentUserId || item.sellerId !== options.currentUserId) {
        return false;
      }
    } else {
      if (options.tab === 'saved' && !savedIds.has(item.id)) {
        return false;
      }
      if (!options.includeExpired && isMarketplaceListingExpired(item, nowMs)) {
        return false;
      }
    }

    if (needle) {
      const hay = `${item.title} ${item.description} ${item.category} ${item.localitySnapshot?.name ?? ''} ${item.sellerSnapshot?.displayName ?? ''}`.toLowerCase();
      if (!hay.includes(needle)) return false;
    }

    if (cat !== 'all' && item.category !== cat) return false;
    if (options.freeOnly && !item.isFree && item.priceInr > 0) return false;
    if (options.discountedOnly && !isDiscountedListing(item)) return false;

    if (typeof options.minPriceInr === 'number' && item.priceInr < options.minPriceInr) {
      return false;
    }
    if (typeof options.maxPriceInr === 'number' && item.priceInr > options.maxPriceInr) {
      return false;
    }

    if (
      options.distanceKm !== undefined &&
      options.distanceKm !== 'all' &&
      activeLoc !== 'loc_in_ga'
    ) {
      const km = estimateLocalityDistanceKm(activeLoc, item.localityId);
      if (km !== null && km > options.distanceKm) return false;
    }

    return true;
  });

  const sortBy = options.sortBy ?? 'relevant';
  return [...filtered].sort((a, b) => {
    if (sortBy === 'newest') return b.createdAt - a.createdAt;
    if (sortBy === 'price_asc') return a.priceInr - b.priceInr;
    if (sortBy === 'price_desc') return b.priceInr - a.priceInr;
    if (sortBy === 'nearest') {
      const da = estimateLocalityDistanceKm(activeLoc, a.localityId) ?? 999;
      const db = estimateLocalityDistanceKm(activeLoc, b.localityId) ?? 999;
      return da !== db ? da - db : b.createdAt - a.createdAt;
    }
    const aSameLoc = a.localityId === activeLoc ? 1 : 0;
    const bSameLoc = b.localityId === activeLoc ? 1 : 0;
    if (aSameLoc !== bSameLoc) return bSameLoc - aSameLoc;
    const aDiscount = isDiscountedListing(a) ? 1 : 0;
    const bDiscount = isDiscountedListing(b) ? 1 : 0;
    if (aDiscount !== bDiscount) return bDiscount - aDiscount;
    return b.createdAt - a.createdAt;
  });
}

export function isBusinessVerified(
  business: Pick<BusinessProfile, 'isVerified' | 'verificationStatus'>
): boolean {
  if (business.isVerified !== true) return false;
  if (business.verificationStatus && business.verificationStatus !== 'verified') {
    return false;
  }
  return true;
}

export function isBusinessClaimed(
  business: Pick<BusinessProfile, 'claimedStatus' | 'claimedBy'>
): boolean {
  return business.claimedStatus === 'claimed' || Boolean(business.claimedBy);
}

export function canUserRecommendBusiness(
  business: Pick<
    BusinessProfile,
    'ownerId' | 'claimedBy' | 'authorizedRepresentatives' | 'status'
  >,
  userId: string | null | undefined
): boolean {
  if (!userId || business.status !== 'active') return false;
  if (business.ownerId === userId || business.claimedBy === userId) return false;
  if ((business.authorizedRepresentatives ?? []).includes(userId)) return false;
  return true;
}

export function canUserManageBusiness(
  business: Pick<
    BusinessProfile,
    'ownerId' | 'claimedBy' | 'authorizedRepresentatives'
  >,
  userId: string | null | undefined
): boolean {
  if (!userId) return false;
  return (
    business.ownerId === userId ||
    business.claimedBy === userId ||
    (business.authorizedRepresentatives ?? []).includes(userId)
  );
}

export function computeBusinessProfileQualityScore(
  business: BusinessProfile
): number {
  let points = 0;
  const maxPoints = 10;
  if (business.name?.trim().length >= 3) points += 1;
  if (business.description?.trim().length >= 30) points += 1.5;
  if (business.logoUrl) points += 1;
  if (business.coverUrl) points += 1;
  if ((business.gallery?.length ?? 0) > 0) points += 1;
  if (business.address?.trim()) points += 1;
  if (business.contactPhone?.trim() || business.websiteUrl?.trim()) points += 1;
  if (business.openingHours?.trim()) points += 1;
  if ((business.services?.length ?? 0) > 0) points += 1;
  if (isBusinessVerified(business)) points += 0.5;
  return Math.min(1, Number((points / maxPoints).toFixed(3)));
}

/**
 * Multi-factor organic ranking considering:
 *  - genuine recommendations (logarithmic scale to avoid raw-count dominance)
 *  - locality relevance
 *  - recency
 *  - profile completeness/quality
 *  - verification trust
 * Paid placements never affect organic ranking.
 */
export function computeBusinessDiscoveryScore(
  business: BusinessProfile,
  activeLocalityId: string,
  nowMs: number = Date.now()
): number {
  if (business.status !== 'active') return -1;

  const faveCount = Math.max(0, business.recommendationCount || 0);
  const recommendationFactor = Math.log10(faveCount + 1) * 4.5;

  let localityFactor = 0;
  if (business.localityId === activeLocalityId) {
    localityFactor = 4;
  } else if (
    activeLocalityId !== 'loc_in_ga' &&
    (business.localityAncestors ?? []).includes(activeLocalityId)
  ) {
    localityFactor = 2.5;
  } else {
    const activeNode = localityById.get(activeLocalityId);
    if (
      activeNode &&
      activeNode.ancestors.some((anc) =>
        (business.localityAncestors ?? []).includes(anc)
      )
    ) {
      localityFactor = 1.25;
    }
  }

  const ageDays = Math.max(0, (nowMs - (business.createdAt || nowMs)) / 86_400_000);
  const recencyFactor = Math.exp(-ageDays / 35) * 2.5;

  const qualityFactor = computeBusinessProfileQualityScore(business) * 3.0;
  const trustFactor =
    (isBusinessVerified(business) ? 1.5 : 0) +
    (isBusinessClaimed(business) ? 0.75 : 0);

  return Number(
    (
      recommendationFactor +
      localityFactor +
      recencyFactor +
      qualityFactor +
      trustFactor
    ).toFixed(4)
  );
}

export type BusinessDiscoverySectionKey =
  | 'popular_locality'
  | 'most_recommended'
  | 'home_services'
  | 'restaurants_cafes'
  | 'health_clinics'
  | 'shops'
  | 'mechanics_auto'
  | 'professional_services'
  | 'recently_added';

export interface BusinessDiscoverySection {
  key: BusinessDiscoverySectionKey;
  title: string;
  subtitle: string;
  categories?: BusinessCategory[];
  businesses: BusinessProfile[];
}

export const BUSINESS_DISCOVERY_SECTION_DEFS: Array<{
  key: BusinessDiscoverySectionKey;
  title: string;
  subtitle: string;
  categories?: BusinessCategory[];
}> = [
  {
    key: 'popular_locality',
    title: 'Popular in your locality',
    subtitle: 'Top organic businesses ranked by locality fit, Faves, quality & recency',
  },
  {
    key: 'most_recommended',
    title: 'Most recommended',
    subtitle: 'Businesses neighbours vouch for across Goa',
  },
  {
    key: 'home_services',
    title: 'Home services',
    subtitle: 'Plumbers, electricians, repairs & household specialists',
    categories: ['home_services', 'electricians', 'plumbers'],
  },
  {
    key: 'restaurants_cafes',
    title: 'Restaurants and cafes',
    subtitle: 'Neighbourhood eateries, bakeries & Goan kitchens',
    categories: ['restaurants'],
  },
  {
    key: 'health_clinics',
    title: 'Health and clinics',
    subtitle: 'Clinics, pharmacies, dentists & wellness practices',
    categories: ['healthcare'],
  },
  {
    key: 'shops',
    title: 'Shops',
    subtitle: 'Local stores, markets, hardware & boutiques',
    categories: ['shops'],
  },
  {
    key: 'mechanics_auto',
    title: 'Mechanics and automobile services',
    subtitle: 'Garages, servicing, tyre & two-wheeler workshops',
    categories: ['mechanics'],
  },
  {
    key: 'professional_services',
    title: 'Professional services',
    subtitle: 'Lawyers, accountants, travel operators & local specialists',
    categories: ['local_professionals', 'travel_operators', 'hotels'],
  },
  {
    key: 'recently_added',
    title: 'Recently added',
    subtitle: 'Newly listed local businesses in Goa',
  },
];

export function matchesLocalityScope(
  item: Pick<BusinessProfile, 'localityId' | 'localityAncestors'>,
  activeLocalityId: string
): boolean {
  if (!activeLocalityId || activeLocalityId === 'loc_in_ga') return true;
  if (item.localityId === activeLocalityId) return true;
  if ((item.localityAncestors ?? []).includes(activeLocalityId)) return true;
  const activeNode = localityById.get(activeLocalityId);
  if (!activeNode) return false;
  return activeNode.ancestors.includes(item.localityId);
}

export function buildBusinessDiscoverySections(
  businesses: BusinessProfile[],
  activeLocalityId: string,
  nowMs: number = Date.now(),
  maxPerSection = 10
): BusinessDiscoverySection[] {
  const activeOnly = businesses.filter((b) => b.status === 'active');

  const scoreMap = new Map<string, number>();
  for (const b of activeOnly) {
    scoreMap.set(b.id, computeBusinessDiscoveryScore(b, activeLocalityId, nowMs));
  }

  const byDiscoveryScore = (a: BusinessProfile, b: BusinessProfile) =>
    (scoreMap.get(b.id) ?? 0) - (scoreMap.get(a.id) ?? 0);

  return BUSINESS_DISCOVERY_SECTION_DEFS.map((def) => {
    let items: BusinessProfile[] = [];
    if (def.key === 'popular_locality') {
      const localMatches = activeOnly.filter((b) =>
        matchesLocalityScope(b, activeLocalityId)
      );
      items = (localMatches.length > 0 ? localMatches : activeOnly)
        .slice()
        .sort(byDiscoveryScore);
    } else if (def.key === 'most_recommended') {
      items = activeOnly
        .slice()
        .sort((a, b) => {
          const blendedA = (a.recommendationCount || 0) * 0.65 + (scoreMap.get(a.id) ?? 0);
          const blendedB = (b.recommendationCount || 0) * 0.65 + (scoreMap.get(b.id) ?? 0);
          return blendedB - blendedA;
        });
    } else if (def.key === 'recently_added') {
      items = activeOnly.slice().sort((a, b) => b.createdAt - a.createdAt);
    } else if (def.categories?.length) {
      const catSet = new Set(def.categories);
      items = activeOnly
        .filter((b) => catSet.has(b.category))
        .sort(byDiscoveryScore);
    }
    return {
      ...def,
      businesses: items.slice(0, maxPerSection),
    };
  }).filter((section) => section.businesses.length > 0);
}

export interface BusinessBrandTheme {
  initials: string;
  bgHex: string;
  tintHex: string;
  accentHex: string;
  borderHex: string;
  materialIcon: string;
  categoryLabel: string;
}

const BUSINESS_BRAND_PALETTES: Record<
  BusinessCategory,
  Omit<BusinessBrandTheme, 'initials'>
> = {
  restaurants: {
    bgHex: '#FFF7ED',
    tintHex: '#FFEDD5',
    accentHex: '#C2410C',
    borderHex: '#FED7AA',
    materialIcon: 'restaurant',
    categoryLabel: 'Restaurants & Cafes',
  },
  hotels: {
    bgHex: '#EEF2FF',
    tintHex: '#E0E7FF',
    accentHex: '#3730A3',
    borderHex: '#C7D2FE',
    materialIcon: 'hotel',
    categoryLabel: 'Stays & Hospitality',
  },
  shops: {
    bgHex: '#ECFDF5',
    tintHex: '#D1FAE5',
    accentHex: '#047857',
    borderHex: '#A7F3D0',
    materialIcon: 'storefront',
    categoryLabel: 'Local Shop',
  },
  electricians: {
    bgHex: '#FEFCE8',
    tintHex: '#FEF9C3',
    accentHex: '#A16207',
    borderHex: '#FDE047',
    materialIcon: 'bolt',
    categoryLabel: 'Electrical Services',
  },
  plumbers: {
    bgHex: '#EFF6FF',
    tintHex: '#DBEAFE',
    accentHex: '#1D4ED8',
    borderHex: '#BFDBFE',
    materialIcon: 'plumbing',
    categoryLabel: 'Plumbing & Water',
  },
  mechanics: {
    bgHex: '#F3F4F6',
    tintHex: '#E5E7EB',
    accentHex: '#374151',
    borderHex: '#D1D5DB',
    materialIcon: 'build',
    categoryLabel: 'Auto & Mechanics',
  },
  healthcare: {
    bgHex: '#FEF2F2',
    tintHex: '#FEE2E2',
    accentHex: '#B91C1C',
    borderHex: '#FECACA',
    materialIcon: 'local_hospital',
    categoryLabel: 'Health & Clinics',
  },
  travel_operators: {
    bgHex: '#ECFEFF',
    tintHex: '#CFFAFE',
    accentHex: '#0E7490',
    borderHex: '#A5F3FC',
    materialIcon: 'explore',
    categoryLabel: 'Travel & Transport',
  },
  local_professionals: {
    bgHex: '#F5F3FF',
    tintHex: '#EDE9FE',
    accentHex: '#6D28D9',
    borderHex: '#DDD6FE',
    materialIcon: 'work',
    categoryLabel: 'Local Professionals',
  },
  home_services: {
    bgHex: '#F0FDF4',
    tintHex: '#DCFCE7',
    accentHex: '#15803D',
    borderHex: '#BBF7D0',
    materialIcon: 'home_repair_service',
    categoryLabel: 'Home Services',
  },
};

export function getBusinessInitials(name: string): string {
  const parts = String(name ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'GC';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}

export function getBusinessBrandTheme(
  category: BusinessCategory | string,
  name: string
): BusinessBrandTheme {
  const key = String(category ?? '')
    .trim()
    .toLowerCase() as BusinessCategory;
  const palette = BUSINESS_BRAND_PALETTES[key] ?? BUSINESS_BRAND_PALETTES.shops;
  return {
    ...palette,
    initials: getBusinessInitials(name),
  };
}

export function resolveBusinessCoverImage(
  business: Pick<BusinessProfile, 'coverUrl' | 'gallery'>
): string | null {
  if (typeof business.coverUrl === 'string' && business.coverUrl.trim()) {
    return business.coverUrl.trim();
  }
  const firstGallery = business.gallery?.find((g) => Boolean(g?.url?.trim()));
  return firstGallery?.url?.trim() ?? null;
}

export function resolveBusinessLogoUrl(
  business: Pick<BusinessProfile, 'logoUrl'>
): string | null {
  return typeof business.logoUrl === 'string' && business.logoUrl.trim()
    ? business.logoUrl.trim()
    : null;
}
