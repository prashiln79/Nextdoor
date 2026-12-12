import { getApp } from 'firebase/app';
export {
  EmailAuthProvider,
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  deleteUser,
  getIdTokenResult,
  linkWithCredential,
  onAuthStateChanged,
  reauthenticateWithCredential,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInAnonymously,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPhoneNumber,
  signOut,
  updateProfile,
  type ConfirmationResult,
  type User as FirebaseAuthUser,
} from 'firebase/auth';
export { getApp };

// Web preview stub for native Google Sign-In module
export const statusCodes = {
  SIGN_IN_CANCELLED: '12501',
  IN_PROGRESS: 'ASYNC_OP_IN_PROGRESS',
  PLAY_SERVICES_NOT_AVAILABLE: 'PLAY_SERVICES_NOT_AVAILABLE',
  SIGN_IN_REQUIRED: '4',
} as const;

export function isCancelledResponse(response: { type?: string } | null | undefined): boolean {
  return response?.type === 'cancelled';
}

export function isSuccessResponse(response: { type?: string } | null | undefined): boolean {
  return response?.type === 'success';
}

export const GoogleSignin = {
  configure: () => undefined,
  hasPlayServices: async () => false,
  signIn: async () => {
    throw new Error('Native Google Sign-In requires the Android app build.');
  },
  getTokens: async () => ({ idToken: '', accessToken: '' }),
  signOut: async () => undefined,
};

export function getCrashlytics() {
  return null;
}

export async function setCrashlyticsUserId(): Promise<void> {
  return undefined;
}
