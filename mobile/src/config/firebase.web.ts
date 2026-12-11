import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, type Auth } from 'firebase/auth';
import {
  connectFirestoreEmulator,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import { USE_FIREBASE_EMULATORS } from './env';

let initialized = false;
let webDbInstance: Firestore | null = null;

function getWebApp(): FirebaseApp {
  if (getApps().length > 0) {
    return getApp();
  }
  const apiKey = process.env.EXPO_PUBLIC_FIREBASE_API_KEY || 'demo-local-emulator-key';
  if (!USE_FIREBASE_EMULATORS && apiKey === 'demo-local-emulator-key') {
    console.warn(
      '[FirebaseWeb] EXPO_PUBLIC_FIREBASE_API_KEY is missing and EXPO_PUBLIC_USE_EMULATORS is false. Configure mobile/.env and restart Expo.'
    );
  }
  return initializeApp({
    apiKey,
    authDomain:
      process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN || 'goa-connect-dev.firebaseapp.com',
    projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID || 'goa-connect-dev',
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

  let db: Firestore;
  try {
    db = initializeFirestore(app, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    });
  } catch {
    db = getFirestore(app);
  }
  webDbInstance = db;

  if (USE_FIREBASE_EMULATORS) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
  }
  initialized = true;
}

export function getFirebaseAuth(): Auth {
  initFirebaseServices();
  return getAuth(getWebApp());
}

export function getFirebaseDb(): Firestore {
  initFirebaseServices();
  return webDbInstance ?? getFirestore(getWebApp());
}

export function getFirebaseMessaging() {
  return null;
}

export async function logAnalyticsScreenOrEvent(
  _eventName: string,
  _params?: Record<string, string | number | boolean>
): Promise<void> {
  // Web preview telemetry no-op
}

export function reportNonFatalError(error: unknown, context?: string): void {
  if (__DEV__) {
    console.warn('[GoaConnectWebError]', context ?? '', error);
  }
}
