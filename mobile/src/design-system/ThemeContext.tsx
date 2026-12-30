import React, { createContext, useContext, useMemo } from 'react';
import { useColorScheme } from 'react-native';
import { useUiPrefsStore, type ThemePreference } from '../store/uiPrefsStore';
import {
  radii,
  resolveThemeColors,
  shadows,
  spacing,
  typography,
  type ThemeColors,
} from './tokens';

export interface AppTheme {
  isDark: boolean;
  preference: ThemePreference;
  colors: ThemeColors;
  spacing: typeof spacing;
  radii: typeof radii;
  typography: typeof typography;
  shadows: typeof shadows;
}

const ThemeContext = createContext<AppTheme>({
  isDark: false,
  preference: 'system',
  colors: resolveThemeColors(false),
  spacing,
  radii,
  typography,
  shadows,
});

export function ThemeProvider({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  const systemScheme = useColorScheme();
  const preference = useUiPrefsStore((s) => s.themePreference);

  const value = useMemo<AppTheme>(() => {
    const isDark =
      preference === 'dark' || (preference === 'system' && systemScheme === 'dark');
    return {
      isDark,
      preference,
      colors: resolveThemeColors(isDark),
      spacing,
      radii,
      typography,
      shadows,
    };
  }, [preference, systemScheme]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): AppTheme {
  return useContext(ThemeContext);
}
