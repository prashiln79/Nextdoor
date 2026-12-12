import {
  fetchAndActivate,
  getBoolean,
  getNumber,
  getString,
} from '@react-native-firebase/remote-config';
import {
  DEFAULT_GUEST_ACCESS_CONFIG,
  REMOTE_CONFIG_DEFAULTS,
  normalizeGuestAccessConfig,
  type GuestAccessConfig,
} from '../shared';
import { getFirebaseRemoteConfig } from './firebase';

export interface AppFeatureFlags {
  appDisplayName: string;
  marketplaceEnabled: boolean;
  groupsEnabled: boolean;
  eventsEnabled: boolean;
  businessesEnabled: boolean;
  videoPostsEnabled: boolean;
  guestAccess: GuestAccessConfig;
}

let cachedFlags: AppFeatureFlags = {
  appDisplayName: REMOTE_CONFIG_DEFAULTS.app_display_name,
  marketplaceEnabled: REMOTE_CONFIG_DEFAULTS.marketplace_enabled,
  groupsEnabled: REMOTE_CONFIG_DEFAULTS.groups_enabled,
  eventsEnabled: REMOTE_CONFIG_DEFAULTS.events_enabled,
  businessesEnabled: REMOTE_CONFIG_DEFAULTS.businesses_enabled,
  videoPostsEnabled: REMOTE_CONFIG_DEFAULTS.video_posts_enabled,
  guestAccess: { ...DEFAULT_GUEST_ACCESS_CONFIG },
};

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
      guestAccess: normalizeGuestAccessConfig({
        guestAccessEnabled: getBoolean(rc, 'guest_access_enabled'),
        allowGuestLocalitySelection: getBoolean(rc, 'guest_can_select_locality'),
        allowGuestFollowLocalities: getBoolean(rc, 'guest_can_follow_localities'),
        allowGuestContentReports: getBoolean(rc, 'guest_can_report_content'),
        allowGuestPostCreate: getBoolean(rc, 'guest_can_post'),
        allowGuestMediaUpload: getBoolean(rc, 'guest_can_upload_media'),
        allowGuestComment: getBoolean(rc, 'guest_can_comment'),
        allowGuestLike: getBoolean(rc, 'guest_can_like'),
        allowGuestBookmark: getBoolean(rc, 'guest_can_bookmark'),
        allowGuestFollowUsers: getBoolean(rc, 'guest_can_follow_users'),
        allowGuestJoinNeighbourhood: getBoolean(rc, 'guest_can_join_neighbourhood'),
        allowGuestCreateCitizenReport: getBoolean(rc, 'guest_can_create_citizen_report'),
        allowGuestEventsAndGroups: getBoolean(rc, 'guest_can_events_and_groups'),
        allowGuestMarketplace: getBoolean(rc, 'guest_can_marketplace'),
        maxGuestReportsPerHour: getNumber(rc, 'guest_max_reports_per_hour'),
        maxGuestFollowedLocalities: getNumber(rc, 'guest_max_followed_localities'),
      }),
    };
  } catch {
    // Keep safe defaults when offline or unconfigured locally
  }
  return cachedFlags;
}
