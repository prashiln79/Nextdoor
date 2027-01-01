import { useEffect } from 'react';
import { Platform } from 'react-native';

/**
 * Triggers native Google Play In-App Updates (Flexible sheet) on Android
 * production/internal-testing builds installed from the Play Store.
 * Safely no-ops on Web, iOS, emulators, and dev builds without Play Store.
 */
export function InAppUpdateChecker(): null {
  useEffect(() => {
    if (Platform.OS !== 'android' || __DEV__) {
      return;
    }

    let cancelled = false;
    let removeListener: (() => void) | null = null;

    const run = async () => {
      try {
        const mod = await import('sp-react-native-in-app-updates');
        if (cancelled) return;
        const SpInAppUpdates = mod.default;
        const { IAUInstallStatus, IAUUpdateKind } = mod;

        const inAppUpdates = new SpInAppUpdates(false);
        const result = await inAppUpdates.checkNeedsUpdate();
        if (cancelled || !result.shouldUpdate) {
          return;
        }

        const statusListener = (event: { status: number }) => {
          if (event.status === IAUInstallStatus.DOWNLOADED) {
            inAppUpdates.removeStatusUpdateListener(statusListener);
            void inAppUpdates.installUpdate();
          }
        };

        inAppUpdates.addStatusUpdateListener(statusListener);
        removeListener = () => {
          inAppUpdates.removeStatusUpdateListener(statusListener);
        };

        await inAppUpdates.startUpdate({
          updateType: IAUUpdateKind.FLEXIBLE,
        });
      } catch {
        // Expected on sideloaded APKs, emulators, or devices without Play Store.
      }
    };

    void run();

    return () => {
      cancelled = true;
      removeListener?.();
    };
  }, []);

  return null;
}
