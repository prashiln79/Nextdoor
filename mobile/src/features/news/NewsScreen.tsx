import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Image as ExpoImage } from 'expo-image';
import { LayoutList, Newspaper, Layers } from 'lucide-react-native';
import {
  buildYouTubeThumbnailUrl,
  extractYouTubeVideoId,
  resolveYouTubeWatchUrl,
  type NewsCategory,
  type NewsItem,
} from '../../shared';
import {
  CategoryChip,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  NewsCard,
  OfflineBanner,
  YouTubePlayerModal,
  useTheme,
} from '../../design-system';
import { getFriendlyErrorMessage } from '../../services/errorHandler';
import { useLocalityStore } from '../../store/localityStore';
import { useUiPrefsStore } from '../../store/uiPrefsStore';
import { resolveLocalityAncestors } from '../localities/services/localityService';
import { NewsStorySlide } from './components/NewsStorySlide';
import {
  useFollowedPublishersQuery,
  useNewsBookmarkIds,
  useNewsEngagementActions,
  useNewsFeedQuery,
} from './hooks/useNewsFeed';
import { NEWS_CATEGORY_LABELS, type NewsSortMode } from './services/newsHelpers';

const CURATED_CATEGORIES: Array<{ key: NewsCategory | 'all'; label: string }> = [
  { key: 'all', label: 'For You' },
  { key: 'goa_news', label: 'Goa' },
  { key: 'local_news', label: 'Local' },
  { key: 'government', label: 'Politics' },
  { key: 'tourism', label: 'Tourism' },
  { key: 'business', label: 'Business' },
  { key: 'events', label: 'Events' },
];

export function NewsScreen(): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();
  const navigation = useNavigation();
  const activeLocality = useLocalityStore((s) => s.activeLocality);
  const isOffline = useUiPrefsStore((s) => s.isOffline);

  const [selectedCategory, setSelectedCategory] = useState<NewsCategory | 'all'>('all');
  const [sortMode, setSortMode] = useState<NewsSortMode>('for_you');
  const [followedOnly, setFollowedOnly] = useState(false);
  const [videosOnly, setVideosOnly] = useState(false);
  const [viewMode, setViewMode] = useState<'swipe' | 'list'>('swipe');
  const [slideHeight, setSlideHeight] = useState<number>(560);
  const [manualRefreshing, setManualRefreshing] = useState(false);
  const [activeYouTubeItem, setActiveYouTubeItem] = useState<{
    videoId: string;
    title: string;
    subtitle: string;
    watchUrl: string | null;
  } | null>(null);
  const [ancestors, setAncestors] = useState<string[]>([
    'loc_in',
    'loc_in_ga',
    activeLocality.id,
  ]);

  useEffect(() => {
    let cancelled = false;
    resolveLocalityAncestors(activeLocality.id)
      .then((res) => {
        if (!cancelled) setAncestors(res);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [activeLocality.id]);

  const { data: followedPublisherIds = [] } = useFollowedPublishersQuery();
  const bookmarkMap = useNewsBookmarkIds();
  const { toggleLike, toggleBookmark, handleShareNews } = useNewsEngagementActions();

  const newsQuery = useNewsFeedQuery({
    category: selectedCategory,
    sortMode,
    followedOnly,
    ancestors,
  });

  const handleManualRefresh = useCallback(async () => {
    setManualRefreshing(true);
    try {
      await newsQuery.refetch();
    } finally {
      setManualRefreshing(false);
    }
  }, [newsQuery]);

  const articles = useMemo(() => {
    const seen = new Set<string>();
    const merged: NewsItem[] = [];
    for (const page of newsQuery.data?.pages ?? []) {
      for (const item of page.items) {
        if (seen.has(item.id)) continue;
        if (videosOnly && !extractYouTubeVideoId(item.sourceUrl)) continue;
        seen.add(item.id);
        merged.push(item);
      }
    }
    return merged;
  }, [newsQuery.data, videosOnly]);

  const articlesRef = useRef<NewsItem[]>(articles);
  articlesRef.current = articles;

  const likedMap = useMemo(() => {
    const merged: Record<string, boolean> = {};
    for (const page of newsQuery.data?.pages ?? []) {
      Object.assign(merged, page.likedByNewsId);
    }
    return merged;
  }, [newsQuery.data]);

  const handleOpenOriginal = useCallback(async (item: NewsItem) => {
    const ytId = extractYouTubeVideoId(item.sourceUrl);
    if (ytId) {
      setActiveYouTubeItem({
        videoId: ytId,
        title: item.headline,
        subtitle: `${item.publisherSnapshot.name} · ${item.localitySnapshot.name}`,
        watchUrl: resolveYouTubeWatchUrl(item.sourceUrl),
      });
      return;
    }
    const resolved = resolveYouTubeWatchUrl(item.sourceUrl);
    if (!resolved) {
      Alert.alert('Source link unavailable', 'No external article link was provided for this item.');
      return;
    }
    try {
      await Linking.openURL(resolved);
    } catch {
      Alert.alert('Could not open link', 'Unable to open the publisher source in your browser.');
    }
  }, []);

  // Preload next 2 images ahead of the currently visible story slide
  const viewabilityConfig = useRef({ itemVisiblePercentThreshold: 60 }).current;
  const onViewableItemsChanged = useRef(
    ({ viewableItems }: { viewableItems: Array<{ index?: number | null }> }) => {
      const firstIndex = viewableItems[0]?.index;
      if (typeof firstIndex !== 'number') return;
      const list = articlesRef.current;
      const urlsToPrefetch: string[] = [];
      for (let offset = 1; offset <= 2; offset += 1) {
        const next = list[firstIndex + offset];
        if (!next) continue;
        const ytId = extractYouTubeVideoId(next.sourceUrl);
        const candidate = next.thumbnailUrl?.trim() || (ytId ? buildYouTubeThumbnailUrl(ytId) : '');
        if (candidate && /^https?:\/\//i.test(candidate)) {
          urlsToPrefetch.push(candidate);
        }
      }
      if (urlsToPrefetch.length > 0) {
        void ExpoImage.prefetch(urlsToPrefetch).catch(() => undefined);
      }
    }
  ).current;

  const handleFeedLayout = useCallback((event: LayoutChangeEvent) => {
    const nextHeight = Math.round(event.nativeEvent.layout.height);
    if (nextHeight > 240 && Math.abs(nextHeight - slideHeight) > 4) {
      setSlideHeight(nextHeight);
    }
  }, [slideHeight]);

  const renderListItem = useCallback(
    ({ item }: { item: NewsItem }) => {
      const liked = Boolean(likedMap[item.id]);
      const bookmarked = Boolean(bookmarkMap[item.id]);
      return (
        <View style={{ paddingHorizontal: spacing.lg, marginBottom: spacing.lg }}>
          <NewsCard
            article={item}
            liked={liked}
            bookmarked={bookmarked}
            onPressCard={() => navigation.navigate('NewsDetail', { newsId: item.id })}
            onPressReadOriginal={() => void handleOpenOriginal(item)}
            onPressLike={() => toggleLike({ article: item, currentlyLiked: liked })}
            onPressComment={() => navigation.navigate('NewsDetail', { newsId: item.id })}
            onPressBookmark={() =>
              toggleBookmark({ article: item, currentlyBookmarked: bookmarked })
            }
            onPressShare={() => handleShareNews(item)}
          />
        </View>
      );
    },
    [
      bookmarkMap,
      handleOpenOriginal,
      handleShareNews,
      likedMap,
      navigation,
      spacing.lg,
      toggleBookmark,
      toggleLike,
    ]
  );

  const renderSwipeItem = useCallback(
    ({ item, index }: { item: NewsItem; index: number }) => (
      <NewsStorySlide
        article={item}
        height={slideHeight}
        index={index}
        total={articles.length}
        liked={Boolean(likedMap[item.id])}
        bookmarked={Boolean(bookmarkMap[item.id])}
        onPressFullStory={() => navigation.navigate('NewsDetail', { newsId: item.id })}
        onPressSource={() => void handleOpenOriginal(item)}
        onPressLike={() =>
          toggleLike({ article: item, currentlyLiked: Boolean(likedMap[item.id]) })
        }
        onPressBookmark={() =>
          toggleBookmark({
            article: item,
            currentlyBookmarked: Boolean(bookmarkMap[item.id]),
          })
        }
        onPressShare={() => handleShareNews(item)}
      />
    ),
    [
      articles.length,
      bookmarkMap,
      handleOpenOriginal,
      handleShareNews,
      likedMap,
      navigation,
      slideHeight,
      toggleBookmark,
      toggleLike,
    ]
  );

  const emptyComponent = (
    <View style={{ padding: spacing.lg, justifyContent: 'center', flex: 1 }}>
      <EmptyState
        title={followedOnly ? 'No stories from followed publishers' : 'No published news yet'}
        body={
          followedOnly
            ? 'Open any news article and tap Follow Publisher to build your reading list.'
            : `No stories match ${selectedCategory === 'all' ? 'For You' : NEWS_CATEGORY_LABELS[selectedCategory]} in ${activeLocality.name} right now.`
        }
        icon={<Newspaper size={24} color={colors.primary} />}
        actionLabel={selectedCategory !== 'all' || followedOnly || videosOnly ? 'Show For You' : undefined}
        onAction={
          selectedCategory !== 'all' || followedOnly || videosOnly
            ? () => {
                setSelectedCategory('all');
                setFollowedOnly(false);
                setVideosOnly(false);
              }
            : undefined
        }
      />
    </View>
  );

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {isOffline ? <OfflineBanner message="You are offline — showing cached local news." /> : null}

      {/* Curated Category Bar + Swipe/List Toggle */}
      <View
        style={[
          styles.filterBar,
          { backgroundColor: colors.surface, borderBottomColor: colors.border },
        ]}
      >
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{
            paddingLeft: spacing.lg,
            paddingRight: spacing.sm,
            paddingVertical: spacing.sm,
            gap: spacing.sm,
          }}
        >
          {CURATED_CATEGORIES.map((cat) => (
            <CategoryChip
              key={cat.key}
              label={cat.label}
              selected={!followedOnly && !videosOnly && selectedCategory === cat.key}
              onPress={() => {
                setFollowedOnly(false);
                setVideosOnly(false);
                setSelectedCategory(cat.key);
              }}
            />
          ))}
          <CategoryChip
            label={sortMode === 'latest' ? 'Latest ✓' : 'Latest'}
            selected={sortMode === 'latest'}
            onPress={() => setSortMode((s) => (s === 'latest' ? 'for_you' : 'latest'))}
          />
          <CategoryChip
            label="Videos"
            selected={videosOnly}
            onPress={() => {
              setVideosOnly((v) => !v);
              setFollowedOnly(false);
              setSelectedCategory('all');
            }}
          />
          <CategoryChip
            label={`Following (${followedPublisherIds.length})`}
            selected={followedOnly}
            onPress={() => {
              setFollowedOnly((v) => !v);
              setVideosOnly(false);
            }}
          />
        </ScrollView>

        <Pressable
          onPress={() => setViewMode((m) => (m === 'swipe' ? 'list' : 'swipe'))}
          accessibilityRole="button"
          accessibilityLabel={
            viewMode === 'swipe' ? 'Switch to scrolling list view' : 'Switch to swipe cards view'
          }
          style={[
            styles.modeToggle,
            {
              backgroundColor: colors.surfaceMuted,
              borderRadius: radii.md,
              marginRight: spacing.md,
            },
          ]}
        >
          {viewMode === 'swipe' ? (
            <LayoutList size={18} color={colors.textPrimary} />
          ) : (
            <Layers size={18} color={colors.primary} />
          )}
        </Pressable>
      </View>

      {/* Main Feed Area */}
      <View style={styles.feedArea} onLayout={handleFeedLayout}>
        {newsQuery.isLoading ? (
          <View style={{ padding: spacing.lg, gap: spacing.md }}>
            <LoadingSkeleton count={viewMode === 'swipe' ? 1 : 3} />
          </View>
        ) : newsQuery.isError ? (
          <View style={{ padding: spacing.lg }}>
            <ErrorState
              title="Could not load local news"
              body={getFriendlyErrorMessage(newsQuery.error)}
              onRetry={() => void newsQuery.refetch()}
            />
          </View>
        ) : viewMode === 'swipe' ? (
          <FlatList
            data={articles}
            keyExtractor={(item) => item.id}
            renderItem={renderSwipeItem}
            pagingEnabled
            snapToInterval={slideHeight}
            snapToAlignment="start"
            decelerationRate="fast"
            disableIntervalMomentum
            showsVerticalScrollIndicator={false}
            initialNumToRender={2}
            maxToRenderPerBatch={3}
            windowSize={5}
            getItemLayout={(_data, index) => ({
              length: slideHeight,
              offset: slideHeight * index,
              index,
            })}
            viewabilityConfig={viewabilityConfig}
            onViewableItemsChanged={onViewableItemsChanged}
            refreshControl={
              <RefreshControl
                refreshing={manualRefreshing}
                onRefresh={() => {
                  void handleManualRefresh();
                }}
                tintColor={colors.primary}
              />
            }
            onEndReached={() => {
              if (newsQuery.hasNextPage && !newsQuery.isFetchingNextPage) {
                void newsQuery.fetchNextPage();
              }
            }}
            onEndReachedThreshold={0.8}
            ListEmptyComponent={emptyComponent}
          />
        ) : (
          <FlatList
            data={articles}
            keyExtractor={(item) => item.id}
            renderItem={renderListItem}
            ListHeaderComponent={
              <View style={{ paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.sm }}>
                <Text style={[typography.h1, { color: colors.textPrimary }]}>
                  Local &amp; Goa News · {activeLocality.name}
                </Text>
                <Text style={[typography.bodySmall, { color: colors.textSecondary, marginTop: 2 }]}>
                  Source-attributed stories prioritized for your locality
                </Text>
              </View>
            }
            contentContainerStyle={{ paddingBottom: spacing.xxxl + 64 }}
            refreshControl={
              <RefreshControl
                refreshing={manualRefreshing}
                onRefresh={() => {
                  void handleManualRefresh();
                }}
                tintColor={colors.primary}
              />
            }
            onEndReached={() => {
              if (newsQuery.hasNextPage && !newsQuery.isFetchingNextPage) {
                void newsQuery.fetchNextPage();
              }
            }}
            onEndReachedThreshold={0.5}
            ListFooterComponent={
              newsQuery.isFetchingNextPage ? (
                <View style={{ paddingVertical: spacing.lg, alignItems: 'center' }}>
                  <ActivityIndicator color={colors.primary} />
                </View>
              ) : undefined
            }
            ListEmptyComponent={emptyComponent}
          />
        )}
      </View>

      <YouTubePlayerModal
        visible={Boolean(activeYouTubeItem)}
        videoId={activeYouTubeItem?.videoId ?? null}
        title={activeYouTubeItem?.title}
        subtitle={activeYouTubeItem?.subtitle}
        watchUrl={activeYouTubeItem?.watchUrl}
        onClose={() => setActiveYouTubeItem(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  filterBar: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
  },
  modeToggle: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  feedArea: {
    flex: 1,
  },
});
