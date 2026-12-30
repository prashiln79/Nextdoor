import assert from 'node:assert/strict';
import type { NewsItem, Post } from '../src/shared';
import {
  HOME_FEED_RANKING_WEIGHTS,
  rankHomeForYouPosts,
  scoreHomeFeedPost,
} from '../src/features/feed/services/feedHelpers';
import {
  NEWS_RANKING_WEIGHTS,
  computeNewsFreshnessScore,
  dedupeNewsArticles,
  normalizeCanonicalNewsUrl,
  rankNewsArticles,
  shouldShowNewsInPublicFeed,
} from '../src/features/news/services/newsHelpers';

const NOW = 1_760_000_000_000;
const HOUR = 3_600_000;

function makePost(overrides: Partial<Post> & { id: string }): Post {
  return {
    authorId: 'user_a',
    authorSnapshot: {
      displayName: 'Resident',
      avatarUrl: null,
      badges: {
        verifiedResident: false,
        verifiedLocalityId: null,
        verifiedPublisher: false,
        verifiedBusiness: false,
      },
    },
    type: 'text',
    body: 'Sample neighbourhood post',
    media: [],
    localityId: 'loc_in_ga_ng_ponda_ponda_town',
    localityAncestors: ['loc_in', 'loc_in_ga', 'loc_in_ga_ng', 'loc_in_ga_ng_ponda', 'loc_in_ga_ng_ponda_ponda_town'],
    localitySnapshot: { id: 'loc_in_ga_ng_ponda_ponda_town', name: 'Ponda', level: 'city_village' },
    visibility: 'public',
    groupId: null,
    groupVisibility: null,
    categoryTag: 'general_community',
    moderationStatus: 'active',
    engagement: { likeCount: 0, commentCount: 0, shareCount: 0, bookmarkCount: 0 },
    isEdited: false,
    editedAt: null,
    createdAt: NOW - HOUR,
    updatedAt: NOW - HOUR,
    ...overrides,
  };
}

function makeNews(overrides: Partial<NewsItem> & { id: string } & { isBreaking?: boolean; importance?: string }): NewsItem {
  return {
    headline: 'Goa News Headline',
    excerpt: 'Short summary',
    sourceUrl: `https://example.com/news/${overrides.id}`,
    thumbnailUrl: null,
    publisherId: 'pub_herald',
    publisherSnapshot: { name: 'Herald', logoUrl: null, isVerified: true },
    authorId: 'pub_herald',
    sourceName: 'Herald',
    sourceType: 'publisher',
    label: 'verified_news',
    category: 'goa_news',
    status: 'published',
    isWithdrawn: false,
    expiresAt: null,
    localityId: 'loc_in_ga',
    localityAncestors: ['loc_in', 'loc_in_ga'],
    localitySnapshot: { id: 'loc_in_ga', name: 'Goa', level: 'state' },
    engagement: { likeCount: 0, commentCount: 0, shareCount: 0, bookmarkCount: 0 },
    sourcePublishedAt: NOW - HOUR,
    ingestedAt: NOW - HOUR,
    createdAt: NOW - HOUR,
    updatedAt: NOW - HOUR,
    ...overrides,
  } as NewsItem;
}

const pondaCtx = {
  activeLocalityId: 'loc_in_ga_ng_ponda_ponda_town',
  activeAncestors: ['loc_in', 'loc_in_ga', 'loc_in_ga_ng', 'loc_in_ga_ng_ponda', 'loc_in_ga_ng_ponda_ponda_town'],
  nowMs: NOW,
};

console.log('--- RUNNING HOME & NEWS RANKING TESTS ---');

// 1. Home: locality outweighs engagement
const localLowEng = makePost({ id: 'local', engagement: { likeCount: 0, commentCount: 0, shareCount: 0, bookmarkCount: 0 } });
const farHighEng = makePost({
  id: 'far',
  localityId: 'loc_in_ga_sg_salcete_margao',
  localityAncestors: ['loc_in', 'loc_in_ga', 'loc_in_ga_sg', 'loc_in_ga_sg_salcete', 'loc_in_ga_sg_salcete_margao'],
  engagement: { likeCount: 500, commentCount: 200, shareCount: 50, bookmarkCount: 30 },
});
assert.ok(
  scoreHomeFeedPost(localLowEng, pondaCtx) > scoreHomeFeedPost(farHighEng, pondaCtx),
  'Local post with 0 engagement must outrank distant post with high engagement'
);
assert.ok(HOME_FEED_RANKING_WEIGHTS.exactLocality > HOME_FEED_RANKING_WEIGHTS.maxEngagement);

// 2. Home: followed author & emergency safety boosts
const followedPost = makePost({ id: 'followed', authorId: 'friend_1', localityId: 'loc_in_ga', localityAncestors: ['loc_in', 'loc_in_ga'] });
const safetyPost = makePost({ id: 'safety', authorId: 'civic_1', categoryTag: 'public_safety', localityId: 'loc_in_ga', localityAncestors: ['loc_in', 'loc_in_ga'] });
assert.ok(
  scoreHomeFeedPost(followedPost, { ...pondaCtx, followedAuthorIds: new Set(['friend_1']) }) >
    scoreHomeFeedPost(followedPost, pondaCtx),
  'Followed author must boost score'
);
assert.ok(
  scoreHomeFeedPost(safetyPost, pondaCtx) > scoreHomeFeedPost(farHighEng, pondaCtx),
  'Emergency safety post must outrank ordinary distant post'
);

// 3. Home: author diversity avoids consecutive same-author posts when alternatives exist
const diverseHome = rankHomeForYouPosts(
  [
    makePost({ id: 'a1', authorId: 'alice', categoryTag: 'cat1', createdAt: NOW - 10_000 }),
    makePost({ id: 'a2', authorId: 'alice', categoryTag: 'cat1', createdAt: NOW - 20_000 }),
    makePost({ id: 'b1', authorId: 'bob', categoryTag: 'cat2', createdAt: NOW - 30_000 }),
  ],
  pondaCtx
);
assert.equal(diverseHome[0]!.authorId, 'alice');
assert.equal(diverseHome[1]!.authorId, 'bob', 'Second slot should diversify away from Alice');

// 4. News: freshness buckets + future/missing timestamp clamping
assert.equal(computeNewsFreshnessScore(NOW - 0.5 * HOUR, NOW), NEWS_RANKING_WEIGHTS.freshness.within1h);
assert.equal(computeNewsFreshnessScore(NOW - 2 * HOUR, NOW), NEWS_RANKING_WEIGHTS.freshness.within3h);
assert.equal(computeNewsFreshnessScore(NOW - 5 * HOUR, NOW), NEWS_RANKING_WEIGHTS.freshness.within6h);
assert.equal(computeNewsFreshnessScore(NOW - 10 * HOUR, NOW), NEWS_RANKING_WEIGHTS.freshness.within12h);
assert.equal(computeNewsFreshnessScore(NOW - 18 * HOUR, NOW), NEWS_RANKING_WEIGHTS.freshness.within24h);
assert.equal(computeNewsFreshnessScore(NOW - 36 * HOUR, NOW), NEWS_RANKING_WEIGHTS.freshness.within48h);
assert.equal(computeNewsFreshnessScore(NOW - 72 * HOUR, NOW), 0);
assert.equal(computeNewsFreshnessScore(NOW + 24 * HOUR, NOW), NEWS_RANKING_WEIGHTS.freshness.within1h);
assert.equal(computeNewsFreshnessScore(undefined, NOW), 0);
assert.equal(computeNewsFreshnessScore(0, NOW), 0);

// 5. News: verified breaking news from another district outranks normal local news
const breakingOtherDistrict = makeNews({
  id: 'brk',
  isBreaking: true,
  localityId: 'loc_in_ga_sg_salcete_margao',
  localityAncestors: ['loc_in', 'loc_in_ga', 'loc_in_ga_sg', 'loc_in_ga_sg_salcete'],
  sourcePublishedAt: NOW - 2 * HOUR,
});
const normalLocal = makeNews({
  id: 'loc',
  localityId: 'loc_in_ga_ng_ponda_ponda_town',
  localityAncestors: ['loc_in', 'loc_in_ga', 'loc_in_ga_ng', 'loc_in_ga_ng_ponda'],
  sourcePublishedAt: NOW - 0.5 * HOUR,
});
const rankedBreaking = rankNewsArticles([normalLocal, breakingOtherDistrict], {
  sortMode: 'for_you',
  activeLocalityId: pondaCtx.activeLocalityId,
  activeAncestors: pondaCtx.activeAncestors,
  nowMs: NOW,
});
assert.equal(rankedBreaking[0]!.id, 'brk', 'Verified breaking news must outrank normal local news');

// 6. News: Latest mode is strict publishedAt desc (breaking hoisted)
const latestOrder = rankNewsArticles(
  [
    makeNews({ id: 'old', sourcePublishedAt: NOW - 5 * HOUR }),
    makeNews({ id: 'newest', sourcePublishedAt: NOW - 0.2 * HOUR }),
    makeNews({ id: 'mid', sourcePublishedAt: NOW - 2 * HOUR }),
  ],
  {
    sortMode: 'latest',
    activeLocalityId: pondaCtx.activeLocalityId,
    activeAncestors: pondaCtx.activeAncestors,
    nowMs: NOW,
  }
);
assert.deepEqual(latestOrder.map((n) => n.id), ['newest', 'mid', 'old']);

// 7. News: canonical URL & publisher+headline dedupe
assert.equal(
  normalizeCanonicalNewsUrl('https://www.heraldgoa.in/story/123/?utm_source=fb&fbclid=abc#top'),
  'https://heraldgoa.in/story/123'
);
const deduped = dedupeNewsArticles([
  makeNews({ id: '1', sourceUrl: 'https://www.heraldgoa.in/story/123/?utm_source=x', headline: 'Road Opens' }),
  makeNews({ id: '2', sourceUrl: 'https://heraldgoa.in/story/123', headline: 'Road Opens' }),
  makeNews({ id: '3', sourceUrl: '', publisherId: 'pub_herald', headline: 'Bridge Repair' }),
  makeNews({ id: '4', sourceUrl: '', publisherId: 'pub_herald', headline: 'Bridge Repair' }),
  makeNews({ id: '5', sourceUrl: 'https://other.example/b', publisherId: 'pub_gomantak', headline: 'Different Story' }),
]);
assert.deepEqual(deduped.map((n) => n.id), ['1', '3', '5']);

// 8. News: publisher diversity avoids consecutive same-publisher stories
const diverseNews = rankNewsArticles(
  [
    makeNews({ id: 'h1', publisherId: 'herald', sourcePublishedAt: NOW - 10_000 }),
    makeNews({ id: 'h2', publisherId: 'herald', sourcePublishedAt: NOW - 20_000 }),
    makeNews({ id: 'g1', publisherId: 'gomantak', sourcePublishedAt: NOW - 30_000 }),
  ],
  {
    sortMode: 'for_you',
    activeLocalityId: 'loc_in_ga',
    activeAncestors: ['loc_in', 'loc_in_ga'],
    nowMs: NOW,
  }
);
assert.equal(diverseNews[0]!.publisherId, 'herald');
assert.equal(diverseNews[1]!.publisherId, 'gomantak', 'Second slot should diversify publisher');

// 9. News: withdrawn & expired articles excluded
assert.equal(shouldShowNewsInPublicFeed(makeNews({ id: 'w', isWithdrawn: true }), NOW), false);
assert.equal(shouldShowNewsInPublicFeed(makeNews({ id: 'e', expiresAt: NOW - 1000 }), NOW), false);
assert.equal(shouldShowNewsInPublicFeed(makeNews({ id: 'ok', expiresAt: NOW + 10_000 }), NOW), true);

console.log('ALL 9 HOME & NEWS RANKING TESTS PASSED!');
