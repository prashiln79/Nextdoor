import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import type { QueryClient } from '@tanstack/react-query';
import { create } from 'zustand';
import { getUserOutboxStorageKey } from './cachePolicies';
import {
  invalidateOnCommentChanged,
  invalidateOnFollowChanged,
  invalidateOnPostCreated,
} from './cacheInvalidation';
import { useEngagementStore } from '../store/engagementStore';
import {
  enqueueOutboxItem,
  processOutboxQueue,
  removeOutboxItemById,
  type OutboxAddCommentPayload,
  type OutboxAddNewsCommentPayload,
  type OutboxCreateGroupPayload,
  type OutboxCreatePostPayload,
  type OutboxDeleteGroupPayload,
  type OutboxHandlers,
  type OutboxItem,
  type OutboxToggleFollowPayload,
  type OutboxToggleLikePayload,
} from './outboxCore';
import { useUiPrefsStore } from '../store/uiPrefsStore';

interface OutboxStoreState {
  activeUid: string | null;
  items: OutboxItem[];
  flushing: boolean;
  setActiveUserQueue: (uid: string | null, items: OutboxItem[]) => void;
  setItems: (items: OutboxItem[]) => void;
  setFlushing: (flushing: boolean) => void;
  resetInMemory: () => void;
}

export const useOutboxStore = create<OutboxStoreState>((set) => ({
  activeUid: null,
  items: [],
  flushing: false,
  setActiveUserQueue: (activeUid, items) => set({ activeUid, items }),
  setItems: (items) => set({ items }),
  setFlushing: (flushing) => set({ flushing }),
  resetInMemory: () => set({ activeUid: null, items: [], flushing: false }),
}));

async function persistQueue(uid: string | null, items: readonly OutboxItem[]): Promise<void> {
  if (!uid) return;
  const key = getUserOutboxStorageKey(uid);
  if (items.length === 0) {
    await AsyncStorage.removeItem(key).catch(() => undefined);
    return;
  }
  await AsyncStorage.setItem(key, JSON.stringify(items)).catch(() => undefined);
}

export async function hydrateOutboxForUser(uid: string | null): Promise<void> {
  if (!uid) {
    useOutboxStore.getState().resetInMemory();
    return;
  }
  try {
    const raw = await AsyncStorage.getItem(getUserOutboxStorageKey(uid));
    const parsed = raw ? (JSON.parse(raw) as OutboxItem[]) : [];
    const safeItems = Array.isArray(parsed)
      ? parsed.filter((item) => item && item.userId === uid)
      : [];
    useOutboxStore.getState().setActiveUserQueue(uid, safeItems);
  } catch {
    useOutboxStore.getState().setActiveUserQueue(uid, []);
  }
}

export async function clearOutboxForUser(uid: string | null): Promise<void> {
  useOutboxStore.getState().resetInMemory();
  if (uid) {
    await AsyncStorage.removeItem(getUserOutboxStorageKey(uid)).catch(() => undefined);
  }
}

export async function enqueueOfflinePost(
  uid: string,
  payload: OutboxCreatePostPayload
): Promise<OutboxItem> {
  const now = Date.now();
  const item: OutboxItem = {
    id: `post:${payload.clientPostId}`,
    userId: uid,
    type: 'create_post',
    payload,
    status: 'pending',
    retryCount: 0,
    lastError: null,
    createdAt: now,
    updatedAt: now,
  };
  const next = enqueueOutboxItem(useOutboxStore.getState().items, item);
  useOutboxStore.getState().setActiveUserQueue(uid, next);
  await persistQueue(uid, next);
  return item;
}

export async function enqueueOfflineComment(
  uid: string,
  payload: OutboxAddCommentPayload
): Promise<OutboxItem> {
  const now = Date.now();
  const item: OutboxItem = {
    id: `cmt:${payload.clientCommentId}`,
    userId: uid,
    type: 'add_comment',
    payload,
    status: 'pending',
    retryCount: 0,
    lastError: null,
    createdAt: now,
    updatedAt: now,
  };
  const next = enqueueOutboxItem(useOutboxStore.getState().items, item);
  useOutboxStore.getState().setActiveUserQueue(uid, next);
  await persistQueue(uid, next);
  return item;
}

export async function enqueueOfflineNewsComment(
  uid: string,
  payload: OutboxAddNewsCommentPayload,
  meta?: { retryAt?: number; lastError?: string | null }
): Promise<OutboxItem> {
  const now = Date.now();
  const item: OutboxItem = {
    id: `ncmt:${payload.clientCommentId}`,
    userId: uid,
    type: 'add_news_comment',
    payload,
    status: 'pending',
    retryCount: 0,
    ...(typeof meta?.retryAt === 'number' ? { retryAt: meta.retryAt } : {}),
    lastError: meta?.lastError ?? null,
    createdAt: now,
    updatedAt: now,
  };
  const next = enqueueOutboxItem(useOutboxStore.getState().items, item);
  useOutboxStore.getState().setActiveUserQueue(uid, next);
  await persistQueue(uid, next);
  return item;
}

export async function enqueueOfflineLike(
  uid: string,
  payload: OutboxToggleLikePayload
): Promise<OutboxItem> {
  const now = Date.now();
  const item: OutboxItem = {
    id: `like:${payload.userId}:${payload.postId}`,
    userId: uid,
    type: 'toggle_like',
    payload,
    status: 'pending',
    retryCount: 0,
    lastError: null,
    createdAt: now,
    updatedAt: now,
  };
  const next = enqueueOutboxItem(useOutboxStore.getState().items, item);
  useOutboxStore.getState().setActiveUserQueue(uid, next);
  await persistQueue(uid, next);
  return item;
}

export async function enqueueOfflineFollow(
  uid: string,
  payload: OutboxToggleFollowPayload
): Promise<OutboxItem> {
  const now = Date.now();
  const item: OutboxItem = {
    id: `follow:${payload.me.id}:${payload.target.id}`,
    userId: uid,
    type: 'toggle_follow',
    payload,
    status: 'pending',
    retryCount: 0,
    lastError: null,
    createdAt: now,
    updatedAt: now,
  };
  const next = enqueueOutboxItem(useOutboxStore.getState().items, item);
  useOutboxStore.getState().setActiveUserQueue(uid, next);
  await persistQueue(uid, next);
  return item;
}

export async function enqueueOfflineCreateGroup(
  uid: string,
  payload: OutboxCreateGroupPayload,
  meta?: { retryAt?: number; lastError?: string | null }
): Promise<OutboxItem> {
  const now = Date.now();
  const item: OutboxItem = {
    id: `grp_create:${payload.clientGroupId}`,
    userId: uid,
    type: 'create_group',
    payload,
    status: 'pending',
    retryCount: 0,
    ...(typeof meta?.retryAt === 'number' ? { retryAt: meta.retryAt } : {}),
    lastError: meta?.lastError ?? null,
    createdAt: now,
    updatedAt: now,
  };
  const next = enqueueOutboxItem(useOutboxStore.getState().items, item);
  useOutboxStore.getState().setActiveUserQueue(uid, next);
  await persistQueue(uid, next);
  return item;
}

export async function enqueueOfflineDeleteGroup(
  uid: string,
  payload: OutboxDeleteGroupPayload,
  meta?: { retryAt?: number; lastError?: string | null }
): Promise<OutboxItem> {
  const now = Date.now();
  const item: OutboxItem = {
    id: `grp_del:${payload.groupId}`,
    userId: uid,
    type: 'delete_group',
    payload,
    status: 'pending',
    retryCount: 0,
    ...(typeof meta?.retryAt === 'number' ? { retryAt: meta.retryAt } : {}),
    lastError: meta?.lastError ?? null,
    createdAt: now,
    updatedAt: now,
  };
  const next = enqueueOutboxItem(useOutboxStore.getState().items, item);
  useOutboxStore.getState().setActiveUserQueue(uid, next);
  await persistQueue(uid, next);
  return item;
}

export async function discardOutboxItem(uid: string | null, itemId: string): Promise<void> {
  const next = removeOutboxItemById(useOutboxStore.getState().items, itemId);
  useOutboxStore.getState().setItems(next);
  await persistQueue(uid, next);
}

export async function flushUserOutbox(params: {
  uid: string;
  queryClient: QueryClient;
  handlers: OutboxHandlers;
  includeFailed?: boolean;
}): Promise<void> {
  const store = useOutboxStore.getState();
  if (store.flushing || store.activeUid !== params.uid || store.items.length === 0) {
    return;
  }

  store.setFlushing(true);
  try {
    const { remaining, syncedItems, syncedPostsByItemId } = await processOutboxQueue({
      queue: store.items,
      handlers: params.handlers,
      includeFailed: params.includeFailed,
      respectBackoff: !params.includeFailed,
    });

    // Only overwrite items if user didn't log out mid-flight
    if (useOutboxStore.getState().activeUid === params.uid) {
      useOutboxStore.getState().setItems(remaining);
      await persistQueue(params.uid, remaining);
    }

    for (const item of syncedItems) {
      if (item.type === 'create_post') {
        invalidateOnPostCreated(
          params.queryClient,
          item.payload.author.id,
          syncedPostsByItemId[item.id]
        );
      } else if (item.type === 'add_comment') {
        invalidateOnCommentChanged(params.queryClient, item.payload.postId);
      } else if (item.type === 'add_news_comment') {
        void params.queryClient.invalidateQueries({
          queryKey: ['newsComments', item.payload.newsId],
        });
        void params.queryClient.invalidateQueries({
          queryKey: ['newsDetail', item.payload.newsId],
        });
        void params.queryClient.invalidateQueries({
          queryKey: ['newsFeed'],
        });
      } else if (item.type === 'toggle_like') {
        useEngagementStore.getState().confirmLike(item.payload.postId, {
          isLikedByMe: item.payload.desiredLiked,
        });
        void params.queryClient.invalidateQueries({
          queryKey: ['postDetail', item.payload.postId],
        });
      } else if (item.type === 'toggle_follow') {
        invalidateOnFollowChanged(
          params.queryClient,
          item.payload.me.id,
          item.payload.target.id
        );
      } else if (item.type === 'create_group' || item.type === 'delete_group') {
        void params.queryClient.invalidateQueries({ queryKey: ['groups'] });
      }
    }
  } finally {
    useOutboxStore.getState().setFlushing(false);
  }
}

/**
 * Automatically flushes queued offline actions with exponential backoff while
 * avoiding tight retry loops, and retries recoverable items on reconnection or
 * returning to the foreground.
 */
export function useOutboxAutoSync(params: {
  uid: string | null;
  queryClient: QueryClient;
  handlers: OutboxHandlers;
}): void {
  const isOffline = useUiPrefsStore((s) => s.isOffline);
  const items = useOutboxStore((s) => s.items);
  const handlersRef = useRef(params.handlers);
  handlersRef.current = params.handlers;
  const wasOfflineRef = useRef(isOffline);

  useEffect(() => {
    void hydrateOutboxForUser(params.uid);
  }, [params.uid]);

  useEffect(() => {
    const reconnected = wasOfflineRef.current && !isOffline;
    wasOfflineRef.current = isOffline;

    if (!params.uid || isOffline) return;

    if (reconnected && items.length > 0) {
      void flushUserOutbox({
        uid: params.uid,
        queryClient: params.queryClient,
        handlers: handlersRef.current,
        includeFailed: true,
      });
      return;
    }

    const pendingItems = items.filter((i) => i.status === 'pending');
    if (pendingItems.length === 0) return;

    const now = Date.now();
    const readyNow = pendingItems.some(
      (item) => typeof item.retryAt !== 'number' || now >= item.retryAt
    );

    if (readyNow) {
      void flushUserOutbox({
        uid: params.uid,
        queryClient: params.queryClient,
        handlers: handlersRef.current,
      });
      return;
    }

    const nextRetryAt = Math.min(
      ...pendingItems.map((item) => item.retryAt ?? now + 2_000)
    );
    const delayMs = Math.max(250, nextRetryAt - now);
    const timer = setTimeout(() => {
      if (!useUiPrefsStore.getState().isOffline && params.uid) {
        void flushUserOutbox({
          uid: params.uid,
          queryClient: params.queryClient,
          handlers: handlersRef.current,
        });
      }
    }, delayMs);

    return () => clearTimeout(timer);
  }, [isOffline, items, params.queryClient, params.uid]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      if (
        nextState === 'active' &&
        params.uid &&
        !useUiPrefsStore.getState().isOffline &&
        useOutboxStore.getState().items.length > 0
      ) {
        void flushUserOutbox({
          uid: params.uid,
          queryClient: params.queryClient,
          handlers: handlersRef.current,
          includeFailed: true,
        });
      }
    });
    return () => sub.remove();
  }, [params.queryClient, params.uid]);
}
