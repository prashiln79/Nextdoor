import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import {
  GOA_LOCALITIES_SEED,
  buildLocalitySnapshot,
  type LocalitySnapshot,
} from '@goa-connect/shared';

const seedById = new Map(GOA_LOCALITIES_SEED.map((loc) => [loc.id, loc]));
const defaultPanaji = seedById.get('loc_in_ga_ng_tiswadi_panaji')!;

export const DEFAULT_LOCALITY_SNAPSHOT: LocalitySnapshot = buildLocalitySnapshot(
  defaultPanaji,
  seedById
);

export type FeedTabFilter = 'for_you' | 'nearby' | 'following' | 'latest' | 'my_locality';

interface LocalityState {
  homeLocality: LocalitySnapshot | null;
  activeLocality: LocalitySnapshot;
  followedLocalities: LocalitySnapshot[];
  activeFeedFilter: FeedTabFilter;
  setHomeLocality: (loc: LocalitySnapshot) => void;
  setActiveLocality: (loc: LocalitySnapshot) => void;
  setFollowedLocalities: (locs: LocalitySnapshot[]) => void;
  toggleFollowLocality: (loc: LocalitySnapshot) => void;
  setActiveFeedFilter: (filter: FeedTabFilter) => void;
  resetLocalityState: () => void;
}

export const useLocalityStore = create<LocalityState>()(
  persist(
    (set, get) => ({
      homeLocality: DEFAULT_LOCALITY_SNAPSHOT,
      activeLocality: DEFAULT_LOCALITY_SNAPSHOT,
      followedLocalities: [DEFAULT_LOCALITY_SNAPSHOT],
      activeFeedFilter: 'for_you',

      setHomeLocality: (homeLocality) =>
        set((state) => ({
          homeLocality,
          activeLocality: state.activeLocality || homeLocality,
        })),

      setActiveLocality: (activeLocality) => set({ activeLocality }),

      setFollowedLocalities: (followedLocalities) => set({ followedLocalities }),

      toggleFollowLocality: (loc) => {
        const exists = get().followedLocalities.some((item) => item.id === loc.id);
        set((state) => ({
          followedLocalities: exists
            ? state.followedLocalities.filter((item) => item.id !== loc.id)
            : [...state.followedLocalities, loc],
        }));
      },

      setActiveFeedFilter: (activeFeedFilter) => set({ activeFeedFilter }),

      resetLocalityState: () =>
        set({
          homeLocality: null,
          activeLocality: DEFAULT_LOCALITY_SNAPSHOT,
          followedLocalities: [],
          activeFeedFilter: 'for_you',
        }),
    }),
    {
      name: '@goa-connect/locality-state',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({
        homeLocality: state.homeLocality,
        activeLocality: state.activeLocality,
        followedLocalities: state.followedLocalities,
      }),
    }
  )
);
