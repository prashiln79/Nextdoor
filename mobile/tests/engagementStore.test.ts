import assert from 'node:assert/strict';
import {
  selectEngagement,
  useEngagementStore,
} from '../src/store/engagementStore';

function run(): void {
  console.log('--- RUNNING ZUSTAND ENGAGEMENT STORE TESTS ---');
  const store = useEngagementStore.getState();

  // Reset store cleanly
  useEngagementStore.setState({ entities: {}, snapshots: {}, inFlightLikes: {} });

  // 1. Like / unlike + authoritative confirm
  assert.equal(
    store.optimisticLike('p1', { likeCount: 3, commentCount: 1, isLikedByMe: false }),
    true
  );
  assert.equal(selectEngagement('p1')?.likeCount, 4);
  assert.equal(selectEngagement('p1')?.isLikedByMe, true);
  assert.equal(selectEngagement('p1')?.syncStatus, 'syncing');

  // 2. Duplicate same-state like blocked, while fast unlike -> like toggles immediately
  assert.equal(store.optimisticLike('p1'), false);
  assert.equal(selectEngagement('p1')?.likeCount, 4);
  assert.equal(store.optimisticUnlike('p1'), true);
  assert.equal(selectEngagement('p1')?.isLikedByMe, false);
  assert.equal(selectEngagement('p1')?.likeCount, 3);
  assert.equal(store.optimisticLike('p1'), true);
  assert.equal(selectEngagement('p1')?.isLikedByMe, true);
  assert.equal(selectEngagement('p1')?.likeCount, 4);

  // 3. Concurrent like on a different post is isolated
  assert.equal(
    store.optimisticLike('p2', { likeCount: 10, commentCount: 0, isLikedByMe: false }),
    true
  );
  assert.equal(selectEngagement('p2')?.likeCount, 11);

  // 4. Stale listener event blocked while syncing
  assert.equal(
    store.syncEngagement('p1', { likeCount: 3, commentCount: 1, updatedAt: Date.now() + 5000 }),
    false
  );
  assert.equal(selectEngagement('p1')?.likeCount, 4);

  // 5. Confirm reconciles with authoritative backend count
  store.confirmLike('p1', { isLikedByMe: true, likeCount: 5, updatedAt: 2000 });
  assert.equal(selectEngagement('p1')?.likeCount, 5);
  assert.equal(selectEngagement('p1')?.syncStatus, 'synced');

  // 6. Stale listener with older updatedAt is rejected after sync
  assert.equal(
    store.syncEngagement('p1', { likeCount: 2, commentCount: 0, updatedAt: 1000 }),
    false
  );
  assert.equal(selectEngagement('p1')?.likeCount, 5);

  // 7. Newer background refresh updates cleanly
  assert.equal(
    store.syncEngagement('p1', { likeCount: 6, commentCount: 2, updatedAt: 3000 }),
    true
  );
  assert.equal(selectEngagement('p1')?.likeCount, 6);
  assert.equal(selectEngagement('p1')?.commentCount, 2);

  // 8. Unlike + rollback restores exact pre-mutation snapshot
  assert.equal(store.optimisticUnlike('p1'), true);
  assert.equal(selectEngagement('p1')?.likeCount, 5);
  assert.equal(selectEngagement('p1')?.isLikedByMe, false);
  store.rollbackMutation('p1');
  assert.equal(selectEngagement('p1')?.likeCount, 6);
  assert.equal(selectEngagement('p1')?.isLikedByMe, true);
  assert.equal(selectEngagement('p1')?.syncStatus, 'error');

  // 9. Queued offline like preserves optimistic state and blocks stale listener overwrite
  store.markLikeQueued('p2');
  assert.equal(selectEngagement('p2')?.syncStatus, 'queued');
  assert.equal(
    store.syncEngagement('p2', { likeCount: 10, updatedAt: Date.now() + 10_000 }),
    false
  );
  assert.equal(selectEngagement('p2')?.likeCount, 11);

  // 10. Comment count create/delete clamps at >= 0
  store.updateCommentCount('p1', 1, 'delta');
  assert.equal(selectEngagement('p1')?.commentCount, 3);
  store.updateCommentCount('p1', -10, 'delta');
  assert.equal(selectEngagement('p1')?.commentCount, 0);
  store.updateCommentCount('p1', 4, 'absolute');
  assert.equal(selectEngagement('p1')?.commentCount, 4);

  // 11. Bookmark & account switch (clearUserEngagement)
  store.setBookmark('p1', true);
  assert.equal(selectEngagement('p1')?.isBookmarkedByMe, true);
  store.clearUserEngagement();
  assert.equal(selectEngagement('p1')?.isLikedByMe, false);
  assert.equal(selectEngagement('p1')?.isBookmarkedByMe, false);
  assert.equal(selectEngagement('p1')?.syncStatus, 'idle');
  assert.equal(Object.keys(useEngagementStore.getState().inFlightLikes).length, 0);
  assert.equal(Object.keys(useEngagementStore.getState().snapshots).length, 0);

  console.log('PASS: All 11 Zustand engagement store scenarios verified');
}

run();
