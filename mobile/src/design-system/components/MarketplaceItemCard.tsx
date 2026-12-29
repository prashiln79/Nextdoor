import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  Armchair,
  Car,
  Dumbbell,
  Gift,
  Heart,
  Home,
  Laptop,
  ShoppingBag,
  Sprout,
  WashingMachine,
  type LucideIcon,
} from 'lucide-react-native';
import {
  formatINR,
  formatRelativeTime,
  getMarketplaceDiscountPercent,
  isMarketplaceListingExpired,
  type MarketplaceCategory,
  type MarketplaceListing,
} from '../../shared';
import { useTheme } from '../ThemeContext';
import { CachedImage } from './CachedImage';
import { StatusPill } from './CategoryChip';

const CATEGORY_PLACEHOLDER_META: Record<
  MarketplaceCategory,
  { bg: string; fg: string; label: string; Icon: LucideIcon }
> = {
  furniture: { bg: '#FEF3C7', fg: '#B45309', label: 'Furniture', Icon: Armchair },
  electronics: { bg: '#DBEAFE', fg: '#1D4ED8', label: 'Electronics', Icon: Laptop },
  vehicles: { bg: '#E0E7FF', fg: '#4338CA', label: 'Vehicles', Icon: Car },
  home_appliances: { bg: '#E0F2FE', fg: '#0369A1', label: 'Appliances', Icon: WashingMachine },
  household: { bg: '#FFE4E6', fg: '#BE123C', label: 'Household', Icon: Home },
  gardening: { bg: '#DCFCE7', fg: '#15803D', label: 'Gardening', Icon: Sprout },
  sports_equipment: { bg: '#FFEDD5', fg: '#C2410C', label: 'Sports', Icon: Dumbbell },
  free_items: { bg: '#D1FAE5', fg: '#047857', label: 'Free Item', Icon: Gift },
};

export function MarketplaceListingPlaceholder({
  category,
  isFree,
  size = 'card',
}: {
  category: MarketplaceCategory | string;
  isFree?: boolean;
  size?: 'card' | 'hero';
}): React.JSX.Element {
  const meta =
    (isFree ? CATEGORY_PLACEHOLDER_META.free_items : undefined) ??
    CATEGORY_PLACEHOLDER_META[category as MarketplaceCategory] ?? {
      bg: '#F1F5F9',
      fg: '#475569',
      label: String(category || 'Listing').replace(/_/g, ' '),
      Icon: ShoppingBag,
    };
  const Icon = meta.Icon;
  const iconSize = size === 'hero' ? 42 : 30;
  const bubbleSize = size === 'hero' ? 78 : 54;

  return (
    <View style={[styles.placeholderWrap, { backgroundColor: meta.bg }]}>
      <View
        style={[
          styles.placeholderBubble,
          { width: bubbleSize, height: bubbleSize, borderRadius: bubbleSize / 2 },
        ]}
      >
        <Icon size={iconSize} color={meta.fg} />
      </View>
      <Text
        style={[
          styles.placeholderLabel,
          { color: meta.fg, fontSize: size === 'hero' ? 14 : 11 },
        ]}
        numberOfLines={1}
      >
        {meta.label}
      </Text>
    </View>
  );
}

export interface MarketplaceItemCardProps {
  item: MarketplaceListing;
  distanceLabel?: string;
  saved?: boolean;
  onToggleSave?: () => void;
  onPress?: () => void;
}

/**
 * Reusable Marketplace listing card matching Nextdoor's INR & km product card pattern.
 */
export function MarketplaceItemCard({
  item,
  distanceLabel,
  saved = false,
  onToggleSave,
  onPress,
}: MarketplaceItemCardProps): React.JSX.Element {
  const { colors, radii, shadows, spacing, typography } = useTheme();
  const mediaList = item.media ?? [];
  const coverUrl = mediaList[0]?.thumbUrl ?? mediaList[0]?.url;
  const discountPct = getMarketplaceDiscountPercent(item);
  const expired = isMarketplaceListingExpired(item);

  return (
    <Pressable
      onPress={onPress}
      style={[
        styles.card,
        shadows.subtle,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
          borderRadius: radii.card,
        },
      ]}
    >
      <View style={[styles.imageWrap, { backgroundColor: colors.surfaceMuted }]}>
        {coverUrl ? (
          <CachedImage uri={coverUrl} recyclingKey={item.id} style={styles.image} />
        ) : (
          <MarketplaceListingPlaceholder category={item.category} isFree={item.isFree} size="card" />
        )}
        {item.isFree ? (
          <View style={styles.freeBadge}>
            <StatusPill label="Free" tone="success" />
          </View>
        ) : discountPct > 0 ? (
          <View style={styles.freeBadge}>
            <StatusPill label={`${discountPct}% OFF`} tone="warning" />
          </View>
        ) : null}
        {expired || item.status !== 'active' ? (
          <View style={styles.statusBadge}>
            <StatusPill
              label={(expired ? 'expired' : item.status).toUpperCase()}
              tone={expired ? 'warning' : 'neutral'}
            />
          </View>
        ) : null}
      </View>

      <View style={{ padding: spacing.md }}>
        <View style={styles.priceRow}>
          <View style={styles.priceTextRow}>
            <Text
              style={[
                typography.bodySmall,
                { color: item.isFree ? colors.success : colors.textPrimary, fontWeight: '700' },
              ]}
            >
              {item.isFree ? 'Free' : formatINR(item.priceInr)}
            </Text>
            {discountPct > 0 && item.originalPriceInr ? (
              <Text
                style={[
                  typography.caption,
                  { color: colors.textSecondary, textDecorationLine: 'line-through', marginLeft: 4 },
                ]}
              >
                {formatINR(item.originalPriceInr)}
              </Text>
            ) : null}
          </View>
          {onToggleSave ? (
            <Pressable onPress={onToggleSave} hitSlop={8}>
              <Heart
                size={16}
                color={saved ? colors.error : colors.textSecondary}
                fill={saved ? colors.error : 'transparent'}
              />
            </Pressable>
          ) : null}
        </View>
        <Text
          style={{
            fontSize: 17,
            lineHeight: 23,
            fontWeight: '600',
            color: colors.textPrimary,
            marginTop: 4,
          }}
          numberOfLines={2}
        >
          {item.title}
        </Text>
        <Text style={[typography.bodySmall, { color: colors.textSecondary, marginTop: 4 }]} numberOfLines={1}>
          {item.condition ? `${item.condition.replace(/_/g, ' ')} · ` : ''}
          {item.localitySnapshot?.name ?? 'Goa'}
          {distanceLabel ? ` · ${distanceLabel}` : ` · ${formatRelativeTime(item.createdAt)}`}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    overflow: 'hidden',
    flex: 1,
  },
  imageWrap: {
    width: '100%',
    aspectRatio: 1,
    position: 'relative',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  freeBadge: {
    position: 'absolute',
    top: 8,
    left: 8,
  },
  statusBadge: {
    position: 'absolute',
    top: 8,
    right: 8,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  priceTextRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    flexShrink: 1,
  },
  placeholderWrap: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  placeholderBubble: {
    backgroundColor: 'rgba(255,255,255,0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeholderLabel: {
    fontWeight: '700',
    letterSpacing: 0.2,
  },
});
