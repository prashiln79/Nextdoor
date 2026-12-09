import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { BadgeCheck, Building2, Newspaper, ShieldCheck } from 'lucide-react-native';
import { useTheme } from '../ThemeContext';

export type BadgeKind = 'resident' | 'publisher' | 'official' | 'business';

export interface VerificationBadgeProps {
  kind: BadgeKind;
  compact?: boolean;
  label?: string;
}

const DEFAULT_LABELS: Record<BadgeKind, string> = {
  resident: 'Verified Resident',
  publisher: 'Local Publisher',
  official: 'Official Source',
  business: 'Verified Business',
};

export function VerificationBadge({
  kind,
  compact = true,
  label,
}: VerificationBadgeProps): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();

  const iconColor =
    kind === 'official' ? colors.primaryDark : colors.primary;

  const Icon =
    kind === 'publisher'
      ? Newspaper
      : kind === 'official'
        ? ShieldCheck
        : kind === 'business'
          ? Building2
          : BadgeCheck;

  if (compact) {
    return (
      <View accessibilityLabel={label ?? DEFAULT_LABELS[kind]} style={styles.compactWrap}>
        <Icon size={15} color={iconColor} strokeWidth={2} />
      </View>
    );
  }

  return (
    <View
      style={[
        styles.pill,
        {
          backgroundColor: colors.primaryLight,
          borderRadius: radii.pill,
          paddingHorizontal: spacing.sm,
          paddingVertical: 3,
        },
      ]}
    >
      <Icon size={13} color={iconColor} strokeWidth={2} />
      <Text
        style={[
          typography.label,
          { color: colors.primaryDark, marginLeft: spacing.xs },
        ]}
      >
        {label ?? DEFAULT_LABELS[kind]}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  compactWrap: {
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 4,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
  },
});
