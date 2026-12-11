import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../ThemeContext';
import { CachedImage } from './CachedImage';

export type AvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

const SIZE_MAP: Record<AvatarSize, number> = {
  xs: 24,
  sm: 32,
  md: 40,
  lg: 52,
  xl: 72,
};

export interface UserAvatarProps {
  name: string;
  uri?: string | null;
  size?: AvatarSize;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0]?.[0] ?? '';
  const second = parts.length > 1 ? parts[parts.length - 1]?.[0] ?? '' : '';
  return `${first}${second}`.toUpperCase();
}

export function UserAvatar({
  name,
  uri,
  size = 'md',
}: UserAvatarProps): React.JSX.Element {
  const { colors } = useTheme();
  const dim = SIZE_MAP[size];
  const fontSize = Math.max(11, Math.round(dim * 0.38));

  if (uri) {
    return (
      <CachedImage
        uri={uri}
        accessibilityLabel={`${name} avatar`}
        recyclingKey={uri}
        style={[
          styles.avatar,
          {
            width: dim,
            height: dim,
            borderRadius: dim / 2,
            backgroundColor: colors.surfaceMuted,
            borderColor: colors.border,
          },
        ]}
      />
    );
  }

  return (
    <View
      accessibilityLabel={`${name} avatar`}
      style={[
        styles.fallback,
        {
          width: dim,
          height: dim,
          borderRadius: dim / 2,
          backgroundColor: colors.primaryLight,
          borderColor: colors.border,
        },
      ]}
    >
      <Text style={{ fontSize, fontWeight: '600', color: colors.primaryDark }}>
        {getInitials(name)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  avatar: {
    borderWidth: StyleSheet.hairlineWidth,
  },
  fallback: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
});
