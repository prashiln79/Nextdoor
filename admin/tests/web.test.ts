import '@angular/compiler';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { WebCacheActions } from '../src/app/web/store/web-cache.actions';
import {
  initialWebCacheState,
  webCacheReducer,
} from '../src/app/web/store/web-cache.reducer';
import {
  selectActiveLocalityId,
  selectAppSettings,
  selectEventsCache,
  selectFollowedLocalityIds,
  selectPostsCacheForScope,
  selectSavedListingIds,
  selectSavedSearches,
} from '../src/app/web/store/web-cache.selectors';
import { appRoutes } from '../src/app/app.routes';
import {
  buildAdminPostReplyDocLocal,
  resolveCitizenReportClosureSteps,
} from '../src/app/core/firebase/admin-data.service';
import {
  filterAndSortPublishedArticles,
  groupPublishedArticles,
  summarizePublishedArticles,
} from '../src/app/features/news/news-ui-helpers';
import {
  buildCmsContentDedupeKeys,
  buildCmsEventSeriesDedupeKeys,
  buildCmsEventSeriesRecordLocal,
  buildLocalFavBusinessProfileLocal,
  buildLocalFavDedupeKeys,
  buildMarketplaceDedupeKeys,
  buildSeededMarketplaceListingLocal,
  detectGoaLocalitiesLocal,
  detectNewsCategoryLocal,
  findDuplicateMatch,
} from '../src/app/core/services/admin-firestore-helpers';
import {
  DATA_COLLECTOR_CATALOG,
  buildDiscoveryExistingIndex,
  buildDiscoverySampleJson,
  classifyJsonRecordToCollector,
  parseDataDiscoveryJson,
} from '../src/app/core/services/data-discovery-engine';
import {
  DEFAULT_GUEST_ACCESS_CONFIG,
  GOA_LOCALITIES_SEED,
  NEWS_CATEGORIES,
  NEWS_LABELS,
  formatNewsCategoryLabel,
  formatNewsTrustLabel,
  mapRawCategoryToFeedCategory,
  MARKETPLACE_CATEGORIES,
  VERIFIED_GOA_SOURCE_DIRECTORY,
  buildEventFromNewsInput,
  buildLocalityAlertFromNewsInput,
  buildLocalitySnapshot,
  buildYouTubeChannelFeedUrl,
  buildYouTubeEmbedUrl,
  extractYouTubeVideoId,
  resolveYouTubeWatchUrl,
  getBusinessBrandTheme,
  getBusinessCategoryLabel,
  getDeterministicPublisherAlertId,
  getDeterministicPublisherEventId,
  getEventPlaceholderTheme,
  getLocalBusinessDirectionsUrl,
  getPublicAgencyLocationAndDirections,
  getPublicAgencyPlaceholderTheme,
  inferAlertSeverityFromText,
  inferEventCategoryFromText,
  isExpiredTimestamp,
  isYouTubeSourceRecord,
  resolveEventTimestampFromDate,
  resolveExpiryTimestampFromDate,
  sortEventsByClosestUpcoming,
  type EventItem,
  type LocalityAlert,
  type NewsArticle,
} from '../src/app/shared';

console.log('--- RUNNING GOA CONNECT WEB PLATFORM TESTS ---');

// 1. NgRx Store Reducer & Selectors
{
  let state = initialWebCacheState;
  state = webCacheReducer(
    state,
    WebCacheActions.setActiveLocality({ localityId: 'loc_in_ga_sg_ponda' })
  );
  assert.equal(selectActiveLocalityId.projector(state), 'loc_in_ga_sg_ponda');

  state = webCacheReducer(
    state,
    WebCacheActions.toggleFollowLocality({ localityId: 'loc_in_ga_ng_tiswadi' })
  );
  assert.deepEqual(selectFollowedLocalityIds.projector(state), ['loc_in_ga_ng_tiswadi']);

  state = webCacheReducer(
    state,
    WebCacheActions.toggleSavedListing({ listingId: 'listing_123' })
  );
  assert.deepEqual(selectSavedListingIds.projector(state), ['listing_123']);

  state = webCacheReducer(
    state,
    WebCacheActions.saveMarketplaceSearch({
      entry: {
        id: 'ss_1',
        label: 'Used furniture in Ponda',
        query: 'furniture',
        category: 'furniture',
        freeOnly: false,
        discountedOnly: false,
        distanceKm: 10,
        sortBy: 'newest',
        minPriceInr: null,
        maxPriceInr: 5000,
        localityId: 'loc_in_ga_sg_ponda',
        createdAt: 1000,
      },
    })
  );
  assert.equal(selectSavedSearches.projector(state).length, 1);

  state = webCacheReducer(
    state,
    WebCacheActions.cachePostsFeed({
      scopeKey: 'loc_in_ga_sg_ponda:all',
      items: [
        {
          id: 'p1',
          authorId: 'u1',
          body: 'Test post',
          localityId: 'loc_in_ga_sg_ponda',
          createdAt: 1000,
        },
      ],
      fetchedAt: 5000,
    })
  );
  assert.equal(
    selectPostsCacheForScope('loc_in_ga_sg_ponda:all').projector(state)?.items.length,
    1
  );

  state = webCacheReducer(
    state,
    WebCacheActions.cacheNewsFeed({
      scopeKey: 'loc_in_ga:all',
      items: [
        {
          id: 'n1',
          headline: 'Unpublished test news',
          excerpt: 'Should be cleared on invalidation',
          category: 'goa_news',
          sourcePublishedAt: 1000,
          status: 'published',
        },
      ],
      fetchedAt: 5000,
    })
  );
  state = webCacheReducer(
    state,
    WebCacheActions.cacheNewsDetail({
      item: {
        id: 'n1',
        headline: 'Unpublished test news',
        excerpt: 'Should be cleared on invalidation',
        category: 'goa_news',
        sourcePublishedAt: 1000,
        status: 'published',
      },
      fetchedAt: 5000,
    })
  );
  state = webCacheReducer(state, WebCacheActions.invalidateFeedCaches());
  assert.deepEqual(state.postsByScope, {});
  assert.deepEqual(state.newsByScope, {});
  assert.deepEqual(state.newsDetailsById, {});
  assert.deepEqual(state.postDetailsById, {});
  assert.equal(state.eventsCache, null);

  state = webCacheReducer(state, WebCacheActions.clearUserCache());
  assert.deepEqual(selectSavedListingIds.projector(state), []);
  assert.deepEqual(selectSavedSearches.projector(state), []);

  state = webCacheReducer(
    state,
    WebCacheActions.setAppSettings({
      appSettings: {
        id: 'global',
        appDisplayName: 'Goa Connect Beta',
        featureFlags: {
          marketplaceEnabled: false,
          groupsEnabled: true,
          eventsEnabled: false,
          businessesEnabled: true,
        },
        guestAccess: {
          ...DEFAULT_GUEST_ACCESS_CONFIG,
          guestAccessEnabled: false,
          allowGuestMarketplace: false,
        },
        updatedAt: 9999,
      },
    })
  );
  const updatedSettings = selectAppSettings.projector(state);
  assert.equal(updatedSettings.appDisplayName, 'Goa Connect Beta');
  assert.equal(updatedSettings.featureFlags.marketplaceEnabled, false);
  assert.equal(updatedSettings.featureFlags.eventsEnabled, false);
  assert.equal(updatedSettings.guestAccess?.guestAccessEnabled, false);
  console.log('PASS 1: NgRx WebCacheStore reducer, selectors & live appSettings verified');
}

// 2. All 9 primary Nextdoor-inspired navigation routes + detail/CMS routes present
{
  const rootWebRoute = appRoutes.find((r) => r.path === '');
  assert.ok(rootWebRoute?.children, 'Root public web shell children should exist');
  const childPaths = new Set(rootWebRoute!.children!.map((c) => c.path));
  for (const required of [
    '',
    'marketplace',
    'marketplace/listing/:listingId',
    'local-faves',
    'local-faves/:businessId',
    'news',
    'news/:newsId',
    'public-agencies',
    'ask',
    'alerts',
    'groups',
    'events',
    'localities',
    'locality/:slug',
    'post/:postId',
    'search',
    'notifications',
    'messages',
    'help',
    'settings',
    'about',
  ]) {
    assert.ok(childPaths.has(required), `Missing required web route: ${required}`);
  }
  const dashboardRoute = appRoutes.find((r) => r.path === 'dashboard');
  assert.ok(
    dashboardRoute && (dashboardRoute.canActivate?.length ?? 0) > 0,
    'Admin CMS /dashboard route must remain guard-protected'
  );
  assert.ok(
    dashboardRoute?.children?.some((c) => c.path === 'cms/discovery'),
    'Admin CMS should expose unified cms/discovery route'
  );
  console.log('PASS 2: Combined Web + Admin routing coverage verified');
}

// 3. Goa locality seed, Marketplace categories & Public Agencies reuse shared contracts
{
  assert.ok(GOA_LOCALITIES_SEED.some((l) => l.id === 'loc_in_ga_sg_ponda'));
  assert.ok(MARKETPLACE_CATEGORIES.includes('free_items'));
  assert.ok(VERIFIED_GOA_SOURCE_DIRECTORY.length > 0);
  console.log('PASS 3: Shared Goa seed, Marketplace categories & Agencies verified');
}

// 4. SEO robots.txt & sitemap.xml disallow private routes & index public sections
{
  const publicDir = path.resolve(import.meta.dirname ?? '.', '../public');
  const robots = fs.readFileSync(path.join(publicDir, 'robots.txt'), 'utf8');
  const sitemap = fs.readFileSync(path.join(publicDir, 'sitemap.xml'), 'utf8');
  assert.ok(robots.includes('Disallow: /dashboard'));
  assert.ok(robots.includes('Disallow: /settings'));
  assert.ok(sitemap.includes('/marketplace'));
  assert.ok(sitemap.includes('/public-agencies'));
  console.log('PASS 4: SEO robots.txt and sitemap.xml verified');
}

// 5. Publisher-created Alerts & Expiry Date filtering
{
  const expiresAt = resolveExpiryTimestampFromDate('2026-12-20');
  assert.ok(expiresAt !== null);
  const duringSameDay = new Date(2026, 11, 20, 20, 0, 0).getTime();
  const afterDatePassed = new Date(2026, 11, 21, 0, 0, 1).getTime();
  assert.equal(isExpiredTimestamp(expiresAt, duringSameDay), false);
  assert.equal(isExpiredTimestamp(expiresAt, afterDatePassed), true);
  assert.equal(isExpiredTimestamp(null, afterDatePassed), false);

  const seedById = new Map(GOA_LOCALITIES_SEED.map((l) => [l.id, l]));
  const ponda = seedById.get('loc_in_ga_sg_ponda')!;
  const alertId = getDeterministicPublisherAlertId('art_test_ponda_water');
  assert.equal(alertId, 'pubalert_art_test_ponda_water');
  const alert = buildLocalityAlertFromNewsInput({
    alertId,
    title: 'Scheduled Water Supply Shutdown in Ponda',
    body: 'PWD maintenance affecting Ponda wards until evening.',
    publisherName: 'Digital Goa',
    severity: inferAlertSeverityFromText('Scheduled Water Supply Shutdown in Ponda'),
    localityNode: ponda,
    snapshot: buildLocalitySnapshot(ponda, seedById),
    expiresAt,
    createdBy: 'staff_1',
    nowMs: duringSameDay,
  });
  assert.equal(alert.severity, 'warning');
  assert.equal(alert.active, true);
  assert.equal(alert.body.includes('Source: Digital Goa'), true);
  assert.equal(alert.expiresAt, expiresAt);
  console.log('PASS 5: Publisher alert builder & expiry date filtering verified');
}

// 6. Event coverUrl caching in NgRx WebCacheStore
{
  let state = initialWebCacheState;
  state = webCacheReducer(
    state,
    WebCacheActions.cacheEvents({
      items: [
        {
          id: 'evt_ponda_zatra',
          title: 'Ponda Zatra',
          venue: 'Ponda',
          category: 'festivals',
          coverUrl: 'https://pub-example.r2.dev/events/evt_ponda_zatra/images/cover.jpg',
        },
        {
          id: 'evt_no_image',
          title: 'Ward Meeting',
          venue: 'Curti',
          coverUrl: null,
        },
      ],
      fetchedAt: 1700000005000,
    })
  );
  const cachedEvents = selectEventsCache.projector(state);
  assert.equal(cachedEvents?.items.length, 2);
  assert.equal(
    cachedEvents?.items[0]?.coverUrl,
    'https://pub-example.r2.dev/events/evt_ponda_zatra/images/cover.jpg'
  );
  assert.equal(cachedEvents?.items[1]?.coverUrl, null);
  console.log('PASS 6: Event coverUrl caching in WebCacheStore verified');
}

// 7. Local Faves BusinessProfile seeding normalizer & rules compatibility
{
  const biz = buildLocalFavBusinessProfileLocal({
    ownerId: 'staff_admin_1',
    name: 'Ponda Spice Garden',
    category: 'Restaurants',
    address: 'Tisk Ponda',
    services: 'Thali, Catering',
    localityId: 'loc_in_ga_sg_ponda_ponda_town',
    contactPhone: '0832-2310000',
    websiteUrl: 'https://example.com/ponda-spice',
    coverUrl: 'https://pub-example.r2.dev/businesses/b1/images/cover.jpg',
    status: 'active',
    isVerified: true,
    nowMs: 1700000009000,
  });
  assert.equal(biz.category, 'restaurants');
  assert.equal(biz.localityId, 'loc_in_ga_sg_ponda_ponda_town');
  assert.ok(biz.localityAncestors.length >= 1 && biz.localityAncestors.length <= 6);
  assert.equal(biz.status, 'active');
  assert.equal(biz.isVerified, true);
  assert.equal(biz.verificationStatus, 'verified');
  assert.equal(biz.claimedStatus, 'unclaimed');
  assert.deepEqual(biz.services, ['Thali', 'Catering']);
  assert.equal(biz.recommendationCount, 0);
  assert.throws(
    () =>
      buildLocalFavBusinessProfileLocal({
        ownerId: 'staff_admin_1',
        name: 'Bad Business',
        category: 'unsupported_category',
      }),
    /Unsupported Local Fave category/
  );
  const zooPlace = buildLocalFavBusinessProfileLocal({
    ownerId: 'staff_admin_1',
    name: 'Bondla Wildlife Sanctuary & Zoo',
    category: 'Zoo',
    localityId: 'loc_in_ga_sg_ponda',
    nowMs: 1700000009000,
  });
  const beachPlace = buildLocalFavBusinessProfileLocal({
    ownerId: 'staff_admin_1',
    name: 'Miramar Beach',
    category: 'Beach',
    localityId: 'loc_in_ga_ng_tiswadi_panaji',
    nowMs: 1700000009000,
  });
  const fortPlace = buildLocalFavBusinessProfileLocal({
    ownerId: 'staff_admin_1',
    name: 'Aguada Fort',
    category: 'Fort',
    localityId: 'loc_in_ga_ng_bardez',
    nowMs: 1700000009000,
  });
  const museumPlace = buildLocalFavBusinessProfileLocal({
    ownerId: 'staff_admin_1',
    name: 'Museum of Goa',
    category: 'Museum',
    localityId: 'loc_in_ga_ng_bardez',
    nowMs: 1700000009000,
  });
  assert.equal(zooPlace.category, 'parks_zoos');
  assert.equal(beachPlace.category, 'beaches');
  assert.equal(fortPlace.category, 'heritage_landmarks');
  assert.equal(museumPlace.category, 'museums_culture');
  assert.equal(getBusinessCategoryLabel('parks_zoos'), 'Parks, Zoos & Wildlife');
  assert.equal(getBusinessCategoryLabel('beaches'), 'Beaches & Coast');
  assert.equal(getBusinessBrandTheme('beaches', 'Miramar Beach').materialIcon, 'beach_access');
  console.log('PASS 7: Local Faves BusinessProfile seeding normalizer verified');
}

// 8. Marketplace listing seeding normalizer (INR, discount, 30d expiry)
{
  const listing = buildSeededMarketplaceListingLocal({
    sellerId: 'staff_admin_1',
    title: 'Teak Desk',
    description: 'Sturdy office desk near Panaji market.',
    category: 'Furniture',
    priceInr: 3500,
    originalPriceInr: 5000,
    isFree: false,
    condition: 'good',
    localityId: 'loc_in_ga_ng_tiswadi_panaji',
    nowMs: 1700000009000,
  });
  assert.equal(listing.category, 'furniture');
  assert.equal(listing.priceInr, 3500);
  assert.equal(listing.originalPriceInr, 5000);
  assert.equal(listing.condition, 'good');
  assert.ok((listing.expiresAt ?? 0) > 1700000009000);
  console.log('PASS 8: Marketplace listing seeding normalizer verified');
}

// 9. Famous Brand PNG/SVG fallback icons & Event/Agency placeholders
{
  const dominos = getBusinessBrandTheme('restaurants', 'Dominoz Mapusa');
  assert.equal(dominos.brandId, 'dominos');
  assert.equal(dominos.brandAssetPath, 'brands/dominos.png');
  assert.ok(fs.existsSync(path.resolve('public', 'brands', 'dominos.png')));
  const kfc = getBusinessBrandTheme('restaurants', 'KFC Panaji');
  assert.equal(kfc.brandId, 'kfc');
  assert.equal(kfc.brandAssetPath, 'brands/kfc.png');
  assert.ok(fs.existsSync(path.resolve('public', 'brands', 'kfc.png')));
  const localCafe = getBusinessBrandTheme('restaurants', 'Fontainhas Tea House');
  assert.equal(localCafe.brandId, null);
  assert.equal(localCafe.svgShapes, null);
  assert.equal(localCafe.coverAssetPath, 'placeholders/fave-food.jpg');
  const goaBeach = getBusinessBrandTheme('beaches', 'Miramar Beach');
  assert.equal(goaBeach.coverAssetPath, 'placeholders/fave-goa-places.jpg');
  const goaMechanic = getBusinessBrandTheme('mechanics', 'Ponda Auto Garage');
  assert.equal(goaMechanic.coverAssetPath, 'placeholders/fave-mechanics.jpg');
  for (const fileName of [
    'event-festivals.jpg',
    'event-music.jpg',
    'event-community.jpg',
    'fave-food.jpg',
    'fave-hotels.jpg',
    'fave-shops.jpg',
    'fave-electricians.jpg',
    'fave-plumbers.jpg',
    'fave-mechanics.jpg',
    'fave-healthcare.jpg',
    'fave-travel.jpg',
    'fave-professionals.jpg',
    'fave-services.jpg',
    'fave-goa-places.jpg',
    'fave-parks-zoos.jpg',
    'fave-heritage.jpg',
    'fave-museums.jpg',
  ]) {
    assert.ok(fs.existsSync(path.resolve('public', 'placeholders', fileName)), `Missing Web placeholder ${fileName}`);
  }

  const evtTheme = getEventPlaceholderTheme('music', 'Panaji Konkani Jazz Night', new Date(2026, 11, 25).getTime());
  assert.equal(evtTheme.materialIcon, 'music_note');
  assert.equal(evtTheme.coverAssetPath, 'placeholders/event-music.jpg');
  assert.equal(evtTheme.monthShort, 'DEC');
  assert.equal(evtTheme.dayNum, '25');

  const policeAgency = getPublicAgencyPlaceholderTheme('police', 'Goa Police Citizen Portal', 'src_goa_police');
  assert.equal(policeAgency.materialIcon, 'local_police');
  assert.equal(policeAgency.initials, 'GP');

  const policeMap = getPublicAgencyLocationAndDirections('src_goa_police', 'Goa Police Citizen Portal');
  assert.ok(policeMap.officeAddress.includes('Panaji'));
  assert.ok(policeMap.directionsUrl.startsWith('https://www.google.com/maps/dir/?api=1&destination='));

  const bizDirUrl = getLocalBusinessDirectionsUrl({
    name: 'Spice Garden Cafe',
    address: 'Main Market Road',
    localitySnapshot: { name: 'Ponda' },
  });
  assert.ok(bizDirUrl.startsWith('https://www.google.com/maps/dir/?api=1&destination='));
  assert.ok(bizDirUrl.includes('Spice%20Garden%20Cafe'));
  assert.ok(bizDirUrl.includes('Ponda'));

  assert.equal(extractYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(
    buildYouTubeEmbedUrl('dQw4w9WgXcQ'),
    'https://www.youtube.com/embed/dQw4w9WgXcQ?rel=0&playsinline=1&modestbranding=1'
  );
  assert.equal(
    resolveYouTubeWatchUrl('https://www.youtube.com/shorts/dQw4w9WgXcQ'),
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ'
  );
  assert.equal(
    buildYouTubeChannelFeedUrl('UC1234567890123456789012'),
    'https://www.youtube.com/feeds/videos.xml?channel_id=UC1234567890123456789012'
  );
  assert.equal(
    isYouTubeSourceRecord({
      feedUrl: 'https://www.youtube.com/feeds/videos.xml?channel_id=UC1234567890123456789012',
    }),
    true
  );
  assert.equal(
    isYouTubeSourceRecord({ feedUrl: 'https://digitalgoa.com/feed/', contentClassification: 'news_article' }),
    false
  );

  const evtId = getDeterministicPublisherEventId('art-event-1');
  assert.equal(evtId, 'pubevent_art-event-1');
  assert.equal(inferEventCategoryFromText('Shigmo Festival Parade in Mapusa'), 'festivals');
  const goaNode = GOA_LOCALITIES_SEED.find((l) => l.id === 'loc_in_ga')!;
  const builtEv = buildEventFromNewsInput({
    eventId: evtId,
    title: 'Shigmo Festival Parade',
    description: 'Traditional float parade through Mapusa market.',
    category: 'festivals',
    startAt: resolveEventTimestampFromDate('2026-12-30', '16:30')!,
    venue: 'Mapusa, Goa',
    localityNode: goaNode,
    snapshot: buildLocalitySnapshot(goaNode, new Map(GOA_LOCALITIES_SEED.map((l) => [l.id, l]))),
    organizerId: 'staff_1',
    organizerName: 'Digital Goa',
  });
  assert.equal(builtEv.id, evtId);
  assert.equal(Object.keys(builtEv).length, 18);
  assert.equal(builtEv.status, 'upcoming');
  console.log('PASS 9: Famous brand, event, agency, News-to-Event & YouTube RSS helpers verified');
}

// 10. Initial Content Seeding JSON duplicate prevention (CMS, Local Faves, Marketplace)
{
  // CMS Content duplicate detection across existing & batch entries
  const existingCmsMap = new Map<string, string>();
  for (const k of buildCmsContentDedupeKeys({
    id: 'cmsc_1',
    title: 'Ponda Municipal Market & Bus Stand Guide',
    contentType: 'local_guide',
    primaryLocalityId: 'loc_in_ga_sg_ponda',
    sourceUrl: 'https://www.goa.gov.in/market?utm_source=test',
  })) {
    existingCmsMap.set(k, 'Ponda Municipal Market & Bus Stand Guide');
  }
  const cmsBatchMap = new Map<string, string>();
  const cmsDupKeys = buildCmsContentDedupeKeys({
    title: '  ponda municipal market  bus stand guide! ',
    contentType: 'local_guide',
    primaryLocalityId: 'loc_in_ga_sg_ponda',
  });
  const cmsDup = findDuplicateMatch(cmsDupKeys, existingCmsMap, cmsBatchMap);
  assert.equal(cmsDup?.source, 'existing');

  const cmsNewKeys = buildCmsContentDedupeKeys({
    title: 'Margao KTC Bus Stand Guide',
    contentType: 'local_guide',
    primaryLocalityId: 'loc_in_ga_sg_salcete_margao',
  });
  assert.equal(findDuplicateMatch(cmsNewKeys, existingCmsMap, cmsBatchMap), null);
  for (const k of cmsNewKeys) cmsBatchMap.set(k, 'row #2');
  assert.equal(
    findDuplicateMatch(
      buildCmsContentDedupeKeys({
        title: 'Margao KTC Bus Stand Guide',
        contentType: 'local_guide',
        primaryLocalityId: 'loc_in_ga_sg_salcete_margao',
      }),
      existingCmsMap,
      cmsBatchMap
    )?.source,
    'batch'
  );

  // Local Faves duplicate detection (same town matches, other town allowed)
  const existingBizMap = new Map<string, string>();
  for (const k of buildLocalFavDedupeKeys({
    id: 'biz_1',
    name: 'Spice Garden Cafe',
    localityId: 'loc_in_ga_sg_ponda',
    contactPhone: '0832-2310000',
  })) {
    existingBizMap.set(k, 'Spice Garden Cafe (Ponda)');
  }
  assert.equal(
    findDuplicateMatch(
      buildLocalFavDedupeKeys({ name: 'spice garden cafe!', localityId: 'loc_in_ga_sg_ponda' }),
      existingBizMap,
      new Map()
    )?.source,
    'existing'
  );
  assert.equal(
    findDuplicateMatch(
      buildLocalFavDedupeKeys({ name: 'Spice Garden Cafe', localityId: 'loc_in_ga_ng_tiswadi_panaji' }),
      existingBizMap,
      new Map()
    ),
    null
  );

  // Marketplace duplicate detection (same listing title + locality + price/description)
  const existingMktMap = new Map<string, string>();
  for (const k of buildMarketplaceDedupeKeys({
    id: 'mkt_1',
    title: 'Teak Wood Study Table',
    localityId: 'loc_in_ga_sg_ponda',
    priceInr: 3500,
    isFree: false,
    description: 'Solid teak wood table in good condition',
  })) {
    existingMktMap.set(k, 'Teak Wood Study Table (Ponda)');
  }
  assert.equal(
    findDuplicateMatch(
      buildMarketplaceDedupeKeys({
        title: 'teak wood study table',
        localityId: 'loc_in_ga_sg_ponda',
        priceInr: 3500,
        isFree: false,
      }),
      existingMktMap,
      new Map()
    )?.source,
    'existing'
  );
  console.log('PASS 10: Initial Content Seeding JSON duplicate prevention verified across all 3 modes');

  // ── PASS 11: Auto-Detect Localities & Categories benchmarks + Worker parity ──
  const prudentLoc = detectGoaLocalitiesLocal({
    title: 'Tennisball Cricket Tournament | Antruz Patrakar Sangh | Ponda | Live | Prudent | 251226',
    description:
      'PRUDENT MEDIA GOA | Most Popular Goa News Channel Check out latest news on Goa, Politics, Business, Cricket, Technology, Automobile, Lifestyle & Health and Travel. #Goa_news_channel #konkani_news #prudent #goa #sankhali #tourism #goatourism',
  });
  assert.equal(prudentLoc.primary.id, 'loc_in_ga_sg_ponda_ponda_town');
  assert.ok(!prudentLoc.localityIds.includes('loc_in_ga_ng_bicholim_sanquelim'));

  assert.equal(
    detectNewsCategoryLocal({
      title: 'Tennisball Cricket Tournament | Antruz Patrakar Sangh | Ponda | Live | Prudent | 251226',
      description:
        'PRUDENT MEDIA GOA | Most Popular Goa News Channel Check out latest news on Goa, Politics, Business, Cricket, Technology, Automobile, Lifestyle & Health and Travel. #Goa_news_channel #konkani_news #prudent #goa #sankhali #tourism #goatourism',
    }).categoryId,
    'sports'
  );

  // Landmarks, datelines, and extended GOA_LOCALITIES_SEED villages (e.g., Nadora)
  assert.equal(
    detectGoaLocalitiesLocal({
      title: 'GMC doctors perform rare surgery in emergency ward',
      description: 'Health team commended.',
    }).primary.id,
    'loc_in_ga_ng_tiswadi_bambolim'
  );
  assert.equal(
    detectGoaLocalitiesLocal({
      title: 'Panchayat water pipeline work begins',
      description: 'MARGAO: Ward councillors reviewed the supply schedule.',
    }).primary.id,
    'loc_in_ga_sg_salcete_margao'
  );
  assert.equal(
    detectGoaLocalitiesLocal({
      title: 'Nadora gram sabha approves culvert repair',
      description: 'Residents in Bardez village discussed monsoon readiness.',
    }).primary.id,
    'loc_in_ga_ng_bardez_nadora'
  );

  // Negative guards: out-of-state Nerul & unrelated word "Broad"
  assert.equal(
    detectGoaLocalitiesLocal({
      title: 'Nerul Metro station escalator repaired in Navi Mumbai',
      description: 'Commuters faced brief delays.',
    }).primary.id,
    'loc_in_ga'
  );
  assert.equal(
    detectNewsCategoryLocal({
      title: 'General community notice issued for weekend schedule',
      description: 'Routine update.',
      categoryRaw: 'Broad updates',
    }).categoryId,
    'goa_news'
  );

  // Worker <-> Admin exact file parity check for newsAutoDetect.ts
  const adminDetectPath = path.resolve(
    process.cwd(),
    'src/app/shared/utils/newsAutoDetect.ts'
  );
  const workerDetectPath = path.resolve(
    process.cwd(),
    '../worker/src/lib/newsAutoDetect.ts'
  );
  assert.equal(
    fs.readFileSync(adminDetectPath, 'utf8'),
    fs.readFileSync(workerDetectPath, 'utf8'),
    'admin/src/app/shared/utils/newsAutoDetect.ts must match worker/src/lib/newsAutoDetect.ts'
  );

  // Canonical category & trust label normalization across all 13 categories and 5 labels
  for (const cat of NEWS_CATEGORIES) {
    const label = formatNewsCategoryLabel(cat, 'Uncategorized');
    assert.ok(label && !label.includes('_'), `Expected human-readable label for ${cat}, got "${label}"`);
  }
  assert.equal(formatNewsCategoryLabel('government', 'Uncategorized'), 'Politics & Govt');
  assert.equal(formatNewsCategoryLabel('roads', 'roads'), 'Roads & Transport');
  assert.equal(formatNewsCategoryLabel('food'), 'Food & Dining');
  assert.equal(formatNewsCategoryLabel('global_emergency'), 'Global & Health Emergency');
  assert.equal(formatNewsTrustLabel('global_advisory'), 'Global Advisory');
  assert.equal(
    detectNewsCategoryLocal({
      title: 'WHO issues new COVID-19 variant health & travel advisory',
      description: 'Global public health update and vaccination booster guidance.',
    }).categoryId,
    'global_emergency'
  );
  assert.equal(mapRawCategoryToFeedCategory('Utilities').categoryLabel, 'Infrastructure');
  assert.equal(mapRawCategoryToFeedCategory('Covid Advisory').categoryId, 'global_emergency');
  assert.equal(mapRawCategoryToFeedCategory('Uncategorized').categoryLabel, 'Goa News');
  for (const trust of NEWS_LABELS) {
    assert.ok(formatNewsTrustLabel(trust), `Missing trust label for ${trust}`);
  }
  console.log('PASS 11: Auto-Detect Localities & Categories benchmarks, news labeling & Worker parity verified');

  // ── PASS 12: Events Calendar JSON builder & duplicate detection ──
  const builtEvent = buildCmsEventSeriesRecordLocal({
    name: 'Ponda Zatra Festival',
    category: 'festivals',
    recurrencePattern: 'annual_lunar',
    startDateIso: '2027-02-18',
    localityIds: ['loc_in_ga_sg_ponda_ponda_town'],
    venue: 'Ponda Market Grounds',
    description: 'Annual temple & community fair.',
    createdBy: 'staff_1',
    nowMs: 1798000000000,
  });
  assert.equal(builtEvent.series.name, 'Ponda Zatra Festival');
  assert.equal(builtEvent.series.typicalMonth, 2);
  assert.equal(builtEvent.series.localityIds[0], 'loc_in_ga_sg_ponda_ponda_town');
  assert.equal(builtEvent.occurrence?.startDateIso, '2027-02-18');
  assert.equal(builtEvent.occurrence?.year, 2027);
  assert.equal(builtEvent.occurrence?.confirmationStatus, 'confirmed');

  assert.throws(
    () => buildCmsEventSeriesRecordLocal({ name: 'Bad Date Event', startDateIso: '2027-02-30', createdBy: 'staff_1' }),
    /Invalid calendar date/i
  );

  const existingEventKeys = new Map<string, string>();
  for (const k of buildCmsEventSeriesDedupeKeys({
    id: builtEvent.series.id,
    name: 'Ponda Zatra Festival',
    typicalMonth: 2,
  })) {
    existingEventKeys.set(k, 'Ponda Zatra Festival');
  }
  assert.equal(
    findDuplicateMatch(
      buildCmsEventSeriesDedupeKeys({ name: 'ponda zatra festival', typicalMonth: 2 }),
      existingEventKeys,
      new Map()
    )?.source,
    'existing'
  );
  console.log('PASS 12: Events Calendar JSON normalization & duplicate prevention verified');

  // ── PASS 13: Citizen Report issue closure workflow across all lifecycle states ──
  assert.deepEqual(resolveCitizenReportClosureSteps('submitted', 'resolved'), [
    'verified',
    'resolved',
  ]);
  assert.deepEqual(resolveCitizenReportClosureSteps('under_review', 'resolved'), [
    'verified',
    'resolved',
  ]);
  assert.deepEqual(resolveCitizenReportClosureSteps('verified', 'resolved'), ['resolved']);
  assert.deepEqual(resolveCitizenReportClosureSteps('forwarded_to_authority', 'resolved'), [
    'resolved',
  ]);
  assert.deepEqual(resolveCitizenReportClosureSteps('action_taken', 'resolved'), ['resolved']);
  assert.deepEqual(resolveCitizenReportClosureSteps('submitted', 'rejected'), ['rejected']);
  assert.deepEqual(resolveCitizenReportClosureSteps('resolved', 'resolved'), []);
  assert.deepEqual(resolveCitizenReportClosureSteps('rejected', 'rejected'), []);
  console.log('PASS 13: Citizen Report Civic Triage issue closure steps verified');

  // ── PASS 14: Admin-only community post reply validation & Firestore Comment schema ──
  assert.throws(
    () =>
      buildAdminPostReplyDocLocal({
        commentId: 'cmt_admin_1',
        actorUid: 'mod_1',
        isAdmin: false,
        post: { id: 'post_1', moderationStatus: 'active' },
        body: 'Moderator attempt',
      }),
    /Administrator privileges are required/i
  );
  assert.throws(
    () =>
      buildAdminPostReplyDocLocal({
        commentId: 'cmt_admin_2',
        actorUid: 'admin_1',
        isAdmin: true,
        post: { id: 'post_1', moderationStatus: 'hidden' },
        body: 'Reply on hidden post',
      }),
    /Only active community posts/i
  );
  assert.throws(
    () =>
      buildAdminPostReplyDocLocal({
        commentId: 'cmt_admin_3',
        actorUid: 'admin_1',
        isAdmin: true,
        post: { id: 'post_1', moderationStatus: 'active' },
        body: '   ',
      }),
    /Enter a reply/i
  );

  const longBody = `  ${'A'.repeat(1050)}  `;
  const adminComment = buildAdminPostReplyDocLocal({
    commentId: 'cmt_admin_4',
    actorUid: 'admin_1',
    isAdmin: true,
    post: { id: 'post_1', moderationStatus: 'active' },
    body: longBody,
    authorLabel: 'Prashil',
    nowMs: 1798000005000,
  });
  assert.deepEqual(Object.keys(adminComment).sort(), [
    'authorId',
    'authorSnapshot',
    'body',
    'createdAt',
    'id',
    'moderationStatus',
    'parentCommentId',
    'replyCount',
    'updatedAt',
  ]);
  assert.equal(adminComment.authorSnapshot.displayName, 'Prashil (Admin)');
  assert.deepEqual(adminComment.authorSnapshot.badges, {
    verifiedResident: false,
    verifiedLocalityId: null,
    verifiedPublisher: false,
    verifiedBusiness: false,
  });
  assert.equal(adminComment.body.length, 1000);
  assert.equal(adminComment.parentCommentId, null);
  assert.equal(adminComment.replyCount, 0);
  assert.equal(adminComment.moderationStatus, 'active');
  console.log('PASS 14: Admin-only community post reply validation & schema verified');

  // ── PASS 15: Closest occurring local event sorting ──────────────────────────
  const nowRef = Date.parse('2026-12-27T15:00:00Z');
  const orderedEvents = sortEventsByClosestUpcoming(
    [
      { id: 'past_older', startAt: Date.parse('2026-12-10T10:00:00Z') },
      { id: 'cancelled_evt', startAt: Date.parse('2026-12-27T18:00:00Z'), status: 'cancelled' },
      { id: 'future_feb', startAt: '2027-02-18' },
      { id: 'news_undated', publishedAt: nowRef - 3600_000 },
      { id: 'recurring_jan', typicalMonth: 1 },
      { id: 'tomorrow_music', startAt: Date.parse('2026-12-28T14:00:00Z') },
      { id: 'today_all_day', startAt: '2026-12-27' },
      { id: 'past_recent', startAt: Date.parse('2026-12-24T10:00:00Z') },
    ],
    nowRef
  );
  assert.deepEqual(
    orderedEvents.map((e) => e.id),
    [
      'today_all_day',
      'tomorrow_music',
      'future_feb',
      'recurring_jan',
      'news_undated',
      'past_recent',
      'past_older',
    ]
  );
  console.log('PASS 15: Closest occurring local event sorting verified');

  // ── PASS 16: Published News organization (summary stats, multi-filtering, sorting, grouping) ──
  const newsNow = Date.parse('2026-12-27T15:00:00Z');
  const makePubArticle = (
    id: string,
    overrides: Partial<NewsArticle>
  ): NewsArticle => ({
    id,
    title: `Story ${id}`,
    description: 'Goa update summary',
    canonicalUrl: `https://example.com/${id}`,
    originalUrl: `https://example.com/${id}`,
    publisherId: 'pub_herald',
    publisherName: 'Herald Goa',
    publisherVerified: true,
    publisherLogoUrl: null,
    categoryId: 'goa_news',
    categoryLabel: 'Goa News',
    localityIds: ['loc_in_ga'],
    thumbnailUrl: null,
    imageRightsStatus: 'cleared',
    publishingStatus: 'published',
    isWithdrawn: false,
    originalPublishedAt: newsNow - 3_600_000,
    publishedAt: newsNow - 1_800_000,
    expiresAt: null,
    revisionCount: 1,
    validationStatus: 'passed',
    trustScore: 90,
    sourceId: 'src_1',
    sourceFeedType: 'rss',
    externalGuid: id,
    fingerprint: `fp_${id}`,
    contentHash: `ch_${id}`,
    wordCount: 120,
    rejectionReason: null,
    createdAt: newsNow - 1_800_000,
    updatedAt: newsNow - 1_800_000,
    ...overrides,
  });

  const sampleArticles: NewsArticle[] = [
    makePubArticle('a_live_tourism', {
      title: 'Palolem Beach Water Sports Advisory',
      categoryId: 'tourism',
      categoryLabel: 'Tourism',
      localityIds: ['loc_in_ga_sg_canacona'],
      publishedAt: newsNow - 1_000_000,
    }),
    makePubArticle('a_live_yt', {
      title: 'Prudent Tonight Bulletin',
      publisherId: 'pub_prudent',
      publisherName: 'Prudent Media Goa',
      originalUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      canonicalUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      categoryId: 'roads',
      categoryLabel: 'Roads & Transport',
      localityIds: ['loc_in_ga_ng_tiswadi_panaji'],
      publishedAt: newsNow - 90_000_000, // yesterday
    }),
    makePubArticle('a_expired', {
      title: 'Yesterday Road Closure',
      expiresAt: newsNow - 60_000,
      publishedAt: newsNow - 200_000_000,
    }),
    makePubArticle('a_unpublished', {
      title: 'Hidden Draft Story',
      publishingStatus: 'unpublished',
    }),
  ];

  const alertMap: Record<string, LocalityAlert> = {
    [getDeterministicPublisherAlertId('a_live_tourism')]: {
      id: getDeterministicPublisherAlertId('a_live_tourism'),
      localityId: 'loc_in_ga_sg_canacona',
      localityAncestors: ['loc_in', 'loc_in_ga'],
      localitySnapshot: { id: 'loc_in_ga_sg_canacona', name: 'Canacona', level: 'taluka' },
      title: 'Advisory',
      body: 'Swim safety',
      severity: 'warning',
      active: true,
      expiresAt: null,
      createdBy: 'admin_1',
      createdAt: newsNow,
    },
  };
  const eventMap: Record<string, EventItem> = {};

  const stats = summarizePublishedArticles(sampleArticles, alertMap, eventMap, newsNow);
  assert.equal(stats.total, 4);
  assert.equal(stats.liveCount, 2);
  assert.equal(stats.expiredCount, 1);
  assert.equal(stats.unpublishedOrArchivedCount, 1);
  assert.equal(stats.youtubeCount, 1);
  assert.equal(stats.withAlertCount, 1);

  const liveFiltered = filterAndSortPublishedArticles(
    sampleArticles,
    {
      searchText: '',
      statusFilter: 'LIVE',
      categoryFilter: 'ALL',
      localityFilter: 'ALL',
      publisherFilter: 'ALL',
      mediaFormat: 'ALL',
      linkedFilter: 'ALL',
      hideExpired: false,
      sortBy: 'published_desc',
    },
    alertMap,
    eventMap,
    newsNow
  );
  assert.deepEqual(
    liveFiltered.map((a) => a.id),
    ['a_live_tourism', 'a_live_yt']
  );

  const ytOnly = filterAndSortPublishedArticles(
    sampleArticles,
    {
      searchText: '',
      statusFilter: 'ALL',
      categoryFilter: 'ALL',
      localityFilter: 'ALL',
      publisherFilter: 'ALL',
      mediaFormat: 'youtube',
      linkedFilter: 'ALL',
      hideExpired: false,
      sortBy: 'published_desc',
    },
    alertMap,
    eventMap,
    newsNow
  );
  assert.deepEqual(
    ytOnly.map((a) => a.id),
    ['a_live_yt']
  );

  const groupedByCat = groupPublishedArticles(liveFiltered, 'category', newsNow);
  assert.equal(groupedByCat.length, 2);
  const groupedByDay = groupPublishedArticles(liveFiltered, 'day', newsNow);
  assert.ok(groupedByDay.length >= 1);
  console.log('PASS 16: Published News Management filtering, stats & grouping verified');
}

// ── PASS 17: Unified Goa Data Discovery & Import Engine (multi-collector routing & dedupe) ──
{
  assert.deepEqual(
    DATA_COLLECTOR_CATALOG.map((c) => c.id),
    ['local_faves', 'events', 'public_info', 'cms_content', 'marketplace']
  );

  // Collector classification in auto mode
  assert.equal(
    classifyJsonRecordToCollector({
      name: 'Miramar Beach Walkway',
      category: 'beaches',
      address: 'Miramar, Panaji',
    }),
    'local_faves'
  );
  assert.equal(
    classifyJsonRecordToCollector({
      name: 'Goa Heritage Jazz Evening',
      startDateIso: '2026-12-30',
      venue: 'Fontainhas',
    }),
    'events'
  );
  assert.equal(
    classifyJsonRecordToCollector({
      title: 'Water Pipeline Repair — Ponda',
      department: 'PWD Water Supply',
      referenceNumber: 'PWD/2026/09',
      body: 'Scheduled maintenance on 600mm trunk main in Curti Ponda.',
    }),
    'public_info'
  );
  assert.equal(
    classifyJsonRecordToCollector({
      title: 'Study Desk in Mapusa',
      priceInr: 2200,
      condition: 'good',
    }),
    'marketplace'
  );

  // Mixed structured Goa bundle parses cleanly across all 5 collectors
  const emptyIdx = buildDiscoveryExistingIndex({});
  const sampleBundle = buildDiscoverySampleJson('auto');
  const firstRun = parseDataDiscoveryJson({
    rawJson: sampleBundle,
    mode: 'auto',
    defaultLocalityId: 'all',
    existingIndex: emptyIdx,
  });
  assert.equal(firstRun.error, null);
  assert.equal(firstRun.summary.totalParsed, 7);
  assert.equal(firstRun.summary.readyCount, 7);
  assert.equal(firstRun.summary.duplicateCount, 0);
  assert.equal(firstRun.summary.errorCount, 0);
  assert.equal(firstRun.summary.byCollector.local_faves.ready, 2);
  assert.equal(firstRun.summary.byCollector.events.ready, 1);
  assert.equal(firstRun.summary.byCollector.public_info.ready, 2);
  assert.equal(firstRun.summary.byCollector.cms_content.ready, 1);
  assert.equal(firstRun.summary.byCollector.marketplace.ready, 1);

  // Duplicate detection against both existing Firestore docs AND within same JSON batch
  const existingIdx = buildDiscoveryExistingIndex({
    businesses: [firstRun.rows.find((r) => r.collector === 'local_faves')!.localFavProfile!],
    cmsContent: [
      {
        id: 'cmsc_existing_1',
        title: firstRun.rows.find((r) => r.collector === 'public_info')!.cmsPayload!.title,
        contentType: firstRun.rows.find((r) => r.collector === 'public_info')!.cmsPayload!.contentType,
        primaryLocalityId:
          firstRun.rows.find((r) => r.collector === 'public_info')!.cmsPayload!.primaryLocalityId,
        localityIds:
          firstRun.rows.find((r) => r.collector === 'public_info')!.cmsPayload!.localityIds,
      },
    ],
  });
  const dupMixedArray = JSON.stringify([
    {
      name: 'Bondla Wildlife Sanctuary',
      category: 'parks_zoos',
      localityId: 'loc_in_ga_sg_ponda',
    },
    {
      collector: 'events',
      name: 'Unique Mapusa Friday Market Walk',
      category: 'cultural',
      startDateIso: '2026-11-20',
      localityId: 'loc_in_ga_ng_mapusa',
    },
    {
      collector: 'events',
      name: 'Unique Mapusa Friday Market Walk',
      category: 'cultural',
      startDateIso: '2026-11-20',
      localityId: 'loc_in_ga_ng_mapusa',
    },
    {
      collector: 'public_info',
      contentType: 'service_update',
      title: 'Planned 11kV Feeder Maintenance — Ponda & Farmagudi',
      body: 'Goa Electricity Department has scheduled preventive maintenance.',
      localityId: 'loc_in_ga_sg_ponda',
    },
  ]);
  const dupRun = parseDataDiscoveryJson({
    rawJson: dupMixedArray,
    mode: 'auto',
    defaultLocalityId: 'all',
    existingIndex: existingIdx,
  });
  assert.equal(dupRun.error, null);
  assert.equal(dupRun.summary.readyCount, 1);
  assert.equal(dupRun.summary.duplicateCount, 3);
  assert.equal(dupRun.rows[0].duplicateSource, 'existing');
  assert.equal(dupRun.rows[1].status, 'ready');
  assert.equal(dupRun.rows[2].duplicateSource, 'batch');
  assert.equal(dupRun.rows[3].duplicateSource, 'existing');

  // Verify `content` field alias maps to body for cms_content JSON payloads
  const contentAliasRun = parseDataDiscoveryJson({
    rawJson: JSON.stringify({
      cms_content: [
        {
          title: 'Explore Tiswadi Heritage Guide',
          contentType: 'local_guide',
          mappedFeedCategory: 'tourism',
          localityId: 'loc_in_ga_ng_tiswadi',
          sourceUrl: 'https://goa-tourism.com/guide/old-goa-heritage/',
          content: 'Tiswadi brings together Old Goa heritage churches, Panaji Fontainhas, and peaceful Divar Island.',
        },
      ],
    }),
    mode: 'auto',
    defaultLocalityId: 'all',
    existingIndex: emptyIdx,
  });
  assert.equal(contentAliasRun.error, null);
  assert.equal(contentAliasRun.summary.readyCount, 1);
  assert.ok(contentAliasRun.rows[0].cmsPayload!.body.startsWith('Tiswadi brings together'));
  console.log('PASS 17: Unified Data Discovery & Import Engine collectors & dedupe verified');
}
