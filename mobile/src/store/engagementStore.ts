import { create } from 'zustand';

export type EngagementSyncStatus = 'idle' | 'syncing' | 'queued' | 'synced' | 'error';

export interface EngagementEntry {
  likeCount: number;
  commentCount: number;
  isLikedByMe: boolean;
  isBookmarkedByMe: boolean;
  updatedAt: number;
  version: number;
  syncStatus: EngagementSyncStatus;
}

export interface EngagementSeed {
  likeCount?: number;
  commentCount?: number;
  isLikedByMe?: boolean;
  isBookmarkedByMe?: boolean;
  updatedAt?: number;
  version?: number;
  syncStatus?: EngagementSyncStatus;
}

interface EngagementStoreState {
  entities: Record<string, EngagementEntry>;
  snapshots: Record<string, EngagementEntry>;
  inFlightLikes: Record<string, true>;

  setEngagement: (postId: string, data: EngagementSeed) => void;
  /**
   * Reconciles server or Firestore listener data without overwriting newer
   * optimistic, in-flight, or queued local state.
   */
  syncEngagement: (postId: string, serverData: EngagementSeed) => boolean;
  /**
   * Returns true if the optimistic transition was applied and the caller should
   * send the backend request; false if a like/unlike request is already in flight
   * or the post is already in the desired state.
   */
  optimisticLike: (postId: string, base?: EngagementSeed) => boolean;
  optimisticUnlike: (postId: string, base?: EngagementSeed) => boolean;
  confirmLike: (
    postId: string,
    serverState?: { isLikedByMe?: boolean; likeCount?: number; updatedAt?: number }
  ) => void;
  markLikeQueued: (postId: string) => void;
  updateCommentCount: (
    postId: string,
    value: number,
    mode?: 'absolute' | 'delta',
    base?: EngagementSeed
  ) => void;
  setBookmark: (postId: string, bookmarked: boolean, base?: EngagementSeed) => void;
  rollbackMutation: (postId: string) => void;
  clearUserEngagement: () => void;
}

function buildEntry(
  existing: EngagementEntry | undefined,
  seed: EngagementSeed | undefined,
  now = Date.now()
): EngagementEntry {
  return {
    likeCount: Math.max(0, seed?.likeCount ?? existing?.likeCount ?? 0),
    commentCount: Math.max(0, seed?.commentCount ?? existing?.commentCount ?? 0),
    isLikedByMe: seed?.isLikedByMe ?? existing?.isLikedByMe ?? false,
    isBookmarkedByMe: seed?.isBookmarkedByMe ?? existing?.isBookmarkedByMe ?? false,
    updatedAt: seed?.updatedAt ?? existing?.updatedAt ?? now,
    version: seed?.version ?? existing?.version ?? 0,
    syncStatus: seed?.syncStatus ?? existing?.syncStatus ?? 'idle',
  };
}

export const useEngagementStore = create<EngagementStoreState>((set, get) => ({
  entities: {},
  snapshots: {},
  inFlightLikes: {},

  setEngagement: (postId, data) => {
    if (!postId) return;
    const now = Date.now();
    set((state) => {
      const existing = state.entities[postId];
      const next = buildEntry(existing, data, now);
      return {
        entities: {
          ...state.entities,
          [postId]: next,
        },
      };
    });
  },

  syncEngagement: (postId, serverData) => {
    if (!postId) return false;
    const state = get();
    const existing = state.entities[postId];

    // Never let a listener or background fetch clobber an active optimistic or queued mutation.
    if (
      existing &&
      (state.inFlightLikes[postId] ||
        existing.syncStatus === 'syncing' ||
        existing.syncStatus === 'queued')
    ) {
      return false;
    }

    // Reject older server snapshots when timestamp or version is strictly behind.
    if (existing) {
      if (
        typeof serverData.version === 'number' &&
        serverData.version < existing.version
      ) {
        return false;
      }
      if (
        typeof serverData.updatedAt === 'number' &&
        existing.updatedAt > 0 &&
        serverData.updatedAt < existing.updatedAt &&
        existing.syncStatus !== 'idle'
      ) {
        return false;
      }
    }

    const now = Date.now();
    const next: EngagementEntry = {
      likeCount: Math.max(0, serverData.likeCount ?? existing?.likeCount ?? 0),
      commentCount: Math.max(0, serverData.commentCount ?? existing?.commentCount ?? 0),
      isLikedByMe: serverData.isLikedByMe ?? existing?.isLikedByMe ?? false,
      isBookmarkedByMe: serverData.isBookmarkedByMe ?? existing?.isBookmarkedByMe ?? false,
      updatedAt: Math.max(existing?.updatedAt ?? 0, serverData.updatedAt ?? now),
      version: Math.max(existing?.version ?? 0, serverData.version ?? 0),
      syncStatus: serverData.syncStatus ?? 'synced',
    };

    // Skip state churn if nothing meaningful changed
    if (
      existing &&
      existing.likeCount === next.likeCount &&
      existing.commentCount === next.commentCount &&
      existing.isLikedByMe === next.isLikedByMe &&
      existing.isBookmarkedByMe === next.isBookmarkedByMe &&
      existing.syncStatus === next.syncStatus
    ) {
      return false;
    }

    set((prev) => ({
      entities: {
        ...prev.entities,
        [postId]: next,
      },
    }));
    return true;
  },

  optimisticLike: (postId, base) => {
    if (!postId) return false;
    const state = get();
    const existing = buildEntry(state.entities[postId], base);
    if (existing.isLikedByMe) {
      return false;
    }
    const now = Date.now();
    const next: EngagementEntry = {
      ...existing,
      isLikedByMe: true,
      likeCount: existing.likeCount + 1,
      updatedAt: now,
      version: existing.version + 1,
      syncStatus: 'syncing',
    };
    const snapshotToKeep = state.snapshots[postId] ?? existing;
    set((prev) => ({
      entities: { ...prev.entities, [postId]: next },
      snapshots: { ...prev.snapshots, [postId]: snapshotToKeep },
      inFlightLikes: { ...prev.inFlightLikes, [postId]: true },
    }));
    return true;
  },

  optimisticUnlike: (postId, base) => {
    if (!postId) return false;
    const state = get();
    const existing = buildEntry(state.entities[postId], base);
    if (!existing.isLikedByMe) {
      return false;
    }
    const now = Date.now();
    const next: EngagementEntry = {
      ...existing,
      isLikedByMe: false,
      likeCount: Math.max(0, existing.likeCount - 1),
      updatedAt: now,
      version: existing.version + 1,
      syncStatus: 'syncing',
    };
    const snapshotToKeep = state.snapshots[postId] ?? existing;
    set((prev) => ({
      entities: { ...prev.entities, [postId]: next },
      snapshots: { ...prev.snapshots, [postId]: snapshotToKeep },
      inFlightLikes: { ...prev.inFlightLikes, [postId]: true },
    }));
    return true;
  },

  confirmLike: (postId, serverState) => {
    if (!postId) return;
    const now = Date.now();
    set((prev) => {
      const existing = prev.entities[postId];
      const nextSnapshots = { ...prev.snapshots };
      delete nextSnapshots[postId];
      const nextInFlight = { ...prev.inFlightLikes };
      delete nextInFlight[postId];

      if (!existing && !serverState) {
        return { snapshots: nextSnapshots, inFlightLikes: nextInFlight };
      }

      const reconciled: EngagementEntry = {
        ...buildEntry(existing, undefined, now),
        ...(typeof serverState?.isLikedByMe === 'boolean'
          ? { isLikedByMe: serverState.isLikedByMe }
          : {}),
        ...(typeof serverState?.likeCount === 'number'
          ? { likeCount: Math.max(0, serverState.likeCount) }
          : {}),
        updatedAt: serverState?.updatedAt ?? now,
        version: (existing?.version ?? 0) + 1,
        syncStatus: 'synced',
      };
      return {
        entities: { ...prev.entities, [postId]: reconciled },
        snapshots: nextSnapshots,
        inFlightLikes: nextInFlight,
      };
    });
  },

  markLikeQueued: (postId) => {
    if (!postId) return;
    set((prev) => {
      const existing = prev.entities[postId];
      const nextInFlight = { ...prev.inFlightLikes };
      delete nextInFlight[postId];
      if (!existing) {
        return { inFlightLikes: nextInFlight };
      }
      return {
        entities: {
          ...prev.entities,
          [postId]: {
            ...existing,
            syncStatus: 'queued',
            updatedAt: Date.now(),
          },
        },
        inFlightLikes: nextInFlight,
      };
    });
  },

  updateCommentCount: (postId, value, mode = 'absolute', base) => {
    if (!postId) return;
    const now = Date.now();
    set((prev) => {
      const existing = buildEntry(prev.entities[postId], base, now);
      const nextCount =
        mode === 'delta' ? Math.max(0, existing.commentCount + value) : Math.max(0, value);
      return {
        entities: {
          ...prev.entities,
          [postId]: {
            ...existing,
            commentCount: nextCount,
            updatedAt: now,
            version: existing.version + 1,
          },
        },
      };
    });
  },

  setBookmark: (postId, bookmarked, base) => {
    if (!postId) return;
    const now = Date.now();
    set((prev) => {
      const existing = buildEntry(prev.entities[postId], base, now);
      return {
        entities: {
          ...prev.entities,
          [postId]: {
            ...existing,
            isBookmarkedByMe: bookmarked,
            updatedAt: now,
            version: existing.version + 1,
          },
        },
      };
    });
  },

  rollbackMutation: (postId) => {
    if (!postId) return;
    set((prev) => {
      const snapshot = prev.snapshots[postId];
      const nextSnapshots = { ...prev.snapshots };
      delete nextSnapshots[postId];
      const nextInFlight = { ...prev.inFlightLikes };
      delete nextInFlight[postId];

      if (!snapshot) {
        const existing = prev.entities[postId];
        if (!existing) {
          return { snapshots: nextSnapshots, inFlightLikes: nextInFlight };
        }
        return {
          entities: {
            ...prev.entities,
            [postId]: { ...existing, syncStatus: 'error' },
          },
          snapshots: nextSnapshots,
          inFlightLikes: nextInFlight,
        };
      }

      return {
        entities: {
          ...prev.entities,
          [postId]: {
            ...snapshot,
            syncStatus: 'error',
            updatedAt: Date.now(),
          },
        },
        snapshots: nextSnapshots,
        inFlightLikes: nextInFlight,
      };
    });
  },

  clearUserEngagement: () => {
    set((prev) => {
      const cleared: Record<string, EngagementEntry> = {};
      for (const [id, entry] of Object.entries(prev.entities)) {
        cleared[id] = {
          ...entry,
          isLikedByMe: false,
          isBookmarkedByMe: false,
          syncStatus: 'idle',
        };
      }
      return {
        entities: cleared,
        snapshots: {},
        inFlightLikes: {},
      };
    });
  },
}));

/** Granular selector: subscribes only to a single post/news item's engagement state. */
export function usePostEngagement(postId: string | undefined): EngagementEntry | undefined {
  return useEngagementStore((state) => (postId ? state.entities[postId] : undefined));
}

export function selectEngagement(postId: string): EngagementEntry | undefined {
  return useEngagementStore.getState().entities[postId];
}
