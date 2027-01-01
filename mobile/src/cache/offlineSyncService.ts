import { Alert } from 'react-native';
import {
  runWithOfflineQueueCore,
  type OfflineEnqueueMeta,
  type OfflineSyncReason,
  type RunWithOfflineQueueCoreOptions,
  type RunWithOfflineQueueResult,
} from './offlineSyncCore';

export type { OfflineEnqueueMeta, OfflineSyncReason, RunWithOfflineQueueResult };

export type RunWithOfflineQueueOptions<T> = Omit<
  RunWithOfflineQueueCoreOptions<T>,
  'onNotify'
>;

/**
 * Standard Goa Connect write helper:
 * 1. Attempts the remote write first.
 * 2. On quota-exceeded or offline/network errors, silently persists the mutation
 *    in the local outbox (with 30-min initial backoff on quota errors so auto-sync
 *    doesn't immediately double-hit Firestore) and applies the optimistic cache
 *    update immediately. No popup is shown by default (`notifyUser` defaults to false).
 * 3. Non-recoverable errors (validation, permissions, etc.) are rethrown.
 */
export function runWithOfflineQueue<T>(
  options: RunWithOfflineQueueOptions<T>
): Promise<RunWithOfflineQueueResult<T>> {
  return runWithOfflineQueueCore({
    ...options,
    onNotify: (title, message) => Alert.alert(title, message),
  });
}
