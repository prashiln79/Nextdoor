export interface FcmRemoteMessage {
  messageId?: string;
  data?: Record<string, string | object>;
  notification?: {
    title?: string;
    body?: string;
  };
}

export function getMessagingInstance(): null {
  return null;
}

export async function requestFcmPermission(): Promise<boolean> {
  return false;
}

export async function getFcmTokenSafe(): Promise<string | null> {
  return null;
}

export function subscribeFcmTokenRefresh(): () => void {
  return () => undefined;
}

export function subscribeForegroundFcm(): () => void {
  return () => undefined;
}

export function subscribeFcmOpenedApp(): () => void {
  return () => undefined;
}

export async function getInitialFcmNotification(): Promise<FcmRemoteMessage | null> {
  return null;
}

export function registerFcmBackgroundHandler(): void {
  // No-op on web preview
}
