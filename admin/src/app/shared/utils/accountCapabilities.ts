import {
  REMOTE_CONFIG_DEFAULTS,
  type AccountStatus,
  type AuthAccountState,
  type RestrictedActionKind,
} from '../constants/enums';
import type { GuestAccessConfig } from '../types/models';

export const DEFAULT_GUEST_ACCESS_CONFIG: GuestAccessConfig = {
  guestAccessEnabled: REMOTE_CONFIG_DEFAULTS.guest_access_enabled,
  allowGuestLocalitySelection: REMOTE_CONFIG_DEFAULTS.guest_can_select_locality,
  allowGuestFollowLocalities: REMOTE_CONFIG_DEFAULTS.guest_can_follow_localities,
  allowGuestContentReports: REMOTE_CONFIG_DEFAULTS.guest_can_report_content,
  allowGuestPostCreate: REMOTE_CONFIG_DEFAULTS.guest_can_post,
  allowGuestMediaUpload: REMOTE_CONFIG_DEFAULTS.guest_can_upload_media,
  allowGuestComment: REMOTE_CONFIG_DEFAULTS.guest_can_comment,
  allowGuestLike: REMOTE_CONFIG_DEFAULTS.guest_can_like,
  allowGuestBookmark: REMOTE_CONFIG_DEFAULTS.guest_can_bookmark,
  allowGuestFollowUsers: REMOTE_CONFIG_DEFAULTS.guest_can_follow_users,
  allowGuestJoinNeighbourhood: REMOTE_CONFIG_DEFAULTS.guest_can_join_neighbourhood,
  allowGuestCreateCitizenReport: REMOTE_CONFIG_DEFAULTS.guest_can_create_citizen_report,
  allowGuestEventsAndGroups: REMOTE_CONFIG_DEFAULTS.guest_can_events_and_groups,
  allowGuestMarketplace: REMOTE_CONFIG_DEFAULTS.guest_can_marketplace,
  maxGuestReportsPerHour: REMOTE_CONFIG_DEFAULTS.guest_max_reports_per_hour,
  maxGuestFollowedLocalities: REMOTE_CONFIG_DEFAULTS.guest_max_followed_localities,
};

export function normalizeGuestAccessConfig(
  partial?: Partial<GuestAccessConfig> | null
): GuestAccessConfig {
  return {
    ...DEFAULT_GUEST_ACCESS_CONFIG,
    ...(partial ?? {}),
    maxGuestReportsPerHour: Math.max(
      1,
      Math.min(100, Number(partial?.maxGuestReportsPerHour ?? DEFAULT_GUEST_ACCESS_CONFIG.maxGuestReportsPerHour))
    ),
    maxGuestFollowedLocalities: Math.max(
      1,
      Math.min(15, Number(partial?.maxGuestFollowedLocalities ?? DEFAULT_GUEST_ACCESS_CONFIG.maxGuestFollowedLocalities))
    ),
  };
}

export interface ResolveAccountStateInput {
  isAuthenticated: boolean;
  isAnonymous: boolean;
  emailVerified: boolean;
  providerIds: readonly string[];
  verifiedResident: boolean;
  accountStatus: AccountStatus;
}

export function resolveAuthAccountState(input: ResolveAccountStateInput): AuthAccountState {
  if (input.accountStatus === 'suspended' || input.accountStatus === 'deleted') {
    return 'SUSPENDED';
  }
  if (!input.isAuthenticated || input.isAnonymous) {
    return 'GUEST';
  }
  if (input.verifiedResident === true) {
    return 'VERIFIED_MEMBER';
  }
  const hasPasswordProvider = input.providerIds.includes('password');
  const hasTrustedExternalProvider =
    input.providerIds.includes('google.com') || input.providerIds.includes('phone');
  if (hasPasswordProvider && !hasTrustedExternalProvider && !input.emailVerified) {
    return 'EMAIL_UNVERIFIED';
  }
  return 'REGISTERED';
}

export type AccountCapabilityMap = Record<RestrictedActionKind, boolean>;

export function resolveUserCapabilities(
  accountState: AuthAccountState,
  rawConfig?: Partial<GuestAccessConfig> | null
): AccountCapabilityMap {
  const config = normalizeGuestAccessConfig(rawConfig);

  if (accountState === 'SUSPENDED') {
    return {
      create_post: false,
      upload_media: false,
      comment: false,
      like: false,
      bookmark: false,
      follow_user: false,
      join_locality: false,
      verify_resident: false,
      create_citizen_report: false,
      create_event_or_group: false,
      marketplace: false,
      report_content: false,
      select_locality: false,
      follow_locality: false,
    };
  }

  if (accountState === 'GUEST') {
    return {
      create_post: config.allowGuestPostCreate,
      upload_media: config.allowGuestMediaUpload,
      comment: config.allowGuestComment,
      like: config.allowGuestLike,
      bookmark: config.allowGuestBookmark,
      follow_user: config.allowGuestFollowUsers,
      join_locality: config.allowGuestJoinNeighbourhood,
      verify_resident: false,
      create_citizen_report: config.allowGuestCreateCitizenReport,
      create_event_or_group: config.allowGuestEventsAndGroups,
      marketplace: config.allowGuestMarketplace,
      report_content: config.allowGuestContentReports,
      select_locality: config.allowGuestLocalitySelection,
      follow_locality: config.allowGuestFollowLocalities,
    };
  }

  return {
    create_post: true,
    upload_media: true,
    comment: true,
    like: true,
    bookmark: true,
    follow_user: true,
    join_locality: true,
    verify_resident: true,
    create_citizen_report: true,
    create_event_or_group: true,
    marketplace: true,
    report_content: true,
    select_locality: true,
    follow_locality: true,
  };
}
