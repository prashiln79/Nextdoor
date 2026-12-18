import React from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { Users } from 'lucide-react-native';
import { CACHE_POLICIES } from '../../../cache/cachePolicies';
import { useFeatureFlags } from '../../../config/useFeatureFlags';
import {
  EmptyState,
  LoadingSkeleton,
  StatusPill,
  useTheme,
} from '../../../design-system';
import { useLocalityStore } from '../../../store/localityStore';
import { getSeedLocalityAncestors } from '../../localities/services/localityService';
import { fetchGroupsForLocality } from '../services/exploreService';

export function GroupsScreen(): React.JSX.Element {
  const { colors, radii, shadows, spacing, typography } = useTheme();
  const flags = useFeatureFlags();
  const activeLocality = useLocalityStore((s) => s.activeLocality);
  const ancestors = getSeedLocalityAncestors(activeLocality.id);

  const groupsQuery = useQuery({
    queryKey: ['groups', activeLocality.id],
    enabled: flags.groupsEnabled,
    staleTime: CACHE_POLICIES.feed.staleTime,
    queryFn: () => fetchGroupsForLocality(activeLocality.id, ancestors),
  });

  if (!flags.groupsEnabled) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background, padding: spacing.lg, justifyContent: 'center' }]}>
        <EmptyState
          title="Neighbourhood Groups (Phase 2)"
          body="This module is currently disabled in featureFlags. Enable groupsEnabled in Admin Settings or Remote Config to unlock it."
          icon={<Users size={24} color={colors.primary} />}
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
          refreshing={groupsQuery.isRefetching}
          onRefresh={() => void groupsQuery.refetch()}
          tintColor={colors.primary}
        />
      }
    >
      <Text style={[typography.h2, { color: colors.textPrimary }]}>
        Groups in {activeLocality.name}
      </Text>
      {groupsQuery.isLoading ? (
        <LoadingSkeleton count={3} />
      ) : (groupsQuery.data?.length ?? 0) === 0 ? (
        <EmptyState
          title={`No active groups in ${activeLocality.name} yet`}
          body="Public neighbourhood groups for your village, ward, or taluka will appear here once created."
          icon={<Users size={24} color={colors.primary} />}
        />
      ) : (
        groupsQuery.data!.map((group) => (
          <View
            key={group.id}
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
            <View style={styles.rowBetween}>
              <Text style={[typography.h3, { color: colors.textPrimary, flex: 1 }]}>
                {group.name}
              </Text>
              <StatusPill label={group.category} tone="brand" />
            </View>
            <Text style={[typography.bodySmall, { color: colors.textSecondary, marginTop: 4 }]}>
              {group.description}
            </Text>
            <Text style={[typography.caption, { color: colors.textSecondary, marginTop: 8 }]}>
              {group.localitySnapshot.name} · {group.memberCount} members
            </Text>
          </View>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  card: { borderWidth: 1 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
});
