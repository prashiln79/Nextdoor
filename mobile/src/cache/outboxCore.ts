import type {
  AuthorSnapshot,
  LocalitySnapshot,
  Post,
  PostType,
  PostVisibility,
  UserBadges,
  UserPublic,
} from '../shared';
import type { PickedImageAsset } from '../services/mediaPickerHelpers';

export type OutboxItemStatus = 'pending' | 'syncing' | 'failed';

export interface OutboxCreatePostPayload {
  clientPostId: string;
  author: UserPublic;
  tokenBadges?: UserBadges | null;
  type: PostType;
  body: string;
  locality: LocalitySnapshot;
  visibility: Extract<PostVisibility, 'public' | 'locality'>;
  categoryTag: string | null;
  localImages: PickedImageAsset[];
}

export interface OutboxAddCommentPayload {
  clientCommentId: string;
  postId: string;
  postAuthorId: string;
  author: UserPublic;
  tokenBadges?: UserBadges | null;
  body: string;
  parentCommentId: string | null;
  parentCommentAuthorId: string | null;
}

export interface OutboxAddNewsCommentPayload {
  clientCommentId: string;
  newsId: string;
  authorId: string;
  authorSnapshot: AuthorSnapshot;
  tokenBadges?: UserBadges | null;
  body: string;
  parentCommentId: string | null;
}

export interface OutboxToggleLikePayload {
  postId: string;
  userId: string;
  postAuthorId: string;
  actorName: string;
  actorAvatarUrl: string | null;
  desiredLiked: boolean;
}

export interface OutboxToggleFollowPayload {
  me: Pick<UserPublic, 'id' | 'displayName' | 'avatarUrl'>;
  target: Pick<UserPublic, 'id' | 'displayName' | 'avatarUrl' | 'followerCount'>;
  desiredFollowing: boolean;
}

export interface OutboxCreateGroupPayload {
  clientGroupId: string;
  name: string;
  description: string;
  category: string;
  visibility: 'public' | 'private';
  locality: LocalitySnapshot;
  ancestors: string[];
  createdBy: string;
}

export interface OutboxDeleteGroupPayload {
  groupId: string;
}

export type OutboxItem =
  | {
      id: string;
      userId: string;
      type: 'create_post';
      payload: OutboxCreatePostPayload;
      status: OutboxItemStatus;
      retryCount: number;
      retryAt?: number;
      lastError: string | null;
      createdAt: number;
      updatedAt: number;
    }
  | {
      id: string;
      userId: string;
      type: 'add_comment';
      payload: OutboxAddCommentPayload;
      status: OutboxItemStatus;
      retryCount: number;
      retryAt?: number;
      lastError: string | null;
      createdAt: number;
      updatedAt: number;
    }
  | {
      id: string;
      userId: string;
      type: 'add_news_comment';
      payload: OutboxAddNewsCommentPayload;
      status: OutboxItemStatus;
      retryCount: number;
      retryAt?: number;
      lastError: string | null;
      createdAt: number;
      updatedAt: number;
    }
  | {
      id: string;
      userId: string;
      type: 'toggle_like';
      payload: OutboxToggleLikePayload;
      status: OutboxItemStatus;
      retryCount: number;
      retryAt?: number;
      lastError: string | null;
      createdAt: number;
      updatedAt: number;
    }
  | {
      id: string;
      userId: string;
      type: 'toggle_follow';
      payload: OutboxToggleFollowPayload;
      status: OutboxItemStatus;
      retryCount: number;
      retryAt?: number;
      lastError: string | null;
      createdAt: number;
      updatedAt: number;
    }
  | {
      id: string;
      userId: string;
      type: 'create_group';
      payload: OutboxCreateGroupPayload;
      status: OutboxItemStatus;
      retryCount: number;
      retryAt?: number;
      lastError: string | null;
      createdAt: number;
      updatedAt: number;
    }
  | {
      id: string;
      userId: string;
      type: 'delete_group';
      payload: OutboxDeleteGroupPayload;
      status: OutboxItemStatus;
      retryCount: number;
      retryAt?: number;
      lastError: string | null;
      createdAt: number;
      updatedAt: number;
    };

export interface OutboxHandlers {
  createPost: (payload: OutboxCreatePostPayload) => Promise<Post | void>;
  addComment: (payload: OutboxAddCommentPayload) => Promise<void>;
  addNewsComment?: (payload: OutboxAddNewsCommentPayload) => Promise<void>;
  toggleLike: (payload: OutboxToggleLikePayload) => Promise<void>;
  toggleFollow: (payload: OutboxToggleFollowPayload) => Promise<void>;
  createGroup?: (payload: OutboxCreateGroupPayload) => Promise<void>;
  deleteGroup?: (payload: OutboxDeleteGroupPayload) => Promise<void>;
}

export function isQuotaExceededError(error: unknown): boolean {
  if (!error) return false;
  const code =
    typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code).toLowerCase()
      : '';
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return (
    code.includes('resource-exhausted') ||
    msg.includes('resource_exhausted') ||
    msg.includes('quota exceeded')
  );
}

export function isLikelyNetworkOutageError(error: unknown): boolean {
  if (!error) return false;
  if (isQuotaExceededError(error)) return true;
  const code =
    typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code).toLowerCase()
      : '';
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return (
    code.includes('unavailable') ||
    code.includes('network') ||
    msg.includes('network error') ||
    msg.includes('offline') ||
    msg.includes('timed out') ||
    msg.includes('failed to fetch') ||
    msg.includes('client is offline')
  );
}

/**
 * Adds a mutation to the FIFO outbox or coalesces idempotent toggle actions
 * (e.g. multiple offline like/unlike taps become one final desired state).
 */
export function enqueueOutboxItem(
  queue: readonly OutboxItem[],
  nextItem: OutboxItem
): OutboxItem[] {
  if (nextItem.type === 'toggle_like' || nextItem.type === 'toggle_follow') {
    const filtered = queue.filter((existing) => existing.id !== nextItem.id);
    return [...filtered, nextItem];
  }

  if (queue.some((existing) => existing.id === nextItem.id)) {
    return [...queue];
  }
  return [...queue, nextItem];
}

export function removeOutboxItemById(
  queue: readonly OutboxItem[],
  itemId: string
): OutboxItem[] {
  return queue.filter((item) => item.id !== itemId);
}

export function computeOutboxBackoffMs(retryCount: number): number {
  if (retryCount <= 0) return 0;
  return Math.min(60_000, 2_000 * 2 ** (retryCount - 1));
}

export async function processOutboxQueue(params: {
  queue: readonly OutboxItem[];
  handlers: OutboxHandlers;
  includeFailed?: boolean;
  respectBackoff?: boolean;
  maxAutoRetries?: number;
  nowMs?: () => number;
}): Promise<{
  remaining: OutboxItem[];
  syncedItems: OutboxItem[];
  failedItems: OutboxItem[];
  syncedPostsByItemId: Record<string, Post>;
}> {
  const nowFn = params.nowMs ?? (() => Date.now());
  const maxRetries = params.maxAutoRetries ?? 3;
  const remaining: OutboxItem[] = [];
  const syncedItems: OutboxItem[] = [];
  const failedItems: OutboxItem[] = [];
  const syncedPostsByItemId: Record<string, Post> = {};

  for (const item of params.queue) {
    if (item.status === 'failed' && !params.includeFailed) {
      remaining.push(item);
      continue;
    }

    const now = nowFn();
    if (
      params.respectBackoff &&
      item.status === 'pending' &&
      typeof item.retryAt === 'number' &&
      now < item.retryAt
    ) {
      remaining.push(item);
      continue;
    }

    try {
      switch (item.type) {
        case 'create_post': {
          const created = await params.handlers.createPost(item.payload);
          if (created) {
            syncedPostsByItemId[item.id] = created;
          }
          break;
        }
        case 'add_comment':
          await params.handlers.addComment(item.payload);
          break;
        case 'add_news_comment':
          if (!params.handlers.addNewsComment) {
            throw new Error('News comment sync handler is not configured.');
          }
          await params.handlers.addNewsComment(item.payload);
          break;
        case 'toggle_like':
          await params.handlers.toggleLike(item.payload);
          break;
        case 'toggle_follow':
          await params.handlers.toggleFollow(item.payload);
          break;
        case 'create_group':
          if (!params.handlers.createGroup) {
            throw new Error('Group creation sync handler is not configured.');
          }
          await params.handlers.createGroup(item.payload);
          break;
        case 'delete_group':
          if (!params.handlers.deleteGroup) {
            throw new Error('Group deletion sync handler is not configured.');
          }
          await params.handlers.deleteGroup(item.payload);
          break;
      }
      syncedItems.push(item);
    } catch (err) {
      const quotaHit = isQuotaExceededError(err);
      const transient = isLikelyNetworkOutageError(err);
      const nextRetryCount = item.retryCount + 1;
      const errMsg = quotaHit
        ? 'Waiting for daily sync quota to reset'
        : err instanceof Error
          ? err.message
          : String(err);
      const keepPending = quotaHit
        ? nextRetryCount < 48
        : transient && nextRetryCount < maxRetries;
      const failedAt = nowFn();
      const retryDelayMs = quotaHit
        ? 30 * 60_000
        : computeOutboxBackoffMs(nextRetryCount);
      const updated: OutboxItem = {
        ...item,
        status: keepPending ? 'pending' : 'failed',
        retryCount: nextRetryCount,
        ...(keepPending
          ? { retryAt: failedAt + retryDelayMs }
          : { retryAt: undefined }),
        lastError: errMsg,
        updatedAt: failedAt,
      };
      remaining.push(updated);
      if (!keepPending) {
        failedItems.push(updated);
      }
    }
  }

  return { remaining, syncedItems, failedItems, syncedPostsByItemId };
}
