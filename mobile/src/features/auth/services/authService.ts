import {
  EmailAuthProvider,
  GoogleAuthProvider,
  GoogleSignin,
  createUserWithEmailAndPassword,
  deleteUser,
  getIdTokenResult,
  isCancelledResponse,
  isSuccessResponse,
  linkWithCredential,
  reauthenticateWithCredential,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInAnonymously,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPhoneNumber,
  signOut,
  statusCodes,
  updateProfile,
  type ConfirmationResult,
  type FirebaseAuthUser,
} from '../../../config/authClient';
import {
  getDoc,
  updateDoc,
  writeBatch,
} from '../../../config/firestoreClient';
import { appDoc } from '../../../config/firestorePaths';
import {
  resolveAuthAccountState,
  type AccountStatus,
  type LocalitySnapshot,
  type NotificationPreferences,
  type UserBadges,
  type UserPrivate,
  type UserPublic,
  type UserRole,
} from '../../../shared';
import { useOutboxStore } from '../../../cache/offlineOutbox';
import { GOOGLE_WEB_CLIENT_ID } from '../../../config/env';
import { getFirebaseAuth, getFirebaseDb } from '../../../config/firebase';
import { cleanupEntityMediaViaWorker } from '../../../services/mediaService';
import { unregisterCurrentDeviceFromWorker } from '../../notifications/services/notificationService';
import {
  fetchFollowedLocalities,
  followLocalityForUser,
} from '../../localities/services/localityService';
import {
  buildLinkedAccountProfilePatch,
  computeNonDestructivePreferenceMigration,
  extractAuthErrorCode,
  isCredentialConflictErrorCode,
  type AccountConflictInfo,
  type AccountLinkOutcome,
} from './accountUpgradeHelpers';
import { trackAuthAnalyticsEvent } from './guestAccessService';

export interface UserClaimsState {
  role: UserRole;
  accountStatus: AccountStatus;
  badges: UserBadges;
}

export const DEFAULT_NOTIFICATION_PREFS: NotificationPreferences = {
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
  marketplaceInquiries: true,
  pushEnabled: true,
};

export const DEFAULT_GOA_STATE_SNAPSHOT: LocalitySnapshot = {
  id: 'loc_in_ga',
  name: 'Goa',
  level: 'state',
  stateName: 'Goa',
};

let googleConfigured = false;
function configureGoogleIfNeeded(): void {
  if (googleConfigured || !GOOGLE_WEB_CLIENT_ID) return;
  GoogleSignin.configure({
    webClientId: GOOGLE_WEB_CLIENT_ID,
    scopes: ['profile', 'email'],
    offlineAccess: false,
  });
  googleConfigured = true;
}

function getProviderIds(user: FirebaseAuthUser): string[] {
  return (user.providerData ?? [])
    .map((p) => p?.providerId)
    .filter((id): id is string => typeof id === 'string' && id.length > 0);
}

function buildInitialHandle(user: FirebaseAuthUser): string {
  const rawBase =
    user.displayName?.toLowerCase().replace(/[^a-z0-9_.-]/g, '') ||
    user.email?.split('@')[0]?.toLowerCase().replace(/[^a-z0-9_.-]/g, '') ||
    (user.isAnonymous ? 'guest' : 'neighbour');
  const suffix = user.uid.slice(0, 5).toLowerCase();
  const base = rawBase.slice(0, 24) || (user.isAnonymous ? 'guest' : 'neighbour');
  return `${base}_${suffix}`;
}

function buildInitialDisplayName(user: FirebaseAuthUser): string {
  if (user.isAnonymous) {
    return 'Guest Neighbour';
  }
  const candidate =
    user.displayName?.trim() || user.email?.split('@')[0]?.trim() || 'Goa Neighbour';
  if (candidate.length < 2) return 'Goa Neighbour';
  return candidate.slice(0, 50);
}

/**
 * Ensures `users/{uid}` (public, zero PII) and `users/{uid}/private/profile` (PII)
 * exist atomically on Spark plan without requiring a Cloud Function Auth trigger.
 * Anonymous guests receive default Goa state locality so they can browse immediately.
 */
export async function ensureUserDocuments(
  firebaseUser: FirebaseAuthUser
): Promise<{ publicProfile: UserPublic; privateProfile: UserPrivate }> {
  const db = getFirebaseDb();
  const publicRef = appDoc(db, 'users', firebaseUser.uid);
  const privateRef = appDoc(db, 'users', firebaseUser.uid, 'private', 'profile');

  const [publicSnap, privateSnap] = await Promise.all([
    getDoc(publicRef),
    getDoc(privateRef),
  ]);

  const providers = getProviderIds(firebaseUser);
  const now = Date.now();

  if (publicSnap.exists() && privateSnap.exists()) {
    const existingPub = publicSnap.data() as UserPublic;
    const existingPriv = privateSnap.data() as UserPrivate;

    // Reconcile metadata if user linked credentials outside normal completion flow
    if (existingPub.isGuest && !firebaseUser.isAnonymous) {
      const reconciled = buildLinkedAccountProfilePatch({
        existingPublic: existingPub,
        existingPrivate: existingPriv,
        linkedEmail: firebaseUser.email ?? null,
        linkedPhone: firebaseUser.phoneNumber ?? null,
        linkedDisplayName: firebaseUser.displayName ?? null,
        linkedPhotoUrl: firebaseUser.photoURL ?? null,
        providerIds: providers,
        emailVerified: Boolean(firebaseUser.emailVerified),
        verifiedResident: existingPub.badges.verifiedResident,
        nowMs: now,
      });
      const reconcileBatch = writeBatch(db);
      reconcileBatch.update(publicRef, reconciled.publicPatch);
      reconcileBatch.update(privateRef, reconciled.privatePatch);
      await reconcileBatch.commit().catch(() => undefined);
      return {
        publicProfile: { ...existingPub, ...reconciled.publicPatch },
        privateProfile: { ...existingPriv, ...reconciled.privatePatch },
      };
    }

    return {
      publicProfile: existingPub,
      privateProfile: existingPriv,
    };
  }

  const batch = writeBatch(db);
  const resolvedState = resolveAuthAccountState({
    isAuthenticated: true,
    isAnonymous: Boolean(firebaseUser.isAnonymous),
    emailVerified: Boolean(firebaseUser.emailVerified),
    providerIds: providers,
    verifiedResident: false,
    accountStatus: 'active',
  });

  const publicProfile: UserPublic = publicSnap.exists()
    ? (publicSnap.data() as UserPublic)
    : {
        id: firebaseUser.uid,
        displayName: buildInitialDisplayName(firebaseUser),
        handle: buildInitialHandle(firebaseUser),
        avatarUrl: firebaseUser.photoURL ?? null,
        bio: '',
        homeLocalityId: firebaseUser.isAnonymous ? DEFAULT_GOA_STATE_SNAPSHOT.id : null,
        homeLocalitySnapshot: firebaseUser.isAnonymous ? DEFAULT_GOA_STATE_SNAPSHOT : null,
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
        isGuest: Boolean(firebaseUser.isAnonymous),
        authProviders: providers,
        createdAt: now,
        updatedAt: now,
      };

  const privateProfile: UserPrivate = privateSnap.exists()
    ? (privateSnap.data() as UserPrivate)
    : {
        email: firebaseUser.email ?? null,
        phone: firebaseUser.phoneNumber ?? null,
        preferredLanguage: 'en',
        verificationStatus: 'unverified',
        notificationPrefs: DEFAULT_NOTIFICATION_PREFS,
        accountState: resolvedState,
        linkedProviders: providers,
        accountLinkedAt: firebaseUser.isAnonymous ? null : now,
        updatedAt: now,
      };

  if (!publicSnap.exists()) {
    batch.set(publicRef, publicProfile);
  }
  if (!privateSnap.exists()) {
    batch.set(privateRef, privateProfile);
  }

  await batch.commit();
  return { publicProfile, privateProfile };
}

export async function readUserClaims(
  firebaseUser: FirebaseAuthUser,
  forceRefresh = false
): Promise<UserClaimsState> {
  const token = await getIdTokenResult(firebaseUser, forceRefresh);
  const claims = token.claims as Record<string, unknown>;
  const isGuest = Boolean(firebaseUser.isAnonymous);
  const role =
    !isGuest && (claims.role === 'admin' || claims.role === 'moderator')
      ? claims.role
      : 'user';
  const accountStatus =
    claims.accountStatus === 'suspended' || claims.accountStatus === 'deleted'
      ? claims.accountStatus
      : 'active';

  return {
    role,
    accountStatus,
    badges: isGuest
      ? {
          verifiedResident: false,
          verifiedLocalityId: null,
          verifiedPublisher: false,
          verifiedBusiness: false,
        }
      : {
          verifiedResident: claims.verifiedResident === true,
          verifiedLocalityId:
            typeof claims.verifiedLocalityId === 'string'
              ? claims.verifiedLocalityId
              : null,
          verifiedPublisher: claims.verifiedPublisher === true,
          verifiedBusiness: claims.verifiedBusiness === true,
        },
  };
}

export async function continueAsGuest(): Promise<FirebaseAuthUser> {
  const auth = getFirebaseAuth();
  const credential = await signInAnonymously(auth);
  await ensureUserDocuments(credential.user);
  trackAuthAnalyticsEvent('guest_session_created', {
    uid_prefix: credential.user.uid.slice(0, 6),
  });
  return credential.user;
}

export async function signInWithEmail(email: string, password: string) {
  const auth = getFirebaseAuth();
  const credential = await signInWithEmailAndPassword(auth, email.trim(), password);
  await ensureUserDocuments(credential.user);
  return credential.user;
}

export async function registerWithEmail(
  displayName: string,
  email: string,
  password: string
) {
  const auth = getFirebaseAuth();
  const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
  await updateProfile(credential.user, { displayName: displayName.trim() });
  await sendEmailVerification(credential.user).catch(() => undefined);
  await ensureUserDocuments(credential.user);
  return credential.user;
}

export async function requestPasswordReset(email: string): Promise<void> {
  const auth = getFirebaseAuth();
  await sendPasswordResetEmail(auth, email.trim());
}

async function obtainGoogleIdTokenNative(): Promise<{
  idToken: string | null;
  email: string | null;
}> {
  if (!GOOGLE_WEB_CLIENT_ID) {
    throw new Error(
      'Google Sign-In is not configured for this build yet. Set EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID.'
    );
  }
  configureGoogleIfNeeded();
  await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  await GoogleSignin.signOut().catch(() => undefined);

  let idToken: string | null | undefined = null;
  let email: string | null = null;
  try {
    const response = await GoogleSignin.signIn();
    if (isCancelledResponse(response) || !isSuccessResponse(response)) {
      return { idToken: null, email: null };
    }
    idToken = response.data?.idToken;
    email = response.data?.user?.email ?? null;
    if (!idToken) {
      try {
        const tokens = await GoogleSignin.getTokens();
        idToken = tokens.idToken;
      } catch {
        // Handled by missing idToken guard below
      }
    }
  } catch (err) {
    const code = (err as { code?: string | number })?.code;
    if (String(code) === statusCodes.SIGN_IN_CANCELLED || String(code) === '12501') {
      return { idToken: null, email: null };
    }
    throw err;
  }

  if (!idToken) {
    throw new Error('Google Sign-In succeeded, but no ID token was returned.');
  }
  return { idToken, email };
}

export async function signInWithGoogleNative() {
  const { idToken } = await obtainGoogleIdTokenNative();
  if (!idToken) return null;

  const auth = getFirebaseAuth();
  const credential = GoogleAuthProvider.credential(idToken);
  const userCred = await signInWithCredential(auth, credential);
  await ensureUserDocuments(userCred.user);
  return userCred.user;
}

async function buildAccountConflictSnapshot(params: {
  user: FirebaseAuthUser;
  provider: 'google' | 'password';
  email: string | null;
  googleIdToken?: string;
}): Promise<AccountConflictInfo> {
  const [{ publicProfile, privateProfile }, followed] = await Promise.all([
    ensureUserDocuments(params.user),
    fetchFollowedLocalities(params.user.uid).catch(() => []),
  ]);

  const outboxCount = useOutboxStore
    .getState()
    .items.filter((i) => i.userId === params.user.uid).length;

  const customLocalitySelected =
    Boolean(publicProfile.homeLocalityId) &&
    publicProfile.homeLocalityId !== DEFAULT_GOA_STATE_SNAPSHOT.id;
  const hasCustomGuestData =
    outboxCount > 0 || customLocalitySelected || followed.length > 0 || publicProfile.postCount > 0;

  return {
    kind: 'credential_conflict',
    provider: params.provider,
    email: params.email,
    guestUid: params.user.uid,
    unsyncedOutboxCount: outboxCount,
    hasCustomGuestData,
    googleIdToken: params.googleIdToken,
    guestDisplayName: publicProfile.displayName,
    guestHomeLocality: publicProfile.homeLocalitySnapshot,
    guestFollowedLocalities: followed.map((f) => f.localitySnapshot),
    guestPreferredLanguage: privateProfile.preferredLanguage,
    guestNotificationPrefs: privateProfile.notificationPrefs,
  };
}

/**
 * Links an Email/Password credential to the current Firebase user (including anonymous guests)
 * via `linkWithCredential()`, preserving UID, profile, locality preferences, and user content.
 */
export async function linkCurrentUserWithEmail(params: {
  displayName?: string;
  email: string;
  password: string;
}): Promise<AccountLinkOutcome> {
  const auth = getFirebaseAuth();
  const user = auth.currentUser;
  if (!user) {
    throw new Error('No active session found. Please continue as guest or sign in first.');
  }

  const prevUid = user.uid;
  const normalizedEmail = params.email.trim();
  const credential = EmailAuthProvider.credential(normalizedEmail, params.password);

  try {
    const linked = await linkWithCredential(user, credential);
    const trimmedName = params.displayName?.trim();
    if (trimmedName && trimmedName.length >= 2) {
      await updateProfile(linked.user, {
        displayName: trimmedName.slice(0, 50),
      }).catch(() => undefined);
    }

    let verificationEmailSent = false;
    try {
      await sendEmailVerification(linked.user);
      verificationEmailSent = true;
    } catch {
      // Non-blocking if rate limited or offline; user can retry from Upgrade screen
    }

    await reload(linked.user).catch(() => undefined);
    await linked.user.getIdToken(true).catch(() => undefined);

    const db = getFirebaseDb();
    const { publicProfile, privateProfile } = await ensureUserDocuments(linked.user);
    const claims = await readUserClaims(linked.user).catch(() => null);
    const providers = getProviderIds(linked.user);
    const { publicPatch, privatePatch } = buildLinkedAccountProfilePatch({
      existingPublic: publicProfile,
      existingPrivate: privateProfile,
      linkedEmail: linked.user.email ?? normalizedEmail,
      linkedPhone: linked.user.phoneNumber ?? null,
      linkedDisplayName: trimmedName || linked.user.displayName,
      linkedPhotoUrl: linked.user.photoURL ?? null,
      providerIds: providers,
      emailVerified: Boolean(linked.user.emailVerified),
      verifiedResident: Boolean(claims?.badges.verifiedResident),
    });

    const batch = writeBatch(db);
    batch.update(appDoc(db, 'users', prevUid), publicPatch);
    batch.update(appDoc(db, 'users', prevUid, 'private', 'profile'), privatePatch);
    await batch.commit();

    trackAuthAnalyticsEvent('guest_to_email_converted', {
      preserved_uid: prevUid.slice(0, 6),
      verification_sent: verificationEmailSent,
    });

    return {
      status: 'linked',
      uid: linked.user.uid,
      emailVerified: Boolean(linked.user.emailVerified),
      verificationEmailSent,
      providers,
    };
  } catch (err) {
    const code = extractAuthErrorCode(err);
    trackAuthAnalyticsEvent('account_link_failed', {
      method: 'email',
      error_code: code,
    });
    if (isCredentialConflictErrorCode(code)) {
      const conflict = await buildAccountConflictSnapshot({
        user,
        provider: 'password',
        email: normalizedEmail,
      });
      return { status: 'conflict', conflict };
    }
    throw err;
  }
}

/**
 * Links a Google OAuth credential to the current Firebase user via `linkWithCredential()`,
 * preserving the existing Firebase UID, locality preferences, and user-created data.
 */
export async function linkCurrentUserWithGoogle(): Promise<AccountLinkOutcome> {
  const auth = getFirebaseAuth();
  const user = auth.currentUser;
  if (!user) {
    throw new Error('No active session found. Please continue as guest or sign in first.');
  }

  const prevUid = user.uid;
  const { idToken, email } = await obtainGoogleIdTokenNative();
  if (!idToken) {
    return { status: 'cancelled' };
  }

  const credential = GoogleAuthProvider.credential(idToken);
  try {
    const linked = await linkWithCredential(user, credential);
    await reload(linked.user).catch(() => undefined);
    await linked.user.getIdToken(true).catch(() => undefined);

    const db = getFirebaseDb();
    const { publicProfile, privateProfile } = await ensureUserDocuments(linked.user);
    const claims = await readUserClaims(linked.user).catch(() => null);
    const providers = getProviderIds(linked.user);
    const { publicPatch, privatePatch } = buildLinkedAccountProfilePatch({
      existingPublic: publicProfile,
      existingPrivate: privateProfile,
      linkedEmail: linked.user.email ?? email,
      linkedPhone: linked.user.phoneNumber ?? null,
      linkedDisplayName: linked.user.displayName,
      linkedPhotoUrl: linked.user.photoURL,
      providerIds: providers,
      emailVerified: Boolean(linked.user.emailVerified),
      verifiedResident: Boolean(claims?.badges.verifiedResident),
    });

    const batch = writeBatch(db);
    batch.update(appDoc(db, 'users', prevUid), publicPatch);
    batch.update(appDoc(db, 'users', prevUid, 'private', 'profile'), privatePatch);
    await batch.commit();

    trackAuthAnalyticsEvent('guest_to_google_converted', {
      preserved_uid: prevUid.slice(0, 6),
    });

    return {
      status: 'linked',
      uid: linked.user.uid,
      emailVerified: Boolean(linked.user.emailVerified),
      verificationEmailSent: false,
      providers,
    };
  } catch (err) {
    const code = extractAuthErrorCode(err);
    trackAuthAnalyticsEvent('account_link_failed', {
      method: 'google',
      error_code: code,
    });
    if (isCredentialConflictErrorCode(code)) {
      const conflict = await buildAccountConflictSnapshot({
        user,
        provider: 'google',
        email,
        googleIdToken: idToken,
      });
      return { status: 'conflict', conflict };
    }
    throw err;
  }
}

export async function sendVerificationEmailToCurrentUser(): Promise<void> {
  const auth = getFirebaseAuth();
  const user = auth.currentUser;
  if (!user || user.isAnonymous) {
    throw new Error('Link an email address before sending a verification email.');
  }
  await sendEmailVerification(user);
  trackAuthAnalyticsEvent('guest_email_verification_sent', {
    uid_prefix: user.uid.slice(0, 6),
  });
}

export async function refreshEmailVerificationStatus(): Promise<{
  emailVerified: boolean;
}> {
  const auth = getFirebaseAuth();
  const user = auth.currentUser;
  if (!user) throw new Error('No active session found.');

  await reload(user);
  await user.getIdToken(true).catch(() => undefined);

  if (!user.isAnonymous) {
    const db = getFirebaseDb();
    const providers = getProviderIds(user);
    const claims = await readUserClaims(user).catch(() => null);
    const nextState = resolveAuthAccountState({
      isAuthenticated: true,
      isAnonymous: false,
      emailVerified: Boolean(user.emailVerified),
      providerIds: providers,
      verifiedResident: Boolean(claims?.badges.verifiedResident),
      accountStatus: claims?.accountStatus ?? 'active',
    });
    await updateDoc(appDoc(db, 'users', user.uid, 'private', 'profile'), {
      accountState: nextState,
      updatedAt: Date.now(),
    }).catch(() => undefined);
  }

  return { emailVerified: Boolean(user.emailVerified) };
}

/**
 * Explicit user-confirmed recovery workflow when `credential-already-in-use` /
 * `email-already-in-use` occurs during guest linking.
 * Clears guest caches safely, signs into the verified existing account, and
 * additively migrates only compatible guest preferences without overwriting existing data.
 */
export async function resolveConflictAndSwitchAccount(params: {
  conflict: AccountConflictInfo;
  password?: string;
  migrateLocalityPreferences: boolean;
  migrateAppPreferences: boolean;
  onBeforeSwitch?: (previousUid: string) => Promise<void>;
}): Promise<FirebaseAuthUser> {
  const { conflict } = params;
  const auth = getFirebaseAuth();

  if (conflict.provider === 'password' && !params.password) {
    throw new Error('Enter the password for your existing account to switch and migrate preferences.');
  }

  await params.onBeforeSwitch?.(conflict.guestUid);

  let signedUser: FirebaseAuthUser;
  if (conflict.provider === 'google') {
    if (!conflict.googleIdToken) {
      throw new Error('Google credential expired. Please sign in with Google again.');
    }
    const cred = GoogleAuthProvider.credential(conflict.googleIdToken);
    const res = await signInWithCredential(auth, cred);
    signedUser = res.user;
  } else {
    if (!conflict.email) {
      throw new Error('Missing account email address.');
    }
    const res = await signInWithEmailAndPassword(auth, conflict.email, params.password!);
    signedUser = res.user;
  }

  const db = getFirebaseDb();
  const [{ publicProfile, privateProfile }, existingFollowed] = await Promise.all([
    ensureUserDocuments(signedUser),
    fetchFollowedLocalities(signedUser.uid).catch(() => []),
  ]);

  const migration = computeNonDestructivePreferenceMigration({
    targetPublic: publicProfile,
    targetPrivate: privateProfile,
    targetFollowedIds: existingFollowed.map((f) => f.localityId),
    conflict,
    migrateLocalityPreferences: params.migrateLocalityPreferences,
    migrateAppPreferences: params.migrateAppPreferences,
  });

  const batch = writeBatch(db);
  if (Object.keys(migration.publicPatch).length > 0) {
    batch.update(appDoc(db, 'users', signedUser.uid), migration.publicPatch);
  }
  batch.update(appDoc(db, 'users', signedUser.uid, 'private', 'profile'), migration.privatePatch);
  await batch.commit();

  for (const loc of migration.localitiesToFollow) {
    const snap: LocalitySnapshot = {
      id: loc.id,
      name: loc.name,
      level: loc.level,
    };
    await followLocalityForUser(signedUser.uid, loc, snap).catch(() => undefined);
  }

  trackAuthAnalyticsEvent('guest_account_conflict_resolved', {
    strategy: params.migrateLocalityPreferences ? 'switch_and_migrate' : 'switch_only',
  });

  return signedUser;
}

export async function getGuestDepartureSummary(uid: string): Promise<{
  unsyncedCount: number;
  followedCount: number;
}> {
  const unsyncedCount = useOutboxStore
    .getState()
    .items.filter((i) => i.userId === uid).length;
  const followed = await fetchFollowedLocalities(uid).catch(() => []);
  return {
    unsyncedCount,
    followedCount: followed.length,
  };
}

export async function sendPhoneOtp(
  phoneNumber: string
): Promise<ConfirmationResult> {
  const auth = getFirebaseAuth();
  const normalized = phoneNumber.trim().startsWith('+')
    ? phoneNumber.trim()
    : `+91${phoneNumber.trim().replace(/\s+/g, '')}`;
  return signInWithPhoneNumber(auth, normalized);
}

export async function confirmPhoneOtp(
  confirmation: ConfirmationResult,
  code: string
) {
  const userCred = await confirmation.confirm(code.trim());
  if (!userCred) {
    throw new Error('Could not verify OTP code.');
  }
  await ensureUserDocuments(userCred.user);
  return userCred.user;
}

export async function signOutAll(): Promise<void> {
  const auth = getFirebaseAuth();
  try {
    if (GOOGLE_WEB_CLIENT_ID) {
      await GoogleSignin.signOut();
    }
  } catch {
    // Ignore if Google Sign-In wasn't used
  }
  await signOut(auth);
}

export async function deleteCurrentUserAccount(passwordForReauth?: string): Promise<void> {
  const auth = getFirebaseAuth();
  const user = auth.currentUser;
  if (!user) throw new Error('No signed-in user.');

  if (passwordForReauth && user.email) {
    const cred = EmailAuthProvider.credential(user.email, passwordForReauth);
    await reauthenticateWithCredential(user, cred);
  }

  try {
    await unregisterCurrentDeviceFromWorker();
  } catch {
    // Non-blocking cleanup if worker is unreachable during account deletion
  }

  try {
    await cleanupEntityMediaViaWorker({ scope: 'account', targetUid: user.uid });
  } catch {
    // Non-blocking cleanup if media worker is unreachable during account deletion
  }

  await deleteUser(user);
}
