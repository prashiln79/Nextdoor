import React, { useEffect, useMemo, useRef, useState } from 'react';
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
import { fetchBusinessesForExploreScope } from './services/businessesService';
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
  const exploreScope = useUiPrefsStore((s) => s.exploreScope);
  const setExploreScope = useUiPrefsStore((s) => s.setExploreScope);

  const [selectedCategory, setSelectedCategory] = useState<CitizenReportCategory | 'all'>('all');
  const [alertFilterMode, setAlertFilterMode] = useState<'all' | 'official' | 'citizen'>('all');
  const [manualRefreshing, setManualRefreshing] = useState(false);
  const [autoSwitchedBanner, setAutoSwitchedBanner] = useState(false);
  const autoSwitchedForLocalityRef = useRef<string | null>(null);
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
    queryKey: ['exploreBusinesses', activeLocality.id, exploreScope],
    enabled: flags.businessesEnabled,
    staleTime: CACHE_POLICIES.feed.staleTime,
    queryFn: () =>
      fetchBusinessesForExploreScope(activeLocality.id, ancestors, exploreScope, 40),
  });

  const scopedBusinesses = useMemo(() => {
    const raw = businessesQuery.data ?? [];
    if (exploreScope === 'all_goa' || activeLocality.id === 'loc_in_ga') {
      return raw;
    }
    if (exploreScope === 'my_locality') {
      return raw.filter((b) => matchesLocalityScope(b, activeLocality.id));
    }
    // 'nearby': include exact locality + same taluka/district returned by bounded query
    return raw;
  }, [businessesQuery.data, activeLocality.id, exploreScope]);

  const localBusinessesCount = scopedBusinesses.length;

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
    if (scopedBusinesses.length === 0) return [];
    const sections = buildBusinessDiscoverySections(
      scopedBusinesses,
      activeLocality.id,
      Date.now(),
      4,
      { localityOnly: exploreScope === 'my_locality' }
    );
    return (
      sections.find((s) => s.businesses.length > 0)?.businesses ??
      (exploreScope === 'my_locality' ? [] : scopedBusinesses)
    ).slice(0, 4);
  }, [scopedBusinesses, activeLocality.id, exploreScope]);

  const allUpcomingEvents = useMemo(() => {
    const now = Date.now();
    const activeEvents = (eventsQuery.data ?? []).filter(
      (e) => !isExpiredTimestamp(e.endAt ?? e.startAt, now)
    );
    if (exploreScope === 'my_locality' && activeLocality.id !== 'loc_in_ga') {
      return activeEvents.filter((e) =>
        matchesLocalityScope(
          {
            localityId: e.localityId,
            localityAncestors: e.localityAncestors ?? [],
          },
          activeLocality.id
        )
      );
    }
    return activeEvents;
  }, [eventsQuery.data, exploreScope, activeLocality.id]);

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

  // Auto-switch from 'my_locality' -> 'nearby' once per locality if local businesses & events are sparse
  useEffect(() => {
    if (activeLocality.id === 'loc_in_ga') return;
    if (exploreScope !== 'my_locality') return;
    if (businessesQuery.isLoading || eventsQuery.isLoading) return;
    if (autoSwitchedForLocalityRef.current === activeLocality.id) return;

    const bizReady = !flags.businessesEnabled || businessesQuery.isFetched;
    const evtReady = !flags.eventsEnabled || eventsQuery.isFetched;
    if (!bizReady || !evtReady) return;

    const localTotal = scopedBusinesses.length + allUpcomingEvents.length;
    if (localTotal < 2) {
      autoSwitchedForLocalityRef.current = activeLocality.id;
      setAutoSwitchedBanner(true);
      setExploreScope('nearby');
    }
  }, [
    activeLocality.id,
    allUpcomingEvents.length,
    businessesQuery.isFetched,
    businessesQuery.isLoading,
    eventsQuery.isFetched,
    eventsQuery.isLoading,
    exploreScope,
    flags.businessesEnabled,
    flags.eventsEnabled,
    scopedBusinesses.length,
    setExploreScope,
  ]);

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
          ? `${localBusinessesCount} ${localBusinessesCount === 1 ? 'business' : 'businesses'} ${exploreScope === 'my_locality' ? 'here' : exploreScope === 'nearby' ? 'nearby' : 'in Goa'}`
          : exploreScope === 'my_locality'
            ? '0 in your locality'
            : '0 businesses found'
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
                title="Report issue"
                variant="primary"
                size="sm"
                fullWidth
                leftIcon={<Plus size={15} color={colors.onPrimary} />}
                style={{ minHeight: 40, paddingHorizontal: 14 }}
                onPress={() => {
                  if (!guardAction('create_citizen_report', 'Explore')) return;
                  navigation.navigate('CreateCitizenReport');
                }}
              />
            </View>
            <View style={{ flex: 1 }}>
              <AppButton
                title="Localities"
                variant="secondary"
                size="sm"
                fullWidth
                leftIcon={<MapPin size={15} color={colors.primary} />}
                style={{ minHeight: 40, paddingHorizontal: 14 }}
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

          {/* Locality Scope Selector (persisted) */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: spacing.xs }}
          >
            <CategoryChip
              label="My locality"
              selected={exploreScope === 'my_locality'}
              onPress={() => {
                autoSwitchedForLocalityRef.current = activeLocality.id;
                setAutoSwitchedBanner(false);
                setExploreScope('my_locality');
              }}
            />
            <CategoryChip
              label="Nearby"
              selected={exploreScope === 'nearby'}
              onPress={() => {
                setAutoSwitchedBanner(false);
                setExploreScope('nearby');
              }}
            />
            <CategoryChip
              label="Explore Goa"
              selected={exploreScope === 'all_goa'}
              onPress={() => {
                setAutoSwitchedBanner(false);
                setExploreScope('all_goa');
              }}
            />
          </ScrollView>

          {autoSwitchedBanner && exploreScope === 'nearby' ? (
            <Text style={[typography.caption, { color: colors.textSecondary }]}>
              Limited content in {activeLocality.name} right now — showing Nearby updates automatically.
            </Text>
          ) : null}
        </View>

        {/* Compact quick-links for pages without a bottom tab */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: spacing.xs }}
        >
          {flags.groupsEnabled ? (
            <CategoryChip
              label={
                groupsQuery.data && groupsQuery.data.length > 0
                  ? `Groups (${groupsQuery.data.length})`
                  : 'Groups'
              }
              selected={false}
              onPress={() => navigation.navigate('Groups')}
            />
          ) : null}
          <CategoryChip
            label={`Public Agencies (${agenciesCount})`}
            selected={false}
            onPress={() => navigation.navigate('PublicAgencies')}
          />
        </ScrollView>

        {/* Local Faves Live Preview Strip */}
        {flags.businessesEnabled ? (
          <View style={{ gap: spacing.sm }}>
            <View style={styles.rowBetween}>
              <Text style={[typography.h3, { color: colors.textPrimary }]}>
                {exploreScope === 'my_locality'
                  ? `Local Faves in ${activeLocality.name}`
                  : exploreScope === 'nearby'
                    ? 'Nearby Local Faves'
                    : 'Popular Local Faves in Goa'}
              </Text>
              <Pressable onPress={() => navigation.navigate('Businesses')}>
                <Text style={[typography.label, { color: colors.primary, fontWeight: '700' }]}>
                  See all →
                </Text>
              </Pressable>
            </View>
            {featuredBusinesses.length > 0 ? (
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
            ) : !businessesQuery.isLoading ? (
              <EmptyState
                title={
                  exploreScope === 'my_locality'
                    ? `No businesses listed in ${activeLocality.name} yet`
                    : 'No businesses found in this area'
                }
                body={
                  exploreScope === 'my_locality'
                    ? 'Switch to Nearby or Explore Goa to discover trusted businesses around you.'
                    : 'Try switching to Explore Goa to browse all listed businesses.'
                }
                actionLabel={
                  exploreScope === 'my_locality'
                    ? 'Show Nearby'
                    : exploreScope === 'nearby'
                      ? 'Explore Goa'
                      : undefined
                }
                onAction={
                  exploreScope === 'my_locality'
                    ? () => setExploreScope('nearby')
                    : exploreScope === 'nearby'
                      ? () => setExploreScope('all_goa')
                      : undefined
                }
              />
            ) : null}
          </View>
        ) : null}

        {/* Upcoming Events Live Preview Strip */}
        {flags.eventsEnabled ? (
          <View style={{ gap: spacing.sm }}>
            <View style={styles.rowBetween}>
              <Text style={[typography.h3, { color: colors.textPrimary }]}>
                {exploreScope === 'my_locality'
                  ? `Upcoming Events in ${activeLocality.name}`
                  : exploreScope === 'nearby'
                    ? 'Upcoming Events Nearby'
                    : 'Upcoming Events in Goa'}
              </Text>
              <Pressable onPress={() => navigation.navigate('Events')}>
                <Text style={[typography.label, { color: colors.primary, fontWeight: '700' }]}>
                  See all →
                </Text>
              </Pressable>
            </View>
            {upcomingEvents.length > 0 ? (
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
            ) : !eventsQuery.isLoading ? (
              <EmptyState
                title={
                  exploreScope === 'my_locality'
                    ? `No upcoming events in ${activeLocality.name} yet`
                    : 'No upcoming events in this area yet'
                }
                body="Switch scope to discover festivals, talks, and meetups around Goa."
                actionLabel={exploreScope === 'my_locality' ? 'Show Nearby' : undefined}
                onAction={
                  exploreScope === 'my_locality' ? () => setExploreScope('nearby') : undefined
                }
              />
            ) : null}
          </View>
        ) : null}

        {/* Combined Local Alerts & Civic Reports (Official alerts prioritized first) */}
        <View style={{ gap: spacing.md }}>
          <View style={styles.rowBetween}>
            <View style={styles.rowCenter}>
              <AlertTriangle size={18} color={colors.warning} />
              <Text style={[typography.h3, { color: colors.textPrimary, marginLeft: spacing.xs }]}>
                Local Alerts &amp; Civic Reports
              </Text>
            </View>
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: spacing.sm }}
          >
            <CategoryChip
              label={`All (${(alertsQuery.data?.length ?? 0) + (reportsQuery.data?.length ?? 0)})`}
              selected={alertFilterMode === 'all' && selectedCategory === 'all'}
              onPress={() => {
                setAlertFilterMode('all');
                setSelectedCategory('all');
              }}
            />
            <CategoryChip
              label={`Official Alerts (${alertsQuery.data?.length ?? 0})`}
              selected={alertFilterMode === 'official'}
              onPress={() => {
                setAlertFilterMode('official');
                setSelectedCategory('all');
              }}
            />
            <CategoryChip
              label={`Citizen Reports (${reportsQuery.data?.length ?? 0})`}
              selected={alertFilterMode === 'citizen' && selectedCategory === 'all'}
              onPress={() => {
                setAlertFilterMode('citizen');
                setSelectedCategory('all');
              }}
            />
            {CITIZEN_REPORT_CATEGORIES.map((cat) => (
              <CategoryChip
                key={cat}
                label={CITIZEN_REPORT_CATEGORY_LABELS[cat]}
                selected={alertFilterMode === 'citizen' && selectedCategory === cat}
                onPress={() => {
                  setAlertFilterMode('citizen');
                  setSelectedCategory(cat);
                }}
              />
            ))}
          </ScrollView>

          {/* Official alerts always render first */}
          {alertFilterMode !== 'citizen' && (alertsQuery.data?.length ?? 0) > 0
            ? alertsQuery.data!.map((alert) => (
                <AlertCard
                  key={alert.id}
                  title={alert.title}
                  description={alert.body}
                  categoryLabel={alert.severity}
                  localityName={alert.localitySnapshot?.name || alert.localityId}
                  timestampMs={alert.createdAt}
                  sourceLabel="Goa Connect Official"
                  isOfficial
                  severity={alert.severity}
                />
              ))
            : null}

          {/* Citizen reports */}
          {alertFilterMode !== 'official' ? (
            reportsQuery.isLoading ? (
              <LoadingSkeleton count={2} />
            ) : (reportsQuery.data?.length ?? 0) === 0 ? (
              alertFilterMode === 'citizen' || (alertsQuery.data?.length ?? 0) === 0 ? (
                <EmptyState
                  title={`No citizen reports in ${activeLocality.name}`}
                  body="Notice a pothole, water interruption, garbage pile, or broken streetlight? Submit a civic report for your neighbours."
                  actionLabel="Report a local issue"
                  onAction={() => {
                    if (!guardAction('create_citizen_report', 'Explore')) return;
                    navigation.navigate('CreateCitizenReport');
                  }}
                />
              ) : null
            ) : (
              reportsQuery.data!.map((report) => (
                <AlertCard
                  key={report.id}
                  title={report.title}
                  description={report.description}
                  categoryLabel={CITIZEN_REPORT_CATEGORY_LABELS[report.category]}
                  localityName={report.localitySnapshot?.name || 'Goa'}
                  timestampMs={report.createdAt}
                  sourceLabel={report.reporterDisplay?.displayName || 'Neighbour'}
                  isVerifiedResident={Boolean(report.reporterDisplay?.isVerifiedResident)}
                  reportStatus={report.status}
                  severity={
                    report.category === 'public_safety' || report.category === 'electricity'
                      ? 'warning'
                      : 'advisory'
                  }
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
            )
          ) : (alertsQuery.data?.length ?? 0) === 0 && !alertsQuery.isLoading ? (
            <EmptyState
              title="No active official alerts"
              body="Emergency and official civic alerts will appear here when issued."
            />
          ) : null}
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
                  {neighbour.badges?.verifiedResident ? (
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
  quickActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 4,
  },
  searchPill: {
    height: 40,
    width: 40,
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
