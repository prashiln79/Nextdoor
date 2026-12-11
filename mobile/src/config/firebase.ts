import { getApp } from '@react-native-firebase/app';
import { getAnalytics, logEvent as rnfbLogEvent } from '@react-native-firebase/analytics';
import {
  initializeAppCheck,
  ReactNativeFirebaseAppCheckProvider,
} from '@react-native-firebase/app-check';
import { connectAuthEmulator, getAuth } from '@react-native-firebase/auth';
import {
  getCrashlytics,
  recordError as rnfbRecordError,
  setCrashlyticsCollectionEnabled,
} from '@react-native-firebase/crashlytics';
import {
  connectFirestoreEmulator,
  getFirestore,
} from '@react-native-firebase/firestore';
import {
  connectFunctionsEmulator,
  getFunctions,
} from '@react-native-firebase/functions';
import { getMessaging } from '@react-native-firebase/messaging';
import { getRemoteConfig } from '@react-native-firebase/remote-config';
import {
  connectStorageEmulator,
  getStorage,
} from '@react-native-firebase/storage';
import { EMULATOR_HOST, USE_FIREBASE_EMULATORS } from './env';

let initialized = false;

/**
 * Initializes native Android React Native Firebase services once at app boot.
 * Connects to the local Firebase Emulator Suite when EXPO_PUBLIC_USE_EMULATORS=true in __DEV__.
 */
export function initFirebaseServices(): void {
  if (initialized) return;

  const app = getApp();
  const auth = getAuth(app);
  const firestore = getFirestore(app);
  const storage = getStorage(app);
  const functions = getFunctions(app, 'asia-south1');
  const crashlytics = getCrashlytics(app);

  if (USE_FIREBASE_EMULATORS) {
    connectAuthEmulator(auth, `http://${EMULATOR_HOST}:9099`);
    connectFirestoreEmulator(firestore, EMULATOR_HOST, 8080);
    connectStorageEmulator(storage, EMULATOR_HOST, 9199);
    connectFunctionsEmulator(functions, EMULATOR_HOST, 5001);
  }

  // App Check: Play Integrity in release, Debug provider in __DEV__
  try {
    const provider = new ReactNativeFirebaseAppCheckProvider();
    provider.configure({
      android: {
        provider: __DEV__ ? 'debug' : 'playIntegrity',
      },
    });
    initializeAppCheck(app, {
      provider,
      isTokenAutoRefreshEnabled: true,
    });
  } catch (err) {
    console.warn('[Firebase] App Check init notice:', err);
  }

  setCrashlyticsCollectionEnabled(crashlytics, !__DEV__).catch(() => undefined);
  initialized = true;
}

export function getFirebaseAuth() {
  initFirebaseServices();
  return getAuth(getApp());
}

export function getFirebaseDb() {
  initFirebaseServices();
  return getFirestore(getApp());
}

export function getFirebaseStorage() {
  initFirebaseServices();
  return getStorage(getApp());
}

export function getFirebaseFunctions() {
  initFirebaseServices();
  return getFunctions(getApp(), 'asia-south1');
}

export function getFirebaseMessaging() {
  initFirebaseServices();
  return getMessaging(getApp());
}

export function getFirebaseRemoteConfig() {
  initFirebaseServices();
  return getRemoteConfig(getApp());
}

export async function logAnalyticsScreenOrEvent(
  eventName: string,
  params?: Record<string, string | number | boolean>
): Promise<void> {
  try {
    const analytics = getAnalytics(getApp());
    await rnfbLogEvent(analytics, eventName, params);
  } catch {
    // Non-blocking telemetry
  }
}

export function reportNonFatalError(error: unknown, context?: string): void {
  try {
    const crashlytics = getCrashlytics(getApp());
    const err = error instanceof Error ? error : new Error(String(error));
    rnfbRecordError(crashlytics, err, context);
  } catch {
    // Fallback safely in unit/non-native environments
  }
}
