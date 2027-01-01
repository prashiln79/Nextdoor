export const CACHE_STORAGE_PREFIX = '@goa-connect/rq-cache';
export const OUTBOX_STORAGE_PREFIX = '@goa-connect/outbox';

/**
 * Configurable freshness, GC, persistence, and media policies across Goa Connect.
 * No screen or service should hardcode ad-hoc cache expiry durations.
 */
export const CACHE_POLICIES = {
  feed: {
    pageSize: 20,
    staleTime: 60_000, // Background revalidate on mount/foreground after 1 min
    gcTime: 24 * 60 * 60_000, // Keep cached feeds on disk for 24h
    refetchOnMount: true as const,
    refetchOnWindowFocus: true as const,
    refetchOnReconnect: true as const,
  },
  postDetail: {
    staleTime: 5 * 60_000, // 5-minute stale time per specification
    gcTime: 24 * 60 * 60_000,
  },
  comments: {
    staleTime: 2 * 60_000, // 2-minute stale time per specification
    gcTime: 24 * 60 * 60_000,
  },
  profile: {
    staleTime: 15 * 60_000, // 15-minute stale time per specification
    gcTime: 24 * 60 * 60_000,
  },
  locality: {
    staleTime: 24 * 60 * 60_000, // 24-hour stale time per specification
    gcTime: 7 * 24 * 60 * 60_000,
  },
  news: {
    staleTime: 3 * 60_000,
    gcTime: 24 * 60 * 60_000,
  },
  bookmarks: {
    staleTime: 10 * 60_000,
    gcTime: 24 * 60 * 60_000,
  },
  media: {
    publicCachePolicy: 'memory-disk' as const,
    privateCachePolicy: 'none' as const,
    immutableCacheControl: 'public, max-age=31536000, immutable',
    privateCacheControl: 'private, no-store',
  },
  persistence: {
    maxAge: 24 * 60 * 60_000,
    buster: 'goa-connect-cache-v2',
    throttleTime: 1000,
  },
} as const;

export const SENSITIVE_QUERY_PREFIXES: readonly string[] = [
  'auth',
  'claims',
  'privateProfile',
  'signedMediaUrl',
  'verificationRequests',
  'myVerificationRequests',
  'token',
];

export const PERSISTABLE_QUERY_PREFIXES: readonly string[] = [
  'feed',
  'homeFeed',
  'postDetail',
  'postComments',
  'postLiked',
  'userPublic',
  'userPosts',
  'userPostsLikes',
  'bookmarks',
  'isFollowing',
  'localities',
  'homeNewsCarousel',
  'homeCmsFeed',
  'newsFeed',
  'newsDetail',
  'newsComments',
  'newsLiked',
  'newsCorrections',
  'followedPublishers',
  'publisherProfile',
  'publisherNews',
  'businesses',
  'exploreBusinesses',
  'business',
  'businessRecommendations',
  'exploreEvents',
  'events',
  'groups',
  'localNeighbours',
  'marketplaceListings',
  'citizenReports',
  'citizenReportDetail',
  'citizenReportTimeline',
  'citizenReportComments',
  'citizenReportSubscribed',
  'localityAlerts',
  'notifications',
  'searchPosts',
  'searchBusinessesBase',
  'myAppIssues',
];

/**
 * Security filter ensuring authentication credentials, signed verification URLs,
 * and private PII are never written to persisted AsyncStorage query cache.
 */
export function shouldDehydrateCacheQuery(
  queryKey: readonly unknown[],
  status: string
): boolean {
  if (status !== 'success') return false;
  const rootKey = typeof queryKey[0] === 'string' ? queryKey[0] : '';
  if (!rootKey) return false;
  if (SENSITIVE_QUERY_PREFIXES.includes(rootKey)) return false;
  return PERSISTABLE_QUERY_PREFIXES.includes(rootKey);
}

export function getUserCacheStorageKey(uid: string | null | undefined): string {
  const safeUid = uid ? uid.replace(/[^a-zA-Z0-9_-]/g, '_') : 'guest';
  return `${CACHE_STORAGE_PREFIX}:${safeUid}`;
}

export function getUserOutboxStorageKey(uid: string | null | undefined): string {
  const safeUid = uid ? uid.replace(/[^a-zA-Z0-9_-]/g, '_') : 'guest';
  return `${OUTBOX_STORAGE_PREFIX}:${safeUid}`;
}

export function getUserEngagementStorageKey(uid: string | null | undefined): string {
  const safeUid = uid ? uid.replace(/[^a-zA-Z0-9_-]/g, '_') : 'guest';
  return `goa_connect_engagement_v1:${safeUid}`;
}
