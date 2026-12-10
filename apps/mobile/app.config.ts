import type { ConfigContext, ExpoConfig } from 'expo/config';
import fs from 'node:fs';
import path from 'node:path';

type AppEnvironment = 'development' | 'staging' | 'production';

const ENV_META: Record<
  AppEnvironment,
  {
    packageSuffix: string;
    nameSuffix: string;
    googleServicesFile: string;
  }
> = {
  development: {
    packageSuffix: '.dev',
    nameSuffix: ' (Dev)',
    googleServicesFile: './google-services.dev.json',
  },
  staging: {
    packageSuffix: '.staging',
    nameSuffix: ' (Staging)',
    googleServicesFile: './google-services.staging.json',
  },
  production: {
    packageSuffix: '',
    nameSuffix: '',
    googleServicesFile: './google-services.prod.json',
  },
};

function resolveEnvironment(): AppEnvironment {
  const raw = process.env.APP_ENV || process.env.EXPO_PUBLIC_APP_ENV || 'development';
  if (raw === 'production' || raw === 'staging' || raw === 'development') {
    return raw;
  }
  return 'development';
}

function resolveGoogleServicesPath(candidatePath: string): string {
  const absolute = path.resolve(__dirname, candidatePath);
  if (fs.existsSync(absolute)) {
    return candidatePath;
  }
  const fallback = path.resolve(__dirname, './google-services.json');
  if (fs.existsSync(fallback)) {
    return './google-services.json';
  }
  return './google-services.example.json';
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const pkg = require('./package.json');
  const version: string = config.version || pkg.version || '0.1.0';
  const [major = 0, minor = 1, patch = 0] = version
    .split('.')
    .map((part) => parseInt(part, 10) || 0);
  const versionCode = major * 10000 + minor * 100 + patch;

  const appEnv = resolveEnvironment();
  const meta = ENV_META[appEnv];
  const baseAppName = process.env.EXPO_PUBLIC_APP_NAME || 'Goa Connect';
  const basePackage = process.env.EXPO_PUBLIC_ANDROID_PACKAGE || 'com.goaconnect.app';

  return {
    ...config,
    name: `${baseAppName}${meta.nameSuffix}`,
    slug: 'goa-connect',
    scheme: ['goaconnect', `${basePackage}${meta.packageSuffix}`],
    platforms: ['android', 'web'],
    version,
    orientation: 'portrait',
    icon: './assets/icon.png',
    userInterfaceStyle: 'automatic',
    android: {
      package: `${basePackage}${meta.packageSuffix}`,
      versionCode,
      googleServicesFile: resolveGoogleServicesPath(meta.googleServicesFile),
      allowBackup: false,
      adaptiveIcon: {
        foregroundImage: './assets/adaptive-icon.png',
        monochromeImage: './assets/adaptive-icon.png',
        backgroundColor: '#16834A',
      },
      permissions: [
        'INTERNET',
        'ACCESS_NETWORK_STATE',
        'POST_NOTIFICATIONS',
        'ACCESS_COARSE_LOCATION',
      ],
      blockedPermissions: [
        'android.permission.READ_MEDIA_IMAGES',
        'android.permission.READ_MEDIA_VIDEO',
        'android.permission.READ_MEDIA_AUDIO',
        'android.permission.READ_EXTERNAL_STORAGE',
        'android.permission.WRITE_EXTERNAL_STORAGE',
        'android.permission.RECORD_AUDIO',
      ],
    },
    web: {
      favicon: './assets/favicon.png',
    },
    plugins: [
      './plugins/withHardwareFeatures.js',
      'expo-localization',
      [
        'expo-splash-screen',
        {
          image: './assets/splash-icon.png',
          imageWidth: 160,
          resizeMode: 'contain',
          backgroundColor: '#16834A',
        },
      ],
      [
        'expo-notifications',
        {
          icon: './assets/notification-icon.png',
          color: '#16834A',
        },
      ],
      [
        'expo-image-picker',
        {
          photosPermission: false,
          cameraPermission: false,
          microphonePermission: false,
        },
      ],
      '@react-native-firebase/app',
      '@react-native-firebase/crashlytics',
      '@react-native-firebase/messaging',
      '@react-native-google-signin/google-signin',
      [
        'expo-build-properties',
        {
          android: {
            minSdkVersion: 24,
            compileSdkVersion: 37,
            targetSdkVersion: 36,
            kotlinVersion: '2.4.0',
            enableMinifyInReleaseBuilds: true,
            enableShrinkResourcesInReleaseBuilds: true,
            extraProguardRules:
              '-keep class com.reactnativegooglesignin.** { *; }\n-dontwarn com.reactnativegooglesignin.**\n-keep class com.google.android.gms.auth.api.signin.** { *; }\n-keep class com.google.android.gms.common.** { *; }\n-dontwarn com.google.android.gms.**',
          },
        },
      ],
    ],
    extra: {
      appEnv,
      appDisplayName: baseAppName,
      eas: {
        projectId: 'd3a931b7-d29c-4678-bcc6-78ea12320a43',
      },
    },
  };
};
