import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../ThemeContext';
import type { FeedTabFilter } from '../../store/localityStore';

export interface FeedFilterOption {
  key: FeedTabFilter;
  label: string;
}

const DEFAULT_OPTIONS: readonly FeedFilterOption[] = [
  { key: 'for_you', label: 'For You' },
  { key: 'nearby', label: 'Nearby' },
  { key: 'following', label: 'Following' },
  { key: 'latest', label: 'Latest' },
  { key: 'my_locality', label: 'My Locality' },
];

export interface FeedFilterProps {
  selected: FeedTabFilter;
  onSelect: (filter: FeedTabFilter) => void;
  options?: readonly FeedFilterOption[];
}

export function FeedFilter({
  selected,
  onSelect,
  options = DEFAULT_OPTIONS,
}: FeedFilterProps): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();

  return (
    <View
      style={[
        styles.wrapper,
        { backgroundColor: colors.surface, borderBottomColor: colors.border },
      ]}
    >
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{
          paddingHorizontal: spacing.lg,
          paddingVertical: spacing.sm,
          gap: spacing.sm,
        }}
      >
        {options.map((opt) => {
          const isActive = opt.key === selected;
          return (
            <Pressable
              key={opt.key}
              onPress={() => onSelect(opt.key)}
              accessibilityRole="tab"
              accessibilityState={{ selected: isActive }}
              style={[
                styles.pill,
                {
                  backgroundColor: isActive ? colors.primary : colors.surfaceMuted,
                  borderRadius: radii.pill,
                  paddingHorizontal: spacing.md,
                  paddingVertical: 7,
                },
              ]}
            >
              <Text
                style={[
                  typography.label,
                  {
                    color: isActive ? colors.onPrimary : colors.textPrimary,
                    fontWeight: isActive ? '600' : '500',
                  },
                ]}
              >
                {opt.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    borderBottomWidth: 1,
  },
  pill: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
