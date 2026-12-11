import {
  getInitialNotification,
  getToken,
  onMessage,
  onNotificationOpenedApp,
  onTokenRefresh,
  requestPermission,
  setBackgroundMessageHandler,
  type RemoteMessage,
} from '@react-native-firebase/messaging';
import { getFirebaseMessaging } from './firebase';

export type FcmRemoteMessage = RemoteMessage;

export function getMessagingInstance() {
  return getFirebaseMessaging();
}

export async function requestFcmPermission(): Promise<boolean> {
  try {
    const messaging = getMessagingInstance();
    const status = await requestPermission(messaging);
    return status === 1 || status === 2;
  } catch {
    return false;
  }
}

export async function getFcmTokenSafe(): Promise<string | null> {
  try {
    const messaging = getMessagingInstance();
    return await getToken(messaging);
  } catch {
    return null;
  }
}

export function subscribeFcmTokenRefresh(
  listener: (token: string) => void
): () => void {
  try {
    const messaging = getMessagingInstance();
    return onTokenRefresh(messaging, listener);
  } catch {
    return () => undefined;
  }
}

export function subscribeForegroundFcm(
  listener: (message: FcmRemoteMessage) => void
): () => void {
  try {
    const messaging = getMessagingInstance();
    return onMessage(messaging, listener);
  } catch {
    return () => undefined;
  }
}

export function subscribeFcmOpenedApp(
  listener: (message: FcmRemoteMessage) => void
): () => void {
  try {
    const messaging = getMessagingInstance();
    return onNotificationOpenedApp(messaging, listener);
  } catch {
    return () => undefined;
  }
}

export async function getInitialFcmNotification(): Promise<FcmRemoteMessage | null> {
  try {
    const messaging = getMessagingInstance();
    return await getInitialNotification(messaging);
  } catch {
    return null;
  }
}

export function registerFcmBackgroundHandler(): void {
  try {
    const messaging = getMessagingInstance();
    setBackgroundMessageHandler(messaging, async () => undefined);
  } catch {
    // Non-blocking when unsupported
  }
}
