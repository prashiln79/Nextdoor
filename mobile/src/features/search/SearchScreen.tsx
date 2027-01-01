import React, { useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useQuery } from '@tanstack/react-query';
import { MapPin, Newspaper, Search, Store, X } from 'lucide-react-native';
import {
  AppInput,
  CategoryChip,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  SocialPostCard,
  useTheme,
} from '../../design-system';
import { GOA_LOCALITIES_SEED } from '../../shared';
import { getFriendlyErrorMessage } from '../../services/errorHandler';
import { useLocalityStore } from '../../store/localityStore';
import { useAuth } from '../auth/context/AuthContext';
import {
  usePostEngagementActions,
  useUserBookmarksSet,
} from '../feed/hooks/usePostFeed';
import {
  fetchLikedPostIds,
  searchPostsInLocality,
} from '../feed/services/postService';
import {
  buildSnapshotFromHierarchy,
  searchSeedLocalities,
} from '../localities/services/localityService';
import { fetchAllActiveBusinesses } from '../explore/services/businessesService';
import { fetchNewsFeedPage } from '../news/services/newsService';

export function SearchScreen(): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();
  const navigation = useNavigation();
  const { firebaseUser } = useAuth();
  const myUid = firebaseUser?.uid ?? null;

  const activeLocality = useLocalityStore((s) => s.activeLocality);
  const setActiveLocality = useLocalityStore((s) => s.setActiveLocality);

  const [queryText, setQueryText] = useState('');
  const [scope, setScope] = useState<'locality' | 'goa'>('locality');

  const scopeLocalityId = scope === 'locality' ? activeLocality.id : 'loc_in_ga';
  const scopeAncestors = useMemo(() => {
    if (scope !== 'locality') return ['loc_in_ga'];
    return (
      GOA_LOCALITIES_SEED.find((l) => l.id === activeLocality.id)?.ancestors ?? [
        activeLocality.id,
        'loc_in_ga',
      ]
    );
  }, [scope, activeLocality.id]);

  const matchingLocalities = useMemo(
    () => searchSeedLocalities(queryText, 8),
    [queryText]
  );

  const postsQuery = useQuery({
    queryKey: ['searchPostsBase', scopeLocalityId],
    queryFn: () =>
      searchPostsInLocality({
        localityId: scopeLocalityId,
        searchText: '',
        limitCount: 60,
      }),
    staleTime: 60_000,
  });

  const newsQuery = useQuery({
    queryKey: ['searchNewsBase', scopeLocalityId],
    queryFn: () =>
      fetchNewsFeedPage({
        category: 'all',
        localityId: scopeLocalityId,
        localityAncestors: scopeAncestors,
        userId: myUid,
        pageSize: 40,
      }),
    staleTime: 60_000,
  });

  const businessesQuery = useQuery({
    queryKey: ['searchBusinessesBase'],
    queryFn: () => fetchAllActiveBusinesses(500),
    staleTime: 5 * 60_000,
  });

  const needle = queryText.trim().toLowerCase();

  const filteredBusinesses = useMemo(() => {
    const all = businessesQuery.data ?? [];
    if (!needle) return [];
    return all
      .filter((b) => {
        if (
          scope === 'locality' &&
          !b.localityAncestors?.includes(activeLocality.id) &&
          b.localityId !== activeLocality.id
        ) {
          return false;
        }
        return (
          (b.name?.toLowerCase().includes(needle) ?? false) ||
          (b.description?.toLowerCase().includes(needle) ?? false) ||
          (b.address?.toLowerCase().includes(needle) ?? false) ||
          (b.category?.toLowerCase().includes(needle) ?? false) ||
          (b.localitySnapshot?.name?.toLowerCase().includes(needle) ?? false)
        );
      })
      .slice(0, 10);
  }, [businessesQuery.data, needle, scope, activeLocality.id]);

  const filteredPosts = useMemo(() => {
    const all = postsQuery.data ?? [];
    if (!needle) return all.slice(0, 15);
    return all.filter(
      (p) =>
        (p.body?.toLowerCase().includes(needle) ?? false) ||
        (p.authorSnapshot?.displayName?.toLowerCase().includes(needle) ?? false) ||
        (p.localitySnapshot?.name?.toLowerCase().includes(needle) ?? false) ||
        (p.categoryTag?.toLowerCase().includes(needle) ?? false) ||
        (p.type?.toLowerCase().includes(needle) ?? false)
    );
  }, [postsQuery.data, needle]);

  const filteredNews = useMemo(() => {
    const all = newsQuery.data?.items ?? [];
    if (!needle) return all.slice(0, 5);
    return all
      .filter(
        (n) =>
          (n.headline?.toLowerCase().includes(needle) ?? false) ||
          (n.excerpt?.toLowerCase().includes(needle) ?? false) ||
          (n.publisherSnapshot?.name?.toLowerCase().includes(needle) ?? false) ||
          (n.sourceName?.toLowerCase().includes(needle) ?? false) ||
          (n.localitySnapshot?.name?.toLowerCase().includes(needle) ?? false) ||
          (n.category?.toLowerCase().includes(needle) ?? false) ||
          (n.categoryLabel?.toLowerCase().includes(needle) ?? false)
      )
      .slice(0, 10);
  }, [newsQuery.data?.items, needle]);

  const postIdsKey = filteredPosts.map((p) => p.id).join(',');
  const likedQuery = useQuery({
    queryKey: ['searchPostsLikes', myUid, postIdsKey],
    queryFn: () =>
      fetchLikedPostIds(
        myUid,
        filteredPosts.map((p) => p.id)
      ),
    enabled: Boolean(myUid) && filteredPosts.length > 0,
  });

  const { bookmarkedPostIds } = useUserBookmarksSet();
  const { toggleLike, toggleBookmark, sharePost } = usePostEngagementActions();
  const likedMap = likedQuery.data ?? {};

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View
        style={[
          styles.searchHeader,
          {
            backgroundColor: colors.surface,
            borderBottomColor: colors.border,
            padding: spacing.lg,
            gap: spacing.sm,
          },
        ]}
      >
        <AppInput
          value={queryText}
          onChangeText={setQueryText}
          placeholder="Search posts, topics, or Goa villages..."
          autoFocus
          leftSlot={<Search size={18} color={colors.textSecondary} />}
          rightSlot={
            queryText ? (
              <Pressable onPress={() => setQueryText('')} accessibilityLabel="Clear search">
                <X size={16} color={colors.textSecondary} />
              </Pressable>
            ) : null
          }
        />

        <View style={styles.scopeRow}>
          <CategoryChip
            label={`In ${activeLocality.name}`}
            selected={scope === 'locality'}
            onPress={() => setScope('locality')}
          />
          <CategoryChip
            label="All Goa"
            selected={scope === 'goa'}
            onPress={() => setScope('goa')}
          />
        </View>
      </View>

      <FlatList
        data={filteredPosts}
        keyExtractor={(item) => item.id}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          matchingLocalities.length > 0 || filteredNews.length > 0 ? (
            <View style={{ marginBottom: spacing.lg, gap: spacing.sm }}>
              {matchingLocalities.length > 0 ? (
                <>
                  <Text style={[typography.label, { color: colors.textSecondary }]}>
                    Goa Localities
                  </Text>
                  <View style={styles.localityChips}>
                    {matchingLocalities.map((loc) => (
                      <Pressable
                        key={loc.id}
                        onPress={() => {
                          setActiveLocality(buildSnapshotFromHierarchy(loc, [loc]));
                          navigation.goBack();
                        }}
                        style={[
                          styles.locPill,
                          {
                            backgroundColor: colors.surface,
                            borderColor: colors.border,
                            borderRadius: radii.pill,
                          },
                        ]}
                      >
                        <MapPin size={13} color={colors.primary} />
                        <Text
                          style={[
                            typography.label,
                            { color: colors.textPrimary, marginLeft: 5 },
                          ]}
                        >
                          {loc.name}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </>
              ) : null}

              {filteredBusinesses.length > 0 ? (
                <>
                  <Text
                    style={[
                      typography.label,
                      { color: colors.textSecondary, marginTop: spacing.xs },
                    ]}
                  >
                    Local Faves &amp; Places
                  </Text>
                  <View style={{ gap: spacing.xs }}>
                    {filteredBusinesses.map((biz) => (
                      <Pressable
                        key={biz.id}
                        onPress={() =>
                          navigation.navigate('BusinessDetail', { businessId: biz.id })
                        }
                        style={[
                          styles.newsRow,
                          {
                            backgroundColor: colors.surface,
                            borderColor: colors.border,
                            borderRadius: radii.md,
                          },
                        ]}
                      >
                        <Store size={16} color={colors.primary} />
                        <View style={{ flex: 1 }}>
                          <Text
                            numberOfLines={1}
                            style={[typography.body, { fontWeight: '600', color: colors.textPrimary }]}
                          >
                            {biz.name}
                          </Text>
                          <Text
                            numberOfLines={1}
                            style={[typography.caption, { color: colors.textSecondary }]}
                          >
                            {biz.category} · {biz.localitySnapshot?.name ?? biz.address ?? 'Goa'}
                          </Text>
                        </View>
                      </Pressable>
                    ))}
                  </View>
                </>
              ) : null}

              {filteredNews.length > 0 ? (
                <>
                  <Text
                    style={[
                      typography.label,
                      { color: colors.textSecondary, marginTop: spacing.xs },
                    ]}
                  >
                    News &amp; Updates
                  </Text>
                  <View style={{ gap: spacing.xs }}>
                    {filteredNews.map((newsItem) => (
                      <Pressable
                        key={newsItem.id}
                        onPress={() =>
                          navigation.navigate('NewsDetail', { newsId: newsItem.id })
                        }
                        style={[
                          styles.newsRow,
                          {
                            backgroundColor: colors.surface,
                            borderColor: colors.border,
                            borderRadius: radii.md,
                          },
                        ]}
                      >
                        <Newspaper size={16} color={colors.primary} />
                        <View style={{ flex: 1 }}>
                          <Text
                            numberOfLines={2}
                            style={[typography.body, { fontWeight: '600', color: colors.textPrimary }]}
                          >
                            {newsItem.headline}
                          </Text>
                          <Text
                            numberOfLines={1}
                            style={[typography.caption, { color: colors.textSecondary }]}
                          >
                            {newsItem.publisherSnapshot?.name ?? newsItem.sourceName ?? 'Goa Connect'} ·{' '}
                            {newsItem.localitySnapshot?.name ?? 'Goa'}
                          </Text>
                        </View>
                      </Pressable>
                    ))}
                  </View>
                </>
              ) : null}

              <Text style={[typography.label, { color: colors.textSecondary, marginTop: spacing.xs }]}>
                Neighbourhood Posts
              </Text>
            </View>
          ) : undefined
        }
        renderItem={({ item }) => (
          <SocialPostCard
            post={item}
            liked={Boolean(likedMap[item.id])}
            bookmarked={bookmarkedPostIds.has(item.id)}
            onPressCard={() => navigation.navigate('PostDetail', { postId: item.id })}
            onPressAuthor={() =>
              item.authorId === myUid
                ? navigation.navigate('MainTabs', { screen: 'ProfileTab' })
                : navigation.navigate('UserProfile', { userId: item.authorId })
            }
            onPressLike={() =>
              toggleLike({ post: item, currentlyLiked: Boolean(likedMap[item.id]) })
            }
            onPressComment={() => navigation.navigate('PostDetail', { postId: item.id })}
            onPressBookmark={() =>
              toggleBookmark({
                post: item,
                currentlyBookmarked: bookmarkedPostIds.has(item.id),
              })
            }
            onPressShare={() => void sharePost(item)}
          />
        )}
        ItemSeparatorComponent={() => <View style={{ height: spacing.md }} />}
        ListEmptyComponent={
          postsQuery.isLoading ? (
            <LoadingSkeleton count={2} />
          ) : postsQuery.isError ? (
            <ErrorState
              body={getFriendlyErrorMessage(postsQuery.error)}
              onRetry={() => void postsQuery.refetch()}
            />
          ) : (
            <EmptyState
              title="No matching posts"
              body={
                queryText.trim()
                  ? `No posts matched "${queryText.trim()}" in ${
                      scope === 'locality' ? activeLocality.name : 'Goa'
                    }.`
                  : 'Recent posts in your selected locality will appear here.'
              }
              icon={<Search size={22} color={colors.primary} />}
            />
          )
        }
        contentContainerStyle={{
          padding: spacing.lg,
          paddingBottom: spacing.xxxl,
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  searchHeader: {
    borderBottomWidth: 1,
  },
  scopeRow: {
    flexDirection: 'row',
    gap: 8,
  },
  localityChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  locPill: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  newsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
});
