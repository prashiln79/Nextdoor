import { useCallback, useMemo, useRef } from 'react';
import { Alert, Share } from 'react-native';
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from '@tanstack/react-query';
import {
  invalidateOnPostDeletedOrModerated,
  patchLikedInFeedCaches,
  patchPostAcrossAllFeedCaches,
  removePostAcrossAllFeedCaches,
} from '../../../cache/cacheInvalidation';
import { CACHE_POLICIES } from '../../../cache/cachePolicies';
import {
  enqueueOfflineLike,
  useOutboxStore,
} from '../../../cache/offlineOutbox';
import { isLikelyNetworkOutageError } from '../../../cache/outboxCore';
import { queryKeys } from '../../../cache/queryKeys';
import type { Bookmark, Post } from '../../../shared';
import { getFriendlyErrorMessage } from '../../../services/errorHandler';
import { useLocalityStore } from '../../../store/localityStore';
import { useUiPrefsStore } from '../../../store/uiPrefsStore';
import { useAuth } from '../../auth/context/AuthContext';
import { fetchUserBookmarks, fetchUserPublicProfile } from '../../profile/services/profileService';
import { formatPostShareText } from '../services/feedHelpers';
import {
  deleteOwnPost,
  fetchFeedPage,
  fetchLocalNewsCarousel,
  fetchPostById,
  fetchPostComments,
  togglePostBookmark,
  togglePostLike,
  type FeedCursorState,
  type FeedPageResult,
} from '../services/postService';

type HomeFeedInfinite = InfiniteData<FeedPageResult, FeedCursorState | null>;

export const patchPostAcrossCaches = patchPostAcrossAllFeedCaches;
export const removePostFromAllCaches = removePostAcrossAllFeedCaches;

export function useHomeFeedQuery() {
  const { firebaseUser } = useAuth();
  const activeLocality = useLocalityStore((s) => s.activeLocality);
  const followedLocalities = useLocalityStore((s) => s.followedLocalities);
  const activeFeedFilter = useLocalityStore((s) => s.activeFeedFilter);

  const followedIdsKey = useMemo(
    () => followedLocalities.map((l) => l.id).sort().join(','),
    [followedLocalities]
  );

  const feedKey = useMemo(
    () =>
      queryKeys.feeds.byFilter({
        filter: activeFeedFilter,
        uid: firebaseUser?.uid ?? null,
        localityId: activeLocality.id,
        followedIdsKey,
      }),
    [activeFeedFilter, activeLocality.id, firebaseUser?.uid, followedIdsKey]
  );

  return useInfiniteQuery<
    FeedPageResult,
    Error,
    HomeFeedInfinite,
    readonly unknown[],
    FeedCursorState | null
  >({
    queryKey: feedKey,
    initialPageParam: null,
    staleTime: CACHE_POLICIES.feed.staleTime,
    gcTime: CACHE_POLICIES.feed.gcTime,
    refetchOnMount: CACHE_POLICIES.feed.refetchOnMount,
    refetchOnWindowFocus: CACHE_POLICIES.feed.refetchOnWindowFocus,
    refetchOnReconnect: CACHE_POLICIES.feed.refetchOnReconnect,
    queryFn: ({ pageParam }) =>
      fetchFeedPage({
        filter: activeFeedFilter,
        activeLocality,
        followedLocalities,
        currentUserId: firebaseUser?.uid ?? null,
        cursor: pageParam,
        pageSize: CACHE_POLICIES.feed.pageSize,
      }),
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}

export function usePostDetailQuery(postId: string) {
  const queryClient = useQueryClient();
  const pendingOutboxIds = useOutboxStore((s) => s.items);

  return useQuery({
    queryKey: queryKeys.posts.detail(postId),
    staleTime: CACHE_POLICIES.postDetail.staleTime,
    gcTime: CACHE_POLICIES.postDetail.gcTime,
    queryFn: async () => {
      const pendingLocal = pendingOutboxIds.find(
        (item) => item.type === 'create_post' && item.payload.clientPostId === postId
      );
      const post = await fetchPostById(postId);
      if (!post) {
        if (pendingLocal && pendingLocal.type === 'create_post') {
          const cached = queryClient.getQueryData<Post | null>(queryKeys.posts.detail(postId));
          if (cached) return cached;
        }
        invalidateOnPostDeletedOrModerated(queryClient, postId);
        return null;
      }
      if (post.moderationStatus !== 'active') {
        invalidateOnPostDeletedOrModerated(queryClient, postId);
        return null;
      }
      return post;
    },
  });
}

export function usePostCommentsQuery(postId: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.posts.comments(postId),
    staleTime: CACHE_POLICIES.comments.staleTime,
    gcTime: CACHE_POLICIES.comments.gcTime,
    enabled,
    queryFn: () => fetchPostComments(postId),
  });
}

export function useUserPublicProfileQuery(userId: string) {
  return useQuery({
    queryKey: queryKeys.profiles.publicProfile(userId),
    staleTime: CACHE_POLICIES.profile.staleTime,
    gcTime: CACHE_POLICIES.profile.gcTime,
    enabled: Boolean(userId),
    queryFn: () => fetchUserPublicProfile(userId),
  });
}

export function useLocalNewsCarouselQuery() {
  const activeLocality = useLocalityStore((s) => s.activeLocality);
  return useQuery({
    queryKey: queryKeys.news.carousel(activeLocality.id),
    queryFn: () => fetchLocalNewsCarousel(activeLocality.id, 6),
    staleTime: CACHE_POLICIES.news.staleTime,
    gcTime: CACHE_POLICIES.news.gcTime,
  });
}

export function useUserBookmarksSet() {
  const { firebaseUser } = useAuth();
  const query = useQuery({
    queryKey: queryKeys.profiles.bookmarks(firebaseUser?.uid),
    queryFn: () => fetchUserBookmarks(firebaseUser!.uid),
    enabled: Boolean(firebaseUser?.uid),
    staleTime: CACHE_POLICIES.bookmarks.staleTime,
    gcTime: CACHE_POLICIES.bookmarks.gcTime,
  });

  const bookmarkedPostIds = useMemo(() => {
    const set = new Set<string>();
    for (const bm of query.data ?? []) {
      if (bm.targetType === 'post') {
        set.add(bm.targetId);
      }
    }
    return set;
  }, [query.data]);

  return { ...query, bookmarkedPostIds };
}

export function usePostEngagementActions() {
  const queryClient = useQueryClient();
  const { profile, firebaseUser } = useAuth();
  const uid = firebaseUser?.uid ?? profile?.id ?? null;
  const inFlightLikesRef = useRef<Set<string>>(new Set());

  const toggleLikeMutation = useMutation({
    mutationFn: async ({ post, currentlyLiked }: { post: Post; currentlyLiked: boolean }) => {
      if (!uid || !profile) {
        throw new Error('Please sign in to like posts.');
      }
      const desiredLiked = !currentlyLiked;
      if (useUiPrefsStore.getState().isOffline) {
        await enqueueOfflineLike(uid, {
          postId: post.id,
          userId: uid,
          postAuthorId: post.authorId,
          actorName: profile.displayName,
          actorAvatarUrl: profile.avatarUrl,
          desiredLiked,
        });
        return { currentlyLiked, nextLiked: desiredLiked, queuedOffline: true };
      }

      try {
        const nextLiked = await togglePostLike({
          postId: post.id,
          userId: uid,
          postAuthorId: post.authorId,
          actorName: profile.displayName,
          actorAvatarUrl: profile.avatarUrl,
          desiredLiked,
        });
        return { currentlyLiked, nextLiked, queuedOffline: false };
      } catch (err) {
        if (isLikelyNetworkOutageError(err)) {
          await enqueueOfflineLike(uid, {
            postId: post.id,
            userId: uid,
            postAuthorId: post.authorId,
            actorName: profile.displayName,
            actorAvatarUrl: profile.avatarUrl,
            desiredLiked,
          });
          return { currentlyLiked, nextLiked: desiredLiked, queuedOffline: true };
        }
        throw err;
      }
    },
    onMutate: async ({ post, currentlyLiked }) => {
      const nextLiked = !currentlyLiked;
      patchLikedInFeedCaches(queryClient, uid, post.id, nextLiked);
      patchPostAcrossAllFeedCaches(queryClient, post.id, (p) => ({
        ...p,
        engagement: {
          ...p.engagement,
          likeCount: Math.max(0, p.engagement.likeCount + (nextLiked ? 1 : -1)),
        },
      }));
      return { postId: post.id, prevLiked: currentlyLiked };
    },
    onSettled: (_data, _err, { post }) => {
      inFlightLikesRef.current.delete(post.id);
    },
    onError: (err, { post }, context) => {
      if (context) {
        patchLikedInFeedCaches(queryClient, uid, context.postId, context.prevLiked);
        patchPostAcrossAllFeedCaches(queryClient, context.postId, (p) => ({
          ...p,
          engagement: {
            ...p.engagement,
            likeCount: Math.max(
              0,
              p.engagement.likeCount + (context.prevLiked ? 1 : -1)
            ),
          },
        }));
      }
      Alert.alert('Could not update like', getFriendlyErrorMessage(err));
      void queryClient.invalidateQueries({ queryKey: queryKeys.posts.detail(post.id) });
    },
  });

  const safeToggleLike = useCallback(
    (vars: { post: Post; currentlyLiked: boolean }) => {
      if (inFlightLikesRef.current.has(vars.post.id)) {
        return;
      }
      inFlightLikesRef.current.add(vars.post.id);
      toggleLikeMutation.mutate(vars);
    },
    [toggleLikeMutation]
  );

  const toggleBookmarkMutation = useMutation({
    mutationFn: async ({
      post,
      currentlyBookmarked,
    }: {
      post: Post;
      currentlyBookmarked: boolean;
    }) => {
      if (!uid) {
        throw new Error('Please sign in to save bookmarks.');
      }
      return {
        currentlyBookmarked,
        nextBookmarked: await togglePostBookmark({ post, userId: uid }),
      };
    },
    onMutate: async ({ post, currentlyBookmarked }) => {
      if (!uid) return { postId: post.id, prevBookmarked: currentlyBookmarked };
      const nextBookmarked = !currentlyBookmarked;
      const bmId = `post_${post.id}`;

      queryClient.setQueryData<Bookmark[]>(queryKeys.profiles.bookmarks(uid), (old = []) => {
        if (!nextBookmarked) {
          return old.filter((b) => b.id !== bmId);
        }
        if (old.some((b) => b.id === bmId)) return old;
        const synthetic: Bookmark = {
          id: bmId,
          targetType: 'post',
          targetId: post.id,
          titleSnapshot: post.body.slice(0, 160),
          localityName: post.localitySnapshot.name,
          createdAt: Date.now(),
        };
        return [synthetic, ...old];
      });

      patchPostAcrossAllFeedCaches(queryClient, post.id, (p) => ({
        ...p,
        engagement: {
          ...p.engagement,
          bookmarkCount: Math.max(
            0,
            p.engagement.bookmarkCount + (nextBookmarked ? 1 : -1)
          ),
        },
      }));

      return { postId: post.id, prevBookmarked: currentlyBookmarked };
    },
    onError: (err, { post }, context) => {
      if (uid && context) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.profiles.bookmarks(uid) });
        patchPostAcrossAllFeedCaches(queryClient, post.id, (p) => ({
          ...p,
          engagement: {
            ...p.engagement,
            bookmarkCount: Math.max(
              0,
              p.engagement.bookmarkCount + (context.prevBookmarked ? 1 : -1)
            ),
          },
        }));
      }
      Alert.alert('Bookmark error', getFriendlyErrorMessage(err));
    },
  });

  const deletePostMutation = useMutation({
    mutationFn: (postId: string) => deleteOwnPost(postId),
    onSuccess: (_res, postId) => {
      invalidateOnPostDeletedOrModerated(queryClient, postId);
    },
    onError: (err) => {
      Alert.alert('Could not delete post', getFriendlyErrorMessage(err));
    },
  });

  const sharePost = useCallback(async (post: Post) => {
    try {
      await Share.share({
        message: formatPostShareText(post),
      });
    } catch {
      // Ignore share sheet cancellation
    }
  }, []);

  return {
    toggleLike: safeToggleLike,
    toggleBookmark: toggleBookmarkMutation.mutate,
    deletePost: deletePostMutation.mutateAsync,
    deletingPostId: deletePostMutation.isPending ? deletePostMutation.variables : null,
    sharePost,
  };
}
