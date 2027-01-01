import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { QueryClient } from '@tanstack/react-query';
import { Image as ExpoImage } from 'expo-image';
import {
  CACHE_POLICIES,
  getUserCacheStorageKey,
  shouldDehydrateCacheQuery,
} from './cachePolicies';

function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (failureCount >= 2) return false;
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code).toLowerCase()
      : '';
  if (
    code.includes('permission-denied') ||
    code.includes('unauthenticated') ||
    code.includes('invalid-argument') ||
    code.includes('not-found')
  ) {
    return false;
  }
  return true;
}

export function createAppQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: CACHE_POLICIES.feed.staleTime,
        gcTime: CACHE_POLICIES.feed.gcTime,
        networkMode: 'offlineFirst',
        refetchOnMount: true,
        refetchOnReconnect: true,
        refetchOnWindowFocus: true,
        retry: shouldRetryQuery,
      },
      mutations: {
        networkMode: 'offlineFirst',
        retry: 0,
      },
    },
  });
}

export function createUserAsyncStoragePersister(uid: string | null | undefined) {
  const storageKey = getUserCacheStorageKey(uid);
  return createAsyncStoragePersister({
    storage: AsyncStorage,
    key: storageKey,
    throttleTime: CACHE_POLICIES.persistence.throttleTime,
  });
}

export const defaultPersistDehydrateOptions = {
  shouldDehydrateQuery: (query: { queryKey: readonly unknown[]; state: { status: string } }) =>
    shouldDehydrateCacheQuery(query.queryKey, query.state.status),
};

export async function clearUserSessionCaches(params: {
  queryClient: QueryClient;
  previousUid?: string | null;
  clearImageDiskCache?: boolean;
}): Promise<void> {
  await params.queryClient.cancelQueries();
  params.queryClient.clear();

  try {
    await ExpoImage.clearMemoryCache();
    if (params.clearImageDiskCache) {
      await ExpoImage.clearDiskCache();
    }
  } catch {
    // Non-blocking on web preview or unsupported platforms
  }

  const keysToDelete = new Set<string>([getUserCacheStorageKey('guest')]);
  if (params.previousUid) {
    keysToDelete.add(getUserCacheStorageKey(params.previousUid));
  }

  await Promise.allSettled(
    Array.from(keysToDelete).map((key) => AsyncStorage.removeItem(key))
  );
}
