import React, { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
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
  Heart,
  HeartPulse,
  Home,
  Landmark,
  MapPin,
  Music2,
  Palette,
  ShieldCheck,
  Sparkles,
  Star,
  Store,
  ThumbsUp,
  Trees,
  Trophy,
  Users,
  Utensils,
  Waves,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react-native';
import {
  formatBusinessRatingText,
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
  beaches: Waves,
  parks_zoos: Trees,
  heritage_landmarks: Landmark,
  museums_culture: Palette,
  public_services: ShieldCheck,
};
import { useTheme } from '../ThemeContext';
import { AppButton } from './AppButton';
import { BusinessBrandLogo } from './BusinessBrandLogo';
import { CachedImage } from './CachedImage';
import { CategoryImage } from './CategoryImage';
import { CategoryChip } from './CategoryChip';
import { PLACEHOLDER_COVER_ASSETS } from './placeholderAssets';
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
  const placeholderCover = brand.coverAssetPath
    ? PLACEHOLDER_COVER_ASSETS[brand.coverAssetPath]
    : undefined;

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
            backgroundColor: brand.brandId ? brand.bgHex : colors.primaryLight,
            borderBottomColor: colors.border,
          },
        ]}
      >
        {coverUri ? (
          <CachedImage uri={coverUri} recyclingKey={business.id} style={styles.businessCoverImg} />
        ) : (
          <>
            {placeholderCover ? (
              <Image source={placeholderCover} style={styles.businessCoverArt} resizeMode="cover" />
            ) : null}
            <View style={styles.businessBannerOverlay}>
              <View
                style={[
                  styles.businessCategoryTag,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                  },
                ]}
              >
                <CategoryIcon size={13} color={colors.primaryDark} />
                <Text style={[typography.caption, { color: colors.primaryDark, fontWeight: '700' }]}>
                  {brand.categoryLabel}
                </Text>
              </View>
            </View>
          </>
        )}
      </View>

      <View style={styles.businessOverlapRow}>
        <View
          style={[
            styles.businessLogoFrame,
            {
              backgroundColor: colors.surface,
              borderColor: colors.surface,
            },
          ]}
        >
          {logoUri ? (
            <UserAvatar name={business.name} uri={logoUri} size="lg" />
          ) : (
            <BusinessBrandLogo theme={brand} size={52} borderRadius={12} />
          )}
        </View>
      </View>

      <View style={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.lg, paddingTop: spacing.xs }}>
        <View style={styles.nameRow}>
          <Text style={[typography.h2, { color: colors.textPrimary, flexShrink: 1 }]} numberOfLines={2}>
            {business.name}
          </Text>
          {isBusinessVerified(business) ? <VerificationBadge kind="business" compact /> : null}
        </View>
        <Text style={[typography.bodySmall, { color: colors.textSecondary, marginTop: 2 }]} numberOfLines={1}>
          {brand.categoryLabel} · {business.localitySnapshot?.name || business.serviceAreaText}
        </Text>

        {business.description ? (
          <Text
            style={[typography.bodySmall, { color: colors.textPrimary, marginTop: spacing.sm }]}
            numberOfLines={2}
          >
            {business.description}
          </Text>
        ) : null}

        <View style={[styles.businessFooter, { marginTop: spacing.md }]}>
          <View style={styles.businessBadgeRow}>
            {business.recommendationCount > 0 ? (
              <View
                style={[
                  styles.favePill,
                  {
                    backgroundColor: colors.primaryLight,
                  },
                ]}
              >
                <Heart size={13} color={colors.primary} fill={colors.primary} />
                <Text style={[typography.caption, { color: colors.primaryDark, marginLeft: 5, fontWeight: '600' }]}>
                  {business.recommendationCount} {business.recommendationCount === 1 ? 'Fave' : 'Faves'}
                </Text>
              </View>
            ) : null}
            {(() => {
              const rText = formatBusinessRatingText(business);
              if (!rText) return null;
              return (
                <View style={[styles.favePill, { backgroundColor: '#FEF3C7' }]}>
                  <Star size={12} color="#D97706" fill="#D97706" />
                  <Text style={[typography.label, { color: '#92400E', marginLeft: 4, fontWeight: '700' }]}>
                    {rText}
                  </Text>
                </View>
              );
            })()}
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
  const eventPlaceholder = PLACEHOLDER_COVER_ASSETS[eventTheme.coverAssetPath];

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
          {eventPlaceholder ? (
            <Image source={eventPlaceholder} style={styles.eventPlaceholderArt} resizeMode="cover" />
          ) : null}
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
              styles.eventLabelPill,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
              },
            ]}
          >
            <EventIcon size={13} color={colors.primaryDark} strokeWidth={2} />
            <Text style={[typography.label, { color: colors.primaryDark, fontWeight: '700' }]}>
              {eventTheme.categoryLabel}
            </Text>
          </View>
        </View>
      )}

      <View style={{ padding: spacing.lg }}>
        <View style={styles.row}>
          <Calendar size={14} color={colors.primary} />
          <Text style={[typography.bodySmall, { color: colors.primaryDark, fontWeight: '600', marginLeft: 6 }]}>
            {formatIndianDateTime(event.startAt)}
          </Text>
        </View>

        <Text style={[typography.h2, { color: colors.textPrimary, marginTop: spacing.xs }]}>
          {event.title}
        </Text>

        <View style={[styles.row, { marginTop: 6 }]}>
          <MapPin size={14} color={colors.textSecondary} />
          <Text style={[typography.bodySmall, { color: colors.textSecondary, marginLeft: 4, flexShrink: 1 }]} numberOfLines={1}>
            {event.venue} · {event.localitySnapshot?.name || 'Goa'}
          </Text>
        </View>

        {event.description ? (
          <Text
            style={[typography.bodySmall, { color: colors.textSecondary, marginTop: spacing.sm }]}
            numberOfLines={2}
          >
            {event.description}
          </Text>
        ) : null}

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
    aspectRatio: 4 / 3,
  },
  businessCover: {
    position: 'relative',
    width: '100%',
    aspectRatio: 4 / 3,
    borderBottomWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    alignItems: 'flex-end',
    justifyContent: 'flex-start',
  },
  businessCoverImg: {
    width: '100%',
    height: '100%',
  },
  businessCoverArt: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    width: '100%',
    height: '100%',
  },
  businessBannerOverlay: {
    padding: 10,
    zIndex: 1,
  },
  businessCategoryTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  businessOverlapRow: {
    paddingHorizontal: 16,
    marginTop: -28,
    zIndex: 2,
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  businessLogoFrame: {
    borderRadius: 15,
    borderWidth: 2,
    padding: 1,
    elevation: 2,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 3,
  },
  favePill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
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
    alignItems: 'flex-start',
    justifyContent: 'flex-end',
    borderBottomWidth: StyleSheet.hairlineWidth,
    position: 'relative',
  },
  eventPlaceholderArt: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    width: '100%',
    height: '100%',
  },
  eventLabelPill: {
    zIndex: 1,
    margin: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  eventDatePill: {
    position: 'absolute',
    zIndex: 1,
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
  businessBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    flexShrink: 1,
  },
});
