import React, { useEffect, useMemo } from 'react';
import NetInfo from '@react-native-community/netinfo';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { I18nextProvider } from 'react-i18next';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { initFirebaseServices } from '../config/firebase';
import { ThemeProvider, useTheme } from '../design-system';
import { AuthProvider } from '../features/auth/context/AuthContext';
import i18n from '../i18n';
import { useUiPrefsStore } from '../store/uiPrefsStore';

function ThemedStatusBar(): React.JSX.Element {
  const { isDark } = useTheme();
  return <StatusBar style={isDark ? 'light' : 'dark'} />;
}

export function AppProviders({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  const setIsOffline = useUiPrefsStore((s) => s.setIsOffline);
  const language = useUiPrefsStore((s) => s.language);

  const queryClient = useMemo(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: 2,
            staleTime: 60_000,
            gcTime: 1000 * 60 * 15,
          },
        },
      }),
    []
  );

  useEffect(() => {
    try {
      initFirebaseServices();
    } catch (err) {
      console.warn('[AppProviders] Firebase native init notice:', err);
    }

    const unsubscribe = NetInfo.addEventListener((state) => {
      const offline = state.isConnected === false || state.isInternetReachable === false;
      setIsOffline(offline);
    });
    return () => unsubscribe();
  }, [setIsOffline]);

  useEffect(() => {
    if (i18n.language !== language) {
      i18n.changeLanguage(language).catch(() => undefined);
    }
  }, [language]);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <I18nextProvider i18n={i18n}>
            <ThemeProvider>
              <AuthProvider>
                <ThemedStatusBar />
                {children}
              </AuthProvider>
            </ThemeProvider>
          </I18nextProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
