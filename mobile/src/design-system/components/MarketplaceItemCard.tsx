import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { formatINR, formatRelativeTime, type MarketplaceListing } from "../../shared";
import { useTheme } from '../ThemeContext';
import { CachedImage } from './CachedImage';
import { StatusPill } from './CategoryChip';

export interface MarketplaceItemCardProps {
  item: MarketplaceListing;
  distanceLabel?: string;
  onPress?: () => void;
}

/**
 * Reusable Phase 2 Marketplace listing card matching Nextdoor's visual listing pattern.
 */
export function MarketplaceItemCard({
  item,
  distanceLabel,
  onPress,
}: MarketplaceItemCardProps): React.JSX.Element {
  const { colors, radii, shadows, spacing, typography } = useTheme();
  const coverUrl = item.media[0]?.thumbUrl ?? item.media[0]?.url;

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
        ) : null}
      </View>

      <View style={{ padding: spacing.md }}>
        <Text style={[typography.h3, { color: colors.textPrimary }]} numberOfLines={1}>
          {item.title}
        </Text>
        <Text
          style={[
            typography.bodySmall,
            { color: item.isFree ? colors.success : colors.textPrimary, fontWeight: '600', marginTop: 2 },
          ]}
        >
          {item.isFree ? 'Free' : formatINR(item.priceInr)}
        </Text>
        <Text style={[typography.caption, { color: colors.textSecondary, marginTop: 4 }]} numberOfLines={1}>
          {item.localitySnapshot.name}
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
});
