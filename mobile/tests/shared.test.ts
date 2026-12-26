import assert from 'node:assert/strict';
import {
  CONTENT_LIMITS,
  FIRESTORE_NAMESPACE_PREFIX,
  GOA_LOCALITIES_SEED,
  buildLocalitySnapshot,
  buildEventFromNewsInput,
  buildYouTubeChannelFeedUrl,
  buildYouTubeEmbedUrl,
  buildYouTubeThumbnailUrl,
  extractYouTubeChannelIdFromInput,
  extractYouTubeVideoId,
  getDeterministicPublisherEventId,
  inferEventCategoryFromText,
  isYouTubeSourceRecord,
  resolveYouTubeWatchUrl,
  createCitizenReportSchema,
  createNewsSchema,
  createPostSchema,
  createPublisherSchema,
  publisherPublishingConfigSchema,
  registerPublisherSourceSchema,
  firestoreCollectionSegments,
  firestoreDocPath,
  formatINR,
  formatRelativeTime,
  getDeterministicNotificationId,
  isValidCitizenReportTransition,
  localityNodeSchema,
  mediaAssetSchema,
  r2AvatarKey,
  r2BusinessImageKey,
  r2EventImageKey,
  r2NewsImageKey,
  r2PostImageKey,
  r2PostVideoKey,
  r2ReportImageKey,
  r2VerificationProofKey,
} from '../src/shared';

console.log('--- RUNNING @goa-connect/shared TESTS ---');

// 1. Verify Goa locality hierarchy integrity & non-name IDs
{
  const byId = new Map(GOA_LOCALITIES_SEED.map((loc) => [loc.id, loc]));
  assert.equal(byId.size, GOA_LOCALITIES_SEED.length, 'Locality IDs must be unique');

  for (const loc of GOA_LOCALITIES_SEED) {
    const parsed = localityNodeSchema.safeParse(loc);
    assert.equal(parsed.success, true, `Invalid locality node ${loc.id}`);
    assert.ok(loc.id.startsWith('loc_'), `Locality ID must be structured, got ${loc.id}`);
    assert.ok(
      loc.ancestors.length <= CONTENT_LIMITS.LOCALITY_ANCESTORS_MAX,
      `Locality ${loc.id} ancestors exceeds bound`
    );
    assert.equal(
      loc.ancestors[loc.ancestors.length - 1],
      loc.id,
      `Locality ${loc.id} ancestors must terminate with self`
    );
    if (loc.parentId !== null) {
      assert.ok(byId.has(loc.parentId), `Missing parentId ${loc.parentId} for ${loc.id}`);
    }
  }

  const panaji = byId.get('loc_in_ga_ng_tiswadi_panaji');
  assert.ok(panaji);
  const snapshot = buildLocalitySnapshot(panaji, byId);
  assert.equal(snapshot.name, 'Panaji');
  assert.equal(snapshot.talukaName, 'Tiswadi');
  assert.equal(snapshot.districtName, 'North Goa');
  assert.equal(snapshot.stateName, 'Goa');
  console.log('PASS 1: Goa locality hierarchy seed & snapshots valid');
}

// 2. Verify Zod post & news copyright constraints
{
  const oversizedNews = createNewsSchema.safeParse({
    headline: 'Road repair work starts near Mapusa market',
    excerpt: 'x'.repeat(CONTENT_LIMITS.NEWS_EXCERPT_MAX + 1),
    category: 'roads',
    label: 'verified_news',
    sourceType: 'publisher',
    publisherId: 'pub_1',
    sourceName: 'Goa Herald',
    sourceUrl: 'https://example.com/article',
    thumbnailUrl: null,
    localityId: 'loc_in_ga_ng_bardez_mapusa',
    localityAncestors: ['loc_in', 'loc_in_ga', 'loc_in_ga_ng', 'loc_in_ga_ng_bardez', 'loc_in_ga_ng_bardez_mapusa'],
    localitySnapshot: { id: 'loc_in_ga_ng_bardez_mapusa', name: 'Mapusa', level: 'city_village' },
    sourcePublishedAt: Date.now(),
  });
  assert.equal(oversizedNews.success, false, 'Oversized news excerpt must be rejected');

  const groupPostWithoutId = createPostSchema.safeParse({
    type: 'text',
    body: 'Testing group visibility guard',
    media: [],
    localityId: 'loc_in_ga_sg_salcete_margao',
    localityAncestors: ['loc_in', 'loc_in_ga', 'loc_in_ga_sg', 'loc_in_ga_sg_salcete', 'loc_in_ga_sg_salcete_margao'],
    localitySnapshot: { id: 'loc_in_ga_sg_salcete_margao', name: 'Margao', level: 'city_village' },
    visibility: 'group',
    groupId: null,
    categoryTag: null,
  });
  assert.equal(groupPostWithoutId.success, false, 'Group post must require groupId');

  const validFoodNews = createNewsSchema.safeParse({
    headline: 'Best Goan Fish Curry Thali spots in Panaji',
    excerpt: 'Exploring authentic seafood thalis and local dining in the capital.',
    category: 'food',
    label: 'verified_news',
    sourceType: 'publisher',
    publisherId: 'pub_1',
    sourceName: 'Goa Food Creators',
    sourceUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    thumbnailUrl: null,
    localityId: 'loc_in_ga_ng_tiswadi_panaji',
    localityAncestors: ['loc_in', 'loc_in_ga', 'loc_in_ga_ng', 'loc_in_ga_ng_tiswadi', 'loc_in_ga_ng_tiswadi_panaji'],
    localitySnapshot: { id: 'loc_in_ga_ng_tiswadi_panaji', name: 'Panaji', level: 'city_village' },
    sourcePublishedAt: Date.now(),
  });
  assert.equal(validFoodNews.success, true, 'Food category must be accepted by createNewsSchema');

  const validPub = createPublisherSchema.safeParse({
    name: 'Konkan Local Press',
    websiteUrl: 'https://news.example.com',
  });
  assert.equal(validPub.success, true);

  const badPubUrl = createPublisherSchema.safeParse({
    name: 'Invalid Publisher',
    websiteUrl: 'ftp://news.example.com',
  });
  assert.equal(badPubUrl.success, false);

  const validPubConfig = publisherPublishingConfigSchema.safeParse({
    publishingMode: 'REVIEW_REQUIRED',
    autoPublishEnabled: false,
    maxArticlesPerSync: 25,
    allowedCategories: ['goa_news'],
    allowedLocalities: ['loc_in_ga'],
  });
  assert.equal(validPubConfig.success, true);

  const validSrc = registerPublisherSourceSchema.safeParse({
    publisherId: 'pub_1',
    sourceUrl: 'https://news.example.com',
    feedUrl: 'https://news.example.com/rss.xml',
    sourceType: 'rss',
  });
  assert.equal(validSrc.success, true);
  console.log('PASS 2: Post, News & Publisher Zod validators enforced');
}

// 3. Verify Citizen Report disclaimer & state transitions
{
  const missingDisclaimer = createCitizenReportSchema.safeParse({
    title: 'Broken water pipe near Ponda bus stand',
    description: 'Continuous water leakage observed since morning.',
    category: 'water_supply',
    media: [],
    localityId: 'loc_in_ga_sg_ponda_ponda_town',
    localityAncestors: ['loc_in', 'loc_in_ga', 'loc_in_ga_sg', 'loc_in_ga_sg_ponda', 'loc_in_ga_sg_ponda_ponda_town'],
    localitySnapshot: { id: 'loc_in_ga_sg_ponda_ponda_town', name: 'Ponda Town', level: 'city_village' },
    incidentCoords: null,
    incidentAt: Date.now(),
    disclaimerAccepted: false,
  });
  assert.equal(missingDisclaimer.success, false, 'Disclaimer acceptance must be mandatory');
  assert.equal(isValidCitizenReportTransition('submitted', 'under_review'), true);
  assert.equal(isValidCitizenReportTransition('submitted', 'resolved'), false);
  assert.equal(isValidCitizenReportTransition('resolved', 'submitted'), false);
  console.log('PASS 3: Citizen report transitions & disclaimer enforced');
}

// 4. Verify Indian formatting & deterministic notification IDs
{
  assert.equal(formatINR(1500), '₹1,500');
  assert.equal(formatRelativeTime(10_000, 70_000), '1m');
  const idA = getDeterministicNotificationId('post_like', 'post123', 'userABC');
  const idB = getDeterministicNotificationId('post_like', 'post123', 'userABC');
  assert.equal(idA, idB);
  assert.ok(idA.startsWith('notif_'));
  console.log('PASS 4: Indian formatters & deterministic notification IDs verified');
}

// 5. Verify nextdoor/ Firestore & Cloudflare R2 structured object keys
{
  assert.equal(FIRESTORE_NAMESPACE_PREFIX, 'nextdoor/data');
  assert.deepEqual(firestoreCollectionSegments('users', 'u1'), [
    'nextdoor',
    'data',
    'users',
    'u1',
  ]);
  assert.equal(firestoreDocPath('posts', 'p1'), 'nextdoor/data/posts/p1');
  assert.equal(r2AvatarKey('u1', 'a.jpg'), 'users/u1/avatar/a.jpg');
  assert.equal(r2PostImageKey('p1', 'img.jpg'), 'posts/p1/images/img.jpg');
  assert.equal(r2PostVideoKey('p1', 'vid.mp4'), 'posts/p1/videos/vid.mp4');
  assert.equal(r2NewsImageKey('n1', 'n.jpg'), 'news/n1/images/n.jpg');
  assert.equal(r2BusinessImageKey('b1', 'b.jpg'), 'businesses/b1/images/b.jpg');
  assert.equal(r2EventImageKey('e1', 'e.jpg'), 'events/e1/images/e.jpg');
  assert.equal(r2ReportImageKey('r1', 'rep.jpg'), 'reports/r1/images/rep.jpg');
  assert.equal(
    r2VerificationProofKey('u1', 'v1', 'doc.pdf'),
    'private/verifications/u1/v1/doc.pdf'
  );
  assert.equal(
    mediaAssetSchema.safeParse({
      mediaId: 'med_abc123',
      ownerId: 'u1',
      postId: 'p1',
      objectKey: 'posts/p1/images/img.jpg',
      publicUrl: 'https://media.goaconnect.app/posts/p1/images/img.jpg',
      mediaType: 'image',
      mimeType: 'image/jpeg',
      fileSize: 204800,
      width: 1280,
      height: 720,
      thumbnailUrl: 'https://media.goaconnect.app/posts/p1/images/thumb_img.jpg',
      thumbnailObjectKey: 'posts/p1/images/thumb_img.jpg',
      createdAt: Date.now(),
      uploadStatus: 'uploaded',
    }).success,
    true
  );
  console.log('PASS 5: nextdoor/ Firestore & Cloudflare R2 keys & media metadata verified');
}

// 6. Verify complete Goa Census / Panchayat locality seed coverage
{
  assert.ok(
    GOA_LOCALITIES_SEED.length >= 380,
    `Expected comprehensive Goa locality seed (>=380 nodes), got ${GOA_LOCALITIES_SEED.length}`
  );

  const talukas = GOA_LOCALITIES_SEED.filter((n) => n.level === 'taluka');
  assert.equal(talukas.length, 12, 'Goa must include all 12 official talukas');

  for (const taluka of talukas) {
    const villages = GOA_LOCALITIES_SEED.filter(
      (n) => n.level === 'city_village' && n.parentId === taluka.id
    );
    assert.ok(
      villages.length >= 10,
      `Taluka ${taluka.name} has too few settlements (${villages.length})`
    );
  }

  const siblingKeys = new Set<string>();
  for (const node of GOA_LOCALITIES_SEED) {
    const key = `${node.parentId ?? 'ROOT'}::${node.name.toLowerCase()}`;
    assert.ok(!siblingKeys.has(key), `Duplicate locality name under same parent: ${key}`);
    siblingKeys.add(key);
  }

  const requiredPlaces = [
    'Calapor (St. Cruz)',
    'Saligao',
    'Candolim',
    'Morjim',
    'Maem (Mayem)',
    'Pissurlem',
    'Siroda (Shiroda)',
    'Curtorim',
    'Cansaulim',
    'Xeldem',
    'Rivona',
    'Agonda',
    'Colem (Collem)',
  ];
  const allNames = new Set(GOA_LOCALITIES_SEED.map((n) => n.name));
  for (const place of requiredPlaces) {
    assert.ok(allNames.has(place), `Missing required Goa place: ${place}`);
  }
  console.log('PASS 6: Comprehensive Goa 12-taluka locality coverage verified');
}

// 7. Verify YouTube Channel RSS & Video ID Helpers
{
  const cid = 'UC1234567890123456789012';
  assert.equal(extractYouTubeChannelIdFromInput(cid), cid);
  assert.equal(
    extractYouTubeChannelIdFromInput(`https://www.youtube.com/channel/${cid}?sub_confirmation=1`),
    cid
  );
  assert.equal(
    extractYouTubeChannelIdFromInput(`https://www.youtube.com/feeds/videos.xml?channel_id=${cid}`),
    cid
  );
  assert.equal(extractYouTubeChannelIdFromInput('https://www.youtube.com/@heraldgoa'), null);
  assert.equal(
    buildYouTubeChannelFeedUrl(cid),
    `https://www.youtube.com/feeds/videos.xml?channel_id=${cid}`
  );

  assert.equal(extractYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ?t=12'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(
    buildYouTubeEmbedUrl('dQw4w9WgXcQ'),
    'https://www.youtube.com/embed/dQw4w9WgXcQ?rel=0&playsinline=1&modestbranding=1'
  );
  assert.equal(
    buildYouTubeEmbedUrl('dQw4w9WgXcQ', { autoplay: true }),
    'https://www.youtube.com/embed/dQw4w9WgXcQ?rel=0&playsinline=1&modestbranding=1&autoplay=1'
  );
  assert.equal(
    resolveYouTubeWatchUrl('https://youtu.be/dQw4w9WgXcQ?t=12'),
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ'
  );
  assert.equal(
    buildYouTubeThumbnailUrl('dQw4w9WgXcQ'),
    'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'
  );
  assert.equal(
    isYouTubeSourceRecord({
      feedUrl: `https://www.youtube.com/feeds/videos.xml?channel_id=${cid}`,
      contentClassification: 'video',
    }),
    true
  );
  assert.equal(
    isYouTubeSourceRecord({ originalUrl: 'https://youtu.be/dQw4w9WgXcQ' }),
    true
  );
  assert.equal(
    isYouTubeSourceRecord({
      feedUrl: 'https://www.heraldgoa.in/feed',
      contentClassification: 'news_article',
    }),
    false
  );
  console.log('PASS 7: YouTube Channel RSS & video ID helpers verified');

  // 8. Verify News-to-Event Builder & Category Inference
  const eventId = getDeterministicPublisherEventId('art:carnival/2026');
  assert.equal(eventId, 'pubevent_art_carnival_2026');
  assert.equal(inferEventCategoryFromText('Goa Carnival Float Parade in Panaji'), 'festivals');
  assert.equal(inferEventCategoryFromText('Konkani Tiatr & Jazz Music Concert'), 'music');
  const panajiNode = GOA_LOCALITIES_SEED.find((l) => l.name.toLowerCase().includes('panaji')) ?? GOA_LOCALITIES_SEED[0]!;
  const localityById = new Map(GOA_LOCALITIES_SEED.map((l) => [l.id, l]));
  const builtEvent = buildEventFromNewsInput({
    eventId,
    title: 'Goa Carnival Parade',
    description: 'Annual parade along DB Marg.',
    category: 'festivals',
    startAt: Date.now() + 86_400_000,
    venue: 'DB Marg, Panaji',
    localityNode: panajiNode,
    snapshot: buildLocalitySnapshot(panajiNode, localityById),
    organizerId: 'admin_1',
    organizerName: 'Herald Goa',
  });
  assert.equal(builtEvent.id, eventId);
  assert.equal(builtEvent.status, 'upcoming');
  assert.equal(builtEvent.rsvpCount, 0);
  assert.equal(builtEvent.groupId, null);
  assert.ok(builtEvent.description.includes('Source: Herald Goa'));
  assert.equal(Object.keys(builtEvent).length, 18);
  console.log('PASS 8: News-to-Event builder & category inference verified');
}
