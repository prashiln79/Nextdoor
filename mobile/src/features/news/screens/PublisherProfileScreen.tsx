import React, { useMemo } from 'react';
import {
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink, Newspaper } from 'lucide-react-native';
import {
  EmptyState,
  LoadingSkeleton,
  NewsCard,
  StatusPill,
  UserAvatar,
  VerificationBadge,
  useTheme,
} from '../../../design-system';
import type { RootStackParamList } from '../../../navigation/types';
import { CACHE_POLICIES } from '../../../cache/cachePolicies';
import { useAuth } from '../../auth/context/AuthContext';
import { getDoc } from '../../../config/firestoreClient';
import { getFirebaseDb } from '../../../config/firebase';
import { appDoc } from '../../../config/firestorePaths';
import type { Publisher } from '../../../shared';
import {
  useFollowedPublishersQuery,
  useNewsBookmarkIds,
  useNewsEngagementActions,
} from '../hooks/useNewsFeed';
import { fetchNewsFeedPage } from '../services/newsService';

export function PublisherProfileScreen(): React.JSX.Element {
  const { colors, radii, shadows, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const route = useRoute<RouteProp<RootStackParamList, 'PublisherProfile'>>();
  const { publisherId, publisherName: paramName, logoUrl: paramLogo, isVerified: paramVerified } =
    route.params;
  const { firebaseUser } = useAuth();
  const { data: followedPublisherIds = [] } = useFollowedPublishersQuery();
  const bookmarkMap = useNewsBookmarkIds();
  const { toggleLike, toggleBookmark, toggleFollowPublisher, handleShareNews } =
    useNewsEngagementActions();

  const publisherQuery = useQuery({
    queryKey: ['publisherProfile', publisherId],
    staleTime: CACHE_POLICIES.profile.staleTime,
    enabled: Boolean(publisherId && publisherId !== 'editorial' && publisherId !== 'pub_manual_discovery'),
    queryFn: async () => {
      const db = getFirebaseDb();
      const snap = await getDoc(appDoc(db, 'publishers', publisherId));
      return snap.exists() ? ({ id: snap.id, ...(snap.data() as object) } as Publisher) : null;
    },
  });

  const storiesQuery = useQuery({
    queryKey: ['publisherStories', publisherId, paramName ?? ''],
    staleTime: CACHE_POLICIES.news.staleTime,
    queryFn: () =>
      fetchNewsFeedPage({
        category: 'all',
        localityId: 'loc_in_ga',
        localityAncestors: ['loc_in', 'loc_in_ga'],
        userId: firebaseUser?.uid,
        pageSize: 200,
      }),
  });

  const publisherStories = useMemo(() => {
    const targetName = (publisherQuery.data?.name || paramName || '').trim().toLowerCase();
    return (storiesQuery.data?.items ?? []).filter((item) => {
      if (publisherId && item.publisherId === publisherId) return true;
      if (targetName) {
        const itemName = (item.publisherSnapshot?.name || item.sourceName || '')
          .trim()
          .toLowerCase();
        return itemName === targetName;
      }
      return false;
    });
  }, [paramName, publisherId, publisherQuery.data?.name, storiesQuery.data?.items]);

  const likedMap = storiesQuery.data?.likedByNewsId ?? {};
  const pub = publisherQuery.data;
  const displayName =
    pub?.name ||
    paramName ||
    publisherStories[0]?.publisherSnapshot?.name ||
    publisherStories[0]?.sourceName ||
    'Goa Publisher';
  const logoUrl = pub?.logoUrl ?? paramLogo ?? publisherStories[0]?.publisherSnapshot?.logoUrl ?? null;
  const isVerified = Boolean(
    pub
      ? pub.isVerified ||
          (pub as { verificationStatus?: string }).verificationStatus === 'verified'
      : paramVerified ?? publisherStories[0]?.publisherSnapshot?.isVerified
  );
  const bio =
    (pub as { description?: string } | null)?.description?.trim() ||
    'Verified local news, video updates, and civic notices published on Goa Connect.';
  const websiteUrl =
    (pub as { websiteUrl?: string } | null)?.websiteUrl?.trim() || null;
  const isFollowing = followedPublisherIds.includes(publisherId);

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={{
        padding: spacing.lg,
        paddingBottom: insets.bottom + spacing.xxxl,
        gap: spacing.lg,
      }}
    >
      {/* Hero Publisher Card */}
      <View
        style={[
          styles.heroCard,
          shadows.subtle,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
            borderRadius: radii.card,
          },
        ]}
      >
        <View
          style={[
            styles.heroBanner,
            { backgroundColor: colors.primaryLight, borderBottomColor: colors.border },
          ]}
        >
          <StatusPill
            label={isVerified ? 'Verified Publisher' : 'News & Feeds'}
            tone={isVerified ? 'success' : 'neutral'}
          />
        </View>

        <View style={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.lg, gap: spacing.md }}>
          <View style={styles.identityRow}>
            <View style={[styles.avatarRing, { backgroundColor: colors.surface }]}>
              <UserAvatar name={displayName} uri={logoUrl} size="lg" />
            </View>
            <Pressable
              onPress={() =>
                toggleFollowPublisher({
                  publisherId,
                  publisherName: displayName,
                  currentlyFollowing: isFollowing,
                })
              }
              style={[
                styles.followBtn,
                {
                  backgroundColor: isFollowing ? colors.surfaceMuted : colors.primary,
                  borderColor: isFollowing ? colors.border : colors.primary,
                  borderRadius: radii.pill,
                },
              ]}
            >
              <Text
                style={[
                  typography.button,
                  { color: isFollowing ? colors.textPrimary : colors.onPrimary },
                ]}
              >
                {isFollowing ? 'Following' : 'Follow'}
              </Text>
            </Pressable>
          </View>

          <View style={{ gap: 4 }}>
            <View style={styles.nameRow}>
              <Text style={[typography.display, { color: colors.textPrimary, fontSize: 22, lineHeight: 28 }]}>
                {displayName}
              </Text>
              {isVerified ? <VerificationBadge kind="publisher" compact /> : null}
            </View>
            <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>{bio}</Text>
            {websiteUrl ? (
              <Pressable
                onPress={() => void Linking.openURL(websiteUrl)}
                style={styles.websiteRow}
              >
                <ExternalLink size={14} color={colors.primary} />
                <Text
                  style={[typography.caption, { color: colors.primary, fontWeight: '600' }]}
                  numberOfLines={1}
                >
                  {websiteUrl}
                </Text>
              </Pressable>
            ) : null}
          </View>

          <View style={[styles.statsRow, { borderTopColor: colors.border }]}>
            <View style={[styles.statBox, { backgroundColor: colors.background, borderColor: colors.border }]}>
              <Text style={[typography.h3, { color: colors.textPrimary, fontWeight: '700' }]}>
                {publisherStories.length}
              </Text>
              <Text style={[typography.caption, { color: colors.textSecondary }]}>Stories</Text>
            </View>
            <View style={[styles.statBox, { backgroundColor: colors.background, borderColor: colors.border }]}>
              <Text style={[typography.h3, { color: colors.textPrimary, fontWeight: '700' }]}>
                {isVerified ? 'Verified' : 'Active'}
              </Text>
              <Text style={[typography.caption, { color: colors.textSecondary }]}>Status</Text>
            </View>
            <View style={[styles.statBox, { backgroundColor: colors.background, borderColor: colors.border }]}>
              <Text style={[typography.h3, { color: colors.textPrimary, fontWeight: '700' }]}>
                Goa
              </Text>
              <Text style={[typography.caption, { color: colors.textSecondary }]}>Coverage</Text>
            </View>
          </View>
        </View>
      </View>

      {/* All Stories */}
      <View style={{ gap: spacing.sm }}>
        <View style={styles.sectionHead}>
          <Text style={[typography.h2, { color: colors.textPrimary }]}>All Stories</Text>
          <Text style={[typography.caption, { color: colors.textSecondary }]}>
            {publisherStories.length} published
          </Text>
        </View>

        {storiesQuery.isLoading ? (
          <LoadingSkeleton count={2} />
        ) : publisherStories.length === 0 ? (
          <EmptyState
            title="No stories yet"
            body={`New updates from ${displayName} will appear here automatically.`}
            icon={<Newspaper size={22} color={colors.primary} />}
          />
        ) : (
          <View style={{ gap: spacing.md }}>
            {publisherStories.map((item) => (
              <NewsCard
                key={item.id}
                article={item}
                liked={Boolean(likedMap[item.id])}
                bookmarked={Boolean(bookmarkMap[item.id])}
                onPressCard={() => navigation.navigate('NewsDetail', { newsId: item.id })}
                onPressLike={() =>
                  toggleLike({ article: item, currentlyLiked: Boolean(likedMap[item.id]) })
                }
                onPressComment={() => navigation.navigate('NewsDetail', { newsId: item.id })}
                onPressBookmark={() =>
                  toggleBookmark({
                    article: item,
                    currentlyBookmarked: Boolean(bookmarkMap[item.id]),
                  })
                }
                onPressShare={() => handleShareNews(item)}
              />
            ))}
          </View>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  heroCard: { borderWidth: 1, overflow: 'hidden' },
  heroBanner: {
    height: 76,
    borderBottomWidth: 1,
    padding: 12,
    alignItems: 'flex-end',
    justifyContent: 'flex-start',
  },
  identityRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    marginTop: -34,
  },
  avatarRing: {
    padding: 3,
    borderRadius: 999,
  },
  followBtn: {
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderWidth: 1,
    marginBottom: 4,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  websiteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
  },
  statsRow: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  statBox: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 10,
    alignItems: 'center',
  },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
});
