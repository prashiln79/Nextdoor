import {
  DEFAULT_GUEST_ACCESS_CONFIG,
  REMOTE_CONFIG_DEFAULTS,
  normalizeGuestAccessConfig,
  type AppSettings,
} from '../shared';
import { getFirebaseDb } from './firebase';
import { getDoc } from './firestoreClient';
import { appDoc } from './firestorePaths';
import type { AppFeatureFlags } from './remoteConfig';

export type { AppFeatureFlags };

let cachedFlags: AppFeatureFlags = {
  appDisplayName: REMOTE_CONFIG_DEFAULTS.app_display_name,
  marketplaceEnabled: REMOTE_CONFIG_DEFAULTS.marketplace_enabled,
  groupsEnabled: REMOTE_CONFIG_DEFAULTS.groups_enabled,
  eventsEnabled: REMOTE_CONFIG_DEFAULTS.events_enabled,
  businessesEnabled: REMOTE_CONFIG_DEFAULTS.businesses_enabled,
  videoPostsEnabled: REMOTE_CONFIG_DEFAULTS.video_posts_enabled,
  guestAccess: { ...DEFAULT_GUEST_ACCESS_CONFIG },
};

const flagListeners = new Set<(flags: AppFeatureFlags) => void>();

export function getDefaultFeatureFlags(): AppFeatureFlags {
  return {
    appDisplayName: REMOTE_CONFIG_DEFAULTS.app_display_name,
    marketplaceEnabled: REMOTE_CONFIG_DEFAULTS.marketplace_enabled,
    groupsEnabled: REMOTE_CONFIG_DEFAULTS.groups_enabled,
    eventsEnabled: REMOTE_CONFIG_DEFAULTS.events_enabled,
    businessesEnabled: REMOTE_CONFIG_DEFAULTS.businesses_enabled,
    videoPostsEnabled: REMOTE_CONFIG_DEFAULTS.video_posts_enabled,
    guestAccess: { ...DEFAULT_GUEST_ACCESS_CONFIG },
  };
}

export function getCachedFeatureFlags(): AppFeatureFlags {
  return cachedFlags;
}

export function subscribeFeatureFlags(
  listener: (flags: AppFeatureFlags) => void
): () => void {
  flagListeners.add(listener);
  return () => {
    flagListeners.delete(listener);
  };
}

export async function refreshRemoteConfigFlags(): Promise<AppFeatureFlags> {
  const nextFlags: AppFeatureFlags = { ...cachedFlags };
  try {
    const snap = await getDoc(appDoc(getFirebaseDb(), 'appSettings', 'global'));
    if (snap.exists()) {
      const data = snap.data() as Partial<AppSettings>;
      if (typeof data.appDisplayName === 'string' && data.appDisplayName.trim()) {
        nextFlags.appDisplayName = data.appDisplayName.trim();
      }
      if (data.featureFlags) {
        if (typeof data.featureFlags.marketplaceEnabled === 'boolean') {
          nextFlags.marketplaceEnabled = data.featureFlags.marketplaceEnabled;
        }
        if (typeof data.featureFlags.groupsEnabled === 'boolean') {
          nextFlags.groupsEnabled = data.featureFlags.groupsEnabled;
        }
        if (typeof data.featureFlags.eventsEnabled === 'boolean') {
          nextFlags.eventsEnabled = data.featureFlags.eventsEnabled;
        }
        if (typeof data.featureFlags.businessesEnabled === 'boolean') {
          nextFlags.businessesEnabled = data.featureFlags.businessesEnabled;
        }
      }
      if (data.guestAccess) {
        nextFlags.guestAccess = normalizeGuestAccessConfig({
          ...nextFlags.guestAccess,
          ...data.guestAccess,
        });
      }
    }
  } catch {
    // Ignore when offline or unauthenticated
  }
  cachedFlags = nextFlags;
  for (const listener of flagListeners) {
    listener(cachedFlags);
  }
  return cachedFlags;
}
