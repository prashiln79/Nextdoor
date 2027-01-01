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
import type { Bookmark, NewsCategory, NewsItem } from '../../../shared';
import { CACHE_POLICIES } from '../../../cache/cachePolicies';
import { isQuotaExceededError } from '../../../cache/outboxCore';
import { queryKeys } from '../../../cache/queryKeys';
import { useEngagementStore } from '../../../store/engagementStore';
import { getFriendlyErrorMessage } from '../../../services/errorHandler';
import { useLocalityStore } from '../../../store/localityStore';
import { useAuth } from '../../auth/context/AuthContext';
import { fetchUserBookmarks } from '../../profile/services/profileService';
import { formatNewsShareText, type NewsSortMode } from '../services/newsHelpers';
import {
  fetchFollowedPublisherIds,
  fetchNewsFeedPage,
  toggleFollowPublisher,
  toggleNewsBookmark,
  toggleNewsLike,
  type NewsFeedCursor,
  type NewsPageResult,
} from '../services/newsService';

type NewsFeedInfinite = InfiniteData<NewsPageResult, NewsFeedCursor | null>;

function patchNewsAcrossCaches(
  queryClient: QueryClient,
  newsId: string,
  updater: (article: NewsItem) => NewsItem
): void {
  queryClient.setQueriesData<NewsFeedInfinite>({ queryKey: ['newsFeed'] }, (old) => {
    if (!old) return old;
    return {
      ...old,
      pages: old.pages.map((page) => ({
        ...page,
        items: page.items.map((item) => (item.id === newsId ? updater(item) : item)),
      })),
    };
  });

  queryClient.setQueryData<NewsItem | null>(['newsDetail', newsId], (old) =>
    old ? updater(old) : old
  );

  queryClient.setQueriesData<NewsItem[]>({ queryKey: ['homeNewsCarousel'] }, (old) =>
    old ? old.map((item) => (item.id === newsId ? updater(item) : item)) : old
  );

  queryClient.setQueriesData<NewsItem[]>({ queryKey: ['homeCmsFeed'] }, (old) =>
    old ? old.map((item) => (item.id === newsId ? updater(item) : item)) : old
  );

  queryClient.setQueriesData<NewsItem[]>({ queryKey: ['localNewsCarousel'] }, (old) =>
    old ? old.map((item) => (item.id === newsId ? updater(item) : item)) : old
  );

  // Also keep matching Home feed post counts in sync
  const syncFeedPages = (
    old:
      | {
          pages: Array<{
            items: Array<{
              id: string;
              engagement?: {
                likeCount?: number;
                commentCount?: number;
                bookmarkCount?: number;
                shareCount?: number;
              };
            }>;
          }>;
          pageParams: unknown[];
        }
      | undefined
  ) => {
    if (!old) return old;
    return {
      ...old,
      pages: old.pages.map((page) => ({
        ...page,
        items: page.items.map((item) => {
          if (item.id !== newsId) return item;
          const eng = item.engagement ?? {};
          const nextNews = updater({
            id: newsId,
            engagement: {
              likeCount: eng.likeCount ?? 0,
              commentCount: eng.commentCount ?? 0,
              bookmarkCount: eng.bookmarkCount ?? 0,
              shareCount: eng.shareCount ?? 0,
            },
          } as NewsItem);
          return {
            ...item,
            engagement: {
              ...eng,
              likeCount: nextNews.engagement.likeCount,
              commentCount: nextNews.engagement.commentCount,
              bookmarkCount: nextNews.engagement.bookmarkCount,
              shareCount: nextNews.engagement.shareCount,
            },
          };
        }),
      })),
    };
  };
  queryClient.setQueriesData({ queryKey: ['feed'] }, syncFeedPages);
  queryClient.setQueriesData({ queryKey: ['homeFeed'] }, syncFeedPages);
}

function patchNewsLikedCaches(
  queryClient: QueryClient,
  newsId: string,
  liked: boolean
): void {
  queryClient.setQueriesData<NewsFeedInfinite>({ queryKey: ['newsFeed'] }, (old) => {
    if (!old) return old;
    return {
      ...old,
      pages: old.pages.map((page) => ({
        ...page,
        likedByNewsId: {
          ...page.likedByNewsId,
          [newsId]: liked,
        },
      })),
    };
  });
  queryClient.setQueryData<boolean>(['newsLiked', newsId], liked);
  queryClient.setQueriesData<{ pages: Array<{ likedByPostId: Record<string, boolean> }>; pageParams: unknown[] }>(
    { queryKey: ['feed'] },
    (old) => {
      if (!old) return old;
      return {
        ...old,
        pages: old.pages.map((page) => ({
          ...page,
          likedByPostId: {
            ...page.likedByPostId,
            [newsId]: liked,
          },
        })),
      };
    }
  );
  queryClient.setQueriesData<{ pages: Array<{ likedByPostId: Record<string, boolean> }>; pageParams: unknown[] }>(
    { queryKey: ['homeFeed'] },
    (old) => {
      if (!old) return old;
      return {
        ...old,
        pages: old.pages.map((page) => ({
          ...page,
          likedByPostId: {
            ...page.likedByPostId,
            [newsId]: liked,
          },
        })),
      };
    }
  );
}

export function useFollowedPublishersQuery() {
  const { firebaseUser } = useAuth();
  return useQuery({
    queryKey: ['followedPublishers', firebaseUser?.uid],
    staleTime: CACHE_POLICIES.profile.staleTime,
    enabled: Boolean(firebaseUser?.uid),
    queryFn: () => fetchFollowedPublisherIds(firebaseUser?.uid),
  });
}

export function useNewsFeedQuery(params: {
  category: NewsCategory | 'all';
  sortMode?: NewsSortMode;
  followedOnly: boolean;
  ancestors: readonly string[];
}) {
  const { firebaseUser } = useAuth();
  const activeLocality = useLocalityStore((s) => s.activeLocality);
  const { data: followedPublisherIds = [] } = useFollowedPublishersQuery();
  const sortMode: NewsSortMode = params.sortMode ?? 'for_you';

  return useInfiniteQuery<
    NewsPageResult,
    Error,
    NewsFeedInfinite,
    readonly unknown[],
    NewsFeedCursor | null
  >({
    queryKey: [
      'newsFeed',
      params.category,
      sortMode,
      params.followedOnly,
      activeLocality.id,
      followedPublisherIds.join(','),
      firebaseUser?.uid ?? 'anon',
    ],
    staleTime: CACHE_POLICIES.news.staleTime,
    gcTime: CACHE_POLICIES.news.gcTime,
    refetchOnWindowFocus: true,
    initialPageParam: null,
    getNextPageParam: (lastPage) => (lastPage.hasMore ? lastPage.lastDoc : undefined),
    queryFn: ({ pageParam }) =>
      fetchNewsFeedPage({
        category: params.category,
        sortMode,
        localityId: activeLocality.id,
        localityAncestors: params.ancestors,
        followedOnly: params.followedOnly,
        followedPublisherIds,
        userId: firebaseUser?.uid,
        cursor: pageParam,
      }),
  });
}

export function useNewsBookmarkIds() {
  const { firebaseUser } = useAuth();
  const { data } = useQuery({
    queryKey: queryKeys.profiles.bookmarks(firebaseUser?.uid),
    staleTime: CACHE_POLICIES.bookmarks.staleTime,
    gcTime: CACHE_POLICIES.bookmarks.gcTime,
    enabled: Boolean(firebaseUser?.uid),
    queryFn: () => fetchUserBookmarks(firebaseUser!.uid),
  });

  return useMemo(() => {
    const map: Record<string, boolean> = {};
    for (const item of data ?? []) {
      if (item.targetType === 'news') {
        map[item.targetId] = true;
      }
    }
    return map;
  }, [data]);
}

export function useNewsEngagementActions() {
  const { firebaseUser, guardAction } = useAuth();
  const queryClient = useQueryClient();
  const inFlightNewsLikesRef = useRef<Set<string>>(new Set());

  const likeMutation = useMutation({
    mutationFn: async (params: { article: NewsItem; currentlyLiked: boolean }) => {
      if (!firebaseUser) {
        throw new Error('Please sign in to like articles.');
      }
      return toggleNewsLike({
        newsId: params.article.id,
        userId: firebaseUser.uid,
      });
    },
    onMutate: async ({ article, currentlyLiked }) => {
      return { article, currentlyLiked };
    },
    onSuccess: (nextLiked, { article }) => {
      useEngagementStore.getState().confirmLike(article.id, { isLikedByMe: nextLiked });
    },
    onSettled: (_data, _err, { article }) => {
      inFlightNewsLikesRef.current.delete(article.id);
    },
    onError: (err, { article }, ctx) => {
      if (isQuotaExceededError(err)) {
        useEngagementStore.getState().markLikeQueued(article.id);
        return;
      }
      useEngagementStore.getState().rollbackMutation(article.id);
      if (ctx) {
        patchNewsLikedCaches(queryClient, ctx.article.id, ctx.currentlyLiked);
        patchNewsAcrossCaches(queryClient, ctx.article.id, () => ctx.article);
      }
      Alert.alert('Action failed', getFriendlyErrorMessage(err));
    },
  });

  const bookmarkMutation = useMutation({
    mutationFn: async (params: { article: NewsItem; currentlyBookmarked: boolean }) => {
      if (!firebaseUser) {
        throw new Error('Please sign in to bookmark articles.');
      }
      return toggleNewsBookmark({
        article: params.article,
        userId: firebaseUser.uid,
      });
    },
    onMutate: async ({ article, currentlyBookmarked }) => {
      const uid = firebaseUser?.uid;
      const bmKey = queryKeys.profiles.bookmarks(uid);
      const prevBookmarks = queryClient.getQueryData<Bookmark[]>(bmKey);
      const nextBookmarked = !currentlyBookmarked;
      const delta = nextBookmarked ? 1 : -1;
      useEngagementStore.getState().setBookmark(article.id, nextBookmarked, {
        likeCount: article.engagement.likeCount,
        commentCount: article.engagement.commentCount,
      });

      if (uid) {
        queryClient.setQueryData<Bookmark[]>(bmKey, (old = []) => {
          const bmId = `news_${article.id}`;
          if (!nextBookmarked) {
            return old.filter((item) => item.id !== bmId && !(item.targetType === 'news' && item.targetId === article.id));
          }
          if (old.some((item) => item.targetType === 'news' && item.targetId === article.id)) {
            return old;
          }
          return [
            {
              id: bmId,
              targetType: 'news',
              targetId: article.id,
              titleSnapshot: article.headline.slice(0, 140),
              localityName: article.localitySnapshot?.name || 'Goa',
              createdAt: Date.now(),
            },
            ...old,
          ];
        });
      }

      patchNewsAcrossCaches(queryClient, article.id, (prev) => ({
        ...prev,
        engagement: {
          ...prev.engagement,
          bookmarkCount: Math.max(0, prev.engagement.bookmarkCount + delta),
        },
      }));
      return { article, prevBookmarks };
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.profiles.bookmarks(firebaseUser?.uid),
      });
    },
    onError: (err, _vars, ctx) => {
      if (isQuotaExceededError(err)) {
        return;
      }
      if (ctx) {
        useEngagementStore.getState().setBookmark(ctx.article.id, ctx.article.engagement ? Boolean(ctx.prevBookmarks?.some((b) => b.targetType === 'news' && b.targetId === ctx.article.id)) : false);
        if (ctx.prevBookmarks !== undefined) {
          queryClient.setQueryData(
            queryKeys.profiles.bookmarks(firebaseUser?.uid),
            ctx.prevBookmarks
          );
        }
        patchNewsAcrossCaches(queryClient, ctx.article.id, () => ctx.article);
      }
      Alert.alert('Bookmark failed', getFriendlyErrorMessage(err));
    },
  });

  const followPublisherMutation = useMutation({
    mutationFn: async (params: {
      publisherId: string;
      publisherName: string;
      currentlyFollowing: boolean;
    }) => {
      if (!firebaseUser) {
        throw new Error('Please sign in to follow publishers.');
      }
      return toggleFollowPublisher({
        userId: firebaseUser.uid,
        publisherId: params.publisherId,
        publisherName: params.publisherName,
        currentlyFollowing: params.currentlyFollowing,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['followedPublishers', firebaseUser?.uid] });
    },
    onError: (err) => {
      Alert.alert('Follow failed', getFriendlyErrorMessage(err));
    },
  });

  const handleShareNews = useCallback(async (article: NewsItem) => {
    try {
      await Share.share({
        message: formatNewsShareText(article),
        title: article.headline,
      });
    } catch {
      // Cancelled share dialog
    }
  }, []);

  const safeToggleLike = useCallback(
    (vars: { article: NewsItem; currentlyLiked: boolean }) => {
      if (!guardAction('like', 'News')) return;
      const store = useEngagementStore.getState();
      const currentEntry = store.entities[vars.article.id];
      const liveCurrentlyLiked = currentEntry?.isLikedByMe ?? vars.currentlyLiked;
      const nextLiked = !liveCurrentlyLiked;
      const base = {
        likeCount: vars.article.engagement.likeCount,
        commentCount: vars.article.engagement.commentCount,
        isLikedByMe: liveCurrentlyLiked,
      };
      if (nextLiked) {
        store.optimisticLike(vars.article.id, base);
      } else {
        store.optimisticUnlike(vars.article.id, base);
      }
      patchNewsLikedCaches(queryClient, vars.article.id, nextLiked);
      patchNewsAcrossCaches(queryClient, vars.article.id, (prev) => ({
        ...prev,
        engagement: {
          ...prev.engagement,
          likeCount: Math.max(0, prev.engagement.likeCount + (nextLiked ? 1 : -1)),
        },
      }));
      if (inFlightNewsLikesRef.current.has(vars.article.id)) return;
      inFlightNewsLikesRef.current.add(vars.article.id);
      likeMutation.mutate({ article: vars.article, currentlyLiked: liveCurrentlyLiked });
    },
    [guardAction, likeMutation, queryClient]
  );

  const safeToggleBookmark = useCallback(
    (vars: { article: NewsItem; currentlyBookmarked: boolean }) => {
      if (!guardAction('bookmark', 'News')) return;
      bookmarkMutation.mutate(vars);
    },
    [bookmarkMutation, guardAction]
  );

  const safeToggleFollowPublisher = useCallback(
    (vars: { publisherId: string; publisherName: string; currentlyFollowing: boolean }) => {
      if (!guardAction('follow_user', 'News')) return;
      followPublisherMutation.mutate(vars);
    },
    [followPublisherMutation, guardAction]
  );

  return {
    toggleLike: safeToggleLike,
    toggleBookmark: safeToggleBookmark,
    toggleFollowPublisher: safeToggleFollowPublisher,
    followPublisherPending: followPublisherMutation.isPending,
    handleShareNews,
  };
}
