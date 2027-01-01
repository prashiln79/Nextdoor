import assert from 'node:assert/strict';
import { QueryClient } from '@tanstack/react-query';
import {
  appendOptimisticComment,
  filterVisibleCachedPosts,
  invalidateOnCommentChanged,
  invalidateOnFollowChanged,
  invalidateOnLocalityChanged,
  invalidateOnPostCreated,
  invalidateOnPostDeletedOrModerated,
  invalidateOnPostEdited,
  patchLikedInFeedCaches,
  patchPostAcrossAllFeedCaches,
  prependOptimisticPostToFeedCaches,
} from '../src/cache/cacheInvalidation';
import {
  CACHE_POLICIES,
  getUserCacheStorageKey,
  getUserOutboxStorageKey,
  shouldDehydrateCacheQuery,
} from '../src/cache/cachePolicies';
import {
  QUOTA_INITIAL_RETRY_DELAY_MS,
  runWithOfflineQueueCore,
} from '../src/cache/offlineSyncCore';
import {
  computeOutboxBackoffMs,
  enqueueOutboxItem,
  processOutboxQueue,
  type OutboxHandlers,
  type OutboxItem,
} from '../src/cache/outboxCore';
import { performanceTracker } from '../src/cache/performanceMetrics';
import { queryKeys } from '../src/cache/queryKeys';
import {
  doesPostBelongToFeedQueryKey,
  doesPostMatchFeedScope,
  resolveSeedAncestorsSync,
} from '../src/features/feed/services/feedHelpers';
import type { Comment, LocalitySnapshot, Post, UserPublic } from '../src/shared';

console.log('--- RUNNING PRODUCTION CACHING ARCHITECTURE TESTS ---');

const panaji: LocalitySnapshot = {
  id: 'loc_in_ga_ng_tiswadi_panaji',
  name: 'Panaji',
  level: 'city_village',
  talukaName: 'Tiswadi',
  districtName: 'North Goa',
  stateName: 'Goa',
};

const sampleUser: UserPublic = {
  id: 'usr_panaji_1',
  displayName: 'Asha Naik',
  handle: 'asha_panaji',
  avatarUrl: null,
  bio: '',
  homeLocalityId: panaji.id,
  homeLocalitySnapshot: panaji,
  role: 'user',
  badges: {
    verifiedResident: true,
    verifiedLocalityId: panaji.id,
    verifiedPublisher: false,
    verifiedBusiness: false,
  },
  followerCount: 12,
  followingCount: 8,
  postCount: 3,
  accountStatus: 'active',
  createdAt: 1000,
  updatedAt: 1000,
};

function makePost(id: string, overrides: Partial<Post> = {}): Post {
  return {
    id,
    authorId: sampleUser.id,
    authorSnapshot: {
      displayName: sampleUser.displayName,
      avatarUrl: null,
      badges: sampleUser.badges,
    },
    type: 'text',
    body: `Post ${id} in Panaji`,
    media: [],
    localityId: panaji.id,
    localityAncestors: ['loc_in', 'loc_in_ga', panaji.id],
    localitySnapshot: panaji,
    visibility: 'locality',
    groupId: null,
    groupVisibility: null,
    categoryTag: null,
    moderationStatus: 'active',
    engagement: { likeCount: 2, commentCount: 1, shareCount: 0, bookmarkCount: 0 },
    isEdited: false,
    editedAt: null,
    createdAt: 5000,
    updatedAt: 5000,
    ...overrides,
  };
}

// 1. Freshness policies, security dehydration filter & user-scoped storage keys
assert.equal(CACHE_POLICIES.feed.pageSize, 20);
assert.equal(CACHE_POLICIES.postDetail.staleTime, 5 * 60_000);
assert.equal(CACHE_POLICIES.comments.staleTime, 2 * 60_000);
assert.equal(CACHE_POLICIES.profile.staleTime, 15 * 60_000);
assert.equal(CACHE_POLICIES.locality.staleTime, 24 * 60 * 60_000);
assert.equal(CACHE_POLICIES.media.publicCachePolicy, 'memory-disk');
assert.equal(CACHE_POLICIES.media.privateCachePolicy, 'none');
assert.equal(CACHE_POLICIES.media.immutableCacheControl, 'public, max-age=31536000, immutable');

assert.equal(shouldDehydrateCacheQuery(['feed', 'for_you', 'u1'], 'success'), true);
assert.equal(shouldDehydrateCacheQuery(['postDetail', 'p1'], 'success'), true);
assert.equal(shouldDehydrateCacheQuery(['postDetail', 'p1'], 'pending'), false);
assert.equal(shouldDehydrateCacheQuery(['auth', 'session'], 'success'), false);
assert.equal(shouldDehydrateCacheQuery(['privateProfile', 'u1'], 'success'), false);
assert.equal(shouldDehydrateCacheQuery(['signedMediaUrl', 'k1'], 'success'), false);
assert.equal(shouldDehydrateCacheQuery(['myVerificationRequests', 'u1'], 'success'), false);
assert.notEqual(getUserCacheStorageKey('u1'), getUserCacheStorageKey('u2'));
assert.notEqual(getUserOutboxStorageKey('u1'), getUserOutboxStorageKey('u2'));
console.log('PASS 1: Freshness policies, PII persistence guard & account isolation verified');

// 2. Distinct query keys across all 7 feed & profile scopes
const feedKeys = [
  JSON.stringify(queryKeys.feeds.forYou('u1', panaji.id, 'f1')),
  JSON.stringify(queryKeys.feeds.nearby('u1', panaji.id)),
  JSON.stringify(queryKeys.feeds.following('u1')),
  JSON.stringify(queryKeys.feeds.latest('u1', panaji.id)),
  JSON.stringify(queryKeys.feeds.locality('u1', panaji.id)),
  JSON.stringify(queryKeys.feeds.userFeed('u1', 'bookmarks')),
  JSON.stringify(queryKeys.feeds.userProfilePosts('u1', 'author_2')),
];
assert.equal(new Set(feedKeys).size, 7);
assert.notEqual(
  JSON.stringify(queryKeys.feeds.forYou('u1', panaji.id, '')),
  JSON.stringify(queryKeys.feeds.forYou('u2', panaji.id, ''))
);
console.log('PASS 2: Canonical query keys cleanly separate all feed/profile scopes and accounts');

// 3. Deduplication, moderated/deleted filtering, optimistic updates & surgical invalidation
const p1 = makePost('p1', { createdAt: 100 });
const p2 = makePost('p2', { createdAt: 200 });
const pModerated = makePost('p3', { moderationStatus: 'hidden', createdAt: 300 });
const pPendingLocal = makePost('p_pending', { moderationStatus: 'under_review', createdAt: 400 });

const visible = filterVisibleCachedPosts(
  [p1, p2, p1, pModerated, pPendingLocal],
  new Set(['p_pending'])
);
assert.deepEqual(
  visible.map((p) => p.id),
  ['p1', 'p2', 'p_pending']
);

const qc = new QueryClient();
const feedKey = queryKeys.feeds.forYou(sampleUser.id, panaji.id, '');
const unrelatedKey = queryKeys.profiles.publicProfile('unrelated_user');

qc.setQueryData(feedKey, {
  pageParams: [null],
  pages: [
    {
      items: [p1, p2],
      likedByPostId: { p1: false, p2: false },
      nextCursor: {
        lastCreatedAtByKey: { [`for_you_${panaji.id}`]: 100 },
        lastPostIdByKey: { [`for_you_${panaji.id}`]: 'p1' },
        exhaustedKeys: [],
      },
    },
  ],
});
qc.setQueryData(queryKeys.posts.detail('p1'), p1);
qc.setQueryData(unrelatedKey, { id: 'unrelated_user', displayName: 'Keep Cached' });

patchLikedInFeedCaches(qc, sampleUser.id, 'p1', true);
patchPostAcrossAllFeedCaches(qc, 'p1', (prev) => ({
  ...prev,
  engagement: { ...prev.engagement, likeCount: prev.engagement.likeCount + 1 },
}));
assert.equal(qc.getQueryData<boolean>(queryKeys.posts.likeState(sampleUser.id, 'p1')), true);
assert.equal(qc.getQueryData<Post>(queryKeys.posts.detail('p1'))?.engagement.likeCount, 3);

const optimisticPost = makePost('p_new', { body: 'Offline update', createdAt: 999 });
prependOptimisticPostToFeedCaches(qc, optimisticPost);
assert.equal(qc.getQueryData<Post>(queryKeys.posts.detail('p_new'))?.body, 'Offline update');

const cmt: Comment = {
  id: 'cmt_local_1',
  authorId: sampleUser.id,
  authorSnapshot: {
    displayName: sampleUser.displayName,
    avatarUrl: null,
    badges: sampleUser.badges,
  },
  parentCommentId: null,
  body: 'Good work',
  replyCount: 0,
  moderationStatus: 'active',
  createdAt: 600,
  updatedAt: 600,
};
appendOptimisticComment(qc, 'p1', cmt);
assert.equal(qc.getQueryData<Comment[]>(queryKeys.posts.comments('p1'))?.length, 1);

const editedP1 = makePost('p1', { body: 'Edited body', isEdited: true, editedAt: 700 });
invalidateOnPostEdited(qc, editedP1);
assert.equal(qc.getQueryData<Post>(queryKeys.posts.detail('p1'))?.body, 'Edited body');

invalidateOnPostDeletedOrModerated(qc, 'p2');
assert.equal(qc.getQueryData(queryKeys.posts.detail('p2')), null);
assert.equal(qc.getQueryState(unrelatedKey)?.isInvalidated, false);

invalidateOnCommentChanged(qc, 'p1', -1);
assert.equal(qc.getQueryState(queryKeys.posts.comments('p1'))?.isInvalidated, true);
assert.equal(qc.getQueryState(unrelatedKey)?.isInvalidated, false);

invalidateOnFollowChanged(qc, sampleUser.id, 'target_user');
invalidateOnLocalityChanged(qc, panaji.id);
assert.equal(qc.getQueryState(unrelatedKey)?.isInvalidated, false);

// Logout clears in-memory query cache cleanly
qc.clear();
assert.equal(qc.getQueryData(feedKey), undefined);
console.log('PASS 3: Optimistic patches, surgical invalidation, and logout cleanup verified');

// 4. Durable offline outbox: FIFO order, repeated-like coalescing, retry retention & deduplication
async function runOutboxTests(): Promise<void> {
  let queue: OutboxItem[] = [];

  const postItem: OutboxItem = {
    id: 'post:p_offline_1',
    userId: sampleUser.id,
    type: 'create_post',
    payload: {
      clientPostId: 'p_offline_1',
      author: sampleUser,
      type: 'text',
      body: 'Offline neighborhood update',
      locality: panaji,
      visibility: 'locality',
      categoryTag: null,
      localImages: [],
    },
    status: 'pending',
    retryCount: 0,
    lastError: null,
    createdAt: 100,
    updatedAt: 100,
  };

  // Duplicate post ID must not create duplicate queued entry
  queue = enqueueOutboxItem(queue, postItem);
  queue = enqueueOutboxItem(queue, postItem);
  assert.equal(queue.length, 1);

  // Rapid repeated likes while offline must coalesce to ONE operation with final desired state
  for (const desiredLiked of [true, false, true]) {
    queue = enqueueOutboxItem(queue, {
      id: `like:${sampleUser.id}:p1`,
      userId: sampleUser.id,
      type: 'toggle_like',
      payload: {
        postId: 'p1',
        userId: sampleUser.id,
        postAuthorId: 'other',
        actorName: sampleUser.displayName,
        actorAvatarUrl: null,
        desiredLiked,
      },
      status: 'pending',
      retryCount: 0,
      lastError: null,
      createdAt: 200,
      updatedAt: 200,
    });
  }
  assert.equal(queue.length, 2);
  assert.equal(
    queue[1]!.type === 'toggle_like' ? queue[1]!.payload.desiredLiked : null,
    true
  );

  // First flush hits network outage -> items remain 'pending' and preserve user draft text
  const outageHandlers: OutboxHandlers = {
    createPost: async () => {
      throw new Error('Network error: offline');
    },
    addComment: async () => undefined,
    toggleLike: async () => undefined,
    toggleFollow: async () => undefined,
  };
  const firstRun = await processOutboxQueue({ queue, handlers: outageHandlers });
  assert.equal(firstRun.remaining.length, 1);
  assert.equal(firstRun.remaining[0]!.status, 'pending');
  assert.equal(firstRun.remaining[0]!.retryCount, 1);
  assert.equal(
    firstRun.remaining[0]!.type === 'create_post'
      ? firstRun.remaining[0]!.payload.body
      : '',
    'Offline neighborhood update'
  );
  assert.equal(firstRun.syncedItems.length, 1); // Like succeeded cleanly

  // Permanent validation error marks 'failed' without dropping user draft
  const permFailHandlers: OutboxHandlers = {
    ...outageHandlers,
    createPost: async () => {
      throw Object.assign(new Error('Permission denied'), { code: 'permission-denied' });
    },
  };
  const failedRun = await processOutboxQueue({
    queue: firstRun.remaining,
    handlers: permFailHandlers,
  });
  assert.equal(failedRun.failedItems.length, 1);
  assert.equal(failedRun.remaining[0]!.status, 'failed');

  // Reconnect retry with includeFailed succeeds cleanly
  let createdPostId = '';
  const successHandlers: OutboxHandlers = {
    ...outageHandlers,
    createPost: async (p) => {
      createdPostId = p.clientPostId;
    },
  };
  const recovered = await processOutboxQueue({
    queue: failedRun.remaining,
    handlers: successHandlers,
    includeFailed: true,
  });
  assert.equal(createdPostId, 'p_offline_1');
  assert.equal(recovered.remaining.length, 0);
  assert.equal(recovered.syncedItems.length, 1);

  console.log('PASS 4: Offline outbox coalescing, retry preservation & recovery verified');

  // 5. Performance metrics tracking verification
  performanceTracker.resetForTests(1000);
  performanceTracker.markFirstVisiblePost(1180);
  performanceTracker.recordFeedCacheHit();
  performanceTracker.recordFeedCacheHit();
  performanceTracker.recordFeedNetworkFetch(20);
  performanceTracker.recordDuplicatesRemoved(2);
  performanceTracker.recordImageLoad(45);
  performanceTracker.recordImageLoad(75);
  const snap = performanceTracker.getSnapshot();
  assert.equal(snap.firstVisiblePostMs, 180);
  assert.equal(snap.feedCacheHits, 2);
  assert.equal(snap.feedNetworkFetches, 1);
  assert.equal(snap.cacheHitRate, 0.667);
  assert.equal(snap.firestoreReadsCount, 20);
  assert.equal(snap.duplicatesRemovedCount, 2);
  assert.equal(snap.imageLoadAvgMs, 60);
  assert.equal(snap.imageLoadMaxMs, 75);
  console.log('PASS 5: Cache telemetry & performance metrics verified');

  // 6. Cross-feed post syncing, visibility routing & backoff deferral
  const panajiAncestors = resolveSeedAncestorsSync(panaji.id);
  assert.equal(panajiAncestors.includes('loc_in_ga_ng_tiswadi'), true);

  const localityOnlyPost = makePost('p_loc_only', {
    localityId: panaji.id,
    localityAncestors: panajiAncestors,
    visibility: 'locality',
  });
  const allGoaPost = makePost('p_all_goa', {
    localityId: panaji.id,
    localityAncestors: panajiAncestors,
    visibility: 'public',
  });

  // "All Goa" post reaches default For You feed in Salcete, whereas Panaji-only stays local
  assert.equal(
    doesPostMatchFeedScope({
      post: allGoaPost,
      filter: 'for_you',
      activeLocalityId: 'loc_in_ga_sg_salcete',
    }),
    true
  );
  assert.equal(
    doesPostMatchFeedScope({
      post: localityOnlyPost,
      filter: 'for_you',
      activeLocalityId: 'loc_in_ga_sg_salcete',
    }),
    false
  );
  assert.equal(
    doesPostBelongToFeedQueryKey(
      localityOnlyPost,
      queryKeys.feeds.locality('u2', 'loc_in_ga_sg_salcete')
    ),
    false
  );
  assert.equal(
    doesPostBelongToFeedQueryKey(
      localityOnlyPost,
      queryKeys.feeds.nearby('u2', 'loc_in_ga_ng_tiswadi')
    ),
    true
  );

  // Scoped cache invalidation covers feed, userPosts, searchPosts, and userPublic
  const syncQc = new QueryClient();
  const salceteKey = queryKeys.feeds.locality(sampleUser.id, 'loc_in_ga_sg_salcete');
  const panajiKey = queryKeys.feeds.locality(sampleUser.id, panaji.id);
  const authorPostsKey = queryKeys.feeds.userProfilePosts('other_viewer', sampleUser.id);
  const searchKey = ['searchPosts', panaji.id, ''] as const;
  const profileKey = queryKeys.profiles.publicProfile(sampleUser.id);

  syncQc.setQueryData(salceteKey, { pageParams: [null], pages: [{ items: [], likedByPostId: {}, nextCursor: null }] });
  syncQc.setQueryData(panajiKey, { pageParams: [null], pages: [{ items: [], likedByPostId: {}, nextCursor: null }] });
  syncQc.setQueryData(authorPostsKey, []);
  syncQc.setQueryData(searchKey, []);
  syncQc.setQueryData(profileKey, sampleUser);

  prependOptimisticPostToFeedCaches(syncQc, localityOnlyPost);
  assert.equal((syncQc.getQueryData<{ pages: Array<{ items: Post[] }> }>(salceteKey))?.pages[0]?.items.length, 0);
  assert.equal((syncQc.getQueryData<{ pages: Array<{ items: Post[] }> }>(panajiKey))?.pages[0]?.items.length, 1);
  assert.equal((syncQc.getQueryData<Post[]>(authorPostsKey))?.length, 1);

  invalidateOnPostCreated(syncQc, sampleUser.id, localityOnlyPost);
  assert.equal(syncQc.getQueryState(searchKey)?.isInvalidated, true);
  assert.equal(syncQc.getQueryState(authorPostsKey)?.isInvalidated, true);
  assert.equal(syncQc.getQueryState(profileKey)?.isInvalidated, true);

  // Backoff scheduling prevents tight-loop exhaustion on momentary outage
  assert.equal(computeOutboxBackoffMs(1), 2000);
  let virtualNow = 10_000;
  const transientFail = await processOutboxQueue({
    queue: [postItem],
    handlers: outageHandlers,
    respectBackoff: true,
    nowMs: () => virtualNow,
  });
  assert.equal(transientFail.remaining[0]?.retryCount, 1);
  assert.equal(transientFail.remaining[0]?.retryAt, 12_000);

  // Calling again at +500ms respects backoff and does NOT burn retries
  virtualNow = 10_500;
  let attemptsWhileDeferred = 0;
  const deferredRun = await processOutboxQueue({
    queue: transientFail.remaining,
    handlers: {
      ...successHandlers,
      createPost: async () => {
        attemptsWhileDeferred += 1;
      },
    },
    respectBackoff: true,
    nowMs: () => virtualNow,
  });
  assert.equal(attemptsWhileDeferred, 0);
  assert.equal(deferredRun.remaining[0]?.retryCount, 1);

  // Advancing past retryAt flushes and returns created Post metadata
  virtualNow = 12_100;
  const readyRun = await processOutboxQueue({
    queue: deferredRun.remaining,
    handlers: {
      ...successHandlers,
      createPost: async (p) => makePost(p.clientPostId, { body: p.body }),
    },
    respectBackoff: true,
    nowMs: () => virtualNow,
  });
  assert.equal(readyRun.syncedItems.length, 1);
  assert.equal(readyRun.syncedPostsByItemId[postItem.id]?.id, 'p_offline_1');

  console.log('PASS 6: Cross-feed visibility sync, invalidation & outbox backoff verified');

  // === PASS 7: Shared offline/quota write service QC tests ===
  let enqueued = 0;
  let cached = 0;
  let notified: Array<{ title: string; message: string }> = [];
  const onlineRes = await runWithOfflineQueueCore({
    remote: async () => 'server-ok',
    optimisticValue: 'optimistic',
    enqueue: async () => {
      enqueued += 1;
    },
    applyLocalCache: () => {
      cached += 1;
    },
    onNotify: (t, m) => notified.push({ title: t, message: m }),
    itemLabel: 'Your comment',
  });
  assert.equal(onlineRes.value, 'server-ok');
  assert.equal(onlineRes.queued, false);
  assert.equal(onlineRes.reason, 'online');
  assert.equal(enqueued, 0);
  assert.equal(cached, 0);
  assert.equal(notified.length, 0);

  let capturedMeta: { reason: string; retryAt: number | undefined; lastError: string } | null = null;
  const fixedNow = 1_700_000_000_000;
  const quotaRes = await runWithOfflineQueueCore({
    remote: async () => {
      throw new Error('RESOURCE_EXHAUSTED: Quota exceeded.');
    },
    optimisticValue: 'optimistic-comment',
    enqueue: async (meta) => {
      enqueued += 1;
      capturedMeta = meta;
    },
    applyLocalCache: (v) => {
      assert.equal(v, 'optimistic-comment');
      cached += 1;
    },
    onNotify: (t, m) => notified.push({ title: t, message: m }),
    itemLabel: 'Your comment',
    now: () => fixedNow,
  });
  assert.equal(quotaRes.value, 'optimistic-comment');
  assert.equal(quotaRes.queued, true);
  assert.equal(quotaRes.reason, 'quota');
  assert.equal(enqueued, 1);
  assert.equal(cached, 1);
  assert.equal(capturedMeta!.reason, 'quota');
  assert.equal(capturedMeta!.retryAt, fixedNow + QUOTA_INITIAL_RETRY_DELAY_MS);
  assert.equal(notified.length, 0); // Silent by default (internal plumbing)

  notified = [];
  capturedMeta = null;
  const offlineRes = await runWithOfflineQueueCore({
    remote: async () => {
      throw Object.assign(new Error('Failed to fetch'), { code: 'unavailable' });
    },
    optimisticValue: 'optimistic-group',
    enqueue: async (meta) => {
      capturedMeta = meta;
    },
    applyLocalCache: () => {
      cached += 1;
    },
    notifyUser: true,
    onNotify: (t, m) => notified.push({ title: t, message: m }),
    itemLabel: 'Your group',
  });
  assert.equal(offlineRes.queued, true);
  assert.equal(offlineRes.reason, 'offline');
  assert.equal(capturedMeta!.retryAt, undefined);
  assert.match(notified[0]!.message, /back online/i);

  notified = [];
  const beforeEnq = enqueued;
  const beforeCache = cached;
  await assert.rejects(
    () =>
      runWithOfflineQueueCore({
        remote: async () => {
          throw Object.assign(new Error('Permission denied'), { code: 'permission-denied' });
        },
        optimisticValue: 'nope',
        enqueue: async () => {
          enqueued += 1;
        },
        applyLocalCache: () => {
          cached += 1;
        },
        onNotify: (t, m) => notified.push({ title: t, message: m }),
      }),
    /Permission denied/
  );
  assert.equal(enqueued, beforeEnq);
  assert.equal(cached, beforeCache);
  assert.equal(notified.length, 0);

  notified = [];
  const silentRes = await runWithOfflineQueueCore({
    remote: async () => {
      throw new Error('Quota exceeded');
    },
    optimisticValue: 'silent',
    enqueue: async () => {
      enqueued += 1;
    },
    applyLocalCache: () => {
      cached += 1;
    },
    notifyUser: false,
    onNotify: (t, m) => notified.push({ title: t, message: m }),
  });
  assert.equal(silentRes.queued, true);
  assert.equal(notified.length, 0);

  await assert.rejects(
    () =>
      runWithOfflineQueueCore({
        remote: async () => {
          throw new Error('Quota exceeded');
        },
        optimisticValue: 'x',
        enqueue: async () => {
          throw new Error('AsyncStorage disk full');
        },
        applyLocalCache: () => {
          cached += 1;
        },
        onNotify: (t, m) => notified.push({ title: t, message: m }),
      }),
    /AsyncStorage disk full/
  );
  assert.equal(notified.length, 0);

  let grpQueue: OutboxItem[] = [];
  const newsCommentItem: OutboxItem = {
    id: 'ncmt:ncmt_1',
    userId: sampleUser.id,
    type: 'add_news_comment',
    payload: {
      clientCommentId: 'ncmt_1',
      newsId: 'news_1',
      authorId: sampleUser.id,
      authorSnapshot: {
        displayName: sampleUser.displayName,
        avatarUrl: null,
        badges: sampleUser.badges,
      },
      body: 'Saved news comment',
      parentCommentId: null,
    },
    status: 'pending',
    retryCount: 0,
    lastError: null,
    createdAt: 100,
    updatedAt: 100,
  };
  const createGroupItem: OutboxItem = {
    id: 'grp_create:grp_1',
    userId: sampleUser.id,
    type: 'create_group',
    payload: {
      clientGroupId: 'grp_1',
      name: 'Agonda Residents',
      description: 'Local updates',
      category: 'community',
      visibility: 'public',
      locality: panaji,
      ancestors: ['loc_in_ga', panaji.id],
      createdBy: sampleUser.id,
    },
    status: 'pending',
    retryCount: 0,
    lastError: null,
    createdAt: 200,
    updatedAt: 200,
  };
  const deleteGroupItem: OutboxItem = {
    id: 'grp_del:grp_1',
    userId: sampleUser.id,
    type: 'delete_group',
    payload: { groupId: 'grp_1' },
    status: 'pending',
    retryCount: 0,
    lastError: null,
    createdAt: 300,
    updatedAt: 300,
  };
  grpQueue = enqueueOutboxItem(grpQueue, newsCommentItem);
  grpQueue = enqueueOutboxItem(grpQueue, newsCommentItem);
  grpQueue = enqueueOutboxItem(grpQueue, createGroupItem);
  grpQueue = enqueueOutboxItem(grpQueue, deleteGroupItem);
  assert.equal(grpQueue.length, 3);

  const calls: string[] = [];
  const replayOk = await processOutboxQueue({
    queue: grpQueue,
    handlers: {
      ...successHandlers,
      addNewsComment: async (p) => {
        calls.push(`ncmt:${p.clientCommentId}`);
      },
      createGroup: async (p) => {
        calls.push(`grp_create:${p.clientGroupId}`);
      },
      deleteGroup: async (p) => {
        calls.push(`grp_del:${p.groupId}`);
      },
    },
  });
  assert.equal(replayOk.remaining.length, 0);
  assert.equal(replayOk.syncedItems.length, 3);
  assert.deepEqual(calls, ['ncmt:ncmt_1', 'grp_create:grp_1', 'grp_del:grp_1']);

  console.log('PASS 7: Shared offlineSyncCore & news/group outbox replay QC tests verified');
}

void runOutboxTests();
