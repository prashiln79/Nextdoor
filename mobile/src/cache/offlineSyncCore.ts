import {
  isLikelyNetworkOutageError,
  isQuotaExceededError,
} from './outboxCore';

export type OfflineSyncReason = 'online' | 'quota' | 'offline';

export const QUOTA_INITIAL_RETRY_DELAY_MS = 30 * 60_000;

export interface OfflineEnqueueMeta {
  reason: 'quota' | 'offline';
  retryAt: number | undefined;
  lastError: string;
}

export interface RunWithOfflineQueueCoreOptions<T> {
  /** Primary remote write operation (Firestore / Worker API). */
  remote: () => Promise<T>;
  /** Local fallback value returned when queued (e.g. optimistic item). */
  optimisticValue: T;
  /** Enqueue the mutation in AsyncStorage outbox for automatic retry later. */
  enqueue: (meta: OfflineEnqueueMeta) => Promise<unknown>;
  /** Optional immediate cache update executed right after local queueing. */
  applyLocalCache?: (value: T) => void;
  /** Show a user-facing notice when queued locally. Defaults to false (silent internal sync). */
  notifyUser?: boolean;
  /** Optional short noun used in the confirmation message (e.g. "Your comment"). */
  itemLabel?: string;
  /** Injectable notification callback (Alert.alert in RN, spy in tests). */
  onNotify?: (title: string, message: string) => void;
  /** Injectable clock for deterministic tests. */
  now?: () => number;
}

export interface RunWithOfflineQueueResult<T> {
  value: T;
  queued: boolean;
  reason: OfflineSyncReason;
}

/**
 * Pure, React-Native-free core of Goa Connect's standard offline/quota write helper.
 */
export async function runWithOfflineQueueCore<T>(
  options: RunWithOfflineQueueCoreOptions<T>
): Promise<RunWithOfflineQueueResult<T>> {
  try {
    const value = await options.remote();
    return { value, queued: false, reason: 'online' };
  } catch (err) {
    if (!isLikelyNetworkOutageError(err)) {
      throw err;
    }

    const quotaHit = isQuotaExceededError(err);
    const nowFn = options.now ?? Date.now;
    const reason: 'quota' | 'offline' = quotaHit ? 'quota' : 'offline';
    const meta: OfflineEnqueueMeta = {
      reason,
      retryAt: quotaHit ? nowFn() + QUOTA_INITIAL_RETRY_DELAY_MS : undefined,
      lastError: quotaHit
        ? 'Waiting for daily sync quota to reset'
        : err instanceof Error
          ? err.message
          : String(err),
    };

    await options.enqueue(meta);
    options.applyLocalCache?.(options.optimisticValue);

    if (options.notifyUser === true && options.onNotify) {
      const subject = options.itemLabel?.trim() || 'Your change';
      const reasonText = quotaHit
        ? 'when Goa Connect quota resets'
        : 'when you are back online';
      options.onNotify(
        'Saved locally',
        `${subject} is saved on this device and will sync automatically ${reasonText}.`
      );
    }

    return {
      value: options.optimisticValue,
      queued: true,
      reason,
    };
  }
}
