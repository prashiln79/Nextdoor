import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  Award,
  Briefcase,
  Building2,
  Calendar,
  CalendarDays,
  Church,
  Compass,
  Drama,
  Droplets,
  GraduationCap,
  HeartPulse,
  Home,
  MapPin,
  Music2,
  Sparkles,
  Store,
  ThumbsUp,
  Trophy,
  Users,
  Utensils,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react-native';
import {
  formatIndianDateTime,
  getBusinessBrandTheme,
  getEventPlaceholderTheme,
  isBusinessVerified,
  resolveBusinessCoverImage,
  resolveBusinessLogoUrl,
  resolveEventCoverUrl,
  type BusinessCategory,
  type BusinessProfile,
  type EventItem,
  type EventLucideIconName,
} from "../../shared";

const EVENT_CATEGORY_ICONS: Record<EventLucideIconName, LucideIcon> = {
  Sparkles,
  Drama,
  Trophy,
  Wrench,
  Music2,
  Users,
  Church,
  GraduationCap,
  CalendarDays,
};

const BUSINESS_CATEGORY_ICONS: Record<BusinessCategory, LucideIcon> = {
  restaurants: Utensils,
  hotels: Building2,
  shops: Store,
  electricians: Zap,
  plumbers: Droplets,
  mechanics: Wrench,
  healthcare: HeartPulse,
  travel_operators: Compass,
  local_professionals: Briefcase,
  home_services: Home,
};
import { useTheme } from '../ThemeContext';
import { AppButton } from './AppButton';
import { BusinessBrandLogo } from './BusinessBrandLogo';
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
  const brand = getBusinessBrandTheme(business.category, business.name);
  const coverUri = resolveBusinessCoverImage(business);
  const logoUri = resolveBusinessLogoUrl(business);
  const CategoryIcon = BUSINESS_CATEGORY_ICONS[business.category] ?? Store;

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
      <View
        style={[
          styles.businessCover,
          {
            backgroundColor: brand.brandId ? brand.heroStartHex : brand.tintHex,
            borderBottomColor: colors.border,
          },
        ]}
      >
        {coverUri ? (
          <CachedImage uri={coverUri} recyclingKey={business.id} style={styles.businessCoverImg} />
        ) : brand.brandId ? (
          <View style={styles.businessBrandBanner}>
            <BusinessBrandLogo theme={brand} size={38} borderRadius={10} />
            <Text style={[typography.caption, { color: brand.heroTextHex, fontWeight: '800' }]}>
              {brand.brandName ?? brand.categoryLabel}
            </Text>
          </View>
        ) : (
          <View style={styles.businessBrandBanner}>
            <CategoryIcon size={22} color={brand.accentHex} />
            <Text style={[typography.caption, { color: brand.accentHex, fontWeight: '700' }]}>
              {brand.categoryLabel}
            </Text>
          </View>
        )}
      </View>

      <View style={{ padding: spacing.lg }}>
        <View style={styles.row}>
          {logoUri ? (
            <UserAvatar name={business.name} uri={logoUri} size="lg" />
          ) : (
            <BusinessBrandLogo theme={brand} size={52} />
          )}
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
  const coverUri = resolveEventCoverUrl(event);
  const [coverFailed, setCoverFailed] = useState(false);
  useEffect(() => {
    setCoverFailed(false);
  }, [coverUri, event.id]);

  const eventTheme = getEventPlaceholderTheme(event.category, event.title, event.startAt);
  const EventIcon = EVENT_CATEGORY_ICONS[eventTheme.lucideIcon] ?? CalendarDays;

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
      {coverUri && !coverFailed ? (
        <CategoryImage
          uri={coverUri}
          category={event.category}
          recyclingKey={event.id}
          accessibilityLabel={event.title}
          onError={() => setCoverFailed(true)}
          style={styles.eventCover}
        />
      ) : (
        <View
          accessibilityLabel={`${event.title} (${eventTheme.categoryLabel})`}
          style={[
            styles.eventCover,
            styles.eventPlaceholderBanner,
            {
              backgroundColor: colors.primaryLight,
              borderBottomColor: colors.border,
            },
          ]}
        >
          {eventTheme.monthShort && eventTheme.dayNum ? (
            <View
              style={[
                styles.eventDatePill,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                },
              ]}
            >
              <View style={[styles.eventDateMonthBand, { backgroundColor: colors.primary }]}>
                <Text style={[styles.eventDateMonth, { color: colors.onPrimary }]}>
                  {eventTheme.monthShort}
                </Text>
              </View>
              <Text style={[styles.eventDateDay, { color: colors.textPrimary }]}>
                {eventTheme.dayNum}
              </Text>
            </View>
          ) : null}
          <View
            style={[
              styles.eventIconCircle,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
              },
            ]}
          >
            <EventIcon size={26} color={colors.primaryDark} strokeWidth={1.9} />
          </View>
          <View
            style={[
              styles.eventLabelPill,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
              },
            ]}
          >
            <Text style={[typography.label, { color: colors.primaryDark, fontWeight: '700' }]}>
              {eventTheme.categoryLabel}
            </Text>
          </View>
        </View>
      )}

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
  businessCover: {
    width: '100%',
    height: 98,
    borderBottomWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  businessCoverImg: {
    width: '100%',
    height: '100%',
  },
  businessBrandBanner: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  brandLogoFallback: {
    width: 52,
    height: 52,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandMonogram: {
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  eventPlaceholderBanner: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    position: 'relative',
  },
  eventIconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  eventLabelPill: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  eventDatePill: {
    position: 'absolute',
    top: 10,
    left: 10,
    minWidth: 44,
    borderRadius: 10,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
  },
  eventDateMonthBand: {
    width: '100%',
    paddingVertical: 2,
    alignItems: 'center',
  },
  eventDateMonth: {
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  eventDateDay: {
    fontSize: 15,
    fontWeight: '800',
    lineHeight: 22,
    paddingHorizontal: 6,
  },
});
