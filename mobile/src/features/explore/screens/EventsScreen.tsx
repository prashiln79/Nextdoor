import React from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { Calendar } from 'lucide-react-native';
import { CACHE_POLICIES } from '../../../cache/cachePolicies';
import { useFeatureFlags } from '../../../config/useFeatureFlags';
import {
  EmptyState,
  EventCard,
  LoadingSkeleton,
  useTheme,
} from '../../../design-system';
import { useLocalityStore } from '../../../store/localityStore';
import { getSeedLocalityAncestors } from '../../localities/services/localityService';
import { fetchEventsForLocality } from '../services/exploreService';

export function EventsScreen(): React.JSX.Element {
  const { colors, spacing, typography } = useTheme();
  const flags = useFeatureFlags();
  const activeLocality = useLocalityStore((s) => s.activeLocality);
  const ancestors = getSeedLocalityAncestors(activeLocality.id);

  const eventsQuery = useQuery({
    queryKey: ['events', activeLocality.id],
    enabled: flags.eventsEnabled,
    staleTime: CACHE_POLICIES.feed.staleTime,
    queryFn: () => fetchEventsForLocality(activeLocality.id, ancestors),
  });

  if (!flags.eventsEnabled) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background, padding: spacing.lg, justifyContent: 'center' }]}>
        <EmptyState
          title="Local Events (Phase 2)"
          body="This module is currently disabled in featureFlags. Enable eventsEnabled in Admin Settings or Remote Config to unlock it."
          icon={<Calendar size={24} color={colors.primary} />}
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
          refreshing={eventsQuery.isRefetching}
          onRefresh={() => void eventsQuery.refetch()}
          tintColor={colors.primary}
        />
      }
    >
      <Text style={[typography.h2, { color: colors.textPrimary }]}>
        Events in {activeLocality.name}
      </Text>
      {eventsQuery.isLoading ? (
        <LoadingSkeleton count={3} />
      ) : (eventsQuery.data?.length ?? 0) === 0 ? (
        <EmptyState
          title={`No upcoming events in ${activeLocality.name}`}
          body="Community events, festivals, and Gram Sabha meetings will appear here once published."
          icon={<Calendar size={24} color={colors.primary} />}
        />
      ) : (
        eventsQuery.data!.map((event) => <EventCard key={event.id} event={event} />)
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
});
