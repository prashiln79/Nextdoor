import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { SupportedLanguage } from "../shared";

export type ThemePreference = 'light' | 'dark' | 'system';
export type ExploreScopePreference = 'my_locality' | 'nearby' | 'all_goa';

interface UiPrefsState {
  themePreference: ThemePreference;
  language: SupportedLanguage;
  exploreScope: ExploreScopePreference;
  isOffline: boolean;
  hasHydrated: boolean;
  setThemePreference: (pref: ThemePreference) => void;
  setLanguage: (lang: SupportedLanguage) => void;
  setExploreScope: (scope: ExploreScopePreference) => void;
  setIsOffline: (offline: boolean) => void;
  setHasHydrated: (hydrated: boolean) => void;
}

export const useUiPrefsStore = create<UiPrefsState>()(
  persist(
    (set) => ({
      themePreference: 'system',
      language: 'en',
      exploreScope: 'my_locality',
      isOffline: false,
      hasHydrated: false,
      setThemePreference: (themePreference) => set({ themePreference }),
      setLanguage: (language) => set({ language }),
      setExploreScope: (exploreScope) => set({ exploreScope }),
      setIsOffline: (isOffline) => set({ isOffline }),
      setHasHydrated: (hasHydrated) => set({ hasHydrated }),
    }),
    {
      name: '@goa-connect/ui-prefs',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({
        themePreference: state.themePreference,
        language: state.language,
        exploreScope: state.exploreScope,
      }),
      onRehydrateStorage: () => (state) => {
        state?.setHasHydrated(true);
      },
    }
  )
);
