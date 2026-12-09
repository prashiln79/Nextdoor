import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from 'react-native';
import { useTheme } from '../ThemeContext';

export type AppButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'destructive';
export type AppButtonSize = 'sm' | 'md' | 'lg';

export interface AppButtonProps {
  title: string;
  onPress: () => void;
  variant?: AppButtonVariant;
  size?: AppButtonSize;
  disabled?: boolean;
  loading?: boolean;
  fullWidth?: boolean;
  leftIcon?: React.ReactNode;
  style?: ViewStyle;
  accessibilityLabel?: string;
}

export function AppButton({
  title,
  onPress,
  variant = 'primary',
  size = 'md',
  disabled = false,
  loading = false,
  fullWidth = false,
  leftIcon,
  style,
  accessibilityLabel,
}: AppButtonProps): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();
  const isDisabled = disabled || loading;

  const height = size === 'sm' ? 38 : size === 'lg' ? 50 : 44;

  const palette = {
    primary: {
      bg: colors.primary,
      pressedBg: colors.primaryDark,
      text: colors.onPrimary,
      border: colors.primary,
    },
    secondary: {
      bg: colors.surfaceMuted,
      pressedBg: colors.border,
      text: colors.textPrimary,
      border: colors.surfaceMuted,
    },
    outline: {
      bg: 'transparent',
      pressedBg: colors.primaryLight,
      text: colors.primary,
      border: colors.border,
    },
    ghost: {
      bg: 'transparent',
      pressedBg: colors.surfaceMuted,
      text: colors.primary,
      border: 'transparent',
    },
    destructive: {
      bg: colors.error,
      pressedBg: colors.error,
      text: colors.onPrimary,
      border: colors.error,
    },
  }[variant];

  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      style={({ pressed }) => [
        styles.base,
        {
          minHeight: height,
          borderRadius: radii.pill,
          paddingHorizontal: size === 'sm' ? spacing.md : spacing.xl,
          backgroundColor: pressed ? palette.pressedBg : palette.bg,
          borderColor: palette.border,
          borderWidth: variant === 'outline' ? 1 : 0,
          opacity: isDisabled ? 0.55 : 1,
          alignSelf: fullWidth ? 'stretch' : 'flex-start',
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={palette.text} />
      ) : (
        <View style={styles.content}>
          {leftIcon ? <View style={{ marginRight: spacing.xs }}>{leftIcon}</View> : null}
          <Text
            style={[
              size === 'sm' ? typography.label : typography.button,
              { color: palette.text },
            ]}
            numberOfLines={1}
          >
            {title}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
