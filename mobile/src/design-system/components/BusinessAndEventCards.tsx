import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Award, Calendar, MapPin, ThumbsUp } from 'lucide-react-native';
import {
  formatIndianDateTime,
  isBusinessVerified,
  type BusinessProfile,
  type EventItem,
} from "../../shared";
import { useTheme } from '../ThemeContext';
import { AppButton } from './AppButton';
import { CachedImage } from './CachedImage';
import { CategoryImage } from './CategoryImage';
import { CategoryChip } from './CategoryChip';
import { UserAvatar } from './UserAvatar';
import { VerificationBadge } from './VerificationBadge';

export interface BusinessCardProps {
  business: BusinessProfile;
  recommended?: boolean;
  onPress?: () => void;
  onPressRecommend?: () => void;
}

/**
 * Reusable Phase 2 Business card with original Neighbour Recommendation branding.
 */
export function BusinessCard({
  business,
  recommended = false,
  onPress,
  onPressRecommend,
}: BusinessCardProps): React.JSX.Element {
  const { colors, radii, shadows, spacing, typography } = useTheme();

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
          padding: spacing.lg,
        },
      ]}
    >
      <View style={styles.row}>
        <UserAvatar name={business.name} uri={business.logoUrl} size="lg" />
        <View style={{ flex: 1, marginLeft: spacing.md }}>
          <View style={styles.nameRow}>
            <Text style={[typography.h3, { color: colors.textPrimary, flexShrink: 1 }]} numberOfLines={1}>
              {business.name}
            </Text>
            {isBusinessVerified(business) ? <VerificationBadge kind="business" compact /> : null}
          </View>
          <Text style={[typography.caption, { color: colors.textSecondary, marginTop: 2 }]} numberOfLines={1}>
            {business.serviceAreaText}
          </Text>
          <View style={[styles.chipRow, { marginTop: spacing.xs }]}>
            <CategoryChip label={business.category.replace(/_/g, ' ')} />
          </View>
        </View>
      </View>

      <Text
        style={[typography.bodySmall, { color: colors.textSecondary, marginTop: spacing.sm }]}
        numberOfLines={2}
      >
        {business.description}
      </Text>

      <View style={[styles.businessFooter, { marginTop: spacing.md }]}>
        <View style={styles.recCount}>
          <Award size={15} color={colors.primary} />
          <Text style={[typography.label, { color: colors.textPrimary, marginLeft: 5 }]}>
            {business.recommendationCount} recommendations
          </Text>
        </View>

        {onPressRecommend ? (
          <AppButton
            title={recommended ? 'Recommended' : 'Recommend'}
            variant={recommended ? 'primary' : 'secondary'}
            size="sm"
            leftIcon={
              <ThumbsUp
                size={14}
                color={recommended ? colors.onPrimary : colors.textPrimary}
              />
            }
            onPress={onPressRecommend}
          />
        ) : null}
      </View>
    </Pressable>
  );
}

export interface EventCardProps {
  event: EventItem;
  isGoing?: boolean;
  onPress?: () => void;
  onPressRsvp?: () => void;
}

/**
 * Reusable Phase 2 Event card modeled after clean date/venue/RSVP layout.
 */
export function EventCard({
  event,
  isGoing = false,
  onPress,
  onPressRsvp,
}: EventCardProps): React.JSX.Element {
  const { colors, radii, shadows, spacing, typography } = useTheme();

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
          overflow: 'hidden',
        },
      ]}
    >
      <CategoryImage
        uri={event.coverUrl}
        category={event.category}
        recyclingKey={event.id}
        accessibilityLabel={event.title}
        style={styles.eventCover}
      />

      <View style={{ padding: spacing.lg }}>
        <View style={styles.row}>
          <Calendar size={14} color={colors.primary} />
          <Text style={[typography.label, { color: colors.primaryDark, marginLeft: 6 }]}>
            {formatIndianDateTime(event.startAt)}
          </Text>
        </View>

        <Text style={[typography.h3, { color: colors.textPrimary, marginTop: spacing.xs }]}>
          {event.title}
        </Text>

        <View style={[styles.row, { marginTop: 4 }]}>
          <MapPin size={14} color={colors.textSecondary} />
          <Text style={[typography.caption, { color: colors.textSecondary, marginLeft: 4 }]}>
            {event.venue} · {event.localitySnapshot.name}
          </Text>
        </View>

        {onPressRsvp ? (
          <View style={{ marginTop: spacing.md }}>
            <AppButton
              title={isGoing ? 'Going' : 'Going?'}
              variant={isGoing ? 'primary' : 'secondary'}
              size="md"
              fullWidth
              onPress={onPressRsvp}
            />
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  businessFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  recCount: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  eventCover: {
    width: '100%',
    aspectRatio: 16 / 9,
  },
});
