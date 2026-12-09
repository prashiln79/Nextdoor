import {
  fetchAndActivate,
  getBoolean,
  getString,
} from '@react-native-firebase/remote-config';
import { REMOTE_CONFIG_DEFAULTS } from '@goa-connect/shared';
import { getFirebaseRemoteConfig } from './firebase';

export interface AppFeatureFlags {
  appDisplayName: string;
  marketplaceEnabled: boolean;
  groupsEnabled: boolean;
  eventsEnabled: boolean;
  businessesEnabled: boolean;
  videoPostsEnabled: boolean;
}

let cachedFlags: AppFeatureFlags = {
  appDisplayName: REMOTE_CONFIG_DEFAULTS.app_display_name,
  marketplaceEnabled: REMOTE_CONFIG_DEFAULTS.marketplace_enabled,
  groupsEnabled: REMOTE_CONFIG_DEFAULTS.groups_enabled,
  eventsEnabled: REMOTE_CONFIG_DEFAULTS.events_enabled,
  businessesEnabled: REMOTE_CONFIG_DEFAULTS.businesses_enabled,
  videoPostsEnabled: REMOTE_CONFIG_DEFAULTS.video_posts_enabled,
};

export function getDefaultFeatureFlags(): AppFeatureFlags {
  return {
    appDisplayName: REMOTE_CONFIG_DEFAULTS.app_display_name,
    marketplaceEnabled: REMOTE_CONFIG_DEFAULTS.marketplace_enabled,
    groupsEnabled: REMOTE_CONFIG_DEFAULTS.groups_enabled,
    eventsEnabled: REMOTE_CONFIG_DEFAULTS.events_enabled,
    businessesEnabled: REMOTE_CONFIG_DEFAULTS.businesses_enabled,
    videoPostsEnabled: REMOTE_CONFIG_DEFAULTS.video_posts_enabled,
  };
}

export function getCachedFeatureFlags(): AppFeatureFlags {
  return cachedFlags;
}

export async function refreshRemoteConfigFlags(): Promise<AppFeatureFlags> {
  try {
    const rc = getFirebaseRemoteConfig();
    rc.defaultConfig = { ...REMOTE_CONFIG_DEFAULTS };
    rc.settings = {
      minimumFetchIntervalMillis: __DEV__ ? 60_000 : 3_600_000,
      fetchTimeoutMillis: 10_000,
    };
    await fetchAndActivate(rc);

    cachedFlags = {
      appDisplayName:
        getString(rc, 'app_display_name') || REMOTE_CONFIG_DEFAULTS.app_display_name,
      marketplaceEnabled: getBoolean(rc, 'marketplace_enabled'),
      groupsEnabled: getBoolean(rc, 'groups_enabled'),
      eventsEnabled: getBoolean(rc, 'events_enabled'),
      businessesEnabled: getBoolean(rc, 'businesses_enabled'),
      videoPostsEnabled: getBoolean(rc, 'video_posts_enabled'),
    };
  } catch {
    // Keep safe defaults when offline or unconfigured locally
  }
  return cachedFlags;
}
