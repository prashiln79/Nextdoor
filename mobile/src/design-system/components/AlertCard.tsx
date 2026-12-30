import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  AlertTriangle,
  Bell,
  ChevronDown,
  ChevronUp,
  Info,
  MapPin,
  MessageCircle,
  Share2,
  ShieldAlert,
} from 'lucide-react-native';
import {
  GOA_LOCALITIES_SEED,
  formatRelativeTime,
  resolveCanonicalLocalityId,
  type AlertSeverity,
  type CitizenReportStatus,
} from '../../shared';
import { useTheme } from '../ThemeContext';
import { hitSlop } from '../tokens';
import { StatusPill, type StatusTone } from './CategoryChip';
import { VerificationBadge } from './VerificationBadge';

const LOCALITY_NAME_BY_ID = new Map(
  GOA_LOCALITIES_SEED.map((loc) => [loc.id, loc.name])
);

function formatReadableLocality(raw: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return 'Goa';
  if (!trimmed.startsWith('loc_')) return trimmed;
  const canonical = resolveCanonicalLocalityId(trimmed);
  return (
    LOCALITY_NAME_BY_ID.get(canonical) ??
    LOCALITY_NAME_BY_ID.get(trimmed) ??
    trimmed
      .replace(/^loc_in_ga_/, '')
      .replace(/^(ng|sg|kv)_/, '')
      .replace(/_/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase())
  );
}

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
  subscribed = false,
  commentCount = 0,
  onPressCard,
  onPressSubscribe,
  onPressComment,
  onPressShare,
}: AlertCardProps): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();
  const [expanded, setExpanded] = useState(false);

  const readableLocality = formatReadableLocality(localityName);

  const severityMeta =
    severity === 'emergency'
      ? { label: 'Emergency', accent: '#DC2626', Icon: ShieldAlert }
      : severity === 'warning'
        ? { label: 'Warning', accent: '#D97706', Icon: AlertTriangle }
        : { label: 'Information', accent: '#2563EB', Icon: Info };

  const SeverityIcon = severityMeta.Icon;

  const statusMeta = reportStatus
    ? REPORT_STATUS_META[reportStatus]
    : severity === 'emergency'
      ? { label: 'Live Alert', tone: 'error' as StatusTone }
      : severity === 'warning'
        ? { label: 'Live Alert', tone: 'warning' as StatusTone }
        : { label: categoryLabel || 'Advisory', tone: 'brand' as StatusTone };

  const hasFooter = Boolean(onPressSubscribe || onPressComment || onPressShare);

  return (
    <Pressable
      onPress={onPressCard}
      disabled={!onPressCard}
      accessibilityRole={onPressCard ? 'button' : undefined}
      accessibilityLabel={`${severityMeta.label}: ${title}`}
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
          borderLeftColor: severityMeta.accent,
          borderRadius: 14,
          padding: 14,
          opacity: pressed && onPressCard ? 0.96 : 1,
        },
      ]}
    >
      {/* Row 1: Compact severity icon + label + status pill + time */}
      <View style={styles.topRow}>
        <View style={styles.severityLeft}>
          <SeverityIcon size={15} color={severityMeta.accent} strokeWidth={2.2} />
          <Text
            style={{
              fontSize: 12.5,
              fontWeight: '700',
              color: severityMeta.accent,
            }}
            numberOfLines={1}
          >
            {reportStatus ? categoryLabel : severityMeta.label}
          </Text>
          <StatusPill label={statusMeta.label} tone={statusMeta.tone} />
        </View>
        <Text style={[typography.caption, { color: colors.textSecondary, fontSize: 12 }]}>
          {formatRelativeTime(timestampMs)}
        </Text>
      </View>

      {/* Row 2: Headline (17px semibold, max 2 lines) */}
      <Text
        style={{
          fontSize: 17,
          lineHeight: 23,
          fontWeight: '600',
          color: colors.textPrimary,
          marginTop: 6,
        }}
        numberOfLines={2}
      >
        {title}
      </Text>

      {/* Row 3: Collapsible description */}
      {description ? (
        <View style={{ marginTop: 4 }}>
          {expanded ? (
            <Text
              style={{
                fontSize: 14.5,
                lineHeight: 21,
                fontWeight: '400',
                color: colors.textSecondary,
              }}
            >
              {description}
            </Text>
          ) : null}
          <Pressable
            onPress={(e) => {
              e.stopPropagation();
              setExpanded((prev) => !prev);
            }}
            hitSlop={hitSlop}
            accessibilityRole="button"
            accessibilityLabel={expanded ? 'Hide alert details' : 'Show alert details'}
            style={styles.collapseToggle}
          >
            <Text
              style={{
                fontSize: 12.5,
                fontWeight: '600',
                color: colors.primary,
              }}
            >
              {expanded ? 'Hide details' : 'Show details'}
            </Text>
            {expanded ? (
              <ChevronUp size={14} color={colors.primary} />
            ) : (
              <ChevronDown size={14} color={colors.primary} />
            )}
          </Pressable>
        </View>
      ) : null}

      {/* Row 4: Human-readable affected locality + official source indicator */}
      <View style={[styles.metaRow, { marginTop: 8 }]}>
        <View style={styles.localityInline}>
          <MapPin size={12.5} color={colors.textSecondary} />
          <Text
            style={{
              fontSize: 12.5,
              fontWeight: '600',
              color: colors.textPrimary,
              flexShrink: 1,
            }}
            numberOfLines={1}
          >
            {readableLocality}
          </Text>
        </View>
        <Text style={{ fontSize: 12.5, color: colors.textSecondary }}>·</Text>
        <View style={styles.sourceInline}>
          <Text
            style={{ fontSize: 12.5, color: colors.textSecondary, flexShrink: 1 }}
            numberOfLines={1}
          >
            {sourceLabel}
          </Text>
          {isOfficial ? (
            <VerificationBadge kind="official" compact />
          ) : isVerifiedResident ? (
            <VerificationBadge kind="resident" compact />
          ) : null}
        </View>
      </View>

      {/* Subtle disclaimer for citizen reports */}
      {!isOfficial ? (
        <Text
          style={{
            fontSize: 12,
            color: colors.textSecondary,
            marginTop: 6,
            fontStyle: 'italic',
          }}
        >
          Community report — does not confirm official government receipt.
        </Text>
      ) : null}

      {/* Row 5: Optional compact actions */}
      {hasFooter ? (
        <View
          style={[
            styles.footer,
            {
              borderTopColor: colors.border,
              marginTop: 10,
              paddingTop: 8,
            },
          ]}
        >
          <View style={styles.leftFooter}>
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
                  size={14}
                  color={subscribed ? colors.primaryDark : colors.textPrimary}
                />
                <Text
                  style={{
                    fontSize: 12.5,
                    fontWeight: '600',
                    color: subscribed ? colors.primaryDark : colors.textPrimary,
                    marginLeft: 5,
                  }}
                >
                  {subscribed ? 'Following' : 'Follow updates'}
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
                <MessageCircle size={14} color={colors.textPrimary} />
                <Text
                  style={{
                    fontSize: 12.5,
                    fontWeight: '600',
                    color: colors.textPrimary,
                    marginLeft: 5,
                  }}
                >
                  {commentCount}
                </Text>
              </Pressable>
            ) : null}
          </View>

          <View style={styles.rightFooter}>
            {onPressCard ? (
              <Text style={{ fontSize: 12.5, fontWeight: '600', color: colors.primary, marginRight: spacing.xs }}>
                View details
              </Text>
            ) : null}
            {onPressShare ? (
              <Pressable
                onPress={onPressShare}
                hitSlop={hitSlop}
                accessibilityRole="button"
                accessibilityLabel="Share alert"
                style={[styles.circleAction, { backgroundColor: colors.surfaceMuted }]}
              >
                <Share2 size={14} color={colors.textPrimary} />
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderLeftWidth: 3.5,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  severityLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
    flexWrap: 'wrap',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 5,
  },
  localityInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    flexShrink: 1,
  },
  collapseToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 3,
    marginTop: 4,
    paddingVertical: 2,
  },
  sourceInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 1,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  leftFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rightFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pillAction: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 11,
    paddingVertical: 6,
    minHeight: 34,
  },
  circleAction: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
