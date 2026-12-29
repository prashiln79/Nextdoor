import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  AlertTriangle,
  Bell,
  MapPin,
  MessageCircle,
  Share2,
  ShieldAlert,
} from 'lucide-react-native';
import {
  formatRelativeTime,
  type AlertSeverity,
  type CitizenReportStatus,
} from "../../shared";
import { useTheme } from '../ThemeContext';
import { hitSlop } from '../tokens';
import { StatusPill, type StatusTone } from './CategoryChip';
import { VerificationBadge } from './VerificationBadge';

const REPORT_STATUS_META: Record<
  CitizenReportStatus,
  { label: string; tone: StatusTone }
> = {
  submitted: { label: 'Submitted', tone: 'neutral' },
  under_review: { label: 'Under Review', tone: 'warning' },
  verified: { label: 'Verified', tone: 'brand' },
  forwarded_to_authority: { label: 'Forwarded', tone: 'brand' },
  action_taken: { label: 'Action Taken', tone: 'brand' },
  resolved: { label: 'Resolved', tone: 'success' },
  rejected: { label: 'Rejected', tone: 'error' },
};

export interface AlertCardProps {
  title: string;
  description: string;
  categoryLabel: string;
  localityName: string;
  timestampMs: number;
  sourceLabel: string;
  isOfficial?: boolean;
  isVerifiedResident?: boolean;
  reportStatus?: CitizenReportStatus;
  severity?: AlertSeverity;
  showZonePreview?: boolean;
  subscribed?: boolean;
  commentCount?: number;
  onPressCard?: () => void;
  onPressSubscribe?: () => void;
  onPressComment?: () => void;
  onPressShare?: () => void;
}

export function AlertCard({
  title,
  description,
  categoryLabel,
  localityName,
  timestampMs,
  sourceLabel,
  isOfficial = false,
  isVerifiedResident = false,
  reportStatus,
  severity = 'warning',
  showZonePreview = false,
  subscribed = false,
  commentCount = 0,
  onPressCard,
  onPressSubscribe,
  onPressComment,
  onPressShare,
}: AlertCardProps): React.JSX.Element {
  const { colors, radii, shadows, spacing, typography } = useTheme();

  const statusMeta = reportStatus
    ? REPORT_STATUS_META[reportStatus]
    : severity === 'emergency'
      ? { label: 'Emergency', tone: 'error' as StatusTone }
      : { label: 'Live Alert', tone: 'warning' as StatusTone };

  const zoneBg =
    severity === 'emergency'
      ? '#FCECEC'
      : isOfficial
        ? colors.primaryLight
        : '#FDF5E6';
  const pinColor =
    severity === 'emergency'
      ? colors.error
      : isOfficial
        ? colors.primary
        : colors.warning;

  return (
    <Pressable
      onPress={onPressCard}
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
      {showZonePreview ? (
        <View style={[styles.zoneHeader, { backgroundColor: zoneBg }]}>
          <View style={[styles.zonePin, { backgroundColor: colors.surface, borderColor: pinColor }]}>
            {isOfficial ? (
              <ShieldAlert size={20} color={pinColor} strokeWidth={2} />
            ) : (
              <AlertTriangle size={20} color={pinColor} strokeWidth={2} />
            )}
          </View>
          <View style={[styles.zoneLabel, { backgroundColor: colors.surface, borderRadius: radii.pill }]}>
            <MapPin size={12} color={colors.textSecondary} />
            <Text style={[typography.caption, { color: colors.textPrimary, marginLeft: 4 }]}>
              {localityName} zone
            </Text>
          </View>
        </View>
      ) : null}

      <View style={{ padding: spacing.lg }}>
        <View style={styles.titleRow}>
          <Text
            style={[typography.caption, { color: pinColor, fontWeight: '600', flex: 1 }]}
            numberOfLines={1}
          >
            {categoryLabel}
          </Text>
          <StatusPill label={statusMeta.label} tone={statusMeta.tone} />
        </View>

        <Text
          style={[typography.h2, { color: colors.textPrimary, marginTop: spacing.xs }]}
          numberOfLines={2}
        >
          {title}
        </Text>

        <Text
          style={[typography.body, { color: colors.textPrimary, marginTop: spacing.sm }]}
          numberOfLines={4}
        >
          {description}
        </Text>

        <View style={[styles.sourceRow, { marginTop: spacing.md }]}>
          <Text style={[typography.caption, { color: colors.textPrimary, fontWeight: '600' }]}>
            {sourceLabel}
          </Text>
          {isOfficial ? (
            <VerificationBadge kind="official" compact />
          ) : isVerifiedResident ? (
            <VerificationBadge kind="resident" compact />
          ) : null}
          <Text style={[typography.caption, { color: colors.textSecondary, marginLeft: spacing.xs }]}>
            · {localityName} · {formatRelativeTime(timestampMs)}
          </Text>
        </View>

        {!isOfficial ? (
          <View
            style={[
              styles.disclaimerBox,
              {
                backgroundColor: colors.background,
                borderRadius: radii.sm,
                paddingHorizontal: spacing.sm,
                paddingVertical: 6,
                marginTop: spacing.sm,
              },
            ]}
          >
            <Text style={[typography.caption, { color: colors.textSecondary }]}>
              Community report — does not confirm official government receipt.
            </Text>
          </View>
        ) : null}

        <View style={[styles.footer, { marginTop: spacing.md }]}>
          <View style={[styles.leftFooter, { gap: spacing.sm }]}>
            {onPressSubscribe ? (
              <Pressable
                onPress={onPressSubscribe}
                hitSlop={hitSlop}
                style={[
                  styles.pillAction,
                  {
                    backgroundColor: subscribed ? colors.primaryLight : colors.surfaceMuted,
                    borderRadius: radii.pill,
                  },
                ]}
              >
                <Bell
                  size={15}
                  color={subscribed ? colors.primaryDark : colors.textPrimary}
                />
                <Text
                  style={[
                    typography.label,
                    {
                      color: subscribed ? colors.primaryDark : colors.textPrimary,
                      marginLeft: 5,
                    },
                  ]}
                >
                  {subscribed ? 'Following updates' : 'Follow updates'}
                </Text>
              </Pressable>
            ) : null}

            {onPressComment ? (
              <Pressable
                onPress={onPressComment}
                hitSlop={hitSlop}
                style={[
                  styles.pillAction,
                  { backgroundColor: colors.surfaceMuted, borderRadius: radii.pill },
                ]}
              >
                <MessageCircle size={15} color={colors.textPrimary} />
                <Text style={[typography.label, { color: colors.textPrimary, marginLeft: 5 }]}>
                  {commentCount}
                </Text>
              </Pressable>
            ) : null}
          </View>

          {onPressShare ? (
            <Pressable
              onPress={onPressShare}
              hitSlop={hitSlop}
              style={[styles.circleAction, { backgroundColor: colors.surfaceMuted }]}
            >
              <Share2 size={15} color={colors.textPrimary} />
            </Pressable>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    overflow: 'hidden',
  },
  zoneHeader: {
    height: 112,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  zonePin: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoneLabel: {
    position: 'absolute',
    bottom: 8,
    left: 12,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  sourceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  disclaimerBox: {},
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  leftFooter: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  pillAction: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 40,
  },
  circleAction: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
