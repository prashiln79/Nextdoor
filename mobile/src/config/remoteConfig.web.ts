import { DEFAULT_GUEST_ACCESS_CONFIG, REMOTE_CONFIG_DEFAULTS } from "../shared";
import type { AppFeatureFlags } from './remoteConfig';

export type { AppFeatureFlags };

const DEFAULT_FLAGS: AppFeatureFlags = {
  appDisplayName: REMOTE_CONFIG_DEFAULTS.app_display_name,
  marketplaceEnabled: REMOTE_CONFIG_DEFAULTS.marketplace_enabled,
  groupsEnabled: REMOTE_CONFIG_DEFAULTS.groups_enabled,
  eventsEnabled: REMOTE_CONFIG_DEFAULTS.events_enabled,
  businessesEnabled: REMOTE_CONFIG_DEFAULTS.businesses_enabled,
  videoPostsEnabled: REMOTE_CONFIG_DEFAULTS.video_posts_enabled,
  guestAccess: { ...DEFAULT_GUEST_ACCESS_CONFIG },
};

export function getDefaultFeatureFlags(): AppFeatureFlags {
  return DEFAULT_FLAGS;
}

export function getCachedFeatureFlags(): AppFeatureFlags {
  return DEFAULT_FLAGS;
}

export async function refreshRemoteConfigFlags(): Promise<AppFeatureFlags> {
  return DEFAULT_FLAGS;
}
