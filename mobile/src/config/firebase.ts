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
  initializeFirestore,
} from '@react-native-firebase/firestore';
import { getMessaging } from '@react-native-firebase/messaging';
import { getRemoteConfig } from '@react-native-firebase/remote-config';
import { EMULATOR_HOST, USE_FIREBASE_EMULATORS } from './env';

let initialized = false;

/**
 * Initializes native Android React Native Firebase services once at app boot.
 * Media uploads bypass Firebase Storage and use Cloudflare R2 via the Cloudflare Worker.
 */
export function initFirebaseServices(): void {
  if (initialized) return;

  const app = getApp();
  const auth = getAuth(app);
  const firestore = initializeFirestore(app, {
    persistence: true,
    cacheSizeBytes: 50 * 1024 * 1024,
  });
  const crashlytics = getCrashlytics(app);

  if (USE_FIREBASE_EMULATORS) {
    connectAuthEmulator(auth, `http://${EMULATOR_HOST}:9099`);
    connectFirestoreEmulator(firestore, EMULATOR_HOST, 8080);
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
