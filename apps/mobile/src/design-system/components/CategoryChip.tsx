import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../ThemeContext';

export interface CategoryChipProps {
  label: string;
  selected?: boolean;
  onPress?: () => void;
}

export function CategoryChip({
  label,
  selected = false,
  onPress,
}: CategoryChipProps): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();

  const content = (
    <View
      style={[
        styles.chip,
        {
          backgroundColor: selected ? colors.primaryLight : colors.surface,
          borderColor: selected ? colors.primary : colors.border,
          borderRadius: radii.pill,
          paddingHorizontal: spacing.md,
          paddingVertical: 6,
        },
      ]}
    >
      <Text
        style={[
          typography.label,
          { color: selected ? colors.primaryDark : colors.textSecondary },
        ]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </View>
  );

  if (!onPress) return content;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
    >
      {content}
    </Pressable>
  );
}

export type StatusTone = 'neutral' | 'success' | 'warning' | 'error' | 'brand';

export interface StatusPillProps {
  label: string;
  tone?: StatusTone;
}

export function StatusPill({
  label,
  tone = 'neutral',
}: StatusPillProps): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();

  const toneColors = {
    neutral: { bg: colors.surfaceMuted, fg: colors.textSecondary },
    brand: { bg: colors.primaryLight, fg: colors.primaryDark },
    success: { bg: colors.primaryLight, fg: colors.success },
    warning: { bg: '#FDF5E6', fg: '#8F5F0E' },
    error: { bg: '#FDECEC', fg: colors.error },
  }[tone];

  return (
    <View
      style={[
        styles.statusPill,
        {
          backgroundColor: toneColors.bg,
          borderRadius: radii.pill,
          paddingHorizontal: spacing.sm,
          paddingVertical: 3,
        },
      ]}
    >
      <Text style={[typography.label, { color: toneColors.fg }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  statusPill: {
    alignSelf: 'flex-start',
  },
});
