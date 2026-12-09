import { getApp } from 'firebase/app';
export {
  EmailAuthProvider,
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  deleteUser,
  getIdTokenResult,
  onAuthStateChanged,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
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
export const GoogleSignin = {
  configure: () => undefined,
  hasPlayServices: async () => false,
  signIn: async () => {
    throw new Error('Native Google Sign-In requires the Android app build.');
  },
  signOut: async () => undefined,
};

export function getCrashlytics() {
  return null;
}

export async function setCrashlyticsUserId(): Promise<void> {
  return undefined;
}
