import type { ViewStyle } from 'react-native';

export interface ThemeColors {
  primary: string;
  primaryDark: string;
  primaryLight: string;
  background: string;
  surface: string;
  surfaceMuted: string;
  textPrimary: string;
  textSecondary: string;
  border: string;
  success: string;
  warning: string;
  error: string;
  onPrimary: string;
  scrim: string;
}

export const lightColors: ThemeColors = {
  primary: '#16834A',
  primaryDark: '#0D6538',
  primaryLight: '#E6F4EB',
  background: '#F6F8F6',
  surface: '#FFFFFF',
  surfaceMuted: '#EFF3EF',
  textPrimary: '#202720',
  textSecondary: '#68736B',
  border: '#E8ECE8',
  success: '#21864B',
  warning: '#D69A32',
  error: '#D94343',
  onPrimary: '#FFFFFF',
  scrim: 'rgba(20, 28, 22, 0.45)',
};

export const darkColors: ThemeColors = {
  primary: '#22A05B',
  primaryDark: '#16834A',
  primaryLight: '#163322',
  background: '#111612',
  surface: '#1B221D',
  surfaceMuted: '#242D27',
  textPrimary: '#EDF2EE',
  textSecondary: '#9CA89F',
  border: '#2B352E',
  success: '#34B269',
  warning: '#E5AB47',
  error: '#EE6060',
  onPrimary: '#FFFFFF',
  scrim: 'rgba(0, 0, 0, 0.65)',
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

export const radii = {
  sm: 8,
  md: 12,
  card: 14,
  lg: 16,
  sheet: 20,
  pill: 999,
} as const;

export const typography = {
  display: { fontSize: 26, lineHeight: 32, fontWeight: '600' as const },
  h1: { fontSize: 22, lineHeight: 28, fontWeight: '600' as const },
  h2: { fontSize: 18, lineHeight: 24, fontWeight: '600' as const },
  h3: { fontSize: 16, lineHeight: 22, fontWeight: '600' as const },
  body: { fontSize: 15, lineHeight: 22, fontWeight: '400' as const },
  bodySmall: { fontSize: 14, lineHeight: 20, fontWeight: '400' as const },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '400' as const },
  button: { fontSize: 15, lineHeight: 20, fontWeight: '600' as const },
  label: { fontSize: 12, lineHeight: 16, fontWeight: '500' as const },
};

export const shadows: Record<'subtle' | 'floating', ViewStyle> = {
  subtle: {
    elevation: 1,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
  },
  floating: {
    elevation: 4,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.12,
    shadowRadius: 8,
  },
};

export const hitSlop = { top: 8, bottom: 8, left: 8, right: 8 } as const;

export function resolveThemeColors(isDark: boolean): ThemeColors {
  return isDark ? darkColors : lightColors;
}
