import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  getInitialFcmNotification,
  subscribeFcmOpenedApp,
  subscribeForegroundFcm,
} from '../../../config/messagingClient';
import { useAuth } from '../../auth/context/AuthContext';
import {
  countUnreadNotifications,
  parseDeepLinkDataToRoute,
  type NotificationRouteTarget,
} from '../services/notificationHelpers';
import {
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  requestAndRegisterFcmToken,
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
      const now = Date.now();
      queryClient.setQueryData<NotificationItem[]>(
        ['notifications', firebaseUser?.uid],
        (prev) =>
          prev
            ? prev.map((item) =>
                item.id === notificationId ? { ...item, readAt: item.readAt ?? now } : item
              )
            : prev
      );
    },
  });

  const markAllMutation = useMutation({
    mutationFn: async (items: readonly NotificationItem[]) => {
      if (!firebaseUser) return;
      await markAllNotificationsRead(firebaseUser.uid, items);
    },
    onSuccess: () => {
      const now = Date.now();
      queryClient.setQueryData<NotificationItem[]>(
        ['notifications', firebaseUser?.uid],
        (prev) => (prev ? prev.map((item) => ({ ...item, readAt: item.readAt ?? now })) : prev)
      );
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
  const { firebaseUser, status } = useAuth();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (status !== 'authenticated' || !firebaseUser?.uid) return;
    let cleanupTokenListener: (() => void) | undefined;
    let cancelled = false;

    requestAndRegisterFcmToken(firebaseUser.uid)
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
  }, [firebaseUser?.uid, status]);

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

    return () => {
      unsubForeground();
      unsubOpened();
    };
  }, [firebaseUser?.uid, onNavigateTarget, queryClient]);
}
