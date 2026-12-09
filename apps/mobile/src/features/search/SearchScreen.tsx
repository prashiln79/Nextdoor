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
import { MapPin, Search, X } from 'lucide-react-native';
import {
  AppInput,
  CategoryChip,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  SocialPostCard,
  useTheme,
} from '../../design-system';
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

  const matchingLocalities = useMemo(
    () => searchSeedLocalities(queryText, 8),
    [queryText]
  );

  const postsQuery = useQuery({
    queryKey: ['searchPosts', scopeLocalityId, queryText.trim().toLowerCase()],
    queryFn: () =>
      searchPostsInLocality({
        localityId: scopeLocalityId,
        searchText: queryText,
      }),
  });

  const postIdsKey = (postsQuery.data ?? []).map((p) => p.id).join(',');
  const likedQuery = useQuery({
    queryKey: ['searchPostsLikes', myUid, postIdsKey],
    queryFn: () =>
      fetchLikedPostIds(
        myUid,
        (postsQuery.data ?? []).map((p) => p.id)
      ),
    enabled: Boolean(myUid) && (postsQuery.data?.length ?? 0) > 0,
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
        data={postsQuery.data ?? []}
        keyExtractor={(item) => item.id}
        ListHeaderComponent={
          matchingLocalities.length > 0 ? (
            <View style={{ marginBottom: spacing.lg, gap: spacing.sm }}>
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
});
