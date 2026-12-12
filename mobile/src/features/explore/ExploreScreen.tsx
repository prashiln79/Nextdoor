import React, { useEffect, useState } from 'react';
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
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  Building2,
  Calendar,
  Compass,
  MapPin,
  Plus,
  Search,
  Users,
} from 'lucide-react-native';
import { CITIZEN_REPORT_CATEGORIES, type CitizenReportCategory } from '../../shared';
import { CACHE_POLICIES } from '../../cache/cachePolicies';
import { getCachedFeatureFlags, refreshRemoteConfigFlags } from '../../config/remoteConfig';
import {
  AlertCard,
  AppButton,
  CategoryChip,
  ConfirmDialog,
  EmptyState,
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
import { resolveLocalityAncestors } from '../localities/services/localityService';
import {
  fetchActiveLocalityAlerts,
  fetchCitizenReports,
} from '../reports/services/citizenReportService';
import {
  CITIZEN_REPORT_CATEGORY_LABELS,
  formatReportShareText,
} from '../reports/services/reportHelpers';
import { fetchNeighboursInLocality } from './services/exploreService';

export interface ExploreScreenProps {
  onOpenLocalityPicker?: () => void;
}

export function ExploreScreen({ onOpenLocalityPicker }: ExploreScreenProps): React.JSX.Element {
  const { colors, radii, shadows, spacing, typography } = useTheme();
  const navigation = useNavigation();
  const { firebaseUser, guardAction } = useAuth();
  const activeLocality = useLocalityStore((s) => s.activeLocality);
  const isOffline = useUiPrefsStore((s) => s.isOffline);

  const [selectedCategory, setSelectedCategory] = useState<CitizenReportCategory | 'all'>('all');
  const [ancestors, setAncestors] = useState<string[]>([
    'loc_in',
    'loc_in_ga',
    activeLocality.id,
  ]);
  const [flags, setFlags] = useState(() => getCachedFeatureFlags());
  const [phase2Dialog, setPhase2Dialog] = useState<{ title: string; body: string } | null>(null);

  useEffect(() => {
    refreshRemoteConfigFlags().then(setFlags).catch(() => undefined);
  }, []);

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

  const alertsQuery = useQuery({
    queryKey: ['localityAlerts', activeLocality.id],
    staleTime: CACHE_POLICIES.feed.staleTime,
    queryFn: () => fetchActiveLocalityAlerts(ancestors),
  });

  const reportsQuery = useQuery({
    queryKey: ['citizenReports', activeLocality.id, selectedCategory],
    staleTime: CACHE_POLICIES.feed.staleTime,
    queryFn: () =>
      fetchCitizenReports({
        localityId: activeLocality.id,
        localityAncestors: ancestors,
        category: selectedCategory,
      }),
  });

  const neighboursQuery = useQuery({
    queryKey: ['localNeighbours', activeLocality.id, firebaseUser?.uid],
    staleTime: CACHE_POLICIES.profile.staleTime,
    queryFn: () => fetchNeighboursInLocality(activeLocality.id, firebaseUser?.uid),
  });

  const handleRefresh = async () => {
    await Promise.all([
      alertsQuery.refetch(),
      reportsQuery.refetch(),
      neighboursQuery.refetch(),
    ]);
  };

  const phase2Cards = [
    {
      title: 'Neighbourhood Groups',
      subtitle: 'Village forums, apartments, sports & cycling clubs',
      icon: Users,
      enabled: flags.groupsEnabled,
      phaseLabel: flags.groupsEnabled ? 'Active' : 'Phase 2',
      dialogTitle: 'Neighbourhood Groups arrive in Phase 2',
      dialogBody:
        'Public and private village groups launch in Phase 2 using Remote Config without changing navigation.',
    },
    {
      title: 'Local Events',
      subtitle: 'Festivals, Gram Sabha meetings, workshops & tournaments',
      icon: Calendar,
      enabled: flags.eventsEnabled,
      phaseLabel: flags.eventsEnabled ? 'Active' : 'Phase 2',
      dialogTitle: 'Local Events launch in Phase 2',
      dialogBody:
        'Community events and RSVPs are feature-flagged and roll out next after MVP civic feeds.',
    },
    {
      title: 'Goa Local Businesses',
      subtitle: 'Trusted tradespeople, shops, clinics & resident recommendations',
      icon: Building2,
      enabled: flags.businessesEnabled,
      phaseLabel: flags.businessesEnabled ? 'Active' : 'Phase 2',
      dialogTitle: 'Local Business Directory opens in Phase 2',
      dialogBody:
        'Verified local business profiles and neighbour recommendations unlock via feature flag in Phase 2.',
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
            refreshing={alertsQuery.isRefetching || reportsQuery.isRefetching}
            onRefresh={() => {
              void handleRefresh();
            }}
            tintColor={colors.primary}
          />
        }
      >
        {/* Locality Banner + Quick Actions */}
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
                Explore {activeLocality.name}
              </Text>
              <Text style={[typography.caption, { color: colors.textSecondary }]}>
                Discover local civic reports, safety alerts, and neighbours without GPS tracking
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
                onPress={() => navigation.navigate('CreateCitizenReport')}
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
              accessibilityLabel="Search posts and people"
            >
              <Search size={18} color={colors.textPrimary} />
            </Pressable>
          </View>
        </View>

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
                Citizen Issues & Civic Reports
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

        {/* Phase 2 Flagged Modules */}
        <View style={{ gap: spacing.sm }}>
          <Text style={[typography.h3, { color: colors.textPrimary }]}>
            Community Directory Modules
          </Text>
          {phase2Cards.map((item) => {
            const Icon = item.icon;
            return (
              <Pressable
                key={item.title}
                onPress={() => {
                  if (item.enabled && !guardAction('create_event_or_group', 'Explore')) return;
                  setPhase2Dialog({ title: item.dialogTitle, body: item.dialogBody });
                }}
                style={[
                  styles.card,
                  shadows.subtle,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                    borderRadius: radii.card,
                    padding: spacing.lg,
                  },
                ]}
              >
                <View style={[styles.iconBox, { backgroundColor: colors.primaryLight }]}>
                  <Icon size={20} color={colors.primary} />
                </View>
                <View style={{ flex: 1, marginLeft: spacing.md }}>
                  <View style={styles.cardTop}>
                    <Text style={[typography.h3, { color: colors.textPrimary, flex: 1 }]}>
                      {item.title}
                    </Text>
                    <StatusPill
                      label={item.phaseLabel}
                      tone={item.enabled ? 'success' : 'neutral'}
                    />
                  </View>
                  <Text style={[typography.caption, { color: colors.textSecondary, marginTop: 4 }]}>
                    {item.subtitle}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>

      <ConfirmDialog
        visible={Boolean(phase2Dialog)}
        title={phase2Dialog?.title ?? ''}
        body={phase2Dialog?.body ?? ''}
        confirmLabel="Got it"
        cancelLabel="Close"
        onConfirm={() => setPhase2Dialog(null)}
        onCancel={() => setPhase2Dialog(null)}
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
  neighbourCard: {
    width: 140,
    borderWidth: 1,
    alignItems: 'center',
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
  },
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
});
