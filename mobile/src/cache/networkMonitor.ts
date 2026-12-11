import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';
import NetInfo, { type NetInfoStateType } from '@react-native-community/netinfo';
import { focusManager, onlineManager } from '@tanstack/react-query';
import { useUiPrefsStore } from '../store/uiPrefsStore';

let initialized = false;

/**
 * Connects NetInfo & React Native AppState to TanStack Query's onlineManager
 * and focusManager so feeds revalidate automatically when coming back online
 * or returning to the app foreground.
 */
export function initConnectivityAndFocusSync(): () => void {
  const setIsOffline = useUiPrefsStore.getState().setIsOffline;

  const unsubscribeNet = NetInfo.addEventListener((state) => {
    const online = state.isConnected !== false && state.isInternetReachable !== false;
    onlineManager.setOnline(online);
    setIsOffline(!online);
  });

  if (initialized) {
    return unsubscribeNet;
  }
  initialized = true;

  const appStateSub = AppState.addEventListener('change', (nextState) => {
    if (Platform.OS !== 'web') {
      focusManager.setFocused(nextState === 'active');
    }
  });

  return () => {
    unsubscribeNet();
    appStateSub.remove();
    initialized = false;
  };
}

export function useNetworkConnectivity(): {
  isOnline: boolean;
  isOffline: boolean;
  connectionType: NetInfoStateType | 'unknown';
} {
  const isOffline = useUiPrefsStore((s) => s.isOffline);
  const [connectionType, setConnectionType] = useState<NetInfoStateType | 'unknown'>('unknown');

  useEffect(() => {
    return NetInfo.addEventListener((state) => {
      setConnectionType(state.type);
    });
  }, []);

  return {
    isOnline: !isOffline,
    isOffline,
    connectionType,
  };
}
