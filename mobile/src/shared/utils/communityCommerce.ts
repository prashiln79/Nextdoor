import {
  MARKETPLACE_LISTING_EXPIRY_DAYS,
  type BusinessCategory,
} from '../constants/enums';
import {
  GOA_LOCALITIES_SEED,
  resolveCanonicalLocalityId,
} from '../constants/goaLocalitiesSeed';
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
const canonicalLocalityIdByAnyId = new Map<string, string>();
for (const node of GOA_LOCALITIES_SEED) {
  canonicalLocalityIdByAnyId.set(node.id, node.id);
  for (const legacyId of node.legacyIds ?? []) {
    canonicalLocalityIdByAnyId.set(legacyId, node.id);
  }
}

function canonicalizeLocalityId(id: string): string {
  if (!id) return id;
  const direct = canonicalLocalityIdByAnyId.get(id);
  if (direct) return direct;
  const prefixResolved = resolveCanonicalLocalityId(id);
  return canonicalLocalityIdByAnyId.get(prefixResolved) ?? prefixResolved;
}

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
 * Returns a numeric proximity tier relative to `activeLocalityId`:
 *   0 = exact locality (canonical ID match)
 *   1 = child locality inside active locality
 *   2 = same taluka
 *   3 = same district
 *   4 = rest of Goa
 */
export function getBusinessLocalityProximityTier(
  business: Pick<BusinessProfile, 'localityId' | 'localityAncestors'>,
  activeLocalityId: string
): number {
  const canonicalActive = canonicalizeLocalityId(activeLocalityId);
  if (!canonicalActive || canonicalActive === 'loc_in_ga') return 0;

  const canonicalBiz = canonicalizeLocalityId(business.localityId);
  const bizAncestors = (business.localityAncestors ?? []).map((id) =>
    canonicalizeLocalityId(id)
  );

  if (canonicalBiz === canonicalActive || business.localityId === activeLocalityId) {
    return 0;
  }
  if (
    canonicalBiz.startsWith(`${canonicalActive}_`) ||
    bizAncestors.includes(canonicalActive)
  ) {
    return 1;
  }

  const activeNode = localityById.get(canonicalActive) ?? localityById.get(activeLocalityId);
  const activeAncestors = activeNode
    ? activeNode.ancestors.map((id) => canonicalizeLocalityId(id))
    : [];

  const activeTaluka = activeAncestors.find((id) => {
    const node = localityById.get(id);
    return node?.level === 'taluka';
  });
  if (activeTaluka && (canonicalBiz === activeTaluka || bizAncestors.includes(activeTaluka))) {
    return 2;
  }

  const activeDistrict = activeAncestors.find((id) => {
    const node = localityById.get(id);
    return node?.level === 'district';
  });
  if (
    activeDistrict &&
    (canonicalBiz === activeDistrict || bizAncestors.includes(activeDistrict))
  ) {
    return 3;
  }

  return 4;
}

/**
 * Multi-factor organic ranking considering:
 *  - locality proximity (exact -> child -> taluka -> district -> Goa)
 *  - genuine recommendations (logarithmic scale to avoid raw-count dominance)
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

  const tier = getBusinessLocalityProximityTier(business, activeLocalityId);
  const localityFactor =
    tier === 0 ? 40 : tier === 1 ? 30 : tier === 2 ? 20 : tier === 3 ? 10 : 0;

  const ageDays = Math.max(0, (nowMs - (business.createdAt || nowMs)) / 86_400_000);
  const recencyFactor = Math.exp(-ageDays / 35) * 2.5;

  const qualityFactor = computeBusinessProfileQualityScore(business) * 3.0;
  const trustFactor =
    (isBusinessVerified(business) ? 1.5 : 0) +
    (isBusinessClaimed(business) ? 0.75 : 0);

  const avgRating =
    typeof business.ratingAverage === 'number' &&
    business.ratingAverage >= 1 &&
    business.ratingAverage <= 5
      ? business.ratingAverage
      : null;
  const ratingCount = Math.max(0, Number(business.ratingCount ?? 0));
  const ratingFactor =
    avgRating !== null
      ? ((avgRating - 2.5) / 2.5) * 1.4 * Math.min(1, Math.max(0.4, ratingCount / 5))
      : 0;

  return Number(
    (
      recommendationFactor +
      localityFactor +
      recencyFactor +
      qualityFactor +
      trustFactor +
      ratingFactor
    ).toFixed(4)
  );
}

/**
 * Validates an optional 1..5 integer star rating input.
 */
export function normalizeBusinessStarRating(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) {
    throw new Error('Rating must be a whole number from 1 to 5.');
  }
  const rounded = Math.round(n);
  if (rounded < 1 || rounded > 5) {
    throw new Error('Rating must be between 1 and 5 stars.');
  }
  return rounded;
}

/**
 * Computes rounded aggregate ratingAverage (1 decimal place) and ratingCount across active recommendations.
 */
export function computeBusinessRatingAggregate(
  items: ReadonlyArray<{ rating?: number | null; status?: string }>
): { ratingAverage: number | null; ratingCount: number } {
  const validRatings = items
    .filter((item) => item.status === undefined || item.status === 'active')
    .map((item) => item.rating)
    .filter((r): r is number => typeof r === 'number' && Number.isFinite(r) && r >= 1 && r <= 5);
  if (validRatings.length === 0) {
    return { ratingAverage: null, ratingCount: 0 };
  }
  const sum = validRatings.reduce((acc, r) => acc + r, 0);
  return {
    ratingAverage: Math.round((sum / validRatings.length) * 10) / 10,
    ratingCount: validRatings.length,
  };
}

export function formatBusinessRatingText(
  business: Pick<BusinessProfile, 'ratingAverage' | 'ratingCount'>
): string | null {
  if (
    typeof business.ratingAverage !== 'number' ||
    !Number.isFinite(business.ratingAverage) ||
    business.ratingAverage < 1 ||
    business.ratingAverage > 5
  ) {
    return null;
  }
  const avgText = business.ratingAverage.toFixed(1);
  const count = Math.max(0, Math.round(Number(business.ratingCount ?? 0)));
  return count > 0 ? `${avgText} (${count})` : avgText;
}

export type BusinessDiscoverySectionKey =
  | 'popular_locality'
  | 'most_recommended'
  | 'beaches_parks_places'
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
    key: 'beaches_parks_places',
    title: 'Beaches, parks & landmarks',
    subtitle: 'Goan beaches, zoos, wildlife sanctuaries, forts & museums',
    categories: ['beaches', 'parks_zoos', 'heritage_landmarks', 'museums_culture'],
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
  const canonicalActiveId = canonicalizeLocalityId(activeLocalityId);
  if (!canonicalActiveId || canonicalActiveId === 'loc_in_ga') return true;
  const canonicalItemId = canonicalizeLocalityId(item.localityId);
  const canonicalAncestors = (item.localityAncestors ?? []).map(canonicalizeLocalityId);
  if (canonicalItemId === canonicalActiveId) return true;
  if (canonicalAncestors.includes(canonicalActiveId)) return true;
  const activeNode = localityById.get(canonicalActiveId);
  if (!activeNode) return false;
  // Match parent taluka (or exact active district/taluka) without pulling unrelated district-wide records into a town view
  if (activeNode.level === 'city_village' || activeNode.level === 'ward') {
    const itemNode = localityById.get(canonicalItemId);
    if (itemNode && itemNode.level === 'taluka') {
      return activeNode.ancestors.includes(canonicalItemId);
    }
    if (itemNode && activeNode.level === 'ward' && itemNode.level === 'city_village') {
      return activeNode.ancestors.includes(canonicalItemId);
    }
    return false;
  }
  return activeNode.ancestors.includes(canonicalItemId);
}

export function buildBusinessDiscoverySections(
  businesses: BusinessProfile[],
  activeLocalityId: string,
  nowMs: number = Date.now(),
  maxPerSection = 10,
  options?: { localityOnly?: boolean }
): BusinessDiscoverySection[] {
  const activeOnly = businesses.filter((b) => b.status === 'active');
  const pool = options?.localityOnly
    ? activeOnly.filter((b) => matchesLocalityScope(b, activeLocalityId))
    : activeOnly;

  const scoreMap = new Map<string, number>();
  for (const b of pool) {
    scoreMap.set(b.id, computeBusinessDiscoveryScore(b, activeLocalityId, nowMs));
  }

  const byDiscoveryScore = (a: BusinessProfile, b: BusinessProfile) =>
    (scoreMap.get(b.id) ?? 0) - (scoreMap.get(a.id) ?? 0);

  return BUSINESS_DISCOVERY_SECTION_DEFS.map((def) => {
    let items: BusinessProfile[] = [];
    if (def.key === 'popular_locality') {
      const localMatches = pool.filter((b) =>
        matchesLocalityScope(b, activeLocalityId)
      );
      items = (localMatches.length > 0 ? localMatches : options?.localityOnly ? [] : pool)
        .slice()
        .sort(byDiscoveryScore);
    } else if (def.key === 'most_recommended') {
      items = pool
        .slice()
        .sort((a, b) => {
          const blendedA = (a.recommendationCount || 0) * 0.65 + (scoreMap.get(a.id) ?? 0);
          const blendedB = (b.recommendationCount || 0) * 0.65 + (scoreMap.get(b.id) ?? 0);
          return blendedB - blendedA;
        });
    } else if (def.key === 'recently_added') {
      items = pool.slice().sort((a, b) => b.createdAt - a.createdAt);
    } else if (def.categories?.length) {
      const catSet = new Set(def.categories);
      items = pool
        .filter((b) => catSet.has(b.category))
        .sort(byDiscoveryScore);
    }
    return {
      ...def,
      businesses: items.slice(0, maxPerSection),
    };
  }).filter((section) => section.businesses.length > 0);
}

export type BrandSvgPrimitive =
  | {
      kind: 'rect';
      x: number;
      y: number;
      width: number;
      height: number;
      rx?: number;
      fill: string;
      stroke?: string;
      strokeWidth?: number;
    }
  | {
      kind: 'circle';
      cx: number;
      cy: number;
      r: number;
      fill: string;
      stroke?: string;
      strokeWidth?: number;
    }
  | {
      kind: 'path';
      d: string;
      fill?: string;
      stroke?: string;
      strokeWidth?: number;
      strokeLinecap?: 'round' | 'butt' | 'square';
      strokeLinejoin?: 'round' | 'miter' | 'bevel';
    }
  | {
      kind: 'polygon';
      points: string;
      fill: string;
      stroke?: string;
      strokeWidth?: number;
    }
  | {
      kind: 'text';
      x: number;
      y: number;
      content: string;
      fill: string;
      fontSize: number;
      fontWeight?: '700' | '800' | '900';
      letterSpacing?: number;
      textAnchor?: 'start' | 'middle' | 'end';
    };

export interface BusinessBrandTheme {
  initials: string;
  bgHex: string;
  tintHex: string;
  accentHex: string;
  borderHex: string;
  materialIcon: string;
  categoryLabel: string;
  brandId: string | null;
  brandName: string | null;
  brandAssetPath: string | null;
  coverAssetPath: string | null;
  heroStartHex: string;
  heroEndHex: string;
  heroTextHex: string;
  svgShapes: BrandSvgPrimitive[] | null;
}

interface FamousBrandPreset {
  id: string;
  brandName: string;
  assetPath?: string;
  aliases: string[];
  bgHex: string;
  tintHex: string;
  accentHex: string;
  borderHex: string;
  heroStartHex: string;
  heroEndHex: string;
  heroTextHex: string;
  materialIcon: string;
  svgShapes: BrandSvgPrimitive[];
}

function makeWordmarkBadge(
  bg: string,
  accent: string,
  label: string,
  fontSize: number,
  topBand?: string,
  sub?: string
): BrandSvgPrimitive[] {
  const shapes: BrandSvgPrimitive[] = [
    { kind: 'rect', x: 0, y: 0, width: 64, height: 64, rx: 14, fill: bg },
  ];
  if (topBand) {
    shapes.push({ kind: 'rect', x: 0, y: 0, width: 64, height: 14, fill: topBand });
  }
  shapes.push({
    kind: 'rect',
    x: 6,
    y: sub ? 18 : 20,
    width: 52,
    height: sub ? 28 : 24,
    rx: 8,
    fill: accent,
  });
  shapes.push({
    kind: 'text',
    x: 32,
    y: sub ? 34 : 37,
    content: label,
    fill: '#FFFFFF',
    fontSize,
    fontWeight: '900',
    letterSpacing: 0.4,
    textAnchor: 'middle',
  });
  if (sub) {
    shapes.push({
      kind: 'text',
      x: 32,
      y: 43,
      content: sub,
      fill: '#FDE68A',
      fontSize: 7.5,
      fontWeight: '800',
      letterSpacing: 0.6,
      textAnchor: 'middle',
    });
  }
  return shapes;
}

const FAMOUS_BRAND_PRESETS: FamousBrandPreset[] = [
  {
    id: 'dominos',
    brandName: "Domino's Pizza",
    assetPath: 'brands/dominos.png',
    aliases: ['dominos', 'dominoz', 'domino s', 'domino pizza', 'dominos pizza', 'dominoz pizza'],
    bgHex: '#EFF6FF',
    tintHex: '#006491',
    accentHex: '#006491',
    borderHex: '#93C5FD',
    heroStartHex: '#006491',
    heroEndHex: '#E31837',
    heroTextHex: '#FFFFFF',
    materialIcon: 'local_pizza',
    svgShapes: [
      { kind: 'rect', x: 0, y: 0, width: 64, height: 64, rx: 14, fill: '#F8FAFC' },
      { kind: 'polygon', points: '40,8 56,24 40,40 24,24', fill: '#E31837', stroke: '#FFFFFF', strokeWidth: 2 },
      { kind: 'polygon', points: '24,24 40,40 24,56 8,40', fill: '#006491', stroke: '#FFFFFF', strokeWidth: 2 },
      { kind: 'circle', cx: 40, cy: 24, r: 3.4, fill: '#FFFFFF' },
      { kind: 'circle', cx: 19.5, cy: 35.5, r: 3.1, fill: '#FFFFFF' },
      { kind: 'circle', cx: 28.5, cy: 44.5, r: 3.1, fill: '#FFFFFF' },
    ],
  },
  {
    id: 'kfc',
    brandName: 'KFC',
    assetPath: 'brands/kfc.png',
    aliases: ['kfc', 'kentucky fried chicken'],
    bgHex: '#FEF2F2',
    tintHex: '#E4002B',
    accentHex: '#E4002B',
    borderHex: '#FCA5A5',
    heroStartHex: '#B91C1C',
    heroEndHex: '#E4002B',
    heroTextHex: '#FFFFFF',
    materialIcon: 'fastfood',
    svgShapes: [
      { kind: 'rect', x: 0, y: 0, width: 64, height: 64, rx: 14, fill: '#E4002B' },
      { kind: 'rect', x: 11, y: 11, width: 42, height: 6, rx: 2.5, fill: '#FFFFFF' },
      { kind: 'polygon', points: '13,18 51,18 45,54 19,54', fill: '#FFFFFF' },
      { kind: 'polygon', points: '16,18 22,18 24,54 20,54', fill: '#E4002B' },
      { kind: 'rect', x: 29, y: 18, width: 6, height: 36, fill: '#E4002B' },
      { kind: 'polygon', points: '42,18 48,18 44,54 40,54', fill: '#E4002B' },
      { kind: 'circle', cx: 32, cy: 36, r: 13.5, fill: '#FFFFFF', stroke: '#111827', strokeWidth: 1.8 },
      { kind: 'text', x: 32, y: 40, content: 'KFC', fill: '#E4002B', fontSize: 11, fontWeight: '900', letterSpacing: 0.4, textAnchor: 'middle' },
    ],
  },
  {
    id: 'mcdonalds',
    brandName: "McDonald's",
    aliases: ['mcdonalds', 'mcdonald', 'mc donalds', 'mc donald'],
    bgHex: '#FEF2F2',
    tintHex: '#DA291C',
    accentHex: '#DA291C',
    borderHex: '#FCA5A5',
    heroStartHex: '#B91C1C',
    heroEndHex: '#DA291C',
    heroTextHex: '#FFC72C',
    materialIcon: 'lunch_dining',
    svgShapes: [
      { kind: 'rect', x: 0, y: 0, width: 64, height: 64, rx: 14, fill: '#DA291C' },
      {
        kind: 'path',
        d: 'M 14 48 C 14 19, 25 14, 32 36 C 39 14, 50 19, 50 48',
        fill: 'none',
        stroke: '#FFC72C',
        strokeWidth: 6.5,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
      },
    ],
  },
  {
    id: 'pizzahut',
    brandName: 'Pizza Hut',
    aliases: ['pizza hut', 'pizzahut'],
    bgHex: '#FFF1F2',
    tintHex: '#EE3124',
    accentHex: '#EE3124',
    borderHex: '#FDA4AF',
    heroStartHex: '#111827',
    heroEndHex: '#EE3124',
    heroTextHex: '#FFFFFF',
    materialIcon: 'local_pizza',
    svgShapes: [
      { kind: 'rect', x: 0, y: 0, width: 64, height: 64, rx: 14, fill: '#111827' },
      { kind: 'polygon', points: '32,12 52,27 45,30 19,30 12,27', fill: '#EE3124' },
      { kind: 'polygon', points: '9,31 55,31 52,35 12,35', fill: '#EE3124' },
      { kind: 'text', x: 32, y: 50, content: 'HUT', fill: '#FFFFFF', fontSize: 13, fontWeight: '900', letterSpacing: 1, textAnchor: 'middle' },
    ],
  },
  {
    id: 'burgerking',
    brandName: 'Burger King',
    aliases: ['burger king', 'burgerking'],
    bgHex: '#FFFBEB',
    tintHex: '#D62300',
    accentHex: '#D62300',
    borderHex: '#FCD34D',
    heroStartHex: '#FF8732',
    heroEndHex: '#D62300',
    heroTextHex: '#FFFFFF',
    materialIcon: 'lunch_dining',
    svgShapes: [
      { kind: 'rect', x: 0, y: 0, width: 64, height: 64, rx: 14, fill: '#FFF7ED' },
      { kind: 'path', d: 'M 14 23 C 14 11, 50 11, 50 23 Z', fill: '#FF8732' },
      { kind: 'text', x: 32, y: 39, content: 'BK', fill: '#D62300', fontSize: 19, fontWeight: '900', letterSpacing: 0.6, textAnchor: 'middle' },
      { kind: 'rect', x: 14, y: 43, width: 36, height: 9, rx: 4.5, fill: '#FF8732' },
    ],
  },
  {
    id: 'subway',
    brandName: 'Subway',
    aliases: ['subway'],
    bgHex: '#ECFDF5',
    tintHex: '#008C15',
    accentHex: '#008C15',
    borderHex: '#86EFAC',
    heroStartHex: '#005A1E',
    heroEndHex: '#008C15',
    heroTextHex: '#FFC600',
    materialIcon: 'fastfood',
    svgShapes: [
      { kind: 'rect', x: 0, y: 0, width: 64, height: 64, rx: 14, fill: '#008C15' },
      { kind: 'polygon', points: '10,20 22,12 22,17 50,17 50,23 22,23 22,28', fill: '#FFC600' },
      { kind: 'text', x: 32, y: 39, content: 'SUB', fill: '#FFFFFF', fontSize: 15, fontWeight: '900', letterSpacing: 0.8, textAnchor: 'middle' },
      { kind: 'polygon', points: '54,47 42,39 42,44 14,44 14,50 42,50 42,55', fill: '#FFFFFF' },
    ],
  },
  {
    id: 'starbucks',
    brandName: 'Starbucks',
    aliases: ['starbucks'],
    bgHex: '#ECFDF5',
    tintHex: '#00704A',
    accentHex: '#00704A',
    borderHex: '#6EE7B7',
    heroStartHex: '#005236',
    heroEndHex: '#00704A',
    heroTextHex: '#FFFFFF',
    materialIcon: 'local_cafe',
    svgShapes: [
      { kind: 'rect', x: 0, y: 0, width: 64, height: 64, rx: 14, fill: '#00704A' },
      { kind: 'circle', cx: 32, cy: 32, r: 22, fill: '#00704A', stroke: '#FFFFFF', strokeWidth: 2.5 },
      { kind: 'polygon', points: '32,14 36,24 47,24 38,31 41,42 32,35 23,42 26,31 17,24 28,24', fill: '#FFFFFF' },
    ],
  },
  {
    id: 'ccd',
    brandName: 'Cafe Coffee Day',
    aliases: ['cafe coffee day', 'coffee day', 'ccd'],
    bgHex: '#FFF1F2',
    tintHex: '#B91C1C',
    accentHex: '#B91C1C',
    borderHex: '#FDA4AF',
    heroStartHex: '#7F1D1D',
    heroEndHex: '#DC2626',
    heroTextHex: '#FFFFFF',
    materialIcon: 'local_cafe',
    svgShapes: [
      { kind: 'rect', x: 0, y: 0, width: 64, height: 64, rx: 14, fill: '#B91C1C' },
      { kind: 'rect', x: 8, y: 8, width: 48, height: 48, rx: 10, fill: '#B91C1C', stroke: '#FFFFFF', strokeWidth: 2.5 },
      { kind: 'text', x: 32, y: 38, content: 'CCD', fill: '#FFFFFF', fontSize: 16, fontWeight: '900', letterSpacing: 0.6, textAnchor: 'middle' },
    ],
  },
  {
    id: 'baskinrobbins',
    brandName: 'Baskin Robbins',
    aliases: ['baskin robbins', 'baskinrobbins'],
    bgHex: '#FDF2F8',
    tintHex: '#DB2777',
    accentHex: '#DB2777',
    borderHex: '#F9A8D4',
    heroStartHex: '#1D4ED8',
    heroEndHex: '#DB2777',
    heroTextHex: '#FFFFFF',
    materialIcon: 'icecream',
    svgShapes: [
      { kind: 'rect', x: 0, y: 0, width: 64, height: 64, rx: 14, fill: '#FDF2F8' },
      { kind: 'circle', cx: 32, cy: 32, r: 22, fill: '#DB2777' },
      { kind: 'circle', cx: 32, cy: 32, r: 17, fill: '#1D4ED8' },
      { kind: 'text', x: 32, y: 38, content: 'BR', fill: '#FFFFFF', fontSize: 17, fontWeight: '900', letterSpacing: 0.6, textAnchor: 'middle' },
    ],
  },
  {
    id: 'monginis',
    brandName: 'Monginis',
    aliases: ['monginis'],
    bgHex: '#FDF2F8',
    tintHex: '#BE185D',
    accentHex: '#BE185D',
    borderHex: '#F9A8D4',
    heroStartHex: '#831843',
    heroEndHex: '#DB2777',
    heroTextHex: '#FFFFFF',
    materialIcon: 'cake',
    svgShapes: makeWordmarkBadge('#FDF2F8', '#BE185D', 'M', 22, '#F59E0B', 'MONGINIS'),
  },
  {
    id: 'amul',
    brandName: 'Amul',
    aliases: ['amul', 'amul parlour'],
    bgHex: '#FEF2F2',
    tintHex: '#DC2626',
    accentHex: '#DC2626',
    borderHex: '#FCA5A5',
    heroStartHex: '#DC2626',
    heroEndHex: '#B91C1C',
    heroTextHex: '#FEF08A',
    materialIcon: 'icecream',
    svgShapes: [
      { kind: 'rect', x: 0, y: 0, width: 64, height: 64, rx: 14, fill: '#DC2626' },
      { kind: 'rect', x: 7, y: 18, width: 50, height: 28, rx: 9, fill: '#FFFFFF' },
      { kind: 'text', x: 32, y: 38, content: 'Amul', fill: '#DC2626', fontSize: 16, fontWeight: '900', letterSpacing: 0.2, textAnchor: 'middle' },
    ],
  },
  {
    id: 'barista',
    brandName: 'Barista',
    aliases: ['barista', 'barista coffee'],
    bgHex: '#FFF7ED',
    tintHex: '#9A3412',
    accentHex: '#9A3412',
    borderHex: '#FED7AA',
    heroStartHex: '#7C2D12',
    heroEndHex: '#EA580C',
    heroTextHex: '#FFFFFF',
    materialIcon: 'local_cafe',
    svgShapes: makeWordmarkBadge('#FFF7ED', '#9A3412', 'BARISTA', 10.5, '#F97316'),
  },
  {
    id: 'costa',
    brandName: 'Costa Coffee',
    aliases: ['costa coffee'],
    bgHex: '#FFF1F2',
    tintHex: '#6D1432',
    accentHex: '#6D1432',
    borderHex: '#FDA4AF',
    heroStartHex: '#4C0D22',
    heroEndHex: '#881337',
    heroTextHex: '#FFFFFF',
    materialIcon: 'local_cafe',
    svgShapes: makeWordmarkBadge('#FFF1F2', '#6D1432', 'COSTA', 13, '#9F1239'),
  },
  {
    id: 'krispykreme',
    brandName: 'Krispy Kreme',
    aliases: ['krispy kreme', 'krispykreme'],
    bgHex: '#ECFDF5',
    tintHex: '#047857',
    accentHex: '#047857',
    borderHex: '#6EE7B7',
    heroStartHex: '#065F46',
    heroEndHex: '#10B981',
    heroTextHex: '#FFFFFF',
    materialIcon: 'bakery_dining',
    svgShapes: [
      { kind: 'rect', x: 0, y: 0, width: 64, height: 64, rx: 14, fill: '#047857' },
      { kind: 'circle', cx: 32, cy: 32, r: 19, fill: '#FFFFFF', stroke: '#DC2626', strokeWidth: 3 },
      { kind: 'circle', cx: 32, cy: 32, r: 7, fill: '#047857' },
    ],
  },
  {
    id: 'dunkin',
    brandName: "Dunkin'",
    aliases: ['dunkin', 'dunkin donuts'],
    bgHex: '#FFF7ED',
    tintHex: '#EA580C',
    accentHex: '#EA580C',
    borderHex: '#FDBA74',
    heroStartHex: '#EA580C',
    heroEndHex: '#DB2777',
    heroTextHex: '#FFFFFF',
    materialIcon: 'local_cafe',
    svgShapes: makeWordmarkBadge('#FFF7ED', '#EA580C', 'DD', 20, '#DB2777'),
  },
  {
    id: 'haldirams',
    brandName: "Haldiram's",
    aliases: ['haldiram', 'haldirams'],
    bgHex: '#FEF2F2',
    tintHex: '#B91C1C',
    accentHex: '#B91C1C',
    borderHex: '#FCA5A5',
    heroStartHex: '#991B1B',
    heroEndHex: '#DC2626',
    heroTextHex: '#FEF08A',
    materialIcon: 'restaurant',
    svgShapes: makeWordmarkBadge('#FEF2F2', '#B91C1C', 'HR', 18, '#F59E0B', 'HALDIRAMS'),
  },
  {
    id: 'tacobell',
    brandName: 'Taco Bell',
    aliases: ['taco bell', 'tacobell'],
    bgHex: '#F5F3FF',
    tintHex: '#6D28D9',
    accentHex: '#6D28D9',
    borderHex: '#C4B5FD',
    heroStartHex: '#5B21B6',
    heroEndHex: '#7C3AED',
    heroTextHex: '#FFFFFF',
    materialIcon: 'fastfood',
    svgShapes: [
      { kind: 'rect', x: 0, y: 0, width: 64, height: 64, rx: 14, fill: '#6D28D9' },
      { kind: 'path', d: 'M 19 42 C 19 25, 25 17, 32 17 C 39 17, 45 25, 45 42 Z', fill: '#F472B6' },
      { kind: 'rect', x: 16, y: 42, width: 32, height: 5, rx: 2.5, fill: '#FFFFFF' },
      { kind: 'circle', cx: 32, cy: 50, r: 4, fill: '#FDE047' },
    ],
  },
  {
    id: 'wowmomo',
    brandName: 'Wow! Momo',
    aliases: ['wow momo', 'wowmomo'],
    bgHex: '#FFFBEB',
    tintHex: '#D97706',
    accentHex: '#B91C1C',
    borderHex: '#FCD34D',
    heroStartHex: '#F59E0B',
    heroEndHex: '#DC2626',
    heroTextHex: '#FFFFFF',
    materialIcon: 'ramen_dining',
    svgShapes: makeWordmarkBadge('#FEF3C7', '#DC2626', 'WOW!', 14, '#F59E0B', 'MOMO'),
  },
  {
    id: 'naturals',
    brandName: 'Natural Ice Cream',
    aliases: ['natural ice cream', 'naturals ice cream', 'naturals'],
    bgHex: '#ECFDF5',
    tintHex: '#15803D',
    accentHex: '#15803D',
    borderHex: '#86EFAC',
    heroStartHex: '#166534',
    heroEndHex: '#22C55E',
    heroTextHex: '#FFFFFF',
    materialIcon: 'icecream',
    svgShapes: makeWordmarkBadge('#ECFDF5', '#15803D', 'NAT', 14, '#22C55E', 'NATURALS'),
  },
  {
    id: 'chaayos',
    brandName: 'Chaayos',
    aliases: ['chaayos', 'chai point'],
    bgHex: '#FFF7ED',
    tintHex: '#C2410C',
    accentHex: '#C2410C',
    borderHex: '#FDBA74',
    heroStartHex: '#9A3412',
    heroEndHex: '#EA580C',
    heroTextHex: '#FFFFFF',
    materialIcon: 'local_cafe',
    svgShapes: makeWordmarkBadge('#FFF7ED', '#C2410C', 'CHAI', 13, '#16A34A'),
  },
  {
    id: 'apollopharmacy',
    brandName: 'Apollo Pharmacy',
    aliases: ['apollo pharmacy', 'apollopharmacy', 'apollo clinic', 'apollo hospital', 'medplus'],
    bgHex: '#ECFEFF',
    tintHex: '#0E7490',
    accentHex: '#0E7490',
    borderHex: '#67E8F9',
    heroStartHex: '#0E7490',
    heroEndHex: '#0891B2',
    heroTextHex: '#FFFFFF',
    materialIcon: 'local_pharmacy',
    svgShapes: [
      { kind: 'rect', x: 0, y: 0, width: 64, height: 64, rx: 14, fill: '#0E7490' },
      { kind: 'rect', x: 26, y: 14, width: 12, height: 36, rx: 3, fill: '#FFFFFF' },
      { kind: 'rect', x: 14, y: 26, width: 36, height: 12, rx: 3, fill: '#FFFFFF' },
      { kind: 'circle', cx: 32, cy: 32, r: 4, fill: '#F59E0B' },
    ],
  },
  {
    id: 'dmart',
    brandName: 'DMart',
    aliases: ['dmart', 'd mart'],
    bgHex: '#ECFDF5',
    tintHex: '#047857',
    accentHex: '#047857',
    borderHex: '#6EE7B7',
    heroStartHex: '#065F46',
    heroEndHex: '#047857',
    heroTextHex: '#FFFFFF',
    materialIcon: 'shopping_cart',
    svgShapes: makeWordmarkBadge('#ECFDF5', '#047857', 'DMart', 13.5, '#DC2626'),
  },
  {
    id: 'reliance',
    brandName: 'Reliance / Smart Bazaar',
    aliases: ['reliance', 'smart bazaar', 'smart point', 'jiomart', 'jio mart'],
    bgHex: '#EFF6FF',
    tintHex: '#1D4ED8',
    accentHex: '#1D4ED8',
    borderHex: '#93C5FD',
    heroStartHex: '#1E3A8A',
    heroEndHex: '#2563EB',
    heroTextHex: '#FFFFFF',
    materialIcon: 'storefront',
    svgShapes: makeWordmarkBadge('#EFF6FF', '#1D4ED8', 'SMART', 12, '#DC2626'),
  },
  {
    id: 'lenskart',
    brandName: 'Lenskart',
    aliases: ['lenskart'],
    bgHex: '#ECFEFF',
    tintHex: '#0891B2',
    accentHex: '#0F172A',
    borderHex: '#67E8F9',
    heroStartHex: '#0F172A',
    heroEndHex: '#0891B2',
    heroTextHex: '#FFFFFF',
    materialIcon: 'visibility',
    svgShapes: [
      { kind: 'rect', x: 0, y: 0, width: 64, height: 64, rx: 14, fill: '#0F172A' },
      { kind: 'circle', cx: 21, cy: 32, r: 9, fill: '#0891B2', stroke: '#FFFFFF', strokeWidth: 3 },
      { kind: 'circle', cx: 43, cy: 32, r: 9, fill: '#0891B2', stroke: '#FFFFFF', strokeWidth: 3 },
      { kind: 'rect', x: 29, y: 30, width: 6, height: 3, rx: 1.5, fill: '#FFFFFF' },
    ],
  },
  {
    id: 'decathlon',
    brandName: 'Decathlon',
    aliases: ['decathlon'],
    bgHex: '#EFF6FF',
    tintHex: '#0082C3',
    accentHex: '#0082C3',
    borderHex: '#7DD3FC',
    heroStartHex: '#0369A1',
    heroEndHex: '#0082C3',
    heroTextHex: '#FFFFFF',
    materialIcon: 'sports_soccer',
    svgShapes: [
      { kind: 'rect', x: 0, y: 0, width: 64, height: 64, rx: 14, fill: '#0082C3' },
      { kind: 'rect', x: 10, y: 18, width: 44, height: 28, rx: 6, fill: '#0082C3', stroke: '#FFFFFF', strokeWidth: 2.5 },
      { kind: 'text', x: 32, y: 38, content: 'DEC', fill: '#FFFFFF', fontSize: 15, fontWeight: '900', letterSpacing: 0.6, textAnchor: 'middle' },
    ],
  },
  {
    id: 'bata',
    brandName: 'Bata',
    aliases: ['bata'],
    bgHex: '#FEF2F2',
    tintHex: '#DC2626',
    accentHex: '#DC2626',
    borderHex: '#FCA5A5',
    heroStartHex: '#B91C1C',
    heroEndHex: '#DC2626',
    heroTextHex: '#FFFFFF',
    materialIcon: 'storefront',
    svgShapes: makeWordmarkBadge('#FFFFFF', '#DC2626', 'Bata', 16),
  },
  {
    id: 'tanishq',
    brandName: 'Tanishq',
    aliases: ['tanishq'],
    bgHex: '#FFF1F2',
    tintHex: '#7F1D1D',
    accentHex: '#7F1D1D',
    borderHex: '#FCA5A5',
    heroStartHex: '#7F1D1D',
    heroEndHex: '#991B1B',
    heroTextHex: '#FDE68A',
    materialIcon: 'diamond',
    svgShapes: [
      { kind: 'rect', x: 0, y: 0, width: 64, height: 64, rx: 14, fill: '#7F1D1D' },
      { kind: 'polygon', points: '32,12 50,28 32,52 14,28', fill: '#F59E0B', stroke: '#FEF3C7', strokeWidth: 2 },
    ],
  },
  {
    id: 'taj',
    brandName: 'Taj Hotels',
    aliases: ['taj hotel', 'taj holiday', 'taj fort', 'vivanta', 'taj resort'],
    bgHex: '#FFFBEB',
    tintHex: '#92400E',
    accentHex: '#92400E',
    borderHex: '#FCD34D',
    heroStartHex: '#78350F',
    heroEndHex: '#B45309',
    heroTextHex: '#FEF3C7',
    materialIcon: 'hotel',
    svgShapes: [
      { kind: 'rect', x: 0, y: 0, width: 64, height: 64, rx: 14, fill: '#78350F' },
      { kind: 'path', d: 'M 14 48 L 14 34 C 14 21, 50 21, 50 34 L 50 48 Z', fill: '#F59E0B' },
      { kind: 'circle', cx: 32, cy: 15, r: 4, fill: '#FDE68A' },
      { kind: 'text', x: 32, y: 42, content: 'TAJ', fill: '#451A03', fontSize: 13, fontWeight: '900', letterSpacing: 1, textAnchor: 'middle' },
    ],
  },
  {
    id: 'indianoil',
    brandName: 'IndianOil',
    aliases: ['indianoil', 'indian oil'],
    bgHex: '#FFF7ED',
    tintHex: '#EA580C',
    accentHex: '#1E3A8A',
    borderHex: '#FDBA74',
    heroStartHex: '#EA580C',
    heroEndHex: '#1E3A8A',
    heroTextHex: '#FFFFFF',
    materialIcon: 'local_gas_station',
    svgShapes: [
      { kind: 'rect', x: 0, y: 0, width: 64, height: 64, rx: 14, fill: '#FFFFFF' },
      { kind: 'circle', cx: 32, cy: 32, r: 22, fill: '#EA580C', stroke: '#1E3A8A', strokeWidth: 4 },
      { kind: 'rect', x: 12, y: 26, width: 40, height: 12, rx: 3, fill: '#1E3A8A' },
      { kind: 'text', x: 32, y: 35.5, content: 'IOCL', fill: '#FFFFFF', fontSize: 10.5, fontWeight: '900', letterSpacing: 0.4, textAnchor: 'middle' },
    ],
  },
  {
    id: 'bpcl',
    brandName: 'Bharat Petroleum',
    aliases: ['bharat petroleum', 'bpcl'],
    bgHex: '#EFF6FF',
    tintHex: '#1D4ED8',
    accentHex: '#CA8A04',
    borderHex: '#93C5FD',
    heroStartHex: '#1D4ED8',
    heroEndHex: '#CA8A04',
    heroTextHex: '#FFFFFF',
    materialIcon: 'local_gas_station',
    svgShapes: makeWordmarkBadge('#FACC15', '#1D4ED8', 'BPCL', 13),
  },
  {
    id: 'hpcl',
    brandName: 'HP Petrol',
    aliases: ['hpcl', 'hp petrol', 'hindustan petroleum'],
    bgHex: '#EFF6FF',
    tintHex: '#1E40AF',
    accentHex: '#DC2626',
    borderHex: '#93C5FD',
    heroStartHex: '#1E40AF',
    heroEndHex: '#DC2626',
    heroTextHex: '#FFFFFF',
    materialIcon: 'local_gas_station',
    svgShapes: makeWordmarkBadge('#1E40AF', '#DC2626', 'HP', 20),
  },
  {
    id: 'mrf',
    brandName: 'MRF Tyres',
    aliases: ['mrf'],
    bgHex: '#FEF2F2',
    tintHex: '#B91C1C',
    accentHex: '#B91C1C',
    borderHex: '#FCA5A5',
    heroStartHex: '#111827',
    heroEndHex: '#B91C1C',
    heroTextHex: '#FFFFFF',
    materialIcon: 'build',
    svgShapes: [
      { kind: 'rect', x: 0, y: 0, width: 64, height: 64, rx: 14, fill: '#111827' },
      { kind: 'circle', cx: 32, cy: 32, r: 22, fill: '#111827', stroke: '#DC2626', strokeWidth: 4 },
      { kind: 'text', x: 32, y: 38, content: 'MRF', fill: '#FFFFFF', fontSize: 15, fontWeight: '900', letterSpacing: 0.6, textAnchor: 'middle' },
    ],
  },
];

function normalizeBrandSearchText(name: string): string {
  return String(name ?? '')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function matchFamousBrand(name: string): FamousBrandPreset | null {
  const normalized = normalizeBrandSearchText(name);
  if (!normalized) return null;
  const padded = ` ${normalized} `;
  for (const preset of FAMOUS_BRAND_PRESETS) {
    for (const alias of preset.aliases) {
      if (padded.includes(` ${alias} `)) {
        return preset;
      }
    }
  }
  return null;
}

const BUSINESS_GREEN_SURFACE = {
  bgHex: '#F6F8F6',
  tintHex: '#E6F4EB',
  accentHex: '#0D6538',
  borderHex: '#CFE5D6',
  heroStartHex: '#F6F8F6',
  heroEndHex: '#E6F4EB',
  heroTextHex: '#0D6538',
} as const;

const BUSINESS_SAGE_SURFACE = {
  bgHex: '#F6F8F6',
  tintHex: '#EAF3ED',
  accentHex: '#0D6538',
  borderHex: '#D5E4DA',
  heroStartHex: '#F4F8F5',
  heroEndHex: '#EAEFE9',
  heroTextHex: '#1B241D',
} as const;

const BUSINESS_BRAND_PALETTES: Record<
  BusinessCategory,
  Omit<
    BusinessBrandTheme,
    'initials' | 'brandId' | 'brandName' | 'brandAssetPath' | 'coverAssetPath' | 'svgShapes'
  >
> = {
  restaurants: {
    ...BUSINESS_GREEN_SURFACE,
    materialIcon: 'restaurant',
    categoryLabel: 'Restaurants & Cafes',
  },
  hotels: {
    ...BUSINESS_SAGE_SURFACE,
    materialIcon: 'hotel',
    categoryLabel: 'Stays & Hospitality',
  },
  shops: {
    ...BUSINESS_GREEN_SURFACE,
    materialIcon: 'storefront',
    categoryLabel: 'Local Shop',
  },
  electricians: {
    ...BUSINESS_SAGE_SURFACE,
    materialIcon: 'bolt',
    categoryLabel: 'Electrical Services',
  },
  plumbers: {
    ...BUSINESS_GREEN_SURFACE,
    materialIcon: 'plumbing',
    categoryLabel: 'Plumbing & Water',
  },
  mechanics: {
    ...BUSINESS_SAGE_SURFACE,
    materialIcon: 'build',
    categoryLabel: 'Auto & Mechanics',
  },
  healthcare: {
    ...BUSINESS_GREEN_SURFACE,
    materialIcon: 'local_hospital',
    categoryLabel: 'Health & Clinics',
  },
  travel_operators: {
    ...BUSINESS_SAGE_SURFACE,
    materialIcon: 'explore',
    categoryLabel: 'Travel & Transport',
  },
  local_professionals: {
    ...BUSINESS_SAGE_SURFACE,
    materialIcon: 'work',
    categoryLabel: 'Local Professionals',
  },
  home_services: {
    ...BUSINESS_GREEN_SURFACE,
    materialIcon: 'home_repair_service',
    categoryLabel: 'Home Services',
  },
  beaches: {
    ...BUSINESS_GREEN_SURFACE,
    materialIcon: 'beach_access',
    categoryLabel: 'Beaches & Coast',
  },
  parks_zoos: {
    ...BUSINESS_SAGE_SURFACE,
    materialIcon: 'park',
    categoryLabel: 'Parks, Zoos & Wildlife',
  },
  heritage_landmarks: {
    ...BUSINESS_GREEN_SURFACE,
    materialIcon: 'account_balance',
    categoryLabel: 'Forts & Heritage',
  },
  museums_culture: {
    ...BUSINESS_SAGE_SURFACE,
    materialIcon: 'museum',
    categoryLabel: 'Museums & Culture',
  },
  public_services: {
    ...BUSINESS_GREEN_SURFACE,
    materialIcon: 'local_police',
    categoryLabel: 'Public Services',
  },
};

export function getBusinessCategoryLabel(category: BusinessCategory | string): string {
  const key = String(category ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_') as BusinessCategory;
  const matched = BUSINESS_BRAND_PALETTES[key];
  if (matched) return matched.categoryLabel;
  return String(category ?? '')
    .trim()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function getBusinessInitials(name: string): string {
  const parts = String(name ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'GC';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}

const BUSINESS_PLACEHOLDER_ASSET_BY_CATEGORY: Readonly<Record<string, string>> = {
  restaurants: 'placeholders/fave-food.jpg',
  hotels: 'placeholders/fave-hotels.jpg',
  shops: 'placeholders/fave-shops.jpg',
  electricians: 'placeholders/fave-electricians.jpg',
  plumbers: 'placeholders/fave-plumbers.jpg',
  mechanics: 'placeholders/fave-mechanics.jpg',
  healthcare: 'placeholders/fave-healthcare.jpg',
  travel_operators: 'placeholders/fave-travel.jpg',
  local_professionals: 'placeholders/fave-professionals.jpg',
  home_services: 'placeholders/fave-services.jpg',
  beaches: 'placeholders/fave-goa-places.jpg',
  parks_zoos: 'placeholders/fave-parks-zoos.jpg',
  heritage_landmarks: 'placeholders/fave-heritage.jpg',
  museums_culture: 'placeholders/fave-museums.jpg',
  public_services: 'placeholders/fave-public-services.jpg',
};

export function resolveBusinessPlaceholderAssetPath(
  category: BusinessCategory | string
): string {
  const key = String(category ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  return BUSINESS_PLACEHOLDER_ASSET_BY_CATEGORY[key] ?? 'placeholders/fave-services.jpg';
}

export function getBusinessBrandTheme(
  category: BusinessCategory | string,
  name: string
): BusinessBrandTheme {
  const key = String(category ?? '')
    .trim()
    .toLowerCase() as BusinessCategory;
  const palette = BUSINESS_BRAND_PALETTES[key] ?? BUSINESS_BRAND_PALETTES.shops;
  const famous = matchFamousBrand(name);
  if (famous) {
    return {
      initials: getBusinessInitials(name),
      bgHex: famous.bgHex,
      tintHex: famous.bgHex,
      accentHex: famous.accentHex,
      borderHex: famous.borderHex,
      materialIcon: famous.materialIcon,
      categoryLabel: palette.categoryLabel,
      brandId: famous.id,
      brandName: famous.brandName,
      brandAssetPath: famous.assetPath ?? null,
      coverAssetPath: resolveBusinessPlaceholderAssetPath(key),
      heroStartHex: famous.heroStartHex,
      heroEndHex: famous.heroEndHex,
      heroTextHex: famous.heroTextHex,
      svgShapes: famous.svgShapes,
    };
  }
  return {
    ...palette,
    initials: getBusinessInitials(name),
    brandId: null,
    brandName: null,
    brandAssetPath: null,
    coverAssetPath: resolveBusinessPlaceholderAssetPath(key),
    svgShapes: null,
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

export type EventLucideIconName =
  | 'Sparkles'
  | 'Drama'
  | 'Trophy'
  | 'Wrench'
  | 'Music2'
  | 'Users'
  | 'Church'
  | 'GraduationCap'
  | 'CalendarDays';

export interface EventPlaceholderTheme {
  categoryLabel: string;
  materialIcon: string;
  lucideIcon: EventLucideIconName;
  coverAssetPath: string;
  bgHex: string;
  tintHex: string;
  accentHex: string;
  borderHex: string;
  heroStartHex: string;
  heroEndHex: string;
  heroTextHex: string;
  monthShort: string | null;
  dayNum: string | null;
}

const EVENT_PLACEHOLDER_PALETTES: Record<
  string,
  Omit<EventPlaceholderTheme, 'monthShort' | 'dayNum' | 'coverAssetPath'>
> = {
  festivals: {
    categoryLabel: 'Festivals & Zatras',
    materialIcon: 'celebration',
    lucideIcon: 'Sparkles',
    bgHex: '#F6F8F6',
    tintHex: '#E6F4EB',
    accentHex: '#0D6538',
    borderHex: '#CFE5D6',
    heroStartHex: '#F4F8F5',
    heroEndHex: '#E6F4EB',
    heroTextHex: '#0D6538',
  },
  cultural: {
    categoryLabel: 'Cultural & Arts',
    materialIcon: 'palette',
    lucideIcon: 'Drama',
    bgHex: '#F6F8F6',
    tintHex: '#EAF3ED',
    accentHex: '#0D6538',
    borderHex: '#D5E4DA',
    heroStartHex: '#F6F8F6',
    heroEndHex: '#E8F2EC',
    heroTextHex: '#0D6538',
  },
  sports: {
    categoryLabel: 'Sports & Fitness',
    materialIcon: 'sports_soccer',
    lucideIcon: 'Trophy',
    bgHex: '#F6F8F6',
    tintHex: '#E6F4EB',
    accentHex: '#16834A',
    borderHex: '#CFE5D6',
    heroStartHex: '#F3F8F4',
    heroEndHex: '#E3F2E8',
    heroTextHex: '#0D6538',
  },
  workshops: {
    categoryLabel: 'Workshops & Talks',
    materialIcon: 'handyman',
    lucideIcon: 'Wrench',
    bgHex: '#F6F8F6',
    tintHex: '#EDF4EF',
    accentHex: '#0D6538',
    borderHex: '#D9E5DD',
    heroStartHex: '#F6F8F6',
    heroEndHex: '#EAEFE9',
    heroTextHex: '#1B241D',
  },
  music: {
    categoryLabel: 'Music & Live Shows',
    materialIcon: 'music_note',
    lucideIcon: 'Music2',
    bgHex: '#F6F8F6',
    tintHex: '#E6F4EB',
    accentHex: '#0D6538',
    borderHex: '#CFE5D6',
    heroStartHex: '#F4F8F5',
    heroEndHex: '#E4F1E8',
    heroTextHex: '#0D6538',
  },
  community_meetings: {
    categoryLabel: 'Community Meeting',
    materialIcon: 'groups',
    lucideIcon: 'Users',
    bgHex: '#F6F8F6',
    tintHex: '#E6F4EB',
    accentHex: '#0D6538',
    borderHex: '#CFE5D6',
    heroStartHex: '#F5F8F6',
    heroEndHex: '#E6F4EB',
    heroTextHex: '#0D6538',
  },
  religious_social: {
    categoryLabel: 'Feasts & Heritage',
    materialIcon: 'auto_awesome',
    lucideIcon: 'Church',
    bgHex: '#F6F8F6',
    tintHex: '#ECF4EE',
    accentHex: '#0D6538',
    borderHex: '#D5E5DA',
    heroStartHex: '#F6F8F6',
    heroEndHex: '#E9F3EC',
    heroTextHex: '#0D6538',
  },
  educational: {
    categoryLabel: 'Education & Campus',
    materialIcon: 'school',
    lucideIcon: 'GraduationCap',
    bgHex: '#F6F8F6',
    tintHex: '#EBF4EE',
    accentHex: '#0D6538',
    borderHex: '#D5E5DA',
    heroStartHex: '#F5F8F6',
    heroEndHex: '#E8F3EC',
    heroTextHex: '#0D6538',
  },
  default: {
    categoryLabel: 'Community Event',
    materialIcon: 'event',
    lucideIcon: 'CalendarDays',
    bgHex: '#F6F8F6',
    tintHex: '#E6F4EB',
    accentHex: '#0D6538',
    borderHex: '#CFE5D6',
    heroStartHex: '#F6F8F6',
    heroEndHex: '#E6F4EB',
    heroTextHex: '#0D6538',
  },
};

const SHORT_MONTHS = [
  'JAN',
  'FEB',
  'MAR',
  'APR',
  'MAY',
  'JUN',
  'JUL',
  'AUG',
  'SEP',
  'OCT',
  'NOV',
  'DEC',
] as const;

export function resolveEventPlaceholderAssetPath(
  category?: string | null,
  title?: string | null
): string {
  const normCat = String(category ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  const hay = `${normCat} ${String(title ?? '').toLowerCase()}`;
  if (
    normCat === 'music' ||
    /(music|concert|dj|band|gig|symphony|jazz|tiatr|recital|live_show)/.test(hay)
  ) {
    return 'placeholders/event-music.jpg';
  }
  if (
    normCat === 'festivals' ||
    normCat === 'cultural' ||
    normCat === 'religious_social' ||
    /(carnival|shigmo|zatra|jatra|chavoth|diwali|christmas|festival|sao joao|bonderam|chikhal|feast)/.test(hay)
  ) {
    return 'placeholders/event-festivals.jpg';
  }
  return 'placeholders/event-community.jpg';
}

export function getEventPlaceholderTheme(
  category?: string | null,
  title?: string | null,
  startAt?: number | string | null
): EventPlaceholderTheme {
  const normCat = String(category ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');

  let palette = EVENT_PLACEHOLDER_PALETTES[normCat];
  if (!palette) {
    const hay = `${normCat} ${String(title ?? '').toLowerCase()}`;
    if (/(carnival|shigmo|zatra|jatra|chavoth|diwali|christmas|festival|sao joao|bonderam|chikhal)/.test(hay)) {
      palette = EVENT_PLACEHOLDER_PALETTES['festivals']!;
    } else if (/(feast|church|temple|mass|novena|religious)/.test(hay)) {
      palette = EVENT_PLACEHOLDER_PALETTES['religious_social']!;
    } else if (/(music|concert|dj|band|gig|symphony|jazz)/.test(hay)) {
      palette = EVENT_PLACEHOLDER_PALETTES['music']!;
    } else if (/(football|cricket|marathon|run|match|tournament|yoga|sport)/.test(hay)) {
      palette = EVENT_PLACEHOLDER_PALETTES['sports']!;
    } else if (/(workshop|bootcamp|seminar|training|hackathon|craft)/.test(hay)) {
      palette = EVENT_PLACEHOLDER_PALETTES['workshops']!;
    } else if (/(school|college|campus|lecture|science|exam|quiz)/.test(hay)) {
      palette = EVENT_PLACEHOLDER_PALETTES['educational']!;
    } else if (/(gram sabha|panchayat|ward|town hall|cleanup|meeting|civic)/.test(hay)) {
      palette = EVENT_PLACEHOLDER_PALETTES['community_meetings']!;
    } else if (/(art|exhibition|theatre|tiatr|dance|cultural|film)/.test(hay)) {
      palette = EVENT_PLACEHOLDER_PALETTES['cultural']!;
    } else {
      palette = EVENT_PLACEHOLDER_PALETTES['default']!;
    }
  }

  let monthShort: string | null = null;
  let dayNum: string | null = null;
  if (typeof startAt === 'number' && Number.isFinite(startAt) && startAt > 0) {
    const d = new Date(startAt);
    if (!Number.isNaN(d.getTime())) {
      monthShort = SHORT_MONTHS[d.getMonth()] ?? null;
      dayNum = String(d.getDate());
    }
  } else if (typeof startAt === 'string' && startAt.trim()) {
    const d = new Date(startAt.trim());
    if (!Number.isNaN(d.getTime())) {
      monthShort = SHORT_MONTHS[d.getMonth()] ?? null;
      dayNum = String(d.getDate());
    }
  }

  return {
    ...palette,
    coverAssetPath: resolveEventPlaceholderAssetPath(category, title),
    monthShort,
    dayNum,
  };
}

export function resolveEventCoverUrl(
  event: { coverUrl?: string | null; featuredImageUrl?: string | null } | null | undefined
): string | null {
  if (!event) return null;
  if (typeof event.coverUrl === 'string' && event.coverUrl.trim()) {
    return event.coverUrl.trim();
  }
  if (typeof event.featuredImageUrl === 'string' && event.featuredImageUrl.trim()) {
    return event.featuredImageUrl.trim();
  }
  return null;
}

export interface PublicAgencyPlaceholderTheme {
  initials: string;
  departmentLabel: string;
  materialIcon: string;
  bgHex: string;
  tintHex: string;
  accentHex: string;
  borderHex: string;
  heroStartHex: string;
  heroEndHex: string;
  heroTextHex: string;
}

const AGENCY_GREEN_PALETTE = {
  bgHex: '#F6F8F6',
  tintHex: '#E6F4EB',
  accentHex: '#0D6538',
  borderHex: '#CFE5D6',
  heroStartHex: '#F6F8F6',
  heroEndHex: '#E6F4EB',
  heroTextHex: '#0D6538',
} as const;

const AGENCY_SAGE_PALETTE = {
  bgHex: '#F6F8F6',
  tintHex: '#EAF3ED',
  accentHex: '#0D6538',
  borderHex: '#D5E4DA',
  heroStartHex: '#F4F8F5',
  heroEndHex: '#EAEFE9',
  heroTextHex: '#1B241D',
} as const;

export function getPublicAgencyPlaceholderTheme(
  sourceType?: string | null,
  name?: string | null,
  id?: string | null
): PublicAgencyPlaceholderTheme {
  const hay = `${sourceType ?? ''} ${id ?? ''} ${name ?? ''}`.toLowerCase();
  const initials = getBusinessInitials(name || 'Goa Govt');

  if (hay.includes('police')) {
    return { initials: 'GP', departmentLabel: 'Law & Civic Safety', materialIcon: 'local_police', ...AGENCY_GREEN_PALETTE };
  }
  if (hay.includes('electricity')) {
    return { initials: 'GED', departmentLabel: 'Power & Electricity', materialIcon: 'bolt', ...AGENCY_SAGE_PALETTE };
  }
  if (hay.includes('wrd') || hay.includes('water resources')) {
    return { initials: 'WRD', departmentLabel: 'Water Resources', materialIcon: 'water_drop', ...AGENCY_GREEN_PALETTE };
  }
  if (hay.includes('pwd') || hay.includes('public works')) {
    return { initials: 'PWD', departmentLabel: 'Roads & Public Works', materialIcon: 'engineering', ...AGENCY_SAGE_PALETTE };
  }
  if (hay.includes('tourism')) {
    return { initials: 'GT', departmentLabel: 'Goa Tourism', materialIcon: 'beach_access', ...AGENCY_GREEN_PALETTE };
  }
  if (hay.includes('electoral') || hay.includes('ceo')) {
    return { initials: 'CEO', departmentLabel: 'Electoral Office', materialIcon: 'how_to_vote', ...AGENCY_SAGE_PALETTE };
  }
  if (hay.includes('district_administration') || hay.includes('collectorate')) {
    return { initials, departmentLabel: 'District Administration', materialIcon: 'location_city', ...AGENCY_GREEN_PALETTE };
  }
  if (hay.includes('news_publisher')) {
    return { initials, departmentLabel: 'Verified Press Source', materialIcon: 'newspaper', ...AGENCY_SAGE_PALETTE };
  }
  if (hay.includes('weather')) {
    return { initials, departmentLabel: 'Weather Advisory', materialIcon: 'thunderstorm', ...AGENCY_GREEN_PALETTE };
  }
  return { initials, departmentLabel: 'Official Govt Portal', materialIcon: 'account_balance', ...AGENCY_GREEN_PALETTE };
}

export interface PublicAgencyLocationInfo {
  officeAddress: string;
  directionsUrl: string;
}

const PUBLIC_AGENCY_LOCATIONS: Record<string, { officeAddress: string; mapQuery: string }> = {
  src_goa_gov_in: {
    officeAddress: 'Secretariat, Alto Porvorim, Goa 403521',
    mapQuery: 'Goa Secretariat Porvorim Goa 403521',
  },
  src_dip_goa: {
    officeAddress: 'Udyog Bhavan, Panaji, Goa 403001',
    mapQuery: 'Department of Information and Publicity Udyog Bhavan Panaji Goa',
  },
  src_north_goa_collectorate: {
    officeAddress: 'Collectorate Building, Panaji, Goa 403001',
    mapQuery: 'North Goa District Collectorate Panaji Goa',
  },
  src_south_goa_collectorate: {
    officeAddress: 'Matanhy Saldanha Administrative Complex, Margao, Goa 403601',
    mapQuery: 'South Goa District Collectorate Matanhy Saldanha Complex Margao Goa',
  },
  src_kushavati_district: {
    officeAddress: 'Kushavati Administrative Office, Quepem, Goa 403705',
    mapQuery: 'Quepem Administrative Complex South Goa 403705',
  },
  src_goa_police: {
    officeAddress: 'Goa Police Headquarters, Panaji, Goa 403001',
    mapQuery: 'Goa Police Headquarters Panaji Goa',
  },
  src_goa_electricity: {
    officeAddress: 'Vidyut Bhavan, Panaji, Goa 403001',
    mapQuery: 'Electricity Department Vidyut Bhavan Panaji Goa',
  },
  src_goa_pwd: {
    officeAddress: 'PWD Head Office, Altinho, Panaji, Goa 403001',
    mapQuery: 'Public Works Department Altinho Panaji Goa',
  },
  src_goa_wrd: {
    officeAddress: 'Sinchai Bhavan, Alto Porvorim, Goa 403521',
    mapQuery: 'Water Resources Department Sinchai Bhavan Porvorim Goa',
  },
  src_goa_tourism: {
    officeAddress: 'Paryatan Bhavan, Patto, Panaji, Goa 403001',
    mapQuery: 'Goa Tourism Paryatan Bhavan Patto Panaji Goa',
  },
  src_ceo_goa: {
    officeAddress: 'Altinho, Panaji, Goa 403001',
    mapQuery: 'Chief Electoral Officer Altinho Panaji Goa',
  },
  src_gomantak_times: {
    officeAddress: 'St. Inez, Panaji, Goa 403001',
    mapQuery: 'Gomantak Times St Inez Panaji Goa',
  },
  src_heraldo_goa: {
    officeAddress: 'Rua Sao Tome, Panaji, Goa 403001',
    mapQuery: 'Herald Goa Rua Sao Tome Panaji Goa',
  },
  src_navhind_times: {
    officeAddress: 'Dempo House, Campal, Panaji, Goa 403001',
    mapQuery: 'The Navhind Times Dempo House Campal Panaji Goa',
  },
};

export function getPublicAgencyLocationAndDirections(
  agencyId: string,
  agencyName: string
): PublicAgencyLocationInfo {
  const matched = PUBLIC_AGENCY_LOCATIONS[agencyId];
  const officeAddress = matched?.officeAddress ?? 'Goa, India';
  const query = matched?.mapQuery ?? `${agencyName}, Goa, India`;
  return {
    officeAddress,
    directionsUrl: `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(query)}`,
  };
}

export function getLocalBusinessDirectionsUrl(biz: {
  name?: string | null;
  address?: string | null;
  serviceAreaText?: string | null;
  localitySnapshot?: { name?: string | null } | null;
}): string {
  const name = (biz.name ?? '').trim();
  const locationPart = (biz.address || biz.serviceAreaText || '').trim();
  const locality = (biz.localitySnapshot?.name ?? '').trim();
  const parts: string[] = [];
  if (name) parts.push(name);
  if (locationPart && !locationPart.toLowerCase().includes(name.toLowerCase())) {
    parts.push(locationPart);
  }
  if (
    locality &&
    !locationPart.toLowerCase().includes(locality.toLowerCase()) &&
    !name.toLowerCase().includes(locality.toLowerCase())
  ) {
    parts.push(locality);
  }
  parts.push('Goa, India');
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(parts.join(', '))}`;
}

export interface EventSortableLike {
  startAt?: number | string | null;
  endAt?: number | string | null;
  typicalMonth?: number | null;
  status?: string | null;
  publishedAt?: number | string | null;
}

function parseEventTimestampMs(value: number | string | null | undefined): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (/^\d+$/.test(trimmed)) {
      const n = Number(trimmed);
      return Number.isFinite(n) && n > 0 ? n : null;
    }
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }
  return null;
}

function resolveEventSortKey(
  ev: EventSortableLike,
  nowMs: number
): { tier: number; primary: number } {
  const startMs = parseEventTimestampMs(ev.startAt);
  const endMs = parseEventTimestampMs(ev.endAt);
  const isCompleted = String(ev.status ?? '').toLowerCase() === 'completed';

  if (startMs !== null) {
    // Default 24h window when endAt is omitted so today's date-only or active events stay on top.
    const effectiveEnd = endMs !== null && endMs >= startMs ? endMs : startMs + 86_400_000;
    if (!isCompleted && effectiveEnd >= nowMs) {
      return { tier: 0, primary: startMs };
    }
    return { tier: 3, primary: -startMs };
  }

  if (
    typeof ev.typicalMonth === 'number' &&
    Number.isFinite(ev.typicalMonth) &&
    ev.typicalMonth >= 1 &&
    ev.typicalMonth <= 12
  ) {
    const d = new Date(nowMs);
    const curYear = d.getUTCFullYear();
    const curMonth = d.getUTCMonth() + 1;
    const targetYear = ev.typicalMonth >= curMonth ? curYear : curYear + 1;
    return { tier: 1, primary: Date.UTC(targetYear, ev.typicalMonth - 1, 15) };
  }

  const pubMs = parseEventTimestampMs(ev.publishedAt) ?? 0;
  return { tier: 2, primary: -pubMs };
}

/**
 * Sorts events so the closest occurring / upcoming event is always on top:
 *  Tier 0: Scheduled upcoming or ongoing events (earliest startAt first)
 *  Tier 1: Undated recurring series with typicalMonth (next upcoming month first)
 *  Tier 2: News-derived events without scheduled date (newest publishedAt first)
 *  Tier 3: Already-ended / completed events (most recently ended first)
 */
export function sortEventsByClosestUpcoming<T extends EventSortableLike>(
  events: readonly T[],
  nowMs: number = Date.now()
): T[] {
  return events
    .filter((ev) => String(ev.status ?? '').toLowerCase() !== 'cancelled')
    .slice()
    .sort((a, b) => {
      const ka = resolveEventSortKey(a, nowMs);
      const kb = resolveEventSortKey(b, nowMs);
      if (ka.tier !== kb.tier) return ka.tier - kb.tier;
      return ka.primary - kb.primary;
    });
}
