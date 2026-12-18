import React from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import {
  Gift,
  MapPin,
  ShieldCheck,
  ShoppingBag,
  Tag,
} from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { CACHE_POLICIES } from '../../cache/cachePolicies';
import {
  AppButton,
  CategoryChip,
  EmptyState,
  LoadingSkeleton,
  MarketplaceItemCard,
  StatusPill,
  useTheme,
} from '../../design-system';
import { useAuth } from '../auth/context/AuthContext';
import { fetchMarketplaceListingsForLocality } from '../explore/services/exploreService';
import { getSeedLocalityAncestors } from '../localities/services/localityService';
import { useLocalityStore } from '../../store/localityStore';

const PREVIEW_CATEGORIES = [
  'Furniture',
  'Electronics',
  'Vehicles',
  'Home appliances',
  'Household items',
  'Gardening',
  'Free items',
] as const;

export interface MarketplaceScreenProps {
  /**
   * Driven by Firebase Remote Config (`marketplace_enabled`).
   * Remains `false` throughout Phase 1 so Tab 4 ships cleanly without backend listings.
   */
  marketplaceEnabled: boolean;
}

export function MarketplaceScreen({
  marketplaceEnabled,
}: MarketplaceScreenProps): React.JSX.Element {
  const { colors, radii, shadows, spacing, typography } = useTheme();
  const { t } = useTranslation();
  const { capabilities, guardAction } = useAuth();
  const activeLocality = useLocalityStore((s) => s.activeLocality);
  const ancestors = getSeedLocalityAncestors(activeLocality.id);

  const listingsQuery = useQuery({
    queryKey: ['marketplaceListings', activeLocality.id],
    enabled: marketplaceEnabled,
    staleTime: CACHE_POLICIES.feed.staleTime,
    queryFn: () => fetchMarketplaceListingsForLocality(activeLocality.id, ancestors),
  });

  if (marketplaceEnabled) {
    if (!capabilities.marketplace) {
      return (
        <View style={[styles.container, { backgroundColor: colors.background, padding: spacing.lg, justifyContent: 'center', gap: spacing.md }]}>
          <EmptyState
            title={`Marketplace in ${activeLocality.name}`}
            body="Create an account to buy, sell, or give away items in your locality."
            icon={<ShoppingBag size={24} color={colors.primary} />}
          />
          <AppButton
            title="Upgrade Account to Access Marketplace"
            fullWidth
            onPress={() => void guardAction('marketplace', 'Marketplace')}
          />
        </View>
      );
    }
    return (
      <ScrollView
        style={[styles.container, { backgroundColor: colors.background }]}
        contentContainerStyle={{ padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxxl + 40 }}
        refreshControl={
          <RefreshControl
            refreshing={listingsQuery.isRefetching}
            onRefresh={() => void listingsQuery.refetch()}
            tintColor={colors.primary}
          />
        }
      >
        <Text style={[typography.h2, { color: colors.textPrimary }]}>
          Marketplace · {activeLocality.name}
        </Text>
        {listingsQuery.isLoading ? (
          <LoadingSkeleton count={3} />
        ) : (listingsQuery.data?.length ?? 0) === 0 ? (
          <EmptyState
            title={`Marketplace in ${activeLocality.name}`}
            body="Listings will appear here once neighbours publish items in your locality."
            icon={<ShoppingBag size={24} color={colors.primary} />}
          />
        ) : (
          <View style={styles.grid}>
            {listingsQuery.data!.map((item) => (
              <View key={item.id} style={styles.gridItem}>
                <MarketplaceItemCard item={item} />
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    );
  }

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={{
        padding: spacing.lg,
        paddingBottom: spacing.xxxl + 40,
        gap: spacing.lg,
      }}
    >
      {/* Hero Banner Card */}
      <View
        style={[
          styles.heroCard,
          shadows.subtle,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
            borderRadius: radii.lg,
            padding: spacing.xl,
          },
        ]}
      >
        <View style={styles.topRow}>
          <View style={[styles.heroIcon, { backgroundColor: colors.primaryLight }]}>
            <ShoppingBag size={26} color={colors.primary} strokeWidth={1.85} />
          </View>
          <StatusPill label={t('marketplace.comingSoonBadge')} tone="brand" />
        </View>

        <Text style={[typography.h1, { color: colors.textPrimary, marginTop: spacing.md }]}>
          {t('marketplace.title')}
        </Text>
        <Text style={[typography.body, { color: colors.textSecondary, marginTop: spacing.xs }]}>
          {t('marketplace.subtitle', { locality: activeLocality.name })}
        </Text>

        {/* Category preview chips */}
        <View style={[styles.chipsWrap, { marginTop: spacing.lg }]}>
          {PREVIEW_CATEGORIES.map((cat) => (
            <CategoryChip key={cat} label={cat} />
          ))}
        </View>
      </View>

      {/* What to expect card */}
      <View
        style={[
          styles.infoCard,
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
        <Text style={[typography.h3, { color: colors.textPrimary }]}>
          {t('marketplace.notifyTitle')}
        </Text>

        <View style={styles.featureRow}>
          <View style={[styles.featureIcon, { backgroundColor: colors.primaryLight }]}>
            <Tag size={17} color={colors.primary} />
          </View>
          <Text style={[typography.bodySmall, { color: colors.textPrimary, flex: 1 }]}>
            {t('marketplace.features.zeroCommission')}
          </Text>
        </View>

        <View style={styles.featureRow}>
          <View style={[styles.featureIcon, { backgroundColor: colors.primaryLight }]}>
            <Gift size={17} color={colors.primary} />
          </View>
          <Text style={[typography.bodySmall, { color: colors.textPrimary, flex: 1 }]}>
            {t('marketplace.features.freeItems')}
          </Text>
        </View>

        <View style={styles.featureRow}>
          <View style={[styles.featureIcon, { backgroundColor: colors.primaryLight }]}>
            <ShieldCheck size={17} color={colors.primary} />
          </View>
          <Text style={[typography.bodySmall, { color: colors.textPrimary, flex: 1 }]}>
            {t('marketplace.features.localSafety')}
          </Text>
        </View>
      </View>

      {/* Privacy & location note */}
      <View
        style={[
          styles.noteCard,
          {
            backgroundColor: colors.primaryLight,
            borderRadius: radii.md,
            padding: spacing.md,
          },
        ]}
      >
        <MapPin size={16} color={colors.primaryDark} />
        <Text style={[typography.caption, { color: colors.primaryDark, flex: 1, marginLeft: spacing.sm }]}>
          Browsing {activeLocality.name}. Precise home addresses are never shown on listings.
        </Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  gridItem: {
    width: '48%',
  },
  heroCard: {
    borderWidth: 1,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  heroIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  infoCard: {
    borderWidth: 1,
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  featureIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  noteCard: {
    flexDirection: 'row',
    alignItems: 'center',
  },
});
