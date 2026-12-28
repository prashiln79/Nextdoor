import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Linking,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Newspaper } from 'lucide-react-native';
import {
  NEWS_CATEGORIES,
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
import {
  useFollowedPublishersQuery,
  useNewsBookmarkIds,
  useNewsEngagementActions,
  useNewsFeedQuery,
} from './hooks/useNewsFeed';
import { NEWS_CATEGORY_LABELS } from './services/newsHelpers';

export function NewsScreen(): React.JSX.Element {
  const { colors, spacing, typography } = useTheme();
  const navigation = useNavigation();
  const activeLocality = useLocalityStore((s) => s.activeLocality);
  const isOffline = useUiPrefsStore((s) => s.isOffline);

  const [selectedCategory, setSelectedCategory] = useState<NewsCategory | 'all'>('all');
  const [followedOnly, setFollowedOnly] = useState(false);
  const [manualRefreshing, setManualRefreshing] = useState(false);
  const [activeYouTubeItem, setActiveYouTubeItem] = useState<{
    videoId: string;
    title: string;
    subtitle: string;
    watchUrl: string | null;
  } | null>(null);
  const [videosOnly, setVideosOnly] = useState(false);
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

  const renderItem = useCallback(
    ({ item }: { item: NewsItem }) => {
      const liked = Boolean(likedMap[item.id]);
      const bookmarked = Boolean(bookmarkMap[item.id]);
      return (
        <View style={{ paddingHorizontal: spacing.lg, marginBottom: spacing.md }}>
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
      spacing.md,
      toggleBookmark,
      toggleLike,
    ]
  );

  const listHeader = useMemo(
    () => (
      <View style={{ paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.sm }}>
        <Text style={[typography.h3, { color: colors.textPrimary }]}>
          Local & Goa News · {activeLocality.name}
        </Text>
        <Text style={[typography.caption, { color: colors.textSecondary, marginTop: 2 }]}>
          Source-attributed stories, official advisories, and community updates
        </Text>
      </View>
    ),
    [activeLocality.name, colors.textPrimary, colors.textSecondary, spacing.lg, spacing.md, spacing.sm, typography.caption, typography.h3]
  );

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {isOffline ? <OfflineBanner message="You are offline — showing cached local news." /> : null}

      {/* Category & Following Publishers Bar */}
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
            paddingHorizontal: spacing.lg,
            paddingVertical: spacing.sm,
            gap: spacing.sm,
          }}
        >
          <CategoryChip
            label={`Following (${followedPublisherIds.length})`}
            selected={followedOnly}
            onPress={() => setFollowedOnly((v) => !v)}
          />
          <CategoryChip
            label="Videos"
            selected={videosOnly}
            onPress={() => {
              setVideosOnly((v) => !v);
              setSelectedCategory('all');
            }}
          />
          <CategoryChip
            label="All News"
            selected={!followedOnly && !videosOnly && selectedCategory === 'all'}
            onPress={() => {
              setFollowedOnly(false);
              setVideosOnly(false);
              setSelectedCategory('all');
            }}
          />
          {NEWS_CATEGORIES.map((category) => (
            <CategoryChip
              key={category}
              label={NEWS_CATEGORY_LABELS[category]}
              selected={!followedOnly && !videosOnly && selectedCategory === category}
              onPress={() => {
                setFollowedOnly(false);
                setVideosOnly(false);
                setSelectedCategory(category);
              }}
            />
          ))}
        </ScrollView>
      </View>

      {newsQuery.isLoading ? (
        <View style={{ padding: spacing.lg, gap: spacing.md }}>
          <LoadingSkeleton count={3} />
        </View>
      ) : newsQuery.isError ? (
        <View style={{ padding: spacing.lg }}>
          <ErrorState
            title="Could not load local news"
            body={getFriendlyErrorMessage(newsQuery.error)}
            onRetry={() => newsQuery.refetch()}
          />
        </View>
      ) : (
        <FlatList
          data={articles}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          ListHeaderComponent={listHeader}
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
              newsQuery.fetchNextPage();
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
          ListEmptyComponent={
            <View style={{ padding: spacing.lg }}>
              <EmptyState
                title={followedOnly ? 'No stories from followed publishers' : 'No published news yet'}
                body={
                  followedOnly
                    ? 'Open any news article and tap Follow Publisher to build your reading list.'
                    : `No stories match ${selectedCategory === 'all' ? 'this filter' : NEWS_CATEGORY_LABELS[selectedCategory]} in ${activeLocality.name} right now.`
                }
                icon={<Newspaper size={24} color={colors.primary} />}
                actionLabel={selectedCategory !== 'all' || followedOnly || videosOnly ? 'Show all news' : undefined}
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
          }
        />
      )}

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
    borderBottomWidth: 1,
  },
});
