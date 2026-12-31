import React, { useEffect, useState } from 'react';
import {
  Platform,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { useTheme } from '../ThemeContext';

const WEB_AUTOFILL_STYLE_ID = 'goa-connect-web-autofill-reset';

function ensureWebAutofillReset(bgColor: string, textColor: string): void {
  if (Platform.OS !== 'web' || typeof document === 'undefined') {
    return;
  }
  let el = document.getElementById(WEB_AUTOFILL_STYLE_ID) as HTMLStyleElement | null;
  if (!el) {
    el = document.createElement('style');
    el.id = WEB_AUTOFILL_STYLE_ID;
    document.head.appendChild(el);
  }
  el.textContent = `
    input:-webkit-autofill,
    input:-webkit-autofill:hover,
    input:-webkit-autofill:focus,
    textarea:-webkit-autofill {
      -webkit-box-shadow: 0 0 0 1000px ${bgColor} inset !important;
      -webkit-text-fill-color: ${textColor} !important;
      transition: background-color 9999s ease-out 0s;
    }
    input:focus,
    textarea:focus {
      outline: none !important;
    }
  `;
}

export interface AppInputProps extends TextInputProps {
  label?: string;
  helperText?: string;
  errorText?: string;
  leftSlot?: React.ReactNode;
  rightSlot?: React.ReactNode;
  containerStyle?: ViewStyle;
}

export function AppInput({
  label,
  helperText,
  errorText,
  leftSlot,
  rightSlot,
  containerStyle,
  style,
  multiline,
  onFocus,
  onBlur,
  ...rest
}: AppInputProps): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    ensureWebAutofillReset(colors.surface, colors.textPrimary);
  }, [colors.surface, colors.textPrimary]);

  const borderColor = errorText
    ? colors.error
    : focused
      ? colors.primary
      : colors.border;

  return (
    <View style={[styles.wrapper, containerStyle]}>
      {label ? (
        <Text
          style={[
            typography.label,
            { color: colors.textPrimary, marginBottom: spacing.xs },
          ]}
        >
          {label}
        </Text>
      ) : null}

      <View
        style={[
          styles.inputBox,
          {
            backgroundColor: colors.surface,
            borderColor,
            borderRadius: radii.md,
            paddingHorizontal: spacing.md,
            minHeight: multiline ? 96 : 46,
            alignItems: multiline ? 'flex-start' : 'center',
            paddingVertical: multiline ? spacing.sm : 0,
          },
        ]}
      >
        {leftSlot ? <View style={{ marginRight: spacing.sm }}>{leftSlot}</View> : null}
        <TextInput
          {...rest}
          multiline={multiline}
          placeholderTextColor={colors.textSecondary}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          style={[
            typography.body,
            styles.input,
            { color: colors.textPrimary },
            style,
          ]}
        />
        {rightSlot ? <View style={{ marginLeft: spacing.sm }}>{rightSlot}</View> : null}
      </View>

      {errorText ? (
        <Text
          style={[typography.caption, { color: colors.error, marginTop: spacing.xs }]}
          accessibilityLiveRegion="polite"
        >
          {errorText}
        </Text>
      ) : helperText ? (
        <Text style={[typography.caption, { color: colors.textSecondary, marginTop: spacing.xs }]}>
          {helperText}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
  },
  inputBox: {
    flexDirection: 'row',
    borderWidth: 1,
  },
  input: {
    flex: 1,
    paddingVertical: 8,
  },
});
