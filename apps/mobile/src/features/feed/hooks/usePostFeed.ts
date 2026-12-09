import { useCallback, useMemo } from 'react';
import { Alert, Share } from 'react-native';
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from '@tanstack/react-query';
import type { Bookmark, Post } from '@goa-connect/shared';
import { getFriendlyErrorMessage } from '../../../services/errorHandler';
import { useLocalityStore } from '../../../store/localityStore';
import { useAuth } from '../../auth/context/AuthContext';
import { fetchUserBookmarks } from '../../profile/services/profileService';
import { formatPostShareText } from '../services/feedHelpers';
import {
  deleteOwnPost,
  fetchFeedPage,
  fetchLocalNewsCarousel,
  togglePostBookmark,
  togglePostLike,
  type FeedCursorState,
  type FeedPageResult,
} from '../services/postService';

type HomeFeedInfinite = InfiniteData<FeedPageResult, FeedCursorState | null>;

export function patchPostAcrossCaches(
  queryClient: QueryClient,
  postId: string,
  updater: (post: Post) => Post
): void {
  queryClient.setQueriesData<HomeFeedInfinite>({ queryKey: ['homeFeed'] }, (old) => {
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
}

export function patchLikedInFeedCaches(
  queryClient: QueryClient,
  postId: string,
  liked: boolean
): void {
  queryClient.setQueriesData<HomeFeedInfinite>({ queryKey: ['homeFeed'] }, (old) => {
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
  queryClient.setQueryData<boolean>(['postLiked', postId], liked);
}

export function removePostFromAllCaches(
  queryClient: QueryClient,
  postId: string
): void {
  queryClient.setQueriesData<HomeFeedInfinite>({ queryKey: ['homeFeed'] }, (old) => {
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
  queryClient.setQueriesData<Post[]>({ queryKey: ['userPosts'] }, (old) =>
    old ? old.filter((item) => item.id !== postId) : old
  );
  queryClient.setQueriesData<Post[]>({ queryKey: ['searchPosts'] }, (old) =>
    old ? old.filter((item) => item.id !== postId) : old
  );
}

export function useHomeFeedQuery() {
  const { firebaseUser } = useAuth();
  const activeLocality = useLocalityStore((s) => s.activeLocality);
  const followedLocalities = useLocalityStore((s) => s.followedLocalities);
  const activeFeedFilter = useLocalityStore((s) => s.activeFeedFilter);

  const followedIdsKey = useMemo(
    () => followedLocalities.map((l) => l.id).sort().join(','),
    [followedLocalities]
  );

  return useInfiniteQuery<
    FeedPageResult,
    Error,
    HomeFeedInfinite,
    readonly unknown[],
    FeedCursorState | null
  >({
    queryKey: [
      'homeFeed',
      activeFeedFilter,
      activeLocality.id,
      followedIdsKey,
      firebaseUser?.uid ?? null,
    ],
    initialPageParam: null,
    queryFn: ({ pageParam }) =>
      fetchFeedPage({
        filter: activeFeedFilter,
        activeLocality,
        followedLocalities,
        currentUserId: firebaseUser?.uid ?? null,
        cursor: pageParam,
      }),
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}

export function useLocalNewsCarouselQuery() {
  const activeLocality = useLocalityStore((s) => s.activeLocality);
  return useQuery({
    queryKey: ['homeNewsCarousel', activeLocality.id],
    queryFn: () => fetchLocalNewsCarousel(activeLocality.id, 6),
    staleTime: 120_000,
  });
}

export function useUserBookmarksSet() {
  const { firebaseUser } = useAuth();
  const query = useQuery({
    queryKey: ['bookmarks', firebaseUser?.uid],
    queryFn: () => fetchUserBookmarks(firebaseUser!.uid),
    enabled: Boolean(firebaseUser?.uid),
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

  const toggleLikeMutation = useMutation({
    mutationFn: async ({ post, currentlyLiked }: { post: Post; currentlyLiked: boolean }) => {
      if (!uid || !profile) {
        throw new Error('Please sign in to like posts.');
      }
      return {
        currentlyLiked,
        nextLiked: await togglePostLike({
          postId: post.id,
          userId: uid,
          postAuthorId: post.authorId,
          actorName: profile.displayName,
          actorAvatarUrl: profile.avatarUrl,
        }),
      };
    },
    onMutate: async ({ post, currentlyLiked }) => {
      const nextLiked = !currentlyLiked;
      patchLikedInFeedCaches(queryClient, post.id, nextLiked);
      patchPostAcrossCaches(queryClient, post.id, (p) => ({
        ...p,
        engagement: {
          ...p.engagement,
          likeCount: Math.max(0, p.engagement.likeCount + (nextLiked ? 1 : -1)),
        },
      }));
      return { postId: post.id, prevLiked: currentlyLiked };
    },
    onError: (err, { post }, context) => {
      if (context) {
        patchLikedInFeedCaches(queryClient, context.postId, context.prevLiked);
        patchPostAcrossCaches(queryClient, context.postId, (p) => ({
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
      void queryClient.invalidateQueries({ queryKey: ['postDetail', post.id] });
    },
  });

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

      queryClient.setQueryData<Bookmark[]>(['bookmarks', uid], (old = []) => {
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

      patchPostAcrossCaches(queryClient, post.id, (p) => ({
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
        void queryClient.invalidateQueries({ queryKey: ['bookmarks', uid] });
        patchPostAcrossCaches(queryClient, post.id, (p) => ({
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
      removePostFromAllCaches(queryClient, postId);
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
    toggleLike: toggleLikeMutation.mutate,
    toggleBookmark: toggleBookmarkMutation.mutate,
    deletePost: deletePostMutation.mutateAsync,
    deletingPostId: deletePostMutation.isPending ? deletePostMutation.variables : null,
    sharePost,
  };
}
