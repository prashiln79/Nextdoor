import { Platform } from 'react-native';
import * as ExpoNotifications from 'expo-notifications';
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
import { getFirebaseDb } from '../../../config/firebase';
import { appCollection, appDoc } from '../../../config/firestorePaths';
import {
  getFcmTokenSafe,
  requestFcmPermission,
  subscribeFcmTokenRefresh,
} from '../../../config/messagingClient';
import type { NotificationItem } from '../../../shared';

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
  await updateDoc(appDoc(db, 'users', userId, 'notifications', notificationId), {
    readAt: Date.now(),
  });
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
}

async function persistFcmTokenDoc(userId: string, token: string): Promise<void> {
  if (!token) return;
  const db = getFirebaseDb();
  const deviceId = `android_${token.slice(0, 24).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  await setDoc(
    appDoc(db, 'users', userId, 'devices', deviceId),
    {
      token,
      platform: Platform.OS,
      updatedAt: Date.now(),
    },
    { merge: true }
  );
}

export async function requestAndRegisterFcmToken(userId: string): Promise<() => void> {
  if (Platform.OS === 'web') {
    return () => undefined;
  }

  try {
    await ExpoNotifications.setNotificationChannelAsync('goa-connect-general', {
      name: 'Community Updates',
      importance: ExpoNotifications.AndroidImportance.DEFAULT,
    }).catch(() => undefined);

    await ExpoNotifications.setNotificationChannelAsync('goa-connect-emergency', {
      name: 'Emergency & Civic Alerts',
      importance: ExpoNotifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
    }).catch(() => undefined);

    const existing = await ExpoNotifications.getPermissionsAsync();
    if (existing.status !== 'granted') {
      await ExpoNotifications.requestPermissionsAsync();
    }
    await requestFcmPermission();

    const token = await getFcmTokenSafe();
    if (token) {
      await persistFcmTokenDoc(userId, token);
    }

    return subscribeFcmTokenRefresh((refreshed) => {
      persistFcmTokenDoc(userId, refreshed).catch(() => undefined);
    });
  } catch {
    return () => undefined;
  }
}
