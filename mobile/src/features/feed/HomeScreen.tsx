import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Linking,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Camera, Newspaper } from 'lucide-react-native';
import {
  extractYouTubeVideoId,
  resolveYouTubeWatchUrl,
  type MediaAttachment,
  type NewsItem,
  type Post,
} from "../../shared";
import {
  filterVisibleCachedPosts,
  invalidateOnFollowChanged,
  removePostAcrossAllFeedCaches,
} from '../../cache/cacheInvalidation';
import { getSeedLocalityAncestors } from '../localities/services/localityService';
import {
  useNewsBookmarkIds,
  useNewsEngagementActions,
} from '../news/hooks/useNewsFeed';
import {
  mapCmsNewsItemsToFeedPosts,
  mergeAndSortFeedPosts,
  rankHomeForYouPosts,
} from './services/feedHelpers';
import {
  discardOutboxItem,
  flushUserOutbox,
  useOutboxStore,
} from '../../cache/offlineOutbox';
import { createOutboxHandlers } from '../../cache/outboxHandlers';
import { performanceTracker } from '../../cache/performanceMetrics';
import {
  ConfirmDialog,
  EmptyState,
  ErrorState,
  FeedFilter,
  LoadingSkeleton,
  NewsCard,
  OfflineBanner,
  SocialPostCard,
  UserAvatar,
  YouTubePlayerModal,
  useTheme,
} from '../../design-system';
import { useTranslation } from 'react-i18next';
import { getFriendlyErrorMessage } from '../../services/errorHandler';
import { useLocalityStore } from '../../store/localityStore';
import { useUiPrefsStore } from '../../store/uiPrefsStore';
import { useAuth } from '../auth/context/AuthContext';
import { ContentReportModal } from '../moderation/ContentReportModal';
import {
  fetchUserPublicProfile,
  isFollowingUser,
  toggleFollowUser,
} from '../profile/services/profileService';
import { MediaGalleryViewer } from './components/MediaGalleryViewer';
import { PostActionsSheet } from './components/PostActionsSheet';
import {
  useHomeCmsFeedQuery,
  useHomeFeedQuery,
  useLiveHomeFeedSync,
  useLocalNewsCarouselQuery,
  usePostEngagementActions,
  useUserBookmarksSet,
} from './hooks/usePostFeed';

export interface HomeScreenProps {
  onOpenCreate?: () => void;
}

const FILTER_SUBTITLES = {
  for_you: 'Recommended updates in your neighbourhood & followed localities',
  nearby: 'Posts across surrounding towns and villages',
  following: 'Updates from neighbours you follow',
  latest: 'Latest posts across Goa',
  my_locality: 'Posts strictly inside your selected locality',
} as const;

// Preserves FlatList vertical scroll offsets per feed tab & locality across navigation
const feedScrollOffsets = new Map<string, number>();

export function HomeScreen({ onOpenCreate }: HomeScreenProps): React.JSX.Element {
  const { colors, radii, shadows, spacing, typography } = useTheme();
  const { t } = useTranslation();
  const navigation = useNavigation();
  const queryClient = useQueryClient();
  const { firebaseUser, profile, guardAction } = useAuth();
  const myUid = firebaseUser?.uid ?? profile?.id ?? null;

  const isOffline = useUiPrefsStore((s) => s.isOffline);
  const activeLocality = useLocalityStore((s) => s.activeLocality);
  const followedLocalities = useLocalityStore((s) => s.followedLocalities);
  const activeFeedFilter = useLocalityStore((s) => s.activeFeedFilter);
  const setActiveFeedFilter = useLocalityStore((s) => s.setActiveFeedFilter);

  const feedQuery = useHomeFeedQuery();
  const newsQuery = useLocalNewsCarouselQuery();
  const cmsFeedQuery = useHomeCmsFeedQuery();
  const { bookmarkedPostIds } = useUserBookmarksSet();
  const newsBookmarkMap = useNewsBookmarkIds();
  const { toggleLike, toggleBookmark, deletePost, sharePost } =
    usePostEngagementActions();
  const {
    toggleLike: toggleNewsLike,
    toggleBookmark: toggleNewsBookmark,
    handleShareNews: shareCmsNews,
  } = useNewsEngagementActions();

  const outboxItems = useOutboxStore((s) => s.items);
  const outboxFlushing = useOutboxStore((s) => s.flushing);
  const flatListRef = useRef<FlatList<Post>>(null);
  const scrollKey = `${activeFeedFilter}:${activeLocality.id}`;
  const cacheHitRecordedRef = useRef<string>('');

  const [manualRefreshing, setManualRefreshing] = useState(false);
  const [actionPost, setActionPost] = useState<Post | null>(null);
  const [followingActionAuthor, setFollowingActionAuthor] = useState(false);
  const [confirmDeletePost, setConfirmDeletePost] = useState<Post | null>(null);
  const [reportTargetPost, setReportTargetPost] = useState<Post | null>(null);
  const [galleryState, setGalleryState] = useState<{
    visible: boolean;
    media: readonly MediaAttachment[];
    index: number;
  }>({ visible: false, media: [], index: 0 });
  const [activeYouTubeVideo, setActiveYouTubeVideo] = useState<{
    videoId: string;
    title: string;
    subtitle?: string;
    watchUrl: string | null;
  } | null>(null);

  const outboxPostStateById = useMemo(() => {
    const map = new Map<string, { id: string; status: 'pending' | 'failed'; lastError: string | null }>();
    for (const item of outboxItems) {
      if (item.type === 'create_post') {
        map.set(item.payload.clientPostId, {
          id: item.id,
          status: item.status === 'failed' ? 'failed' : 'pending',
          lastError: item.lastError,
        });
      }
    }
    return map;
  }, [outboxItems]);

  const directPosts = useMemo(() => {
    const raw: Post[] = [];
    for (const page of feedQuery.data?.pages ?? []) {
      raw.push(...page.items);
    }
    const pendingSet = new Set(outboxPostStateById.keys());
    return filterVisibleCachedPosts(raw, pendingSet);
  }, [feedQuery.data?.pages, outboxPostStateById]);

  const { posts, cmsNewsById } = useMemo(() => {
    const rawCmsNews = cmsFeedQuery.data ?? [];
    const cmsMap = new Map(rawCmsNews.map((item) => [item.id, item]));
    const existingPostIds = new Set(directPosts.map((p) => p.id));
    const activeAncestors = getSeedLocalityAncestors(activeLocality.id);
    const cmsPosts = mapCmsNewsItemsToFeedPosts({
      newsItems: rawCmsNews,
      existingPostIds,
      filter: activeFeedFilter,
      activeLocalityId: activeLocality.id,
      activeAncestors,
    });
    const combined = [...directPosts, ...cmsPosts];
    return {
      posts:
        activeFeedFilter === 'for_you'
          ? rankHomeForYouPosts(combined, {
              activeLocalityId: activeLocality.id,
              activeAncestors,
              followedLocalityIds: followedLocalities.map((l) => l.id),
            })
          : mergeAndSortFeedPosts(combined),
      cmsNewsById: cmsMap,
    };
  }, [activeFeedFilter, activeLocality.id, cmsFeedQuery.data, directPosts, followedLocalities]);

  useLiveHomeFeedSync(directPosts);

  useEffect(() => {
    if (posts.length > 0) {
      performanceTracker.markFirstVisiblePost();
      if (!feedQuery.isFetching && cacheHitRecordedRef.current !== scrollKey) {
        performanceTracker.recordFeedCacheHit();
        cacheHitRecordedRef.current = scrollKey;
      }
    }
  }, [feedQuery.isFetching, posts.length, scrollKey]);

  useFocusEffect(
    useCallback(() => {
      const savedOffset = feedScrollOffsets.get(scrollKey) ?? 0;
      if (savedOffset > 0 && posts.length > 0) {
        const timer = setTimeout(() => {
          flatListRef.current?.scrollToOffset({ offset: savedOffset, animated: false });
        }, 40);
        return () => clearTimeout(timer);
      }
      return undefined;
    }, [posts.length, scrollKey])
  );

  const likedMap = useMemo(() => {
    const map: Record<string, boolean> = {};
    for (const page of feedQuery.data?.pages ?? []) {
      Object.assign(map, page.likedByPostId);
    }
    return map;
  }, [feedQuery.data?.pages]);

  const lastEmptyReason = feedQuery.data?.pages?.[0]?.emptyReason;

  const handleOpenPostActions = useCallback(
    async (post: Post) => {
      setActionPost(post);
      setFollowingActionAuthor(false);
      if (myUid && post.authorId !== myUid && !post.publisherIdentity) {
        try {
          const following = await isFollowingUser(myUid, post.authorId);
          setFollowingActionAuthor(following);
        } catch {
          // Ignore non-fatal lookup error
        }
      }
    },
    [myUid]
  );

  const handleToggleFollowAuthor = useCallback(
    async (post: Post) => {
      if (!guardAction('follow_user', 'HomeFeed') || post.publisherIdentity) return;
      if (!profile || post.authorId === profile.id) return;
      try {
        const target = await fetchUserPublicProfile(post.authorId);
        if (!target) {
          Alert.alert('Profile unavailable', 'Could not load neighbour details.');
          return;
        }
        const nowFollowing = await toggleFollowUser({
          me: profile,
          target,
          currentlyFollowing: followingActionAuthor,
        });
        setFollowingActionAuthor(nowFollowing);
        invalidateOnFollowChanged(queryClient, profile.id, post.authorId);
      } catch (err) {
        Alert.alert('Could not update follow', getFriendlyErrorMessage(err));
      }
    },
    [followingActionAuthor, profile, queryClient]
  );

  const handleOpenSourceUrl = useCallback(
    async (
      rawUrl: string | null | undefined,
      meta?: { title?: string; subtitle?: string }
    ) => {
      const ytId = extractYouTubeVideoId(rawUrl);
      if (ytId) {
        setActiveYouTubeVideo({
          videoId: ytId,
          title: meta?.title || 'YouTube Video',
          subtitle: meta?.subtitle,
          watchUrl: resolveYouTubeWatchUrl(rawUrl),
        });
        return;
      }
      const resolved = resolveYouTubeWatchUrl(rawUrl);
      if (!resolved) {
        Alert.alert('Video link unavailable', 'No valid link was provided for this item.');
        return;
      }
      try {
        await Linking.openURL(resolved);
      } catch {
        Alert.alert('Could not open video', 'Unable to open YouTube or your browser for this link.');
      }
    },
    []
  );

  const handleOpenAuthor = useCallback(
    (authorId: string) => {
      if (myUid && authorId === myUid) {
        navigation.navigate('MainTabs', { screen: 'ProfileTab' });
      } else {
        navigation.navigate('UserProfile', { userId: authorId });
      }
    },
    [myUid, navigation]
  );

  const handleShareNews = useCallback(async (article: NewsItem) => {
    try {
      await Share.share({
        message: `${article.headline}\nSource: ${article.sourceName}\n${article.sourceUrl}`,
      });
    } catch {
      // Ignore cancel
    }
  }, []);

  const handleRefresh = useCallback(async () => {
    setManualRefreshing(true);
    try {
      await Promise.all([feedQuery.refetch(), newsQuery.refetch(), cmsFeedQuery.refetch()]);
    } finally {
      setManualRefreshing(false);
    }
  }, [cmsFeedQuery, feedQuery, newsQuery]);

  const handleEndReached = useCallback(() => {
    if (feedQuery.hasNextPage && !feedQuery.isFetchingNextPage) {
      void feedQuery.fetchNextPage();
    }
  }, [feedQuery]);

  const renderListHeader = useCallback(() => {
    const newsItems = newsQuery.data ?? [];

    return (
      <View style={{ gap: spacing.md, marginBottom: spacing.sm }}>
        {/* Compact Quick Composer Bar */}
        <View
          style={[
            styles.composerCard,
            shadows.subtle,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderRadius: radii.card,
              padding: spacing.md,
            },
          ]}
        >
          <View style={styles.composerTop}>
            <UserAvatar
              name={profile?.displayName ?? 'Neighbour'}
              uri={profile?.avatarUrl ?? null}
              size="sm"
            />
            <Pressable
              onPress={() => {
                if (!guardAction('create_post', 'HomeFeed')) return;
                navigation.navigate('CreatePost', { initialType: 'text' });
              }}
              accessibilityRole="button"
              accessibilityLabel={`Post in ${activeLocality.name}`}
              style={[
                styles.composerInputPill,
                {
                  backgroundColor: colors.surfaceMuted,
                  borderRadius: radii.pill,
                  paddingHorizontal: spacing.md,
                  marginLeft: spacing.sm,
                },
              ]}
            >
              <Text style={[typography.bodySmall, { color: colors.textSecondary }]} numberOfLines={1}>
                What's happening in {activeLocality.name}?
              </Text>
            </Pressable>
          </View>

          <View style={[styles.composerQuickRow, { borderTopColor: colors.border, marginTop: spacing.sm, paddingTop: spacing.sm }]}>
            <Pressable
              onPress={() => {
                if (!guardAction('upload_media', 'HomeFeed')) return;
                navigation.navigate('CreatePost', { initialType: 'photo', openPicker: true });
              }}
              style={styles.composerShortcut}
            >
              <Camera size={16} color={colors.primary} />
              <Text style={[typography.label, { color: colors.textPrimary, marginLeft: 6 }]}>
                Photo
              </Text>
            </Pressable>

            <View style={[styles.shortcutDivider, { backgroundColor: colors.border }]} />

            <Pressable
              onPress={() => {
                if (!guardAction('create_post', 'HomeFeed')) return;
                navigation.navigate('CreatePost', { initialType: 'question' });
              }}
              style={styles.composerShortcut}
            >
              <Text style={[typography.label, { color: colors.textPrimary }]}>
                Ask Neighbours
              </Text>
            </Pressable>

            <View style={[styles.shortcutDivider, { backgroundColor: colors.border }]} />

            <Pressable
              onPress={() => {
                if (!guardAction('create_citizen_report', 'HomeFeed')) return;
                navigation.navigate('CreateCitizenReport');
              }}
              style={styles.composerShortcut}
            >
              <AlertTriangle size={15} color={colors.warning} />
              <Text style={[typography.label, { color: colors.textPrimary, marginLeft: 5 }]}>
                Report Issue
              </Text>
            </Pressable>
          </View>
        </View>

        {/* Today's Local News Carousel (hidden when fewer than 3 stories) */}
        {newsItems.length >= 3 ? (
          <>
            <View style={styles.sectionHeader}>
              <Text style={[typography.h3, { color: colors.textPrimary }]}>
                {t('feed.todaysNews')} · {activeLocality.name}
              </Text>
              <Text
                onPress={() => navigation.navigate('MainTabs', { screen: 'NewsTab' })}
                style={[typography.label, { color: colors.primary }]}
              >
                {t('feed.seeAll')}
              </Text>
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: spacing.md, paddingRight: spacing.lg }}
            >
              {newsItems.map((article) => (
                <NewsCard
                  key={article.id}
                  article={article}
                  variant="carousel"
                  onPressCard={() => navigation.navigate('NewsDetail', { newsId: article.id })}
                  onPressReadOriginal={() =>
                    void handleOpenSourceUrl(article.sourceUrl, {
                      title: article.headline,
                      subtitle: `${article.publisherSnapshot?.name || article.sourceName || 'Goa Connect'} · ${article.localitySnapshot?.name || 'Goa'}`,
                    })
                  }
                  onPressComment={() => navigation.navigate('NewsDetail', { newsId: article.id })}
                  onPressShare={() => void handleShareNews(article)}
                />
              ))}
            </ScrollView>
          </>
        ) : null}

        {/* Feed Scope Subtitle */}
        <View style={styles.feedMetaRow}>
          <Text style={[typography.h3, { color: colors.textPrimary }]}>
            {t(`feed.filters.${activeFeedFilter}`)}
          </Text>
          <Text style={[typography.caption, { color: colors.textSecondary }]} numberOfLines={1}>
            {FILTER_SUBTITLES[activeFeedFilter]}
          </Text>
        </View>
      </View>
    );
  }, [
    activeFeedFilter,
    activeLocality.name,
    colors.border,
    colors.primary,
    colors.surface,
    colors.surfaceMuted,
    colors.textPrimary,
    colors.textSecondary,
    colors.warning,
    handleShareNews,
    navigation,
    newsQuery.data,
    newsQuery.isLoading,
    profile?.avatarUrl,
    profile?.displayName,
    radii.card,
    radii.lg,
    radii.pill,
    shadows.subtle,
    spacing.lg,
    spacing.md,
    spacing.sm,
    t,
    typography.bodySmall,
    typography.caption,
    typography.h3,
    typography.label,
  ]);

  const renderEmpty = useCallback(() => {
    if (feedQuery.isLoading && posts.length === 0) {
      return <LoadingSkeleton count={3} />;
    }
    if (feedQuery.isError) {
      return (
        <ErrorState
          body={getFriendlyErrorMessage(
            feedQuery.error,
            'Could not load your neighbourhood feed right now.'
          )}
          onRetry={() => void feedQuery.refetch()}
        />
      );
    }
    if (activeFeedFilter === 'following' && lastEmptyReason === 'not_following_anyone') {
      return (
        <EmptyState
          title="Not following any neighbours yet"
          body="Tap any neighbour's name on a post to follow their updates here."
          actionLabel="Explore Nearby"
          onAction={() => setActiveFeedFilter('nearby')}
        />
      );
    }
    return (
      <EmptyState
        title={t('feed.emptyTitle')}
        body={t('feed.emptyBody', { locality: activeLocality.name })}
        actionLabel="Share first update"
        onAction={onOpenCreate ?? (() => navigation.navigate('CreatePost'))}
      />
    );
  }, [
    activeFeedFilter,
    activeLocality.name,
    feedQuery,
    lastEmptyReason,
    navigation,
    onOpenCreate,
    setActiveFeedFilter,
    t,
  ]);

  const renderFooter = useCallback(() => {
    if (feedQuery.isFetchingNextPage) {
      return (
        <View style={{ paddingVertical: spacing.lg, alignItems: 'center' }}>
          <ActivityIndicator size="small" color={colors.primary} />
        </View>
      );
    }
    if (posts.length > 0 && !feedQuery.hasNextPage) {
      return (
        <View style={{ paddingVertical: spacing.lg, alignItems: 'center' }}>
          <Text style={[typography.caption, { color: colors.textSecondary }]}>
            You're all caught up in {activeLocality.name}
          </Text>
        </View>
      );
    }
    return null;
  }, [
    activeLocality.name,
    colors.primary,
    colors.textSecondary,
    feedQuery.hasNextPage,
    feedQuery.isFetchingNextPage,
    posts.length,
    spacing.lg,
    typography.caption,
  ]);

  const triggerManualOutboxRetry = useCallback(() => {
    if (!myUid) return;
    void flushUserOutbox({
      uid: myUid,
      queryClient,
      includeFailed: true,
      handlers: createOutboxHandlers(),
    });
  }, [myUid, queryClient]);

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {isOffline ? <OfflineBanner message={t('feed.offlineBanner')} /> : null}

      {outboxItems.length > 0 ? (
        <View
          style={[
            styles.outboxBar,
            {
              backgroundColor: colors.primaryLight,
              borderBottomColor: colors.border,
              paddingHorizontal: spacing.lg,
              paddingVertical: spacing.xs,
            },
          ]}
        >
          <Text style={[typography.caption, { color: colors.primaryDark, flex: 1 }]}>
            {outboxFlushing
              ? `Syncing ${outboxItems.length} offline action${outboxItems.length > 1 ? 's' : ''}...`
              : `${outboxItems.length} action${outboxItems.length > 1 ? 's' : ''} queued for sync`}
          </Text>
          {!isOffline && !outboxFlushing ? (
            <Pressable onPress={triggerManualOutboxRetry}>
              <Text style={[typography.label, { color: colors.primary }]}>Sync now</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      <FeedFilter selected={activeFeedFilter} onSelect={setActiveFeedFilter} />

      <FlatList
        ref={flatListRef}
        data={posts}
        keyExtractor={(item) => item.id}
        initialNumToRender={6}
        maxToRenderPerBatch={8}
        windowSize={7}
        removeClippedSubviews={Platform.OS === 'android'}
        scrollEventThrottle={32}
        onScroll={(evt) => {
          feedScrollOffsets.set(scrollKey, evt.nativeEvent.contentOffset.y);
        }}
        renderItem={({ item }) => {
          const outboxMeta = outboxPostStateById.get(item.id);
          const cmsNews = cmsNewsById.get(item.id);
          const isLiked = cmsNews
            ? Boolean(
                queryClient.getQueryData<boolean>(['newsLiked', cmsNews.id]) ??
                  likedMap[item.id]
              )
            : Boolean(likedMap[item.id]);
          const isBookmarked = cmsNews
            ? Boolean(newsBookmarkMap[cmsNews.id])
            : bookmarkedPostIds.has(item.id);
          return (
            <SocialPostCard
              post={item}
              liked={isLiked}
              bookmarked={isBookmarked}
              syncState={outboxMeta?.status}
              syncError={outboxMeta?.lastError}
              onPressRetrySync={triggerManualOutboxRetry}
              onPressDiscardSync={
                outboxMeta
                  ? () => {
                      void discardOutboxItem(myUid, outboxMeta.id);
                      removePostAcrossAllFeedCaches(queryClient, item.id);
                    }
                  : undefined
              }
              onPressCard={() => {
                if (cmsNews) {
                  queryClient.setQueryData(
                    ['newsDetail', cmsNews.id],
                    (old: typeof cmsNews | null | undefined) =>
                      old
                        ? {
                            ...old,
                            engagement: {
                              ...old.engagement,
                              likeCount: Math.max(
                                old.engagement?.likeCount ?? 0,
                                item.engagement?.likeCount ?? 0
                              ),
                              commentCount: Math.max(
                                old.engagement?.commentCount ?? 0,
                                item.engagement?.commentCount ?? 0
                              ),
                              bookmarkCount: Math.max(
                                old.engagement?.bookmarkCount ?? 0,
                                item.engagement?.bookmarkCount ?? 0
                              ),
                            },
                          }
                        : {
                            ...cmsNews,
                            engagement: {
                              ...cmsNews.engagement,
                              likeCount: item.engagement?.likeCount ?? cmsNews.engagement?.likeCount ?? 0,
                              commentCount:
                                item.engagement?.commentCount ?? cmsNews.engagement?.commentCount ?? 0,
                              bookmarkCount:
                                item.engagement?.bookmarkCount ?? cmsNews.engagement?.bookmarkCount ?? 0,
                            },
                          }
                  );
                  navigation.navigate('NewsDetail', { newsId: cmsNews.id });
                } else {
                  queryClient.setQueryData(
                    ['postDetail', item.id],
                    (old: typeof item | null | undefined) =>
                      old
                        ? {
                            ...old,
                            engagement: {
                              ...old.engagement,
                              likeCount: Math.max(
                                old.engagement?.likeCount ?? 0,
                                item.engagement?.likeCount ?? 0
                              ),
                              commentCount: Math.max(
                                old.engagement?.commentCount ?? 0,
                                item.engagement?.commentCount ?? 0
                              ),
                              bookmarkCount: Math.max(
                                old.engagement?.bookmarkCount ?? 0,
                                item.engagement?.bookmarkCount ?? 0
                              ),
                            },
                          }
                        : item
                  );
                  navigation.navigate('PostDetail', { postId: item.id });
                }
              }}
              onPressAuthor={
                cmsNews
                  ? () => navigation.navigate('NewsDetail', { newsId: cmsNews.id })
                  : (() => {
                      const aid = String(item.authorId ?? '').trim();
                      const isSynthetic =
                        !aid ||
                        aid === 'goa_connect_editorial' ||
                        aid === 'publisher:editorial' ||
                        aid === 'publisher:pub_manual_discovery' ||
                        aid === 'cms_editorial' ||
                        (String(item.id ?? '').startsWith('cms_') && !aid.startsWith('publisher:'));
                      return isSynthetic ? undefined : () => handleOpenAuthor(item.authorId);
                    })()
              }
              onPressMedia={(index) => {
                const mediaItem = item.media[index];
                const candidateUrl =
                  cmsNews?.sourceUrl ?? item.externalLinks?.[0] ?? mediaItem?.url ?? null;
                if (mediaItem?.type === 'video' && extractYouTubeVideoId(candidateUrl)) {
                  void handleOpenSourceUrl(candidateUrl, {
                    title: cmsNews?.headline || item.body,
                    subtitle: `${item.authorSnapshot?.displayName || 'Neighbour'} · ${item.localitySnapshot?.name || 'Goa'}`,
                  });
                  return;
                }
                setGalleryState({ visible: true, media: item.media, index });
              }}
              onPressLike={() =>
                cmsNews
                  ? toggleNewsLike({ article: cmsNews, currentlyLiked: isLiked })
                  : toggleLike({ post: item, currentlyLiked: isLiked })
              }
              onPressComment={() =>
                cmsNews
                  ? navigation.navigate('NewsDetail', { newsId: cmsNews.id })
                  : navigation.navigate('PostDetail', { postId: item.id })
              }
              onPressBookmark={() =>
                cmsNews
                  ? toggleNewsBookmark({ article: cmsNews, currentlyBookmarked: isBookmarked })
                  : toggleBookmark({ post: item, currentlyBookmarked: isBookmarked })
              }
              onPressShare={() =>
                cmsNews ? void shareCmsNews(cmsNews) : void sharePost(item)
              }
              onPressMore={cmsNews ? undefined : () => void handleOpenPostActions(item)}
            />
          );
        }}
        ItemSeparatorComponent={() => <View style={{ height: spacing.md }} />}
        ListHeaderComponent={renderListHeader}
        ListEmptyComponent={renderEmpty}
        ListFooterComponent={renderFooter}
        onEndReached={handleEndReached}
        onEndReachedThreshold={0.45}
        refreshControl={
          <RefreshControl
            refreshing={manualRefreshing}
            onRefresh={() => {
              void handleRefresh();
            }}
            colors={[colors.primary]}
            tintColor={colors.primary}
          />
        }
        contentContainerStyle={{
          padding: spacing.lg,
          paddingBottom: spacing.xxxl + 72,
        }}
      />

      <PostActionsSheet
        visible={Boolean(actionPost)}
        post={actionPost}
        isOwnPost={Boolean(actionPost && myUid && actionPost.authorId === myUid)}
        isBookmarked={Boolean(actionPost && bookmarkedPostIds.has(actionPost.id))}
        isFollowingAuthor={followingActionAuthor}
        onClose={() => setActionPost(null)}
        onPressEdit={(post) =>
          navigation.navigate('CreatePost', { editPostId: post.id })
        }
        onPressDelete={(post) => setConfirmDeletePost(post)}
        onPressToggleBookmark={(post) =>
          toggleBookmark({
            post,
            currentlyBookmarked: bookmarkedPostIds.has(post.id),
          })
        }
        onPressShare={(post) => void sharePost(post)}
        onPressViewAuthor={(post) => handleOpenAuthor(post.authorId)}
        onPressToggleFollowAuthor={(post) => void handleToggleFollowAuthor(post)}
        onPressReport={(post) => setReportTargetPost(post)}
      />

      <ConfirmDialog
        visible={Boolean(confirmDeletePost)}
        title="Delete this post?"
        body="This post and its comments will be permanently removed for your neighbourhood."
        confirmLabel="Delete"
        cancelLabel="Cancel"
        destructive
        onCancel={() => setConfirmDeletePost(null)}
        onConfirm={() => {
          const target = confirmDeletePost;
          setConfirmDeletePost(null);
          if (target) {
            void deletePost(target.id);
          }
        }}
      />

      <ContentReportModal
        visible={Boolean(reportTargetPost)}
        targetType="post"
        targetId={reportTargetPost?.id ?? ''}
        targetPath={reportTargetPost ? `nextdoor/data/posts/${reportTargetPost.id}` : ''}
        targetPreview={reportTargetPost?.body}
        onClose={() => setReportTargetPost(null)}
      />

      <MediaGalleryViewer
        visible={galleryState.visible}
        media={galleryState.media}
        initialIndex={galleryState.index}
        onClose={() => setGalleryState({ visible: false, media: [], index: 0 })}
      />

      <YouTubePlayerModal
        visible={Boolean(activeYouTubeVideo)}
        videoId={activeYouTubeVideo?.videoId ?? null}
        title={activeYouTubeVideo?.title}
        subtitle={activeYouTubeVideo?.subtitle}
        watchUrl={activeYouTubeVideo?.watchUrl}
        onClose={() => setActiveYouTubeVideo(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  composerCard: {
    borderWidth: 1,
  },
  composerTop: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  composerInputPill: {
    flex: 1,
    height: 40,
    justifyContent: 'center',
  },
  composerQuickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    borderTopWidth: 1,
  },
  composerShortcut: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
  shortcutDivider: {
    width: 1,
    height: 16,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  newsLoadingCard: {
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  newsNoticeCard: {
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  feedMetaRow: {
    marginTop: 4,
    gap: 2,
  },
  outboxBar: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
  },
});
