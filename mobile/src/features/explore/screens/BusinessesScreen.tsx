import React from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { Building2 } from 'lucide-react-native';
import { CACHE_POLICIES } from '../../../cache/cachePolicies';
import { useFeatureFlags } from '../../../config/useFeatureFlags';
import {
  BusinessCard,
  EmptyState,
  LoadingSkeleton,
  useTheme,
} from '../../../design-system';
import { useLocalityStore } from '../../../store/localityStore';
import { getSeedLocalityAncestors } from '../../localities/services/localityService';
import { fetchBusinessesForLocality } from '../services/exploreService';

export function BusinessesScreen(): React.JSX.Element {
  const { colors, spacing, typography } = useTheme();
  const flags = useFeatureFlags();
  const activeLocality = useLocalityStore((s) => s.activeLocality);
  const ancestors = getSeedLocalityAncestors(activeLocality.id);

  const businessesQuery = useQuery({
    queryKey: ['businesses', activeLocality.id],
    enabled: flags.businessesEnabled,
    staleTime: CACHE_POLICIES.feed.staleTime,
    queryFn: () => fetchBusinessesForLocality(activeLocality.id, ancestors),
  });

  if (!flags.businessesEnabled) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background, padding: spacing.lg, justifyContent: 'center' }]}>
        <EmptyState
          title="Goa Local Businesses (Phase 2)"
          body="This module is currently disabled in featureFlags. Enable businessesEnabled in Admin Settings or Remote Config to unlock it."
          icon={<Building2 size={24} color={colors.primary} />}
        />
      </View>
    );
  }

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={{ padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxxl }}
      refreshControl={
        <RefreshControl
          refreshing={businessesQuery.isRefetching}
          onRefresh={() => void businessesQuery.refetch()}
          tintColor={colors.primary}
        />
      }
    >
      <Text style={[typography.h2, { color: colors.textPrimary }]}>
        Local Businesses · {activeLocality.name}
      </Text>
      {businessesQuery.isLoading ? (
        <LoadingSkeleton count={3} />
      ) : (businessesQuery.data?.length ?? 0) === 0 ? (
        <EmptyState
          title={`No businesses listed in ${activeLocality.name}`}
          body="Verified local shops, tradespeople, and clinics in your area will appear here."
          icon={<Building2 size={24} color={colors.primary} />}
        />
      ) : (
        businessesQuery.data!.map((business) => (
          <BusinessCard key={business.id} business={business} />
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
});
