import React, { useMemo, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Calendar,
  ChevronRight,
  Compass,
  Heart,
  Landmark,
  MapPin,
  Newspaper,
  Plus,
  Search,
  ShoppingBag,
  Users,
} from 'lucide-react-native';
import {
  CITIZEN_REPORT_CATEGORIES,
  VERIFIED_GOA_SOURCE_DIRECTORY,
  buildBusinessDiscoverySections,
  isExpiredTimestamp,
  matchesLocalityScope,
  type CitizenReportCategory,
  type MarketplaceListing,
  type NewsItem,
} from '../../shared';
import { CACHE_POLICIES } from '../../cache/cachePolicies';
import { queryKeys } from '../../cache/queryKeys';
import { useFeatureFlags } from '../../config/useFeatureFlags';
import {
  AlertCard,
  AppButton,
  BusinessCard,
  CategoryChip,
  ConfirmDialog,
  EmptyState,
  EventCard,
  LoadingSkeleton,
  OfflineBanner,
  StatusPill,
  UserAvatar,
  VerificationBadge,
  useTheme,
} from '../../design-system';
import { useLocalityStore } from '../../store/localityStore';
import { useUiPrefsStore } from '../../store/uiPrefsStore';
import { useAuth } from '../auth/context/AuthContext';
import { getSeedLocalityAncestors } from '../localities/services/localityService';
import {
  fetchActiveLocalityAlerts,
  fetchCitizenReports,
} from '../reports/services/citizenReportService';
import {
  CITIZEN_REPORT_CATEGORY_LABELS,
  formatReportShareText,
} from '../reports/services/reportHelpers';
import { fetchAllActiveBusinesses } from './services/businessesService';
import {
  fetchEventsForLocality,
  fetchGroupsForLocality,
  fetchNeighboursInLocality,
} from './services/exploreService';

export interface ExploreScreenProps {
  onOpenLocalityPicker?: () => void;
}

export function ExploreScreen({ onOpenLocalityPicker }: ExploreScreenProps): React.JSX.Element {
  const { colors, radii, shadows, spacing, typography } = useTheme();
  const navigation = useNavigation();
  const queryClient = useQueryClient();
  const { firebaseUser, guardAction } = useAuth();
  const activeLocality = useLocalityStore((s) => s.activeLocality);
  const isOffline = useUiPrefsStore((s) => s.isOffline);

  const [selectedCategory, setSelectedCategory] = useState<CitizenReportCategory | 'all'>('all');
  const [manualRefreshing, setManualRefreshing] = useState(false);
  const ancestors = useMemo(
    () => getSeedLocalityAncestors(activeLocality.id),
    [activeLocality.id]
  );
  const flags = useFeatureFlags();
  const [disabledDialog, setDisabledDialog] = useState<{ title: string; body: string } | null>(
    null
  );

  const alertsQuery = useQuery({
    queryKey: ['localityAlerts', activeLocality.id, ancestors.join(',')],
    staleTime: CACHE_POLICIES.feed.staleTime,
    queryFn: () => fetchActiveLocalityAlerts(ancestors),
  });

  const reportsQuery = useQuery({
    queryKey: ['citizenReports', activeLocality.id, ancestors.join(','), selectedCategory],
    staleTime: CACHE_POLICIES.feed.staleTime,
    queryFn: () =>
      fetchCitizenReports({
        localityId: activeLocality.id,
        localityAncestors: ancestors,
        category: selectedCategory,
      }),
  });

  const businessesQuery = useQuery({
    queryKey: ['businesses', activeLocality.id],
    enabled: flags.businessesEnabled,
    staleTime: CACHE_POLICIES.feed.staleTime,
    queryFn: () => fetchAllActiveBusinesses(500),
  });

  const localBusinessesCount = useMemo(
    () =>
      (businessesQuery.data ?? []).filter((b) =>
        matchesLocalityScope(b, activeLocality.id)
      ).length,
    [businessesQuery.data, activeLocality.id]
  );

  const eventsQuery = useQuery({
    queryKey: ['exploreEvents', activeLocality.id, ancestors.join(',')],
    enabled: flags.eventsEnabled,
    staleTime: CACHE_POLICIES.feed.staleTime,
    queryFn: () => fetchEventsForLocality(activeLocality.id, ancestors),
  });

  const groupsQuery = useQuery({
    queryKey: ['groups', activeLocality.id],
    enabled: flags.groupsEnabled,
    staleTime: CACHE_POLICIES.feed.staleTime,
    queryFn: () => fetchGroupsForLocality(activeLocality.id, ancestors),
  });

  const neighboursQuery = useQuery({
    queryKey: ['localNeighbours', activeLocality.id, firebaseUser?.uid],
    staleTime: CACHE_POLICIES.profile.staleTime,
    queryFn: () => fetchNeighboursInLocality(activeLocality.id, firebaseUser?.uid),
  });

  const featuredBusinesses = useMemo(() => {
    const raw = businessesQuery.data ?? [];
    if (raw.length === 0) return [];
    const sections = buildBusinessDiscoverySections(raw, activeLocality.id);
    return (
      sections.find((s) => s.businesses.length > 0)?.businesses ?? raw
    ).slice(0, 4);
  }, [businessesQuery.data, activeLocality.id]);

  const allUpcomingEvents = useMemo(() => {
    const now = Date.now();
    return (eventsQuery.data ?? []).filter(
      (e) => !isExpiredTimestamp(e.endAt ?? e.startAt, now)
    );
  }, [eventsQuery.data]);

  const upcomingEvents = useMemo(
    () => allUpcomingEvents.slice(0, 4),
    [allUpcomingEvents]
  );

  // Read already-cached Marketplace & News counts without extra Firestore reads
  const cachedListingsCount = useMemo(() => {
    const cached = queryClient.getQueryData<MarketplaceListing[]>([
      'marketplaceListings',
      activeLocality.id,
      firebaseUser?.uid ?? 'anon',
    ]);
    if (!cached) return null;
    return cached.filter((l) => l.status === 'active').length;
  }, [activeLocality.id, firebaseUser?.uid, queryClient]);

  const cachedNewsCount = useMemo(() => {
    const carousel = queryClient.getQueryData<NewsItem[]>(
      queryKeys.news.carousel(activeLocality.id)
    );
    const cms = queryClient.getQueryData<NewsItem[]>(['homeCmsFeed']);
    const seen = new Set<string>();
    for (const item of carousel ?? []) seen.add(item.id);
    for (const item of cms ?? []) seen.add(item.id);
    if (seen.size === 0) return null;
    return seen.size;
  }, [activeLocality.id, queryClient]);

  const agenciesCount = VERIFIED_GOA_SOURCE_DIRECTORY.length;

  const handleRefresh = async () => {
    setManualRefreshing(true);
    try {
      await Promise.all([
        alertsQuery.refetch(),
        reportsQuery.refetch(),
        neighboursQuery.refetch(),
        ...(flags.businessesEnabled ? [businessesQuery.refetch()] : []),
        ...(flags.eventsEnabled ? [eventsQuery.refetch()] : []),
      ]);
    } finally {
      setManualRefreshing(false);
    }
  };

  const discoverTiles = [
    {
      key: 'local_faves',
      title: 'Local Faves',
      subtitle: 'Recommended shops & services',
      meta: businessesQuery.data
        ? localBusinessesCount > 0
          ? `${localBusinessesCount} ${localBusinessesCount === 1 ? 'business' : 'businesses'}`
          : businessesQuery.data.length > 0
            ? `0 local · ${businessesQuery.data.length} in Goa`
            : '0 businesses'
        : null,
      icon: Heart,
      enabled: flags.businessesEnabled,
      disabledTitle: 'Local Faves is currently disabled',
      disabledBody:
        'Local Faves & Businesses has been turned off in App Settings / Remote Config by an administrator.',
      onPress: () => navigation.navigate('Businesses'),
    },
    {
      key: 'events',
      title: 'Events',
      subtitle: 'Festivals, talks & meetups',
      meta: eventsQuery.data
        ? allUpcomingEvents.length > 0
          ? `${allUpcomingEvents.length} upcoming`
          : 'No upcoming yet'
        : null,
      icon: Calendar,
      enabled: flags.eventsEnabled,
      disabledTitle: 'Local Events is currently disabled',
      disabledBody:
        'Events has been turned off in App Settings / Remote Config by an administrator.',
      onPress: () => navigation.navigate('Events'),
    },
    {
      key: 'groups',
      title: 'Groups',
      subtitle: 'Village & interest circles',
      meta: groupsQuery.data
        ? groupsQuery.data.length > 0
          ? `${groupsQuery.data.length} active ${groupsQuery.data.length === 1 ? 'group' : 'groups'}`
          : 'Start a group'
        : null,
      icon: Users,
      enabled: flags.groupsEnabled,
      disabledTitle: 'Groups is currently disabled',
      disabledBody:
        'Neighbourhood Groups has been turned off in App Settings / Remote Config by an administrator.',
      onPress: () => navigation.navigate('Groups'),
    },
    {
      key: 'marketplace',
      title: 'For Sale & Free',
      subtitle: 'Buy, sell & give locally',
      meta:
        cachedListingsCount !== null
          ? `${cachedListingsCount} ${cachedListingsCount === 1 ? 'listing' : 'listings'}`
          : null,
      icon: ShoppingBag,
      enabled: flags.marketplaceEnabled,
      disabledTitle: 'For Sale & Free is currently disabled',
      disabledBody:
        'Marketplace has been turned off in App Settings / Remote Config by an administrator.',
      onPress: () => navigation.navigate('MainTabs', { screen: 'MarketplaceTab' }),
    },
    {
      key: 'news',
      title: 'Local News',
      subtitle: 'Verified Goa news & videos',
      meta:
        cachedNewsCount !== null
          ? `${cachedNewsCount} new ${cachedNewsCount === 1 ? 'update' : 'updates'}`
          : null,
      icon: Newspaper,
      enabled: true,
      disabledTitle: '',
      disabledBody: '',
      onPress: () => navigation.navigate('MainTabs', { screen: 'NewsTab' }),
    },
    {
      key: 'agencies',
      title: 'Public Agencies',
      subtitle: 'Govt portals & directions',
      meta: agenciesCount > 0 ? `${agenciesCount} verified portals` : null,
      icon: Landmark,
      enabled: true,
      disabledTitle: '',
      disabledBody: '',
      onPress: () => navigation.navigate('PublicAgencies'),
    },
  ];

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {isOffline ? <OfflineBanner message="You are offline — showing cached Explore data." /> : null}

      <ScrollView
        contentContainerStyle={{
          padding: spacing.lg,
          paddingBottom: spacing.xxxl + 64,
          gap: spacing.lg,
        }}
        refreshControl={
          <RefreshControl
            refreshing={manualRefreshing}
            onRefresh={() => {
              void handleRefresh();
            }}
            tintColor={colors.primary}
          />
        }
      >
        {/* Nextdoor Discover Header Banner */}
        <View
          style={[
            styles.bannerCard,
            shadows.subtle,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderRadius: radii.card,
              padding: spacing.lg,
              gap: spacing.md,
            },
          ]}
        >
          <View style={styles.rowCenter}>
            <Compass size={22} color={colors.primary} />
            <View style={{ flex: 1, marginLeft: spacing.sm }}>
              <Text style={[typography.h2, { color: colors.textPrimary }]}>
                Discover {activeLocality.name}
              </Text>
              <Text style={[typography.caption, { color: colors.textSecondary }]}>
                Local Faves, upcoming events, public agencies, and civic alerts near you
              </Text>
            </View>
          </View>

          <View style={styles.quickActionRow}>
            <View style={{ flex: 1 }}>
              <AppButton
                title="Report civic issue"
                variant="primary"
                size="sm"
                fullWidth
                leftIcon={<Plus size={15} color={colors.onPrimary} />}
                onPress={() => {
                  if (!guardAction('create_citizen_report', 'Explore')) return;
                  navigation.navigate('CreateCitizenReport');
                }}
              />
            </View>
            <View style={{ flex: 1 }}>
              <AppButton
                title="Browse localities"
                variant="secondary"
                size="sm"
                fullWidth
                leftIcon={<MapPin size={15} color={colors.primary} />}
                onPress={() => onOpenLocalityPicker?.()}
              />
            </View>
            <Pressable
              onPress={() => navigation.navigate('Search')}
              style={[
                styles.searchPill,
                {
                  backgroundColor: colors.surfaceMuted,
                  borderRadius: radii.md,
                  paddingHorizontal: spacing.md,
                },
              ]}
              accessibilityLabel="Search posts, businesses, and people"
            >
              <Search size={18} color={colors.textPrimary} />
            </Pressable>
          </View>
        </View>

        {/* Nextdoor Discover Directory Tiles */}
        <View style={{ gap: spacing.sm }}>
          <View style={{ gap: 2 }}>
            <Text style={[typography.h3, { color: colors.textPrimary }]}>
              Explore Neighbourhood
            </Text>
            <View style={styles.rowCenter}>
              <MapPin size={13} color={colors.primary} />
              <Text style={[typography.caption, { color: colors.textSecondary, marginLeft: 4 }]}>
                {activeLocality.name}
              </Text>
            </View>
          </View>
          <View style={styles.tileGrid}>
            {discoverTiles.map((tile) => {
              const Icon = tile.icon;
              return (
                <Pressable
                  key={tile.key}
                  onPress={() => {
                    if (!tile.enabled) {
                      setDisabledDialog({
                        title: tile.disabledTitle,
                        body: tile.disabledBody,
                      });
                      return;
                    }
                    tile.onPress();
                  }}
                  style={[
                    styles.discoverTile,
                    shadows.subtle,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                      borderRadius: radii.card,
                      padding: spacing.md,
                      opacity: tile.enabled ? 1 : 0.65,
                    },
                  ]}
                >
                  <View style={styles.rowBetween}>
                    <View
                      style={[
                        styles.tileIconBox,
                        { backgroundColor: colors.primaryLight },
                      ]}
                    >
                      <Icon size={18} color={colors.primary} />
                    </View>
                    {!tile.enabled ? (
                      <StatusPill label="Off" tone="neutral" />
                    ) : (
                      <ChevronRight size={16} color={colors.textSecondary} />
                    )}
                  </View>
                  <Text
                    style={[
                      typography.label,
                      { color: colors.textPrimary, fontWeight: '700', marginTop: spacing.sm },
                    ]}
                    numberOfLines={1}
                  >
                    {tile.title}
                  </Text>
                  <Text
                    style={[typography.caption, { color: colors.textSecondary, marginTop: 2 }]}
                    numberOfLines={2}
                  >
                    {tile.subtitle}
                  </Text>
                  {tile.enabled && tile.meta ? (
                    <Text
                      style={[
                        typography.caption,
                        { color: colors.primary, fontWeight: '600', marginTop: spacing.xs },
                      ]}
                      numberOfLines={1}
                    >
                      {tile.meta}
                    </Text>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Local Faves Live Preview Strip */}
        {flags.businessesEnabled && featuredBusinesses.length > 0 ? (
          <View style={{ gap: spacing.sm }}>
            <View style={styles.rowBetween}>
              <Text style={[typography.h3, { color: colors.textPrimary }]}>
                Popular Local Faves
              </Text>
              <Pressable onPress={() => navigation.navigate('Businesses')}>
                <Text style={[typography.label, { color: colors.primary, fontWeight: '700' }]}>
                  See all →
                </Text>
              </Pressable>
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: spacing.md }}
            >
              {featuredBusinesses.map((biz) => (
                <View key={biz.id} style={styles.previewCardWrap}>
                  <BusinessCard
                    business={biz}
                    onPress={() =>
                      navigation.navigate('BusinessDetail', { businessId: biz.id })
                    }
                  />
                </View>
              ))}
            </ScrollView>
          </View>
        ) : null}

        {/* Upcoming Events Live Preview Strip */}
        {flags.eventsEnabled && upcomingEvents.length > 0 ? (
          <View style={{ gap: spacing.sm }}>
            <View style={styles.rowBetween}>
              <Text style={[typography.h3, { color: colors.textPrimary }]}>
                Upcoming Events
              </Text>
              <Pressable onPress={() => navigation.navigate('Events')}>
                <Text style={[typography.label, { color: colors.primary, fontWeight: '700' }]}>
                  See all →
                </Text>
              </Pressable>
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: spacing.md }}
            >
              {upcomingEvents.map((evt) => (
                <View key={evt.id} style={styles.previewCardWrap}>
                  <EventCard
                    event={evt}
                    onPress={() => navigation.navigate('Events')}
                  />
                </View>
              ))}
            </ScrollView>
          </View>
        ) : null}

        {/* Official Emergency / Locality Alerts */}
        {(alertsQuery.data?.length ?? 0) > 0 ? (
          <View style={{ gap: spacing.sm }}>
            <Text style={[typography.h3, { color: colors.textPrimary }]}>
              Active Locality Alerts ({alertsQuery.data!.length})
            </Text>
            {alertsQuery.data!.map((alert) => (
              <AlertCard
                key={alert.id}
                title={alert.title}
                description={alert.body}
                categoryLabel={alert.severity.toUpperCase()}
                localityName={alert.localitySnapshot.name}
                timestampMs={alert.createdAt}
                sourceLabel="Goa Connect Official Alert"
                isOfficial
                severity={alert.severity}
                showZonePreview
              />
            ))}
          </View>
        ) : null}

        {/* Citizen Reports Feed */}
        <View style={{ gap: spacing.md }}>
          <View style={styles.rowBetween}>
            <View style={styles.rowCenter}>
              <AlertTriangle size={18} color={colors.warning} />
              <Text style={[typography.h3, { color: colors.textPrimary, marginLeft: spacing.xs }]}>
                Citizen Issues &amp; Civic Reports
              </Text>
            </View>
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: spacing.sm }}
          >
            <CategoryChip
              label="All Issues"
              selected={selectedCategory === 'all'}
              onPress={() => setSelectedCategory('all')}
            />
            {CITIZEN_REPORT_CATEGORIES.map((cat) => (
              <CategoryChip
                key={cat}
                label={CITIZEN_REPORT_CATEGORY_LABELS[cat]}
                selected={selectedCategory === cat}
                onPress={() => setSelectedCategory(cat)}
              />
            ))}
          </ScrollView>

          {reportsQuery.isLoading ? (
            <LoadingSkeleton count={3} />
          ) : (reportsQuery.data?.length ?? 0) === 0 ? (
            <EmptyState
              title={`No citizen reports in ${activeLocality.name}`}
              body="Notice a pothole, water interruption, garbage pile, or broken streetlight? Submit a civic report for your neighbours."
              actionLabel="Report a local issue"
              onAction={() => {
                if (!guardAction('create_citizen_report', 'Explore')) return;
                navigation.navigate('CreateCitizenReport');
              }}
            />
          ) : (
            reportsQuery.data!.map((report) => (
              <AlertCard
                key={report.id}
                title={report.title}
                description={report.description}
                categoryLabel={CITIZEN_REPORT_CATEGORY_LABELS[report.category]}
                localityName={report.localitySnapshot.name}
                timestampMs={report.createdAt}
                sourceLabel={report.reporterDisplay.displayName}
                isVerifiedResident={report.reporterDisplay.isVerifiedResident}
                reportStatus={report.status}
                severity={
                  report.category === 'public_safety' || report.category === 'electricity'
                    ? 'warning'
                    : 'advisory'
                }
                showZonePreview={Boolean(report.incidentCoords)}
                commentCount={report.commentCount}
                onPressCard={() =>
                  navigation.navigate('CitizenReportDetail', { reportId: report.id })
                }
                onPressComment={() =>
                  navigation.navigate('CitizenReportDetail', { reportId: report.id })
                }
                onPressShare={() =>
                  Share.share({
                    message: formatReportShareText(report),
                    title: report.title,
                  }).catch(() => undefined)
                }
              />
            ))
          )}
        </View>

        {/* Neighbours Discovery */}
        <View style={{ gap: spacing.sm }}>
          <Text style={[typography.h3, { color: colors.textPrimary }]}>
            Neighbours in {activeLocality.name}
          </Text>
          {(neighboursQuery.data?.length ?? 0) === 0 ? (
            <Text style={[typography.caption, { color: colors.textSecondary }]}>
              Active members in {activeLocality.name} appear here as neighbours complete onboarding.
            </Text>
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: spacing.sm }}
            >
              {neighboursQuery.data!.map((neighbour) => (
                <Pressable
                  key={neighbour.id}
                  onPress={() => navigation.navigate('UserProfile', { userId: neighbour.id })}
                  style={[
                    styles.neighbourCard,
                    shadows.subtle,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                      borderRadius: radii.card,
                      padding: spacing.md,
                    },
                  ]}
                >
                  <UserAvatar name={neighbour.displayName} uri={neighbour.avatarUrl} size="md" />
                  <Text
                    style={[typography.label, { color: colors.textPrimary, marginTop: spacing.sm }]}
                    numberOfLines={1}
                  >
                    {neighbour.displayName}
                  </Text>
                  <Text
                    style={[typography.caption, { color: colors.textSecondary }]}
                    numberOfLines={1}
                  >
                    @{neighbour.handle}
                  </Text>
                  {neighbour.badges.verifiedResident ? (
                    <View style={{ marginTop: 4 }}>
                      <VerificationBadge kind="resident" label="Verified" compact />
                    </View>
                  ) : null}
                </Pressable>
              ))}
            </ScrollView>
          )}
        </View>
      </ScrollView>

      <ConfirmDialog
        visible={Boolean(disabledDialog)}
        title={disabledDialog?.title ?? ''}
        body={disabledDialog?.body ?? ''}
        confirmLabel="Got it"
        cancelLabel="Close"
        onConfirm={() => setDisabledDialog(null)}
        onCancel={() => setDisabledDialog(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  bannerCard: { borderWidth: 1 },
  rowCenter: { flexDirection: 'row', alignItems: 'center' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  quickActionRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  searchPill: {
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  discoverTile: {
    width: '48%',
    flexGrow: 1,
    borderWidth: 1,
  },
  tileIconBox: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewCardWrap: {
    width: 300,
  },
  neighbourCard: {
    width: 140,
    borderWidth: 1,
    alignItems: 'center',
  },
});
