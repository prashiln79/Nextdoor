import Constants from 'expo-constants';

export type MobileAppEnv = 'development' | 'staging' | 'production';

const extra = (Constants.expoConfig?.extra ?? {}) as {
  appEnv?: MobileAppEnv;
  appDisplayName?: string;
};

export const APP_ENV: MobileAppEnv =
  extra.appEnv ||
  (process.env.EXPO_PUBLIC_APP_ENV as MobileAppEnv | undefined) ||
  'development';

export const APP_DISPLAY_NAME: string =
  extra.appDisplayName || process.env.EXPO_PUBLIC_APP_NAME || 'Goa Connect';

export const USE_FIREBASE_EMULATORS: boolean =
  __DEV__ && process.env.EXPO_PUBLIC_USE_EMULATORS === 'true';

export const EMULATOR_HOST: string =
  process.env.EXPO_PUBLIC_EMULATOR_HOST || '10.0.2.2';

export const GOOGLE_WEB_CLIENT_ID: string =
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || '';

export const R2_WORKER_URL: string = (
  process.env.EXPO_PUBLIC_R2_WORKER_URL ||
  (USE_FIREBASE_EMULATORS ? `http://${EMULATOR_HOST}:8787` : '')
).replace(/\/+$/, '');
