import assert from 'node:assert/strict';
import {
  GOA_LOCALITIES_SEED,
  buildLocalitySnapshot,
  createCommentSchema,
  createContentReportSchema,
  createPostSchema,
  type Comment,
  type Post,
  type UserBadges,
} from "../src/shared";
import {
  ZERO_ENGAGEMENT_COUNTERS,
  ZERO_USER_BADGES,
  buildCommentThreads,
  formatPostShareText,
  mapCmsNewsItemsToFeedPosts,
  mergeAndSortFeedPosts,
  resolveForYouLocalityTargets,
  resolveNearbyScopeLocalityId,
  resolvePostTypeForMedia,
  resolveTokenSafeBadges,
  sanitizeLocalitySnapshot,
} from '../src/features/feed/services/feedHelpers';
import {
  interleaveNewsByPublisher,
  selectLocalCarouselNews,
} from '../src/features/news/services/newsHelpers';

console.log('--- RUNNING STEP 5 HOME FEED & SOCIAL POSTS TESTS ---');

const byId = new Map(GOA_LOCALITIES_SEED.map((loc) => [loc.id, loc]));
const panaji = byId.get('loc_in_ga_ng_tiswadi_panaji')!;
const margao = byId.get('loc_in_ga_sg_salcete_margao')!;
const pon = byId.get('loc_in_ga_sg_ponda_ponda_town')!;
const altinho = byId.get('loc_in_ga_ng_tiswadi_panaji_altinho')!;
const goa = byId.get('loc_in_ga')!;

const panajiSnap = buildLocalitySnapshot(panaji, byId);
const margaoSnap = buildLocalitySnapshot(margao, byId);
const pondaSnap = buildLocalitySnapshot(pon, byId);
const altinhoSnap = buildLocalitySnapshot(altinho, byId);

// 1. Token-safe author badges never spoof ungranted claims
{
  const staleProfileBadges: UserBadges = {
    verifiedResident: true,
    verifiedLocalityId: panaji.id,
    verifiedPublisher: true,
    verifiedBusiness: false,
  };
  assert.deepEqual(
    resolveTokenSafeBadges(null, staleProfileBadges),
    ZERO_USER_BADGES
  );

  const tokenBadges: UserBadges = {
    verifiedResident: true,
    verifiedLocalityId: panaji.id,
    verifiedPublisher: false,
    verifiedBusiness: false,
  };
  const safe = resolveTokenSafeBadges(tokenBadges, staleProfileBadges);
  assert.equal(safe.verifiedResident, true);
  assert.equal(safe.verifiedLocalityId, panaji.id);
  assert.equal(safe.verifiedPublisher, false);
  console.log('PASS 1: Token-safe author badge clamping verified');
}

// 2. Post type media resolution & locality scope resolvers
{
  assert.equal(resolvePostTypeForMedia('text', 0), 'text');
  assert.equal(resolvePostTypeForMedia('text', 1), 'photo');
  assert.equal(resolvePostTypeForMedia('photo', 3), 'multi_photo');
  assert.equal(resolvePostTypeForMedia('question', 2), 'question');
  assert.equal(resolvePostTypeForMedia('announcement', 1), 'announcement');

  assert.equal(
    resolveNearbyScopeLocalityId(altinho.id, altinho.ancestors),
    panaji.id
  );
  assert.equal(
    resolveNearbyScopeLocalityId(panaji.id, panaji.ancestors),
    'loc_in_ga_ng_tiswadi'
  );
  assert.equal(resolveNearbyScopeLocalityId(goa.id, goa.ancestors), goa.id);

  const targets = resolveForYouLocalityTargets(panajiSnap, [
    panajiSnap,
    margaoSnap,
    pondaSnap,
    altinhoSnap,
  ]);
  assert.deepEqual(targets, [panajiSnap.id, margaoSnap.id, pondaSnap.id]);
  console.log('PASS 2: Post type resolution & locality feed scopes verified');
}

// 3. Feed deduplication & chronological sorting
{
  const makePost = (id: string, createdAt: number, updatedAt = createdAt): Post => ({
    id,
    authorId: 'user_1',
    authorSnapshot: {
      displayName: 'Test Neighbour',
      avatarUrl: null,
      badges: ZERO_USER_BADGES,
    },
    type: 'text',
    body: `Post ${id}`,
    media: [],
    localityId: panajiSnap.id,
    localityAncestors: panaji.ancestors,
    localitySnapshot: sanitizeLocalitySnapshot(panajiSnap),
    visibility: 'locality',
    groupId: null,
    groupVisibility: null,
    categoryTag: null,
    moderationStatus: 'active',
    engagement: ZERO_ENGAGEMENT_COUNTERS,
    isEdited: false,
    editedAt: null,
    createdAt,
    updatedAt,
  });

  const merged = mergeAndSortFeedPosts([
    makePost('p1', 1000, 1000),
    makePost('p2', 3000, 3000),
    makePost('p1', 1000, 2000),
    makePost('p3', 2000, 2000),
  ]);
  assert.equal(merged.length, 3);
  assert.deepEqual(
    merged.map((p) => p.id),
    ['p2', 'p3', 'p1']
  );
  assert.equal(merged[2]?.updatedAt, 2000);
  console.log('PASS 3: Feed deduplication & descending sort verified');
}

// 4. Threaded comment grouping (parents + nested reply-to-reply flattening)
{
  const makeComment = (
    id: string,
    parentCommentId: string | null,
    createdAt: number
  ): Comment => ({
    id,
    authorId: 'u1',
    authorSnapshot: {
      displayName: 'Neighbour',
      avatarUrl: null,
      badges: ZERO_USER_BADGES,
    },
    parentCommentId,
    body: `Comment ${id}`,
    replyCount: 0,
    moderationStatus: 'active',
    createdAt,
    updatedAt: createdAt,
  });

  const threads = buildCommentThreads([
    makeComment('r2', 'r1', 300),
    makeComment('c2', null, 400),
    makeComment('r1', 'c1', 200),
    makeComment('c1', null, 100),
  ]);

  assert.equal(threads.length, 2);
  assert.equal(threads[0]?.parent.id, 'c1');
  assert.deepEqual(
    threads[0]?.replies.map((r) => r.id),
    ['r1', 'r2']
  );
  assert.equal(threads[1]?.parent.id, 'c2');
  assert.equal(threads[1]?.replies.length, 0);
  console.log('PASS 4: Threaded comment grouping verified');
}

// 5. Post, comment, content report Zod validation & share formatting
{
  const badPost = createPostSchema.safeParse({
    type: 'text',
    body: '   ',
    media: [],
    localityId: panajiSnap.id,
    localityAncestors: panaji.ancestors,
    localitySnapshot: panajiSnap,
    visibility: 'locality',
    groupId: null,
    categoryTag: null,
  });
  assert.equal(badPost.success, false);

  const validPost = createPostSchema.safeParse({
    type: 'recommendation',
    body: 'Clean organic market opens Saturdays near Campal.',
    media: [
      {
        mediaId: 'med_img_0',
        objectKey: 'posts/p1/images/img_0.jpg',
        url: 'https://media.goaconnect.app/posts/p1/images/img_0.jpg',
        thumbUrl: 'https://media.goaconnect.app/posts/p1/images/thumb_img_0.jpg',
        thumbnailObjectKey: 'posts/p1/images/thumb_img_0.jpg',
        type: 'image',
        mimeType: 'image/jpeg',
        fileSize: 185000,
        width: 1200,
        height: 800,
      },
    ],
    localityId: panajiSnap.id,
    localityAncestors: panaji.ancestors,
    localitySnapshot: sanitizeLocalitySnapshot(panajiSnap),
    visibility: 'public',
    groupId: null,
    categoryTag: 'Recommendations',
  });
  assert.equal(validPost.success, true);

  assert.equal(
    createCommentSchema.safeParse({ body: 'Thanks for sharing!', parentCommentId: null })
      .success,
    true
  );
  assert.equal(
    createContentReportSchema.safeParse({
      targetType: 'post',
      targetId: 'post_123',
      targetPath: 'nextdoor/data/posts/post_123',
      reason: 'misinformation',
      details: 'Inaccurate road closure date.',
    }).success,
    true
  );

  const shareText = formatPostShareText({
    id: 'post_123',
    authorSnapshot: {
      displayName: 'Rohan',
      avatarUrl: null,
      badges: ZERO_USER_BADGES,
    },
    localitySnapshot: panajiSnap,
    body: 'Water maintenance finished early in Fontainhas.',
  });
  assert.ok(shareText.includes('https://goaconnect.app/posts/post_123'));
  console.log('PASS 5: Post, comment, report Zod validation & share formatter verified');
}

// 6. Multi-publisher news interleaving prevents a single feed from monopolizing page 1
{
  const makeNews = (id: string, publisherId: string, sourcePublishedAt: number) => ({
    id,
    headline: `Story ${id}`,
    excerpt: 'Short summary',
    category: 'goa_news' as const,
    label: 'verified_news' as const,
    sourceType: 'publisher' as const,
    publisherId,
    publisherSnapshot: { name: publisherId, logoUrl: null, isVerified: true },
    authorId: `publisher:${publisherId}`,
    sourceName: publisherId,
    sourceUrl: `https://example.com/${id}`,
    canonicalUrl: `https://example.com/${id}`,
    thumbnailUrl: null,
    imageRightsStatus: 'source_link_only' as const,
    localityId: 'loc_in_ga',
    localityAncestors: ['loc_in', 'loc_in_ga'],
    localitySnapshot: { id: 'loc_in_ga', name: 'Goa', level: 'state' as const, stateName: 'Goa' },
    sourcePublishedAt,
    ingestedAt: sourcePublishedAt,
    status: 'published' as const,
    isWithdrawn: false,
    engagement: ZERO_ENGAGEMENT_COUNTERS,
    createdAt: sourcePublishedAt,
    updatedAt: sourcePublishedAt,
  });

  const skewed = [
    makeNews('h1', 'herald_goa', 9000),
    makeNews('h2', 'herald_goa', 8900),
    makeNews('h3', 'herald_goa', 8800),
    makeNews('d1', 'digital_goa', 7000),
    makeNews('p1', 'prudent_media', 6500),
  ];

  const mixed = interleaveNewsByPublisher(skewed);
  assert.deepEqual(
    mixed.map((n) => n.publisherId),
    ['herald_goa', 'digital_goa', 'prudent_media', 'herald_goa', 'herald_goa']
  );

  // Guard against corrupt "[object Object]" excerpts appearing in Home feed CMS cards
  const corruptFeedItems = mapCmsNewsItemsToFeedPosts({
    newsItems: [
      {
        ...makeNews('d_corrupt', 'digital_goa', 9500),
        categoryLabel: 'Local Updates',
        headline: 'Eight councillors quit BJP ahead of induction',
        excerpt: '[object Object]',
      },
    ],
    existingPostIds: new Set<string>(),
    filter: 'for_you',
    activeLocalityId: 'loc_in_ga',
    activeAncestors: ['loc_in', 'loc_in_ga'],
  });
  assert.equal(corruptFeedItems.length, 1);
  assert.equal(corruptFeedItems[0]?.body, 'Eight councillors quit BJP ahead of induction');
  assert.ok(!corruptFeedItems[0]?.body.includes('[object Object]'));

  const carousel = selectLocalCarouselNews(skewed, 'loc_in_ga', ['loc_in', 'loc_in_ga'], 3);
  assert.deepEqual(
    carousel.map((n) => n.publisherId),
    ['herald_goa', 'digital_goa', 'prudent_media']
  );

  // CMS editorial/community items in `news` map to Home feed posts just like Web Home
  const cmsGuide = {
    ...makeNews('cms_guide_1', 'editorial', 9500),
    categoryLabel: 'Local Guide',
  };
  const purePublisherNews = {
    ...makeNews('pub_news_1', 'herald_goa', 9600),
    categoryLabel: 'News',
  };
  const tourismCrossLocality = {
    ...makeNews('pub_tourism_1', 'goa_tourism', 9700),
    category: 'tourism' as const,
    categoryLabel: 'Tourism',
    localityId: 'loc_in_ga_ng_bardez_calangute',
    localityAncestors: ['loc_in', 'loc_in_ga', 'loc_in_ga_ng', 'loc_in_ga_ng_bardez', 'loc_in_ga_ng_bardez_calangute'],
  };
  const manualTourismNoLabel = {
    ...makeNews('manual_tourism_1', 'editorial', 9800),
    category: 'tourism' as const,
  };
  const homeCmsPosts = mapCmsNewsItemsToFeedPosts({
    newsItems: [cmsGuide, purePublisherNews, tourismCrossLocality, manualTourismNoLabel],
    existingPostIds: new Set<string>(),
    filter: 'for_you',
    activeLocalityId: 'loc_in_ga_sg_ponda_ponda_town',
    activeAncestors: ['loc_in', 'loc_in_ga', 'loc_in_ga_sg', 'loc_in_ga_sg_ponda', 'loc_in_ga_sg_ponda_ponda_town'],
  });
  assert.deepEqual(
    homeCmsPosts.map((p) => p.id),
    ['manual_tourism_1', 'pub_tourism_1', 'cms_guide_1']
  );
  console.log('PASS 6: Multi-publisher news interleaving & CMS Home feed parity verified');
}
