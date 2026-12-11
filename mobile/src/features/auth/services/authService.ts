import {
  EmailAuthProvider,
  GoogleAuthProvider,
  GoogleSignin,
  createUserWithEmailAndPassword,
  deleteUser,
  getIdTokenResult,
  isCancelledResponse,
  isSuccessResponse,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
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
  writeBatch,
} from '../../../config/firestoreClient';
import { appDoc } from '../../../config/firestorePaths';
import type {
  AccountStatus,
  NotificationPreferences,
  UserBadges,
  UserPrivate,
  UserPublic,
  UserRole,
} from "../../../shared";
import { GOOGLE_WEB_CLIENT_ID } from '../../../config/env';
import { getFirebaseAuth, getFirebaseDb } from '../../../config/firebase';
import { cleanupEntityMediaViaWorker } from '../../../services/mediaService';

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
  pushEnabled: true,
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

function buildInitialHandle(user: FirebaseAuthUser): string {
  const rawBase =
    user.displayName?.toLowerCase().replace(/[^a-z0-9_.-]/g, '') ||
    user.email?.split('@')[0]?.toLowerCase().replace(/[^a-z0-9_.-]/g, '') ||
    'neighbour';
  const suffix = user.uid.slice(0, 5).toLowerCase();
  const base = rawBase.slice(0, 24) || 'neighbour';
  return `${base}_${suffix}`;
}

function buildInitialDisplayName(user: FirebaseAuthUser): string {
  const candidate = user.displayName?.trim() || user.email?.split('@')[0]?.trim() || 'Goa Neighbour';
  if (candidate.length < 2) return 'Goa Neighbour';
  return candidate.slice(0, 50);
}

/**
 * Ensures `users/{uid}` (public, zero PII) and `users/{uid}/private/profile` (PII)
 * exist atomically on Spark plan without requiring a Cloud Function Auth trigger.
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

  if (publicSnap.exists() && privateSnap.exists()) {
    return {
      publicProfile: publicSnap.data() as UserPublic,
      privateProfile: privateSnap.data() as UserPrivate,
    };
  }

  const now = Date.now();
  const batch = writeBatch(db);

  const publicProfile: UserPublic = publicSnap.exists()
    ? (publicSnap.data() as UserPublic)
    : {
        id: firebaseUser.uid,
        displayName: buildInitialDisplayName(firebaseUser),
        handle: buildInitialHandle(firebaseUser),
        avatarUrl: firebaseUser.photoURL ?? null,
        bio: '',
        homeLocalityId: null,
        homeLocalitySnapshot: null,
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
  const role =
    claims.role === 'admin' || claims.role === 'moderator' ? claims.role : 'user';
  const accountStatus =
    claims.accountStatus === 'suspended' || claims.accountStatus === 'deleted'
      ? claims.accountStatus
      : 'active';

  return {
    role,
    accountStatus,
    badges: {
      verifiedResident: claims.verifiedResident === true,
      verifiedLocalityId:
        typeof claims.verifiedLocalityId === 'string' ? claims.verifiedLocalityId : null,
      verifiedPublisher: claims.verifiedPublisher === true,
      verifiedBusiness: claims.verifiedBusiness === true,
    },
  };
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
  await ensureUserDocuments(credential.user);
  return credential.user;
}

export async function requestPasswordReset(email: string): Promise<void> {
  const auth = getFirebaseAuth();
  await sendPasswordResetEmail(auth, email.trim());
}

export async function signInWithGoogleNative() {
  if (!GOOGLE_WEB_CLIENT_ID) {
    throw new Error(
      'Google Sign-In is not configured for this build yet. Set EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID.'
    );
  }
  configureGoogleIfNeeded();
  await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  await GoogleSignin.signOut().catch(() => undefined);

  let idToken: string | null | undefined = null;
  try {
    const response = await GoogleSignin.signIn();
    if (isCancelledResponse(response) || !isSuccessResponse(response)) {
      return null;
    }
    idToken = response.data?.idToken;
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
      return null;
    }
    throw err;
  }

  if (!idToken) {
    throw new Error('Google Sign-In succeeded, but no ID token was returned.');
  }

  const auth = getFirebaseAuth();
  const credential = GoogleAuthProvider.credential(idToken);
  const userCred = await signInWithCredential(auth, credential);
  await ensureUserDocuments(userCred.user);
  return userCred.user;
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
    await cleanupEntityMediaViaWorker({ scope: 'account', targetUid: user.uid });
  } catch {
    // Non-blocking cleanup if media worker is unreachable during account deletion
  }

  await deleteUser(user);
}
