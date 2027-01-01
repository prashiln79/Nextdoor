import type { InfiniteData, QueryClient } from '@tanstack/react-query';
import { doesPostBelongToFeedQueryKey } from '../features/feed/services/feedHelpers';
import type { Comment, Post } from '../shared';
import type { FeedCursorState, FeedPageResult } from '../features/feed/services/postService';

type FeedInfinite = InfiniteData<FeedPageResult, FeedCursorState | null>;

/**
 * Removes deleted, hidden, or moderated posts from cached pages while keeping
 * optional local optimistic pending posts visible to their author.
 */
export function filterVisibleCachedPosts(
  items: readonly Post[],
  pendingIds?: ReadonlySet<string>
): Post[] {
  const seen = new Set<string>();
  const out: Post[] = [];
  for (const item of items) {
    if (!item || seen.has(item.id)) continue;
    const isPending = pendingIds?.has(item.id) ?? false;
    if (!isPending && item.moderationStatus !== 'active') continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

export function patchPostAcrossAllFeedCaches(
  queryClient: QueryClient,
  postId: string,
  updater: (post: Post) => Post
): void {
  queryClient.setQueriesData<FeedInfinite>({ queryKey: ['feed'] }, (old) => {
    if (!old) return old;
    return {
      ...old,
      pages: old.pages.map((page) => ({
        ...page,
        items: page.items.map((item) => (item.id === postId ? updater(item) : item)),
      })),
    };
  });

  // Backward-compatible patch for any legacy feed key references
  queryClient.setQueriesData<FeedInfinite>({ queryKey: ['homeFeed'] }, (old) => {
    if (!old) return old;
    return {
      ...old,
      pages: old.pages.map((page) => ({
        ...page,
        items: page.items.map((item) => (item.id === postId ? updater(item) : item)),
      })),
    };
  });

  queryClient.setQueryData<Post | null>(['postDetail', postId], (old) =>
    old ? updater(old) : old
  );

  queryClient.setQueriesData<Post[]>({ queryKey: ['userPosts'] }, (old) =>
    old ? old.map((item) => (item.id === postId ? updater(item) : item)) : old
  );

  queryClient.setQueriesData<Post[]>({ queryKey: ['searchPosts'] }, (old) =>
    old ? old.map((item) => (item.id === postId ? updater(item) : item)) : old
  );

  // Also keep matching CMS news / NewsDetail engagement counts in sync
  const syncNewsItem = (newsItem: Record<string, unknown>) => {
    if (newsItem['id'] !== postId) return newsItem;
    const eng = (newsItem['engagement'] as {
      likeCount?: number;
      commentCount?: number;
      bookmarkCount?: number;
      shareCount?: number;
    } | undefined) ?? { likeCount: 0, commentCount: 0, bookmarkCount: 0, shareCount: 0 };
    const nextPost = updater({
      id: postId,
      engagement: {
        likeCount: eng.likeCount ?? 0,
        commentCount: eng.commentCount ?? 0,
        bookmarkCount: eng.bookmarkCount ?? 0,
        shareCount: eng.shareCount ?? 0,
      },
    } as Post);
    return {
      ...newsItem,
      engagement: {
        ...eng,
        likeCount: nextPost.engagement.likeCount,
        commentCount: nextPost.engagement.commentCount,
        bookmarkCount: nextPost.engagement.bookmarkCount,
        shareCount: nextPost.engagement.shareCount,
      },
    };
  };

  queryClient.setQueryData<Record<string, unknown> | null>(['newsDetail', postId], (old) =>
    old ? syncNewsItem(old) : old
  );
  queryClient.setQueriesData<Record<string, unknown>[]>({ queryKey: ['homeCmsFeed'] }, (old) =>
    old ? old.map((item) => (item['id'] === postId ? syncNewsItem(item) : item)) : old
  );
  queryClient.setQueriesData<Record<string, unknown>[]>({ queryKey: ['homeNewsCarousel'] }, (old) =>
    old ? old.map((item) => (item['id'] === postId ? syncNewsItem(item) : item)) : old
  );
}

export function patchLikedInFeedCaches(
  queryClient: QueryClient,
  uid: string | null | undefined,
  postId: string,
  liked: boolean
): void {
  const safeUid = uid ?? 'anon';
  queryClient.setQueriesData<FeedInfinite>({ queryKey: ['feed'] }, (old) => {
    if (!old) return old;
    return {
      ...old,
      pages: old.pages.map((page) => ({
        ...page,
        likedByPostId: {
          ...page.likedByPostId,
          [postId]: liked,
        },
      })),
    };
  });
  queryClient.setQueryData<boolean>(['postLiked', safeUid, postId], liked);
  queryClient.setQueriesData<Record<string, boolean>>({ queryKey: ['userPostsLikes'] }, (old) =>
    old && postId in old ? { ...old, [postId]: liked } : old
  );
}

export function prependOptimisticPostToFeedCaches(
  queryClient: QueryClient,
  post: Post
): void {
  for (const [key, old] of queryClient.getQueriesData<FeedInfinite>({ queryKey: ['feed'] })) {
    if (!old || old.pages.length === 0) continue;
    if (!doesPostBelongToFeedQueryKey(post, key)) continue;
    const firstPage = old.pages[0]!;
    if (firstPage.items.some((item) => item.id === post.id)) continue;
    queryClient.setQueryData<FeedInfinite>(key, {
      ...old,
      pages: [
        {
          ...firstPage,
          items: [post, ...firstPage.items],
        },
        ...old.pages.slice(1),
      ],
    });
  }

  queryClient.setQueryData<Post | null>(['postDetail', post.id], post);

  for (const [key, old] of queryClient.getQueriesData<Post[]>({ queryKey: ['userPosts'] })) {
    if (!old || key[2] !== post.authorId) continue;
    if (old.some((p) => p.id === post.id)) continue;
    queryClient.setQueryData<Post[]>(key, [post, ...old]);
  }
}

export function removePostAcrossAllFeedCaches(
  queryClient: QueryClient,
  postId: string
): void {
  queryClient.setQueriesData<FeedInfinite>({ queryKey: ['feed'] }, (old) => {
    if (!old) return old;
    return {
      ...old,
      pages: old.pages.map((page) => ({
        ...page,
        items: page.items.filter((item) => item.id !== postId),
      })),
    };
  });

  queryClient.setQueryData<Post | null>(['postDetail', postId], null);
  queryClient.removeQueries({ queryKey: ['postComments', postId] });
  queryClient.setQueriesData<Post[]>({ queryKey: ['userPosts'] }, (old) =>
    old ? old.filter((item) => item.id !== postId) : old
  );
  queryClient.setQueriesData<Post[]>({ queryKey: ['searchPosts'] }, (old) =>
    old ? old.filter((item) => item.id !== postId) : old
  );
}

export function invalidateOnPostCreated(
  queryClient: QueryClient,
  authorId: string,
  createdPost?: Post
): void {
  if (createdPost) {
    prependOptimisticPostToFeedCaches(queryClient, createdPost);
  }
  void queryClient.invalidateQueries({ queryKey: ['feed'] });
  void queryClient.invalidateQueries({
    predicate: (q) => q.queryKey[0] === 'userPosts' && q.queryKey[2] === authorId,
  });
  void queryClient.invalidateQueries({ queryKey: ['searchPosts'] });
  void queryClient.invalidateQueries({ queryKey: ['userPublic', authorId] });
}

export function invalidateOnPostEdited(queryClient: QueryClient, updatedPost: Post): void {
  patchPostAcrossAllFeedCaches(queryClient, updatedPost.id, () => updatedPost);
  void queryClient.invalidateQueries({ queryKey: ['feed'] });
  void queryClient.invalidateQueries({ queryKey: ['postDetail', updatedPost.id] });
  void queryClient.invalidateQueries({
    predicate: (q) => q.queryKey[0] === 'userPosts' && q.queryKey[2] === updatedPost.authorId,
  });
  void queryClient.invalidateQueries({ queryKey: ['searchPosts'] });
}

export function invalidateOnPostDeletedOrModerated(
  queryClient: QueryClient,
  postId: string,
  authorId?: string
): void {
  removePostAcrossAllFeedCaches(queryClient, postId);
  void queryClient.invalidateQueries({ queryKey: ['feed'] });
  void queryClient.invalidateQueries({
    predicate: (q) =>
      q.queryKey[0] === 'userPosts' && (!authorId || q.queryKey[2] === authorId),
  });
  void queryClient.invalidateQueries({ queryKey: ['searchPosts'] });
  if (authorId) {
    void queryClient.invalidateQueries({ queryKey: ['userPublic', authorId] });
  }
}

export function invalidateOnCommentChanged(
  queryClient: QueryClient,
  postId: string,
  delta?: number
): void {
  if (typeof delta === 'number' && delta !== 0) {
    patchPostAcrossAllFeedCaches(queryClient, postId, (p) => ({
      ...p,
      engagement: {
        ...p.engagement,
        commentCount: Math.max(0, p.engagement.commentCount + delta),
      },
    }));
  }
  void queryClient.invalidateQueries({ queryKey: ['postComments', postId] });
  void queryClient.invalidateQueries({ queryKey: ['postDetail', postId] });
}

export function appendOptimisticComment(
  queryClient: QueryClient,
  postId: string,
  comment: Comment
): void {
  queryClient.setQueryData<Comment[]>(['postComments', postId], (old = []) => {
    if (old.some((c) => c.id === comment.id)) return old;
    return [...old, comment];
  });
  patchPostAcrossAllFeedCaches(queryClient, postId, (p) => ({
    ...p,
    engagement: {
      ...p.engagement,
      commentCount: p.engagement.commentCount + 1,
    },
  }));
}

export function invalidateOnFollowChanged(
  queryClient: QueryClient,
  viewerUid: string,
  targetUid: string
): void {
  void queryClient.invalidateQueries({
    queryKey: ['isFollowing', viewerUid, targetUid],
  });
  void queryClient.invalidateQueries({
    queryKey: ['userPublic', targetUid],
  });
  void queryClient.invalidateQueries({
    queryKey: ['userPublic', viewerUid],
  });
  void queryClient.invalidateQueries({
    predicate: (q) => q.queryKey[0] === 'feed' && q.queryKey[1] === 'following',
  });
}

export function invalidateOnLocalityChanged(
  queryClient: QueryClient,
  localityId: string
): void {
  void queryClient.invalidateQueries({ queryKey: ['feed'] });
  void queryClient.invalidateQueries({ queryKey: ['localities', 'ancestors', localityId] });
  void queryClient.invalidateQueries({ queryKey: ['homeNewsCarousel', localityId] });
  void queryClient.invalidateQueries({ queryKey: ['newsFeed'] });
  void queryClient.invalidateQueries({ queryKey: ['citizenReports'] });
  void queryClient.invalidateQueries({ queryKey: ['localityAlerts'] });
}
