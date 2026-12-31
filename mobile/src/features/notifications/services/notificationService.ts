import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as ExpoNotifications from 'expo-notifications';
import { Platform } from 'react-native';
import { getFirebaseAuth, getFirebaseDb } from '../../../config/firebase';
import { R2_WORKER_URL } from '../../../config/env';
import {
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from '../../../config/firestoreClient';
import { appCollection, appDoc } from '../../../config/firestorePaths';
import { subscribeFcmTokenRefresh } from '../../../config/messagingClient';
import type { NotificationItem, NotificationPreferences } from '../../../shared';

export const ANDROID_NOTIFICATION_CHANNELS = {
  community: 'goa-connect-community',
  alerts: 'goa-connect-emergency',
  marketplace: 'goa-connect-marketplace',
  events: 'goa-connect-events',
} as const;

const PUSH_DEVICE_STATE_STORAGE_KEY = '@goa-connect/push_device_state_v1';

interface StoredPushDeviceState {
  userId: string;
  deviceId: string;
  expoPushToken: string | null;
}

let foregroundHandlerConfigured = false;
let channelsConfigured = false;

export function configureForegroundNotificationHandler(): void {
  if (foregroundHandlerConfigured || Platform.OS === 'web') return;
  foregroundHandlerConfigured = true;
  try {
    ExpoNotifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: true,
      }),
    });
  } catch {
    // Unsupported in non-native test environments
  }
}

export function resolveEasProjectId(): string | null {
  const fromExtra = (
    Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined
  )?.eas?.projectId;
  const fromEasConfig = (Constants as { easConfig?: { projectId?: string } }).easConfig
    ?.projectId;
  return (fromExtra || fromEasConfig || 'd3a931b7-d29c-4678-bcc6-78ea12320a43').trim() || null;
}

export async function setupAndroidNotificationChannels(): Promise<void> {
  if (Platform.OS !== 'android' || channelsConfigured) return;
  channelsConfigured = true;
  try {
    await Promise.all([
      ExpoNotifications.setNotificationChannelAsync(ANDROID_NOTIFICATION_CHANNELS.community, {
        name: 'Community Updates',
        description: 'Locality updates, comments, replies, likes, and news digests',
        importance: ExpoNotifications.AndroidImportance.DEFAULT,
      }),
      ExpoNotifications.setNotificationChannelAsync(ANDROID_NOTIFICATION_CHANNELS.alerts, {
        name: 'Emergency & Civic Alerts',
        description: 'High-priority public safety alerts, water & power outages',
        importance: ExpoNotifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#DC2626',
      }),
      ExpoNotifications.setNotificationChannelAsync(ANDROID_NOTIFICATION_CHANNELS.marketplace, {
        name: 'Marketplace Messages',
        description: 'Buyer and seller enquiries in Goa Marketplace',
        importance: ExpoNotifications.AndroidImportance.HIGH,
      }),
      ExpoNotifications.setNotificationChannelAsync(ANDROID_NOTIFICATION_CHANNELS.events, {
        name: 'Events & Reminders',
        description: 'Reminders for upcoming Goa community events and festivals',
        importance: ExpoNotifications.AndroidImportance.DEFAULT,
      }),
    ]);
  } catch {
    channelsConfigured = false;
  }
}

async function getAuthenticatedIdToken(): Promise<string | null> {
  try {
    const auth = getFirebaseAuth();
    if (!auth.currentUser) return null;
    return await auth.currentUser.getIdToken();
  } catch {
    return null;
  }
}

async function workerNotificationFetch<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH';
    body?: unknown;
    idToken?: string | null;
  } = {}
): Promise<T | null> {
  if (!R2_WORKER_URL) return null;
  const token = options.idToken ?? (await getAuthenticatedIdToken());
  if (!token) return null;

  const res = await fetch(`${R2_WORKER_URL}${path}`, {
    method: options.method ?? 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  if (!res.ok) {
    throw new Error(`Notification API failed (${res.status})`);
  }
  return (await res.json()) as T;
}

async function getOrCreateStableDeviceId(): Promise<string> {
  try {
    const raw = await AsyncStorage.getItem(PUSH_DEVICE_STATE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredPushDeviceState>;
      if (typeof parsed.deviceId === 'string' && parsed.deviceId.trim()) {
        return parsed.deviceId;
      }
    }
  } catch {
    // ignore storage read error
  }
  return `dev_${Platform.OS}_${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 10)}`;
}

async function readStoredPushDeviceState(): Promise<StoredPushDeviceState | null> {
  try {
    const raw = await AsyncStorage.getItem(PUSH_DEVICE_STATE_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as StoredPushDeviceState) : null;
  } catch {
    return null;
  }
}

async function writeStoredPushDeviceState(state: StoredPushDeviceState | null): Promise<void> {
  try {
    if (!state) {
      await AsyncStorage.removeItem(PUSH_DEVICE_STATE_STORAGE_KEY);
    } else {
      await AsyncStorage.setItem(PUSH_DEVICE_STATE_STORAGE_KEY, JSON.stringify(state));
    }
  } catch {
    // non-fatal
  }
}

export async function getPushPermissionStatus(): Promise<
  'granted' | 'denied' | 'undetermined' | 'unavailable'
> {
  if (Platform.OS === 'web') return 'unavailable';
  try {
    const res = await ExpoNotifications.getPermissionsAsync();
    if (res.granted || res.status === 'granted') return 'granted';
    if (res.canAskAgain === false || res.status === 'denied') return 'denied';
    return 'undetermined';
  } catch {
    return 'unavailable';
  }
}

export async function obtainExpoPushTokenSafe(): Promise<string | null> {
  if (Platform.OS === 'web') return null;
  if (!Device.isDevice) {
    // Simulators/emulators without Play Services or APNs cannot obtain production Expo push tokens
    return null;
  }
  const projectId = resolveEasProjectId();
  if (!projectId) return null;
  try {
    const tokenRes = await ExpoNotifications.getExpoPushTokenAsync({ projectId });
    return typeof tokenRes.data === 'string' && tokenRes.data.trim() ? tokenRes.data.trim() : null;
  } catch (err) {
    console.warn('[push] getExpoPushTokenAsync failed:', err instanceof Error ? err.message : err);
    return null;
  }
}

async function persistFallbackFirestoreDevice(userId: string, token: string): Promise<void> {
  if (!token) return;
  const db = getFirebaseDb();
  const deviceId = `${Platform.OS}_${token.slice(-20).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  await setDoc(
    appDoc(db, 'users', userId, 'devices', deviceId),
    {
      token,
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
      updatedAt: Date.now(),
    },
    { merge: true }
  ).catch(() => undefined);
}

async function registerTokenWithBackend(
  userId: string,
  expoPushToken: string,
  localityIds: readonly string[]
): Promise<void> {
  const prevState = await readStoredPushDeviceState();
  const deviceId = prevState?.deviceId || (await getOrCreateStableDeviceId());

  if (prevState && prevState.userId && prevState.userId !== userId && prevState.expoPushToken) {
    await workerNotificationFetch('/api/notifications/devices/unregister', {
      method: 'POST',
      body: {
        expoPushToken: prevState.expoPushToken,
        deviceId: prevState.deviceId,
      },
    }).catch(() => undefined);
  }

  const platform = Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web';
  const appVersion = Constants.expoConfig?.version ?? null;
  const deviceName = Device.modelName ?? Device.deviceName ?? null;

  await workerNotificationFetch('/api/notifications/devices/register', {
    method: 'POST',
    body: {
      expoPushToken,
      platform,
      deviceId,
      deviceName,
      appVersion,
      localityIds: localityIds.length > 0 ? localityIds : ['loc_in_ga'],
    },
  }).catch((err) => {
    console.warn(
      '[push] device registration with Worker failed:',
      err instanceof Error ? err.message : err
    );
  });

  await persistFallbackFirestoreDevice(userId, expoPushToken);
  await writeStoredPushDeviceState({
    userId,
    deviceId,
    expoPushToken,
  });
}

/**
 * Registers or refreshes the device Expo push token ONLY if permission is already granted
 * (never triggers an unprompted OS modal at cold start).
 */
export async function registerPushTokenIfPermitted(
  userId: string,
  localityIds: readonly string[] = ['loc_in_ga']
): Promise<() => void> {
  if (Platform.OS === 'web') return () => undefined;

  configureForegroundNotificationHandler();
  await setupAndroidNotificationChannels();

  try {
    const status = await getPushPermissionStatus();
    if (status === 'granted') {
      const token = await obtainExpoPushTokenSafe();
      if (token) {
        await registerTokenWithBackend(userId, token, localityIds);
      }
    }

    const expoTokenSub = ExpoNotifications.addPushTokenListener((pushToken) => {
      if (typeof pushToken.data === 'string' && pushToken.data.startsWith('ExponentPushToken')) {
        void registerTokenWithBackend(userId, pushToken.data, localityIds);
      }
    });

    const fcmUnsub = subscribeFcmTokenRefresh(() => {
      void obtainExpoPushTokenSafe().then((nextExpoToken) => {
        if (nextExpoToken) {
          return registerTokenWithBackend(userId, nextExpoToken, localityIds);
        }
        return undefined;
      });
    });

    return () => {
      try {
        expoTokenSub.remove();
      } catch {
        // ignore
      }
      fcmUnsub();
    };
  } catch {
    return () => undefined;
  }
}

/**
 * Contextual permission prompt triggered intentionally by user action (e.g., Settings toggle
 * or "Turn On" banner in Notifications Inbox).
 */
export async function requestContextualPushPermissionAndRegister(
  userId: string,
  localityIds: readonly string[] = ['loc_in_ga']
): Promise<'granted' | 'denied' | 'unavailable'> {
  if (Platform.OS === 'web') return 'unavailable';
  configureForegroundNotificationHandler();
  await setupAndroidNotificationChannels();

  try {
    let existing = await ExpoNotifications.getPermissionsAsync();
    if (!existing.granted && existing.canAskAgain !== false) {
      existing = await ExpoNotifications.requestPermissionsAsync({
        ios: {
          allowAlert: true,
          allowBadge: true,
          allowSound: true,
        },
      });
    }
    if (!existing.granted) {
      return 'denied';
    }
    const token = await obtainExpoPushTokenSafe();
    if (token) {
      await registerTokenWithBackend(userId, token, localityIds);
    }
    return 'granted';
  } catch {
    return 'unavailable';
  }
}

/**
 * Disables the registered push token for the current session BEFORE Firebase signOut()
 * clears the caller's auth token.
 */
export async function unregisterCurrentDeviceFromWorker(): Promise<void> {
  if (Platform.OS === 'web') return;
  const stored = await readStoredPushDeviceState();
  if (!stored?.expoPushToken && !stored?.deviceId) return;
  try {
    await workerNotificationFetch('/api/notifications/devices/unregister', {
      method: 'POST',
      body: {
        ...(stored.expoPushToken ? { expoPushToken: stored.expoPushToken } : {}),
        ...(stored.deviceId ? { deviceId: stored.deviceId } : {}),
      },
    });
  } catch {
    // Non-blocking: logout must still proceed cleanly offline
  } finally {
    await writeStoredPushDeviceState(null);
  }
}

export async function syncNotificationPreferencesWithWorker(
  preferences: NotificationPreferences
): Promise<void> {
  await workerNotificationFetch('/api/notifications/preferences', {
    method: 'PATCH',
    body: preferences,
  }).catch(() => undefined);
}

export async function fetchNotifications(
  userId: string,
  maxCount = 50
): Promise<NotificationItem[]> {
  const db = getFirebaseDb();
  const snap = await getDocs(
    query(
      appCollection(db, 'users', userId, 'notifications'),
      orderBy('createdAt', 'desc'),
      limit(maxCount)
    )
  );
  return snap.docs.map((d) => d.data() as NotificationItem);
}

export function subscribeUnreadNotificationsCount(
  userId: string,
  onCount: (count: number) => void
): () => void {
  const db = getFirebaseDb();
  try {
    const q = query(
      appCollection(db, 'users', userId, 'notifications'),
      where('readAt', '==', null),
      limit(50)
    );
    return onSnapshot(
      q,
      (snap) => onCount(snap.size),
      () => undefined
    );
  } catch {
    return () => undefined;
  }
}

export async function markNotificationRead(
  userId: string,
  notificationId: string
): Promise<void> {
  const db = getFirebaseDb();
  await Promise.all([
    updateDoc(appDoc(db, 'users', userId, 'notifications', notificationId), {
      readAt: Date.now(),
    }).catch(() => undefined),
    workerNotificationFetch('/api/notifications/read', {
      method: 'POST',
      body: { notificationId },
    }).catch(() => undefined),
  ]);
}

export async function markAllNotificationsRead(
  userId: string,
  items: readonly NotificationItem[]
): Promise<void> {
  const unread = items.filter((item) => item.readAt === null);
  if (unread.length === 0) return;

  const db = getFirebaseDb();
  const now = Date.now();
  for (let i = 0; i < unread.length; i += 400) {
    const chunk = unread.slice(i, i + 400);
    const batch = writeBatch(db);
    for (const item of chunk) {
      batch.update(appDoc(db, 'users', userId, 'notifications', item.id), { readAt: now });
    }
    await batch.commit();
  }
  await workerNotificationFetch('/api/notifications/read', {
    method: 'POST',
    body: { markAll: true },
  }).catch(() => undefined);
}

/**
 * Triggers server-verified Worker push delivery after an authoritative Firestore mutation
 * (comment, reply, like, eligible locality post, or Marketplace enquiry).
 */
export async function triggerDomainEventPushNotification(params: {
  eventKind: 'post_comment' | 'comment_reply' | 'post_like' | 'locality_post' | 'marketplace_inquiry';
  targetId: string;
  commentId?: string;
  inquiryId?: string;
}): Promise<void> {
  await workerNotificationFetch('/api/notifications/events', {
    method: 'POST',
    body: params,
  }).catch(() => undefined);
}

export async function sendTestPushViaWorker(expoPushToken: string): Promise<{
  ok: boolean;
  httpStatus?: number;
  ticket?: { status?: string; id?: string; message?: string; details?: Record<string, unknown> } | null;
  error?: string | null;
}> {
  if (!R2_WORKER_URL) {
    return { ok: false, error: 'R2_WORKER_URL is not configured in this build.' };
  }
  const token = await getAuthenticatedIdToken();
  if (!token) {
    return { ok: false, error: 'Sign in with Google or Email first.' };
  }
  const res = await fetch(`${R2_WORKER_URL}/api/notifications/test`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ expoPushToken }),
  });
  const text = await res.text().catch(() => '');
  try {
    return JSON.parse(text);
  } catch {
    return { ok: false, httpStatus: res.status, error: text.slice(0, 200) || `HTTP ${res.status}` };
  }
}

export const requestAndRegisterFcmToken = registerPushTokenIfPermitted;
