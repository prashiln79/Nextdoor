import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { SupportedLanguage } from '@goa-connect/shared';

export type ThemePreference = 'light' | 'dark' | 'system';

interface UiPrefsState {
  themePreference: ThemePreference;
  language: SupportedLanguage;
  isOffline: boolean;
  hasHydrated: boolean;
  setThemePreference: (pref: ThemePreference) => void;
  setLanguage: (lang: SupportedLanguage) => void;
  setIsOffline: (offline: boolean) => void;
  setHasHydrated: (hydrated: boolean) => void;
}

export const useUiPrefsStore = create<UiPrefsState>()(
  persist(
    (set) => ({
      themePreference: 'light',
      language: 'en',
      isOffline: false,
      hasHydrated: false,
      setThemePreference: (themePreference) => set({ themePreference }),
      setLanguage: (language) => set({ language }),
      setIsOffline: (isOffline) => set({ isOffline }),
      setHasHydrated: (hasHydrated) => set({ hasHydrated }),
    }),
    {
      name: '@goa-connect/ui-prefs',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({
        themePreference: state.themePreference,
        language: state.language,
      }),
      onRehydrateStorage: () => (state) => {
        state?.setHasHydrated(true);
      },
    }
  )
);
