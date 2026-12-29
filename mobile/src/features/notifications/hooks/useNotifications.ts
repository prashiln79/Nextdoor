import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import * as ExpoNotifications from 'expo-notifications';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  getInitialFcmNotification,
  subscribeFcmOpenedApp,
  subscribeForegroundFcm,
} from '../../../config/messagingClient';
import { useLocalityStore } from '../../../store/localityStore';
import { useAuth } from '../../auth/context/AuthContext';
import { getSeedLocalityAncestors } from '../../localities/services/localityService';
import {
  countUnreadNotifications,
  parseDeepLinkDataToRoute,
  type NotificationRouteTarget,
} from '../services/notificationHelpers';
import {
  configureForegroundNotificationHandler,
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  registerPushTokenIfPermitted,
  subscribeUnreadNotificationsCount,
} from '../services/notificationService';
import type { NotificationItem } from '../../../shared';

export function useNotificationsQuery() {
  const { firebaseUser } = useAuth();
  return useQuery({
    queryKey: ['notifications', firebaseUser?.uid],
    enabled: Boolean(firebaseUser?.uid),
    queryFn: () => fetchNotifications(firebaseUser!.uid),
  });
}

export function useUnreadNotificationsCount(): number {
  const { firebaseUser } = useAuth();
  const [liveCount, setLiveCount] = useState(0);

  useEffect(() => {
    if (!firebaseUser?.uid) {
      setLiveCount(0);
      return;
    }
    return subscribeUnreadNotificationsCount(firebaseUser.uid, setLiveCount);
  }, [firebaseUser?.uid]);

  return liveCount;
}

export function useNotificationActions() {
  const { firebaseUser } = useAuth();
  const queryClient = useQueryClient();

  const markReadMutation = useMutation({
    mutationFn: async (notificationId: string) => {
      if (!firebaseUser) return;
      await markNotificationRead(firebaseUser.uid, notificationId);
    },
    onMutate: async (notificationId) => {
      const key = ['notifications', firebaseUser?.uid] as const;
      const previous = queryClient.getQueryData<NotificationItem[]>(key);
      const now = Date.now();
      queryClient.setQueryData<NotificationItem[]>(key, (prev) =>
        prev
          ? prev.map((item) =>
              item.id === notificationId ? { ...item, readAt: item.readAt ?? now } : item
            )
          : prev
      );
      return { previous, key };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous !== undefined) {
        queryClient.setQueryData(ctx.key, ctx.previous);
      }
    },
  });

  const markAllMutation = useMutation({
    mutationFn: async (items: readonly NotificationItem[]) => {
      if (!firebaseUser) return;
      await markAllNotificationsRead(firebaseUser.uid, items);
    },
    onMutate: async () => {
      const key = ['notifications', firebaseUser?.uid] as const;
      const previous = queryClient.getQueryData<NotificationItem[]>(key);
      const now = Date.now();
      queryClient.setQueryData<NotificationItem[]>(key, (prev) =>
        prev ? prev.map((item) => ({ ...item, readAt: item.readAt ?? now })) : prev
      );
      return { previous, key };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous !== undefined) {
        queryClient.setQueryData(ctx.key, ctx.previous);
      }
    },
  });

  return {
    markRead: markReadMutation.mutate,
    markAllRead: markAllMutation.mutate,
    markingAll: markAllMutation.isPending,
    countUnread: countUnreadNotifications,
  };
}

export function useFcmNotificationWiring(
  onNavigateTarget: (target: NotificationRouteTarget) => void
): void {
  const { firebaseUser, status, isGuest } = useAuth();
  const activeLocality = useLocalityStore((s) => s.activeLocality);
  const queryClient = useQueryClient();

  useEffect(() => {
    configureForegroundNotificationHandler();
  }, []);

  useEffect(() => {
    if (status !== 'authenticated' || isGuest || !firebaseUser?.uid) return;
    let cleanupTokenListener: (() => void) | undefined;
    let cancelled = false;
    const localityIds = Array.from(
      new Set([activeLocality.id, ...getSeedLocalityAncestors(activeLocality.id)])
    );

    registerPushTokenIfPermitted(firebaseUser.uid, localityIds)
      .then((unsub) => {
        if (cancelled) {
          unsub();
        } else {
          cleanupTokenListener = unsub;
        }
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
      cleanupTokenListener?.();
    };
  }, [firebaseUser?.uid, status, isGuest, activeLocality.id]);

  useEffect(() => {
    if (!firebaseUser?.uid) return;

    const unsubForeground = subscribeForegroundFcm(() => {
      queryClient.invalidateQueries({ queryKey: ['notifications', firebaseUser.uid] });
    });

    const unsubOpened = subscribeFcmOpenedApp((remoteMessage) => {
      const target = parseDeepLinkDataToRoute(
        remoteMessage.data as Record<string, unknown> | undefined
      );
      onNavigateTarget(target);
    });

    getInitialFcmNotification()
      .then((initial) => {
        if (!initial) return;
        const target = parseDeepLinkDataToRoute(
          initial.data as Record<string, unknown> | undefined
        );
        onNavigateTarget(target);
      })
      .catch(() => undefined);

    if (Platform.OS === 'web') {
      return () => {
        unsubForeground();
        unsubOpened();
      };
    }

    const expoReceivedSub = ExpoNotifications.addNotificationReceivedListener(() => {
      queryClient.invalidateQueries({ queryKey: ['notifications', firebaseUser.uid] });
    });

    const expoResponseSub = ExpoNotifications.addNotificationResponseReceivedListener((response) => {
      const rawData = response.notification.request.content.data as
        | Record<string, unknown>
        | undefined;
      const notifId =
        typeof rawData?.notificationId === 'string' ? rawData.notificationId : undefined;
      if (notifId) {
        void markNotificationRead(firebaseUser.uid, notifId);
      }
      onNavigateTarget(parseDeepLinkDataToRoute(rawData));
    });

    ExpoNotifications.getLastNotificationResponseAsync()
      .then((lastResponse) => {
        if (!lastResponse) return;
        const rawData = lastResponse.notification.request.content.data as
          | Record<string, unknown>
          | undefined;
        const notifId =
          typeof rawData?.notificationId === 'string' ? rawData.notificationId : undefined;
        if (notifId) {
          void markNotificationRead(firebaseUser.uid, notifId);
        }
        onNavigateTarget(parseDeepLinkDataToRoute(rawData));
      })
      .catch(() => undefined);

    return () => {
      unsubForeground();
      unsubOpened();
      try {
        expoReceivedSub.remove();
        expoResponseSub.remove();
      } catch {
        // ignore
      }
    };
  }, [firebaseUser?.uid, onNavigateTarget, queryClient]);
}
