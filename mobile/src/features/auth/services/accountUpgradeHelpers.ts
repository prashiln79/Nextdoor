import type {
  Locality,
  LocalitySnapshot,
  NotificationPreferences,
  SupportedLanguage,
  UserPrivate,
  UserPublic,
} from '../../../shared';

export interface AccountConflictInfo {
  kind: 'credential_conflict';
  provider: 'google' | 'password';
  email: string | null;
  guestUid: string;
  unsyncedOutboxCount: number;
  hasCustomGuestData: boolean;
  googleIdToken?: string;
  guestDisplayName: string;
  guestHomeLocality: LocalitySnapshot | null;
  guestFollowedLocalities: LocalitySnapshot[];
  guestPreferredLanguage: SupportedLanguage;
  guestNotificationPrefs: NotificationPreferences;
}

export type AccountLinkOutcome =
  | {
      status: 'linked';
      uid: string;
      emailVerified: boolean;
      verificationEmailSent: boolean;
      providers: string[];
    }
  | {
      status: 'cancelled';
    }
  | {
      status: 'conflict';
      conflict: AccountConflictInfo;
    };

export function extractAuthErrorCode(err: unknown): string {
  const e = err as { code?: string | number; message?: string } | null | undefined;
  if (typeof e?.code === 'string' && e.code.trim()) {
    return e.code.trim();
  }
  const msg = typeof e?.message === 'string' ? e.message : '';
  const match = /\[([^\]]+)\]/.exec(msg);
  return match?.[1]?.trim() || 'unknown';
}

export function isCredentialConflictErrorCode(code: string): boolean {
  return (
    code === 'auth/credential-already-in-use' ||
    code === 'auth/email-already-in-use'
  );
}

export function isGuestPlaceholderDisplayName(name: string | null | undefined): boolean {
  const norm = (name ?? '').trim().toLowerCase();
  return !norm || norm === 'goa neighbour' || norm === 'guest neighbour' || norm === 'neighbour';
}

/**
 * Computes safe, non-destructive public/private profile updates after `linkWithCredential`.
 * Strictly preserves `uid`, `homeLocalityId`, `homeLocalitySnapshot`, engagement counters,
 * server `role`, `badges`, and `accountStatus`.
 */
export function buildLinkedAccountProfilePatch(params: {
  existingPublic: UserPublic;
  existingPrivate: UserPrivate;
  linkedEmail: string | null;
  linkedPhone: string | null;
  linkedDisplayName?: string | null;
  linkedPhotoUrl?: string | null;
  providerIds: readonly string[];
  emailVerified: boolean;
  verifiedResident: boolean;
  nowMs?: number;
}): {
  publicPatch: Partial<UserPublic>;
  privatePatch: Partial<UserPrivate>;
} {
  const now = params.nowMs ?? Date.now();
  const cleanName = params.linkedDisplayName?.trim();
  const nextDisplayName =
    cleanName &&
    cleanName.length >= 2 &&
    isGuestPlaceholderDisplayName(params.existingPublic.displayName)
      ? cleanName.slice(0, 50)
      : params.existingPublic.displayName;

  const nextAvatarUrl =
    !params.existingPublic.avatarUrl && params.linkedPhotoUrl
      ? params.linkedPhotoUrl
      : params.existingPublic.avatarUrl;

  const hasTrustedProvider =
    params.providerIds.includes('google.com') || params.providerIds.includes('phone');
  const nextAccountState = params.verifiedResident
    ? 'VERIFIED_MEMBER'
    : !params.emailVerified && params.providerIds.includes('password') && !hasTrustedProvider
      ? 'EMAIL_UNVERIFIED'
      : 'REGISTERED';

  return {
    publicPatch: {
      displayName: nextDisplayName,
      avatarUrl: nextAvatarUrl,
      isGuest: false,
      authProviders: [...params.providerIds],
      updatedAt: now,
    },
    privatePatch: {
      email: params.linkedEmail ?? params.existingPrivate.email,
      phone: params.linkedPhone ?? params.existingPrivate.phone,
      accountState: nextAccountState,
      linkedProviders: [...params.providerIds],
      accountLinkedAt: params.existingPrivate.accountLinkedAt ?? now,
      updatedAt: now,
    },
  };
}

/**
 * Computes additive-only preference migration when a user explicitly resolves an existing
 * account conflict (`credential-already-in-use` / `email-already-in-use`) and chooses to
 * sign into the existing account and bring over compatible guest preferences.
 */
export function computeNonDestructivePreferenceMigration(params: {
  targetPublic: UserPublic;
  targetPrivate: UserPrivate;
  targetFollowedIds: readonly string[];
  conflict: AccountConflictInfo;
  migrateLocalityPreferences: boolean;
  migrateAppPreferences: boolean;
  nowMs?: number;
}): {
  publicPatch: Partial<UserPublic>;
  privatePatch: Partial<UserPrivate>;
  localitiesToFollow: Locality[];
} {
  const now = params.nowMs ?? Date.now();
  const publicPatch: Partial<UserPublic> = {
    isGuest: false,
  };
  const privatePatch: Partial<UserPrivate> = {
    migratedFromGuestUid: params.conflict.guestUid,
    updatedAt: now,
  };

  if (
    params.migrateLocalityPreferences &&
    !params.targetPublic.homeLocalityId &&
    params.conflict.guestHomeLocality
  ) {
    publicPatch.homeLocalityId = params.conflict.guestHomeLocality.id;
    publicPatch.homeLocalitySnapshot = params.conflict.guestHomeLocality;
    publicPatch.updatedAt = now;
  }

  if (params.migrateAppPreferences) {
    privatePatch.preferredLanguage = params.conflict.guestPreferredLanguage;
    privatePatch.notificationPrefs = {
      ...params.targetPrivate.notificationPrefs,
      ...params.conflict.guestNotificationPrefs,
    };
  }

  const targetFollowedSet = new Set(params.targetFollowedIds);
  const localitiesToFollow: Locality[] = [];
  if (params.migrateLocalityPreferences) {
    for (const snap of params.conflict.guestFollowedLocalities) {
      if (!targetFollowedSet.has(snap.id)) {
        localitiesToFollow.push({
          id: snap.id,
          name: snap.name,
          slug: snap.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
          level: snap.level,
          parentId: null,
          ancestors: ['loc_in', 'loc_in_ga', snap.id],
          isActive: true,
          createdAt: now,
          updatedAt: now,
        });
      }
    }
  }

  return {
    publicPatch,
    privatePatch,
    localitiesToFollow,
  };
}
