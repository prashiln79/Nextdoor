import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, type Auth } from 'firebase/auth';
import {
  connectFirestoreEmulator,
  getFirestore,
  type Firestore,
} from 'firebase/firestore';
import {
  connectFunctionsEmulator,
  getFunctions,
  type Functions,
} from 'firebase/functions';
import {
  connectStorageEmulator,
  getStorage,
  type FirebaseStorage,
} from 'firebase/storage';
import { USE_FIREBASE_EMULATORS } from './env';

let initialized = false;

function getWebApp(): FirebaseApp {
  if (getApps().length > 0) {
    return getApp();
  }
  const apiKey = process.env.EXPO_PUBLIC_FIREBASE_API_KEY || 'demo-local-emulator-key';
  if (!USE_FIREBASE_EMULATORS && apiKey === 'demo-local-emulator-key') {
    console.warn(
      '[FirebaseWeb] EXPO_PUBLIC_FIREBASE_API_KEY is missing and EXPO_PUBLIC_USE_EMULATORS is false. Configure apps/mobile/.env and restart Expo.'
    );
  }
  return initializeApp({
    apiKey,
    authDomain:
      process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN || 'goa-connect-dev.firebaseapp.com',
    projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID || 'goa-connect-dev',
    storageBucket:
      process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET || 'goa-connect-dev.firebasestorage.app',
    messagingSenderId:
      process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || '000000000000',
    appId:
      process.env.EXPO_PUBLIC_FIREBASE_APP_ID || '1:000000000000:web:0000000000000000',
  });
}

export function initFirebaseServices(): void {
  if (initialized) return;
  const app = getWebApp();
  const auth = getAuth(app);
  const db = getFirestore(app);
  const storage = getStorage(app);
  const functions = getFunctions(app, 'asia-south1');

  if (USE_FIREBASE_EMULATORS) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
    connectStorageEmulator(storage, '127.0.0.1', 9199);
    connectFunctionsEmulator(functions, '127.0.0.1', 5001);
  }
  initialized = true;
}

export function getFirebaseAuth(): Auth {
  initFirebaseServices();
  return getAuth(getWebApp());
}

export function getFirebaseDb(): Firestore {
  initFirebaseServices();
  return getFirestore(getWebApp());
}

export function getFirebaseStorage(): FirebaseStorage {
  initFirebaseServices();
  return getStorage(getWebApp());
}

export function getFirebaseFunctions(): Functions {
  initFirebaseServices();
  return getFunctions(getWebApp(), 'asia-south1');
}

export function getFirebaseMessaging() {
  return null;
}

export function getFirebaseRemoteConfig() {
  return null;
}

export async function logAnalyticsScreenOrEvent(): Promise<void> {
  return undefined;
}

export function reportNonFatalError(error: unknown, context?: string): void {
  if (__DEV__) {
    console.warn(`[WebError:${context ?? 'app'}]`, error);
  }
}
