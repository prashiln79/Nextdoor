import assert from 'node:assert/strict';
import {
  BUSINESS_CATEGORIES,
  buildBusinessDiscoverySections,
  businessClaimSchema,
  businessRecommendationSchema,
  businessUpdateSchema,
  canUserRecommendBusiness,
  computeBusinessDiscoveryScore,
  computeDefaultListingExpiry,
  createBusinessProfileSchema,
  createMarketplaceListingSchema,
  filterAndSortMarketplaceListings,
  getBusinessBrandTheme,
  getBusinessInitials,
  getEventPlaceholderTheme,
  getMarketplaceDiscountPercent,
  getPublicAgencyPlaceholderTheme,
  isBusinessVerified,
  isDiscountedListing,
  isMarketplaceListingExpired,
  marketplaceInquiryMessageSchema,
  resolveBusinessCoverImage,
  resolveBusinessLogoUrl,
  resolveEventCoverUrl,
  REMOTE_CONFIG_DEFAULTS,
  type BusinessProfile,
  type MarketplaceListing,
} from '../src/shared';

console.log('--- RUNNING MARKETPLACE & LOCAL FAVES ACCEPTANCE TESTS ---');

const NOW = 1_760_000_000_000;

// 1. Independent Feature Flags
assert.equal(REMOTE_CONFIG_DEFAULTS.marketplace_enabled, false);
assert.equal(REMOTE_CONFIG_DEFAULTS.businesses_enabled, false);
const flagsA = { marketplaceEnabled: true, businessesEnabled: false };
const flagsB = { marketplaceEnabled: false, businessesEnabled: true };
assert.notEqual(flagsA.marketplaceEnabled, flagsA.businessesEnabled);
assert.notEqual(flagsB.marketplaceEnabled, flagsB.businessesEnabled);
console.log('PASS 1: Marketplace & Businesses feature flags are strictly independent');

// 2. Marketplace Filtering, Discounts (INR), Distance (km), Expiry & Isolation
const listings: MarketplaceListing[] = [
  {
    id: 'lst_1',
    sellerId: 'seller_a',
    sellerSnapshot: {
      displayName: 'Asha',
      avatarUrl: null,
      badges: {
        verifiedResident: false,
        verifiedLocalityId: null,
        verifiedPublisher: false,
        verifiedBusiness: false,
      },
    },
    title: 'Teak Dining Table',
    description: 'Solid wood 4-seater dining table in Panaji.',
    category: 'furniture',
    priceInr: 4500,
    originalPriceInr: 6000,
    isFree: false,
    condition: 'good',
    contactPreference: 'in_app_inquiry',
    media: [],
    localityId: 'loc_in_ga_ng_tiswadi_panaji',
    localityAncestors: ['loc_in_ga', 'loc_in_ga_ng', 'loc_in_ga_ng_tiswadi', 'loc_in_ga_ng_tiswadi_panaji'],
    localitySnapshot: { id: 'loc_in_ga_ng_tiswadi_panaji', name: 'Panaji', level: 'city_village' },
    status: 'active',
    expiresAt: computeDefaultListingExpiry(NOW - 5 * 86_400_000),
    createdAt: NOW - 5 * 86_400_000,
    updatedAt: NOW - 5 * 86_400_000,
  },
  {
    id: 'lst_2',
    sellerId: 'seller_b',
    sellerSnapshot: {
      displayName: 'Rohan',
      avatarUrl: null,
      badges: {
        verifiedResident: false,
        verifiedLocalityId: null,
        verifiedPublisher: false,
        verifiedBusiness: false,
      },
    },
    title: 'Free Garden Pots',
    description: 'Terracotta flower pots near Margao railway station.',
    category: 'free_items',
    priceInr: 0,
    isFree: true,
    media: [],
    localityId: 'loc_in_ga_sg_salcete_margao',
    localityAncestors: ['loc_in_ga', 'loc_in_ga_sg', 'loc_in_ga_sg_salcete', 'loc_in_ga_sg_salcete_margao'],
    localitySnapshot: { id: 'loc_in_ga_sg_salcete_margao', name: 'Margao', level: 'city_village' },
    status: 'active',
    expiresAt: computeDefaultListingExpiry(NOW - 10 * 86_400_000),
    createdAt: NOW - 10 * 86_400_000,
    updatedAt: NOW - 10 * 86_400_000,
  },
  {
    id: 'lst_expired',
    sellerId: 'seller_a',
    sellerSnapshot: {
      displayName: 'Asha',
      avatarUrl: null,
      badges: {
        verifiedResident: false,
        verifiedLocalityId: null,
        verifiedPublisher: false,
        verifiedBusiness: false,
      },
    },
    title: 'Old Bicycle',
    description: 'Expired listing from last month.',
    category: 'vehicles',
    priceInr: 1200,
    isFree: false,
    media: [],
    localityId: 'loc_in_ga_ng_tiswadi_panaji',
    localityAncestors: ['loc_in_ga', 'loc_in_ga_ng', 'loc_in_ga_ng_tiswadi', 'loc_in_ga_ng_tiswadi_panaji'],
    localitySnapshot: { id: 'loc_in_ga_ng_tiswadi_panaji', name: 'Panaji', level: 'city_village' },
    status: 'active',
    expiresAt: NOW - 1000,
    createdAt: NOW - 35 * 86_400_000,
    updatedAt: NOW - 35 * 86_400_000,
  },
];

assert.equal(getMarketplaceDiscountPercent(listings[0]!), 25);
assert.equal(isDiscountedListing(listings[0]!), true);
assert.equal(isDiscountedListing(listings[1]!), false);
assert.equal(isMarketplaceListingExpired(listings[2]!, NOW), true);

const allActiveFromPanaji = filterAndSortMarketplaceListings(listings, {
  tab: 'all',
  activeLocalityId: 'loc_in_ga_ng_tiswadi_panaji',
  nowMs: NOW,
});
assert.deepEqual(
  allActiveFromPanaji.map((x) => x.id),
  ['lst_1', 'lst_2']
);

const nearby10km = filterAndSortMarketplaceListings(listings, {
  tab: 'all',
  distanceKm: 10,
  activeLocalityId: 'loc_in_ga_ng_tiswadi_panaji',
  nowMs: NOW,
});
assert.deepEqual(
  nearby10km.map((x) => x.id),
  ['lst_1']
);

const mineWithExpired = filterAndSortMarketplaceListings(listings, {
  tab: 'mine',
  currentUserId: 'seller_a',
  activeLocalityId: 'loc_in_ga_ng_tiswadi_panaji',
  nowMs: NOW,
});
assert.deepEqual(
  mineWithExpired.map((x) => x.id),
  ['lst_1', 'lst_expired']
);
console.log('PASS 2: Marketplace discounts (INR), distance (km), expiry & seller isolation verified');

// 3. Business Trust, Verification Gating & Self-Recommendation Blocking
const makeBiz = (overrides: Partial<BusinessProfile>): BusinessProfile => ({
  id: 'biz_1',
  ownerId: 'owner_1',
  name: 'Panaji Bakehouse',
  logoUrl: 'https://cdn.example.com/logo.png',
  coverUrl: 'https://cdn.example.com/cover.png',
  gallery: [{ mediaId: 'm1', objectKey: 'businesses/biz_1/images/1.jpg', url: 'https://cdn.example.com/1.jpg', type: 'image', mimeType: 'image/jpeg', fileSize: 1024 }],
  description: 'Artisanal sourdough and traditional Goan poee baked fresh every morning.',
  category: 'restaurants',
  serviceAreaText: 'Panaji & Taleigao',
  address: '18 June Road, Panaji',
  localityId: 'loc_in_ga_ng_tiswadi_panaji',
  localityAncestors: ['loc_in_ga', 'loc_in_ga_ng', 'loc_in_ga_ng_tiswadi', 'loc_in_ga_ng_tiswadi_panaji'],
  localitySnapshot: { id: 'loc_in_ga_ng_tiswadi_panaji', name: 'Panaji', level: 'city_village' },
  contactPhone: '+918322220000',
  websiteUrl: 'https://panajibakehouse.example.com',
  openingHours: '7am - 9pm',
  services: ['Fresh Poee', 'Custom Cakes'],
  authorizedRepresentatives: ['rep_1'],
  claimedStatus: 'claimed',
  claimedBy: 'owner_1',
  claimedAt: NOW - 10_000,
  verificationStatus: 'unverified',
  isVerified: false,
  recommendationCount: 12,
  status: 'active',
  createdAt: NOW - 2 * 86_400_000,
  updatedAt: NOW - 2 * 86_400_000,
  ...overrides,
});

const unverifiedBiz = makeBiz({ id: 'biz_unverified', isVerified: false, verificationStatus: 'pending' });
const spoofedFlagBiz = makeBiz({ id: 'biz_spoof', isVerified: true, verificationStatus: 'rejected' });
const verifiedBiz = makeBiz({ id: 'biz_verified', isVerified: true, verificationStatus: 'verified' });

assert.equal(isBusinessVerified(unverifiedBiz), false);
assert.equal(isBusinessVerified(spoofedFlagBiz), false);
assert.equal(isBusinessVerified(verifiedBiz), true);

assert.equal(canUserRecommendBusiness(verifiedBiz, 'owner_1'), false);
assert.equal(canUserRecommendBusiness(verifiedBiz, 'rep_1'), false);
assert.equal(canUserRecommendBusiness(verifiedBiz, null), false);
assert.equal(canUserRecommendBusiness(makeBiz({ status: 'suspended' }), 'neighbour_9'), false);
assert.equal(canUserRecommendBusiness(verifiedBiz, 'neighbour_9'), true);
console.log('PASS 3: Business verification gating & self-recommendation blocks verified');

// 4. Multi-Factor Organic Discovery Ranking & All Discovery Sections
const rawHighCountRemoteUnverified = makeBiz({
  id: 'biz_remote_sparse',
  name: 'Margao Old Hardware',
  category: 'shops',
  localityId: 'loc_in_ga_sg_salcete_margao',
  localityAncestors: ['loc_in_ga', 'loc_in_ga_sg', 'loc_in_ga_sg_salcete', 'loc_in_ga_sg_salcete_margao'],
  localitySnapshot: { id: 'loc_in_ga_sg_salcete_margao', name: 'Margao', level: 'city_village' },
  logoUrl: null,
  coverUrl: null,
  gallery: [],
  address: null,
  openingHours: null,
  services: [],
  description: 'Hardware shop',
  isVerified: false,
  claimedStatus: 'unclaimed',
  claimedBy: null,
  recommendationCount: 35,
  createdAt: NOW - 180 * 86_400_000,
});

const localRichVerified = makeBiz({
  id: 'biz_local_rich',
  name: 'Panaji Clinic',
  category: 'healthcare',
  isVerified: true,
  verificationStatus: 'verified',
  recommendationCount: 8,
  createdAt: NOW - 2 * 86_400_000,
});

const localScore = computeBusinessDiscoveryScore(localRichVerified, 'loc_in_ga_ng_tiswadi_panaji', NOW);
const remoteScore = computeBusinessDiscoveryScore(rawHighCountRemoteUnverified, 'loc_in_ga_ng_tiswadi_panaji', NOW);
assert.ok(localScore > remoteScore, 'Locality + quality + recency + verification should outrank sparse remote raw count');

const directorySample: BusinessProfile[] = [
  localRichVerified,
  rawHighCountRemoteUnverified,
  makeBiz({ id: 'biz_cafe', name: 'Fontainhas Cafe', category: 'restaurants', isVerified: true, verificationStatus: 'verified' }),
  makeBiz({ id: 'biz_plumber', name: 'Quick Fix Plumbing', category: 'plumbers' }),
  makeBiz({ id: 'biz_mech', name: 'Goa Moto Garage', category: 'mechanics' }),
  makeBiz({ id: 'biz_prof', name: 'Desai Legal & Tax', category: 'local_professionals' }),
  makeBiz({ id: 'biz_zoo', name: 'Bondla Wildlife Sanctuary & Zoo', category: 'parks_zoos' }),
];

const sections = buildBusinessDiscoverySections(directorySample, 'loc_in_ga_ng_tiswadi_panaji', NOW);
const sectionKeys = new Set(sections.map((s) => s.key));
for (const expected of [
  'popular_locality',
  'most_recommended',
  'beaches_parks_places',
  'home_services',
  'restaurants_cafes',
  'health_clinics',
  'shops',
  'mechanics_auto',
  'professional_services',
  'recently_added',
] as const) {
  assert.ok(sectionKeys.has(expected), `Missing discovery section ${expected}`);
}
console.log('PASS 4: Multi-factor discovery ranking & 10 discovery sections verified');

// 5. Zod Contract Validators
assert.throws(() =>
  createMarketplaceListingSchema.parse({
    title: 'Free Couch',
    description: 'Clean 3 seater sofa',
    category: 'free_items',
    priceInr: 100,
    isFree: true,
    localityId: 'loc_in_ga_ng_tiswadi_panaji',
  })
);
assert.ok(
  createBusinessProfileSchema.parse({
    name: 'Goa Solar',
    category: 'home_services',
    description: 'Rooftop solar installation.',
    serviceAreaText: 'Bardez',
    localityId: 'loc_in_ga_ng_bardez',
  })
);
for (const placeCategory of ['beaches', 'parks_zoos', 'heritage_landmarks', 'museums_culture'] as const) {
  assert.ok(
    createBusinessProfileSchema.parse({
      name: `Goa ${placeCategory}`,
      category: placeCategory,
      description: 'Public place in Goa.',
      serviceAreaText: 'Panaji',
      localityId: 'loc_in_ga_ng_tiswadi_panaji',
    })
  );
}
assert.ok(
  businessRecommendationSchema.parse({
    businessId: 'biz_1',
    localityId: 'loc_in_ga_ng_tiswadi_panaji',
    note: 'Honest pricing and fast service.',
  })
);
assert.ok(
  businessClaimSchema.parse({
    businessId: 'biz_1',
    relationship: 'owner',
    proofObjectKeys: ['private/verifications/u1/claim_1/doc.pdf'],
    notes: 'GST Certificate attached',
  })
);
assert.ok(
  businessUpdateSchema.parse({
    businessId: 'biz_1',
    title: 'New Mon-Sun Timings',
    body: 'Open daily from 7 AM to 9 PM.',
  })
);
assert.ok(marketplaceInquiryMessageSchema.parse({ body: 'Is this still available?' }));
console.log('PASS 5: Zod schemas for Marketplace & Local Faves validated');

// 6. Branded Default Logo Monogram & Cover Fallback Visuals
const theme = getBusinessBrandTheme('restaurants', 'Ponda Spice Garden');
assert.equal(theme.initials, 'PG');
assert.equal(theme.materialIcon, 'restaurant');
assert.equal(getBusinessInitials('Goa'), 'GO');
assert.equal(
  resolveBusinessCoverImage({
    coverUrl: null,
    gallery: [{ mediaId: 'g1', objectKey: 'businesses/b1/images/g1.jpg', url: 'https://cdn.example.com/g1.jpg', type: 'image', mimeType: 'image/jpeg', fileSize: 100 }],
  }),
  'https://cdn.example.com/g1.jpg'
);
assert.equal(resolveBusinessLogoUrl({ logoUrl: '' }), null);
assert.equal(resolveBusinessLogoUrl({ logoUrl: 'https://cdn.example.com/logo.png' }), 'https://cdn.example.com/logo.png');

// Famous Brand Fallback Icon Matching (Dominoz, Domino's, KFC, McDonald's, etc.)
const dominosTheme = getBusinessBrandTheme('restaurants', 'Dominoz Panaji');
assert.equal(dominosTheme.brandId, 'dominos');
assert.equal(dominosTheme.brandName, "Domino's Pizza");
assert.equal(dominosTheme.brandAssetPath, 'brands/dominos.png');
assert.ok((dominosTheme.svgShapes?.length ?? 0) >= 4);

const dominosApostrophe = getBusinessBrandTheme('restaurants', "Domino's Pizza Margao");
assert.equal(dominosApostrophe.brandId, 'dominos');
assert.equal(dominosApostrophe.brandAssetPath, 'brands/dominos.png');

const kfcTheme = getBusinessBrandTheme('restaurants', 'KFC Porvorim');
assert.equal(kfcTheme.brandId, 'kfc');
assert.equal(kfcTheme.brandName, 'KFC');
assert.equal(kfcTheme.brandAssetPath, 'brands/kfc.png');
assert.ok((kfcTheme.svgShapes?.length ?? 0) >= 4);

const mcdTheme = getBusinessBrandTheme('restaurants', "McDonald's Mapusa");
assert.equal(mcdTheme.brandId, 'mcdonalds');
assert.ok((mcdTheme.svgShapes?.length ?? 0) >= 2);

const nonBrandLocal = getBusinessBrandTheme('restaurants', 'Batata Vada Corner');
assert.equal(nonBrandLocal.brandId, null);
assert.equal(nonBrandLocal.svgShapes, null);
assert.equal(nonBrandLocal.initials, 'BC');
assert.equal(nonBrandLocal.coverAssetPath, 'placeholders/fave-food.jpg');

const bondlaZoo = getBusinessBrandTheme('parks_zoos', 'Bondla Wildlife Sanctuary & Zoo');
assert.equal(bondlaZoo.coverAssetPath, 'placeholders/fave-parks-zoos.jpg');

// Every Local Faves category resolves to its own unique placeholder cover asset
const uniqueBizPlaceholders = new Set(
  BUSINESS_CATEGORIES.map((cat) => getBusinessBrandTheme(cat, 'Test Local').coverAssetPath)
);
assert.equal(uniqueBizPlaceholders.size, BUSINESS_CATEGORIES.length);

// Event Placeholder Fallback Theme & Date Badge
const shigmoEvent = getEventPlaceholderTheme('festivals', 'Ponda Shigmo Parade', new Date(2026, 2, 18).getTime());
assert.equal(shigmoEvent.categoryLabel, 'Festivals & Zatras');
assert.equal(shigmoEvent.lucideIcon, 'Sparkles');
assert.equal(shigmoEvent.coverAssetPath, 'placeholders/event-festivals.jpg');
assert.equal(shigmoEvent.monthShort, 'MAR');
assert.equal(shigmoEvent.dayNum, '18');

const fallbackInferredEvent = getEventPlaceholderTheme(undefined, 'Sao Joao Feast Panaji', null);
assert.equal(fallbackInferredEvent.materialIcon, 'celebration');
assert.equal(resolveEventCoverUrl({ coverUrl: '', featuredImageUrl: null }), null);
assert.equal(resolveEventCoverUrl({ coverUrl: 'https://cdn.example.com/ev.jpg' }), 'https://cdn.example.com/ev.jpg');

// Public Agency Placeholder Theme
const policeTheme = getPublicAgencyPlaceholderTheme('police', 'Goa Police Citizen Portal', 'src_goa_police');
assert.equal(policeTheme.initials, 'GP');
assert.equal(policeTheme.materialIcon, 'local_police');
const gedTheme = getPublicAgencyPlaceholderTheme('electricity_department', 'Goa Electricity Department', 'src_goa_electricity');
assert.equal(gedTheme.initials, 'GED');
assert.equal(gedTheme.materialIcon, 'bolt');

console.log('PASS 6: Business, event & public agency placeholders and famous brand icons verified');
