import assert from 'node:assert/strict';
import {
  DEFAULT_GUEST_ACCESS_CONFIG,
  checkAccountActionPermission,
  guestAccessConfigSchema,
  resolveAuthAccountState,
  resolveUserCapabilities,
  type LocalitySnapshot,
  type UserPrivate,
  type UserPublic,
} from '../src/shared';
import {
  buildLinkedAccountProfilePatch,
  computeNonDestructivePreferenceMigration,
  isCredentialConflictErrorCode,
  type AccountConflictInfo,
} from '../src/features/auth/services/accountUpgradeHelpers';
import {
  checkSlidingWindowRateLimit,
  setAuthAnalyticsDispatcherForTests,
  trackGuestActivityIfApplicable,
  trackPromptShownAndConverted,
} from '../src/features/auth/services/guestAccessCore';
import { queryKeys } from '../src/cache/queryKeys';
import {
  enqueueOutboxItem,
  type OutboxItem,
} from '../src/cache/outboxCore';

async function runTests(): Promise<void> {
  console.log('--- RUNNING GUEST AUTH & ACCOUNT UPGRADE TESTS ---');

  // 1. Account State Resolution (5 distinct states)
  {
    assert.equal(
      resolveAuthAccountState({
        isAuthenticated: true,
        isAnonymous: true,
        emailVerified: false,
        providerIds: [],
        verifiedResident: true, // Even if stale/spoofed, guest cannot be verified member
        accountStatus: 'active',
      }),
      'GUEST'
    );

    assert.equal(
      resolveAuthAccountState({
        isAuthenticated: true,
        isAnonymous: false,
        emailVerified: false,
        providerIds: ['password'],
        verifiedResident: false,
        accountStatus: 'active',
      }),
      'EMAIL_UNVERIFIED'
    );

    assert.equal(
      resolveAuthAccountState({
        isAuthenticated: true,
        isAnonymous: false,
        emailVerified: true,
        providerIds: ['password'],
        verifiedResident: false,
        accountStatus: 'active',
      }),
      'REGISTERED'
    );

    // Google account alone is REGISTERED, NOT VERIFIED_MEMBER
    assert.equal(
      resolveAuthAccountState({
        isAuthenticated: true,
        isAnonymous: false,
        emailVerified: true,
        providerIds: ['google.com'],
        verifiedResident: false,
        accountStatus: 'active',
      }),
      'REGISTERED'
    );

    // Only server claim verifiedResident=true makes a non-guest user VERIFIED_MEMBER
    assert.equal(
      resolveAuthAccountState({
        isAuthenticated: true,
        isAnonymous: false,
        emailVerified: true,
        providerIds: ['google.com'],
        verifiedResident: true,
        accountStatus: 'active',
      }),
      'VERIFIED_MEMBER'
    );

    assert.equal(
      resolveAuthAccountState({
        isAuthenticated: true,
        isAnonymous: false,
        emailVerified: true,
        providerIds: ['google.com'],
        verifiedResident: true,
        accountStatus: 'suspended',
      }),
      'SUSPENDED'
    );
    console.log('PASS 1: Five distinct account states & verification independence verified');
  }

  // 2. Guest Permissions, Configurable Dynamic Overrides & Contextual Prompts
  {
    const guestCaps = resolveUserCapabilities('GUEST', DEFAULT_GUEST_ACCESS_CONFIG);
    assert.equal(guestCaps.select_locality, true);
    assert.equal(guestCaps.follow_locality, true);
    assert.equal(guestCaps.report_content, true);
    assert.equal(guestCaps.create_post, false);
    assert.equal(guestCaps.upload_media, false);
    assert.equal(guestCaps.comment, false);
    assert.equal(guestCaps.like, false);
    assert.equal(guestCaps.bookmark, false);
    assert.equal(guestCaps.follow_user, false);
    assert.equal(guestCaps.join_locality, false);
    assert.equal(guestCaps.verify_resident, false);
    assert.equal(guestCaps.create_event_or_group, false);
    assert.equal(guestCaps.marketplace, false);

    const postDecision = checkAccountActionPermission('create_post', 'GUEST');
    assert.equal(postDecision.allowed, false);
    assert.equal(postDecision.requiresUpgrade, true);
    assert.equal(
      postDecision.promptMessage,
      'Create your free account to share with your neighbourhood.'
    );

    const commentDecision = checkAccountActionPermission('comment', 'GUEST');
    assert.equal(
      commentDecision.promptMessage,
      'Sign up to join the conversation.'
    );

    const mediaDecision = checkAccountActionPermission('upload_media', 'GUEST');
    assert.equal(mediaDecision.promptMessage, 'Create an account to share photos.');

    const verifyDecision = checkAccountActionPermission('verify_resident', 'GUEST');
    assert.equal(
      verifyDecision.promptMessage,
      'Create an account to verify your neighbourhood.'
    );

    // Dynamic Admin override without app release
    const customConfig = guestAccessConfigSchema.parse({
      ...DEFAULT_GUEST_ACCESS_CONFIG,
      allowGuestLike: true,
      maxGuestReportsPerHour: 12,
    });
    assert.equal(
      checkAccountActionPermission('like', 'GUEST', customConfig).allowed,
      true
    );
    // Even if admin config toggles items, residency verification remains strictly locked for guests
    assert.equal(
      checkAccountActionPermission('verify_resident', 'GUEST', customConfig).allowed,
      false
    );

    // Registered & Verified users retain full permitted capabilities
    const regCaps = resolveUserCapabilities('REGISTERED', DEFAULT_GUEST_ACCESS_CONFIG);
    assert.equal(regCaps.create_post, true);
    assert.equal(regCaps.comment, true);
    assert.equal(regCaps.upload_media, true);
    assert.equal(regCaps.verify_resident, true);
    console.log('PASS 2: Guest capability rules, prompts & dynamic config overrides verified');
  }

  // 3. UID, Locality & Profile Preservation during Guest Linking (Email & Google)
  {
    const guestUid = 'anon_uid_goa_001';
    const panajiSnap: LocalitySnapshot = {
      id: 'loc_in_ga_ng_tiswadi_panaji',
      name: 'Panaji',
      level: 'city_village',
      talukaName: 'Tiswadi',
      districtName: 'North Goa',
      stateName: 'Goa',
    };

    const existingPublic: UserPublic = {
      id: guestUid,
      displayName: 'Guest Neighbour',
      handle: 'guest_anon1',
      avatarUrl: null,
      bio: 'Checking local Panaji updates',
      homeLocalityId: panajiSnap.id,
      homeLocalitySnapshot: panajiSnap,
      role: 'user',
      badges: {
        verifiedResident: false,
        verifiedLocalityId: null,
        verifiedPublisher: false,
        verifiedBusiness: false,
      },
      followerCount: 0,
      followingCount: 0,
      postCount: 0,
      accountStatus: 'active',
      isGuest: true,
      authProviders: [],
      createdAt: 1000,
      updatedAt: 1000,
    };

    const existingPrivate: UserPrivate = {
      email: null,
      phone: null,
      preferredLanguage: 'kok',
      verificationStatus: 'unverified',
      notificationPrefs: {
        postLikes: true,
        postComments: true,
        commentReplies: true,
        newFollowers: true,
        localityPosts: true,
        localNews: true,
        citizenReportUpdates: true,
        emergencyAlerts: true,
        eventReminders: false,
        groupActivity: true,
        pushEnabled: true,
      },
      accountState: 'GUEST',
      updatedAt: 1000,
    };

    // Email link (unverified initial email)
    const emailLinkPatch = buildLinkedAccountProfilePatch({
      existingPublic,
      existingPrivate,
      linkedEmail: 'rohan@goaconnect.test',
      linkedPhone: null,
      linkedDisplayName: 'Rohan Naik',
      linkedPhotoUrl: null,
      providerIds: ['password'],
      emailVerified: false,
      verifiedResident: false,
      nowMs: 2000,
    });
    const afterEmailPublic: UserPublic = { ...existingPublic, ...emailLinkPatch.publicPatch };
    const afterEmailPrivate: UserPrivate = { ...existingPrivate, ...emailLinkPatch.privatePatch };
    assert.equal(afterEmailPublic.id, guestUid);
    assert.equal(afterEmailPublic.displayName, 'Rohan Naik');
    assert.equal(afterEmailPublic.homeLocalityId, panajiSnap.id);
    assert.equal(afterEmailPublic.isGuest, false);
    assert.equal(afterEmailPublic.badges.verifiedResident, false);
    assert.equal(afterEmailPrivate.accountState, 'EMAIL_UNVERIFIED');
    assert.equal(afterEmailPrivate.preferredLanguage, 'kok');

    // Google link while keeping custom user display name and preserving existing data
    const customNamedPublic: UserPublic = { ...existingPublic, displayName: 'Prashil Goan' };
    const googleLinkPatch = buildLinkedAccountProfilePatch({
      existingPublic: customNamedPublic,
      existingPrivate,
      linkedEmail: 'prashil@gmail.com',
      linkedPhone: null,
      linkedDisplayName: 'Google Display Name',
      linkedPhotoUrl: 'https://lh3.googleusercontent.com/avatar.jpg',
      providerIds: ['google.com'],
      emailVerified: true,
      verifiedResident: false,
      nowMs: 3000,
    });
    assert.equal(googleLinkPatch.publicPatch.displayName, 'Prashil Goan');
    assert.equal(
      googleLinkPatch.publicPatch.avatarUrl,
      'https://lh3.googleusercontent.com/avatar.jpg'
    );
    assert.equal(googleLinkPatch.privatePatch.accountState, 'REGISTERED');
    console.log('PASS 3: UID & data preservation across Email and Google linkWithCredential verified');
  }

  // 4. Existing Credential Conflict Detection & Non-Destructive Migration
  {
    assert.equal(isCredentialConflictErrorCode('auth/credential-already-in-use'), true);
    assert.equal(isCredentialConflictErrorCode('auth/email-already-in-use'), true);
    assert.equal(isCredentialConflictErrorCode('auth/wrong-password'), false);

    const existingHome: LocalitySnapshot = {
      id: 'loc_in_ga_sg_salcete_margao',
      name: 'Margao',
      level: 'city_village',
    };
    const guestLocality: LocalitySnapshot = {
      id: 'loc_in_ga_ng_bardez_mapusa',
      name: 'Mapusa',
      level: 'city_village',
    };
    const targetPublic: UserPublic = {
      id: 'existing_uid_999',
      displayName: 'Existing Resident',
      handle: 'existing_999',
      avatarUrl: 'https://media.goaconnect.app/existing.jpg',
      bio: 'Longtime Margao member',
      homeLocalityId: existingHome.id,
      homeLocalitySnapshot: existingHome,
      role: 'user',
      badges: {
        verifiedResident: true,
        verifiedLocalityId: existingHome.id,
        verifiedPublisher: false,
        verifiedBusiness: false,
      },
      followerCount: 14,
      followingCount: 9,
      postCount: 7,
      accountStatus: 'active',
      createdAt: 500,
      updatedAt: 500,
    };
    const targetPrivate: UserPrivate = {
      email: 'existing@gmail.com',
      phone: null,
      preferredLanguage: 'en',
      verificationStatus: 'approved',
      notificationPrefs: {
        postLikes: true,
        postComments: true,
        commentReplies: true,
        newFollowers: true,
        localityPosts: true,
        localNews: true,
        citizenReportUpdates: true,
        emergencyAlerts: true,
        eventReminders: true,
        groupActivity: true,
        pushEnabled: true,
      },
      updatedAt: 500,
    };

    const conflict: AccountConflictInfo = {
      kind: 'credential_conflict',
      provider: 'google',
      email: 'existing@gmail.com',
      guestUid: 'guest_tmp_77',
      unsyncedOutboxCount: 0,
      hasCustomGuestData: true,
      guestDisplayName: 'Guest Neighbour',
      guestHomeLocality: guestLocality,
      guestFollowedLocalities: [existingHome, guestLocality],
      guestPreferredLanguage: 'mr',
      guestNotificationPrefs: { ...targetPrivate.notificationPrefs, postLikes: false },
    };

    const migration = computeNonDestructivePreferenceMigration({
      targetPublic,
      targetPrivate,
      targetFollowedIds: [existingHome.id],
      conflict,
      migrateLocalityPreferences: true,
      migrateAppPreferences: false,
      nowMs: 4000,
    });

    // Must NOT overwrite existing account's Margao homeLocality
    assert.equal(migration.publicPatch.homeLocalityId, undefined);
    // Must ONLY add Mapusa (not duplicate Margao)
    assert.deepEqual(
      migration.localitiesToFollow.map((l) => l.id),
      [guestLocality.id]
    );
    assert.equal(migration.privatePatch.migratedFromGuestUid, 'guest_tmp_77');
    assert.equal(migration.privatePatch.preferredLanguage, undefined);
    console.log('PASS 4: Credential conflict & additive preference migration verified');
  }

  // 5. Analytics Events & Configurable Sliding-Window Guest Rate Limiter
  {
    const captured: Array<{ name: string; params?: Record<string, unknown> }> = [];
    setAuthAnalyticsDispatcherForTests((name, params) => {
      captured.push({ name, params });
    });

    trackPromptShownAndConverted({
      action: 'create_post',
      sourceScreen: 'HomeFeed',
      accountState: 'GUEST',
      converted: false,
    });
    trackPromptShownAndConverted({
      action: 'create_post',
      sourceScreen: 'HomeFeed',
      accountState: 'GUEST',
      method: 'google',
      converted: true,
    });
    trackGuestActivityIfApplicable({
      accountState: 'GUEST',
      activityType: 'select_locality',
      localityId: 'loc_in_ga_ng_tiswadi_panaji',
    });

    assert.equal(captured.length, 3);
    assert.equal(captured[0]?.name, 'registration_prompt_shown');
    assert.equal(captured[1]?.name, 'registration_prompt_converted');
    assert.equal(captured[2]?.name, 'guest_activity');

    const now = 1_700_000_000_000;
    const r1 = await checkSlidingWindowRateLimit({
      uid: 'guest_rl_1',
      bucketKey: 'content_report',
      maxCount: 2,
      windowMs: 3600_000,
      nowMs: now,
    });
    const r2 = await checkSlidingWindowRateLimit({
      uid: 'guest_rl_1',
      bucketKey: 'content_report',
      maxCount: 2,
      windowMs: 3600_000,
      nowMs: now + 1000,
    });
    const r3 = await checkSlidingWindowRateLimit({
      uid: 'guest_rl_1',
      bucketKey: 'content_report',
      maxCount: 2,
      windowMs: 3600_000,
      nowMs: now + 2000,
    });
    const rAfterWindow = await checkSlidingWindowRateLimit({
      uid: 'guest_rl_1',
      bucketKey: 'content_report',
      maxCount: 2,
      windowMs: 3600_000,
      nowMs: now + 3600_001,
    });

    assert.equal(r1.allowed, true);
    assert.equal(r2.allowed, true);
    assert.equal(r3.allowed, false);
    assert.equal(rAfterWindow.allowed, true);
    console.log('PASS 5: Auth analytics funnel & guest sliding-window rate limits verified');
  }

  // 6. Session Isolation: Guest vs Registered Query Keys & Outbox Unsynced Warning
  {
    const guestFeedKey = queryKeys.feeds.byFilter({
      filter: 'for_you',
      localityId: 'loc_in_ga',
      uid: 'guest_u1',
      followedIdsKey: '',
    });
    const upgradedFeedKey = queryKeys.feeds.byFilter({
      filter: 'for_you',
      localityId: 'loc_in_ga',
      uid: 'reg_u2',
      followedIdsKey: '',
    });
    assert.notDeepEqual(guestFeedKey, upgradedFeedKey);

    const outbox: OutboxItem[] = enqueueOutboxItem([], {
      id: 'follow:guest_u1:author_1',
      userId: 'guest_u1',
      type: 'toggle_follow',
      payload: {
        me: {
          id: 'guest_u1',
          displayName: 'Guest Neighbour',
          avatarUrl: null,
        },
        target: {
          id: 'author_1',
          displayName: 'Neighbour',
          avatarUrl: null,
          followerCount: 0,
        },
        desiredFollowing: true,
      },
      status: 'pending',
      retryCount: 0,
      lastError: null,
      createdAt: 1,
      updatedAt: 1,
    });
    assert.equal(outbox.filter((i) => i.userId === 'guest_u1').length, 1);
    console.log('PASS 6: Account-scoped query keys & guest outbox isolation verified');
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
