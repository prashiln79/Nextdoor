/**
 * Shared Firebase namespace constants so Goa Connect coexists cleanly inside an
 * existing Firebase project without colliding with other app roots.
 *
 * Firestore structure: `nextdoor/data/<collection>/...`
 * Storage structure:   `nextdoor/<public|private>/...`
 */
export const FIRESTORE_NAMESPACE_COLLECTION = 'nextdoor' as const;
export const FIRESTORE_NAMESPACE_DOC = 'data' as const;
export const FIRESTORE_NAMESPACE_PREFIX = 'nextdoor/data' as const;

export const STORAGE_NAMESPACE_PREFIX = 'nextdoor' as const;

export const FIRESTORE_COLLECTIONS = {
  users: 'users',
  localities: 'localities',
  posts: 'posts',
  publishers: 'publishers',
  news: 'news',
  citizenReports: 'citizenReports',
  groups: 'groups',
  events: 'events',
  businesses: 'businesses',
  marketplaceListings: 'marketplaceListings',
  verificationRequests: 'verificationRequests',
  contentReports: 'contentReports',
  localityAlerts: 'localityAlerts',
  moderationLogs: 'moderationLogs',
  analyticsDaily: 'analyticsDaily',
  appSettings: 'appSettings',
} as const;

export function firestoreCollectionSegments(
  collectionName: string,
  ...rest: string[]
): [string, string, string, ...string[]] {
  return [
    FIRESTORE_NAMESPACE_COLLECTION,
    FIRESTORE_NAMESPACE_DOC,
    collectionName,
    ...rest,
  ];
}

export function firestoreDocPath(...segments: string[]): string {
  return `${FIRESTORE_NAMESPACE_PREFIX}/${segments.join('/')}`;
}

export function storageAvatarPath(uid: string, fileName: string): string {
  return `${STORAGE_NAMESPACE_PREFIX}/public/avatars/${uid}/${fileName}`;
}

export function storagePostMediaPath(
  uid: string,
  postId: string,
  fileName: string
): string {
  return `${STORAGE_NAMESPACE_PREFIX}/public/posts/${uid}/${postId}/${fileName}`;
}

export function storageReportMediaPath(
  uid: string,
  reportId: string,
  fileName: string
): string {
  return `${STORAGE_NAMESPACE_PREFIX}/public/reports/${uid}/${reportId}/${fileName}`;
}

export function storageNewsMediaPath(
  publisherId: string,
  fileName: string
): string {
  return `${STORAGE_NAMESPACE_PREFIX}/public/news/${publisherId}/${fileName}`;
}

export function storageVerificationProofPath(
  uid: string,
  requestId: string,
  fileName: string
): string {
  return `${STORAGE_NAMESPACE_PREFIX}/private/verifications/${uid}/${requestId}/${fileName}`;
}
