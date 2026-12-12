import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  DEFAULT_GUEST_ACCESS_CONFIG,
  normalizeGuestAccessConfig,
  type AppSettings,
  type GuestAccessConfig,
} from '../../../shared';
import { R2_WORKER_URL } from '../../../config/env';
import { getFirebaseAuth, getFirebaseDb, logAnalyticsScreenOrEvent } from '../../../config/firebase';
import { getDoc } from '../../../config/firestoreClient';
import { appDoc } from '../../../config/firestorePaths';
import { getCachedFeatureFlags, refreshRemoteConfigFlags } from '../../../config/remoteConfig';
import {
  checkSlidingWindowRateLimit as checkSlidingWindowRateLimitCore,
  setAuthAnalyticsDispatcher,
  setAuthAnalyticsDispatcherForTests,
  trackAuthAnalyticsEvent,
  trackGuestActivityIfApplicable,
  trackPromptShownAndConverted,
  type AnalyticsDispatcher,
  type AuthAnalyticsEventName,
} from './guestAccessCore';

export {
  setAuthAnalyticsDispatcherForTests,
  trackAuthAnalyticsEvent,
  trackGuestActivityIfApplicable,
  trackPromptShownAndConverted,
  type AnalyticsDispatcher,
  type AuthAnalyticsEventName,
};

setAuthAnalyticsDispatcher((name, params) => logAnalyticsScreenOrEvent(name, params));

let cachedGuestConfig: GuestAccessConfig = { ...DEFAULT_GUEST_ACCESS_CONFIG };

export function getCachedGuestAccessConfig(): GuestAccessConfig {
  return cachedGuestConfig;
}

/**
 * Loads live guest capability limits from Firestore `appSettings/global.guestAccess`
 * combined with Firebase Remote Config defaults so admins can adjust permissions cleanly
 * without shipping an app update.
 */
export async function fetchDynamicGuestAccessConfig(): Promise<GuestAccessConfig> {
  const rcFlags = await refreshRemoteConfigFlags().catch(() => getCachedFeatureFlags());
  let merged: GuestAccessConfig = normalizeGuestAccessConfig(rcFlags.guestAccess);

  try {
    const db = getFirebaseDb();
    const snap = await getDoc(appDoc(db, 'appSettings', 'global'));
    if (snap.exists()) {
      const settings = snap.data() as AppSettings;
      if (settings.guestAccess) {
        merged = normalizeGuestAccessConfig({
          ...merged,
          ...settings.guestAccess,
        });
      }
    }
  } catch {
    // Offline fallback uses Remote Config / shared defaults
  }

  cachedGuestConfig = merged;
  return merged;
}

export function checkSlidingWindowRateLimit(params: {
  uid: string;
  bucketKey: string;
  maxCount: number;
  windowMs: number;
  nowMs?: number;
}): Promise<{ allowed: boolean; remaining: number; resetInSeconds: number }> {
  return checkSlidingWindowRateLimitCore({
    ...params,
    storage: AsyncStorage,
  });
}

export async function enforceGuestReportRateLimit(params: {
  uid: string;
  isGuest: boolean;
  config?: GuestAccessConfig;
}): Promise<{ allowed: boolean; remaining: number; message?: string }> {
  if (!params.isGuest) {
    return { allowed: true, remaining: 999 };
  }
  const cfg = params.config ?? cachedGuestConfig;
  if (!cfg.allowGuestContentReports) {
    return {
      allowed: false,
      remaining: 0,
      message: 'Guest reporting is currently disabled by administrators.',
    };
  }

  // Server-side Worker KV enforcement when online and worker URL is configured
  if (R2_WORKER_URL) {
    try {
      const auth = getFirebaseAuth();
      const token = await auth.currentUser?.getIdToken().catch(() => null);
      if (token) {
        const res = await fetch(`${R2_WORKER_URL}/v1/guest/report-rate-check`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ maxPerHour: cfg.maxGuestReportsPerHour }),
        });
        if (res.status === 429) {
          const json = (await res.json().catch(() => ({}))) as { error?: string };
          return {
            allowed: false,
            remaining: 0,
            message:
              json.error ||
              `Guest reporting is limited to ${cfg.maxGuestReportsPerHour} per hour. Sign up for unlimited reporting.`,
          };
        }
      }
    } catch {
      // Offline / Worker unreachable: fall back to local sliding-window limit below
    }
  }

  const localRate = await checkSlidingWindowRateLimit({
    uid: params.uid,
    bucketKey: 'content_report',
    maxCount: cfg.maxGuestReportsPerHour,
    windowMs: 60 * 60 * 1000,
  });

  if (!localRate.allowed) {
    return {
      allowed: false,
      remaining: 0,
      message: `Guest reporting is capped at ${cfg.maxGuestReportsPerHour} reports per hour. Link your account to submit more.`,
    };
  }

  return { allowed: true, remaining: localRate.remaining };
}
