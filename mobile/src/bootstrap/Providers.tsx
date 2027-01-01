import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { QueryClient } from '@tanstack/react-query';
import { I18nextProvider } from 'react-i18next';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { CACHE_POLICIES } from '../cache/cachePolicies';
import {
  clearPersistedEngagementForUser,
  hydrateEngagementForUser,
} from '../cache/engagementPersistence';
import { initConnectivityAndFocusSync } from '../cache/networkMonitor';
import { clearOutboxForUser, useOutboxAutoSync } from '../cache/offlineOutbox';
import { createOutboxHandlers } from '../cache/outboxHandlers';
import type { OutboxHandlers } from '../cache/outboxCore';
import {
  clearUserSessionCaches,
  createAppQueryClient,
  createUserAsyncStoragePersister,
  defaultPersistDehydrateOptions,
} from '../cache/queryClientConfig';
import { initFirebaseServices } from '../config/firebase';
import { ThemeProvider, useTheme } from '../design-system';
import { AuthProvider, useAuth } from '../features/auth/context/AuthContext';
import { InAppUpdateChecker } from './InAppUpdateChecker';
import { unregisterCurrentDeviceFromWorker } from '../features/notifications/services/notificationService';
import i18n from '../i18n';
import { useEngagementStore } from '../store/engagementStore';
import { useMessagesReadStore } from '../store/messagesReadStore';
import { useUiPrefsStore } from '../store/uiPrefsStore';

function ThemedStatusBar(): React.JSX.Element {
  const { isDark } = useTheme();
  return <StatusBar style={isDark ? 'light' : 'dark'} />;
}

function OutboxSyncCoordinator({
  uid,
  queryClient,
}: {
  uid: string | null;
  queryClient: QueryClient;
}): null {
  const handlers = useMemo<OutboxHandlers>(() => createOutboxHandlers(), []);

  useOutboxAutoSync({ uid, queryClient, handlers });
  return null;
}

function PersistedQueryShell({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  const { firebaseUser } = useAuth();
  const uid = firebaseUser?.uid ?? null;
  const previousUidRef = useRef<string | null>(null);

  const queryClient = useMemo(() => createAppQueryClient(), []);
  const persister = useMemo(() => createUserAsyncStoragePersister(uid), [uid]);

  useEffect(() => {
    const prevUid = previousUidRef.current;
    if (prevUid !== uid) {
      if (prevUid) {
        void clearPersistedEngagementForUser(prevUid);
        void useMessagesReadStore.getState().clearForUser(prevUid);
        void clearUserSessionCaches({ queryClient, previousUid: prevUid });
        void clearOutboxForUser(prevUid);
      } else {
        useEngagementStore.getState().clearUserEngagement();
        queryClient.clear();
      }
      previousUidRef.current = uid;
    }
    void hydrateEngagementForUser(uid);
    void useMessagesReadStore.getState().hydrateForUser(uid);
  }, [queryClient, uid]);

  const handleBeforeLogout = useCallback(async (loggingOutUid: string | null) => {
    await clearPersistedEngagementForUser(loggingOutUid);
    await useMessagesReadStore.getState().clearForUser(loggingOutUid);
    await clearUserSessionCaches({
      queryClient,
      previousUid: loggingOutUid,
    });
    await clearOutboxForUser(loggingOutUid);
  }, [queryClient]);

  // Attach cleanup hook on window-safe global handler so AuthContext logout invokes it before signOut
  useEffect(() => {
    registerSessionCacheClearHook(handleBeforeLogout);
    return () => registerSessionCacheClearHook(null);
  }, [handleBeforeLogout]);

  return (
    <PersistQueryClientProvider
      key={uid ?? 'guest'}
      client={queryClient}
      persistOptions={{
        persister,
        maxAge: CACHE_POLICIES.persistence.maxAge,
        buster: CACHE_POLICIES.persistence.buster,
        dehydrateOptions: defaultPersistDehydrateOptions,
      }}
    >
      <OutboxSyncCoordinator uid={uid} queryClient={queryClient} />
      {children}
    </PersistQueryClientProvider>
  );
}

let sessionCacheClearHook: ((uid: string | null) => Promise<void>) | null = null;

function registerSessionCacheClearHook(
  fn: ((uid: string | null) => Promise<void>) | null
): void {
  sessionCacheClearHook = fn;
}

export async function runRegisteredSessionCacheClear(uid: string | null): Promise<void> {
  await unregisterCurrentDeviceFromWorker().catch(() => undefined);
  if (sessionCacheClearHook) {
    await sessionCacheClearHook(uid);
  }
}

export function AppProviders({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  const language = useUiPrefsStore((s) => s.language);

  useEffect(() => {
    try {
      initFirebaseServices();
    } catch (err) {
      console.warn('[AppProviders] Firebase native init notice:', err);
    }

    return initConnectivityAndFocusSync();
  }, []);

  useEffect(() => {
    if (i18n.language !== language) {
      i18n.changeLanguage(language).catch(() => undefined);
    }
  }, [language]);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <I18nextProvider i18n={i18n}>
          <ThemeProvider>
            <AuthProvider onBeforeLogout={runRegisteredSessionCacheClear}>
              <PersistedQueryShell>
                <ThemedStatusBar />
                <InAppUpdateChecker />
                {children}
              </PersistedQueryShell>
            </AuthProvider>
          </ThemeProvider>
        </I18nextProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
