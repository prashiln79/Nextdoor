import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Heart } from 'lucide-react-native';
import {
  formatINR,
  formatRelativeTime,
  getMarketplaceDiscountPercent,
  isMarketplaceListingExpired,
  type MarketplaceListing,
} from '../../shared';
import { useTheme } from '../ThemeContext';
import { CachedImage } from './CachedImage';
import { StatusPill } from './CategoryChip';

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
        ) : null}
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
        <Text style={[typography.h3, { color: colors.textPrimary, marginTop: 2 }]} numberOfLines={1}>
          {item.title}
        </Text>
        <Text style={[typography.caption, { color: colors.textSecondary, marginTop: 4 }]} numberOfLines={1}>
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
    aspectRatio: 4 / 3,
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
});
