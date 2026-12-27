/**
 * Shared namespace constants and Cloudflare R2 object key builders.
 *
 * Firestore structure: `nextdoor/data/<collection>/...`
 * Cloudflare R2 keys:
 *   Public bucket:  `users/{userId}/avatar/{fileId}`, `posts/{postId}/images/{fileId}`,
 *                   `posts/{postId}/videos/{fileId}`, `news/{newsId}/images/{fileId}`,
 *                   `businesses/{businessId}/images/{fileId}`, `events/{eventId}/images/{fileId}`,
 *                   `reports/{reportId}/images/{fileId}`
 *   Private bucket: `private/verifications/{userId}/{requestId}/{fileId}`
 */
export const FIRESTORE_NAMESPACE_COLLECTION = 'nextdoor' as const;
export const FIRESTORE_NAMESPACE_DOC = 'data' as const;
export const FIRESTORE_NAMESPACE_PREFIX = 'nextdoor/data' as const;

export const FIRESTORE_COLLECTIONS = {
  users: 'users',
  localities: 'localities',
  posts: 'posts',
  media: 'media',
  publishers: 'publishers',
  publisherSources: 'publisherSources',
  news: 'news',
  newsArticles: 'newsArticles',
  newsImportJobs: 'newsImportJobs',
  newsImportLogs: 'newsImportLogs',
  newsCategories: 'newsCategories',
  newsPublishingSettings: 'newsPublishingSettings',
  publisherAuditLogs: 'publisherAuditLogs',
  publisherNotifications: 'publisherNotifications',
  citizenReports: 'citizenReports',
  groups: 'groups',
  events: 'events',
  businesses: 'businesses',
  businessClaims: 'businessClaims',
  marketplaceListings: 'marketplaceListings',
  marketplaceInquiries: 'marketplaceInquiries',
  verificationRequests: 'verificationRequests',
  contentReports: 'contentReports',
  localityAlerts: 'localityAlerts',
  moderationLogs: 'moderationLogs',
  analyticsDaily: 'analyticsDaily',
  appSettings: 'appSettings',
  cmsRoles: 'cmsRoles',
  cmsAdminUsers: 'cmsAdminUsers',
  cmsLocations: 'cmsLocations',
  cmsLocationAliases: 'cmsLocationAliases',
  cmsLocationHistory: 'cmsLocationHistory',
  cmsContentCategories: 'cmsContentCategories',
  cmsContentTags: 'cmsContentTags',
  cmsSources: 'cmsSources',
  cmsSourceFetchLogs: 'cmsSourceFetchLogs',
  cmsSourceItems: 'cmsSourceItems',
  cmsContent: 'cmsContent',
  cmsContentVersions: 'cmsContentVersions',
  cmsStoryClusters: 'cmsStoryClusters',
  cmsEvents: 'cmsEvents',
  cmsEventOccurrences: 'cmsEventOccurrences',
  cmsEventOrganizers: 'cmsEventOrganizers',
  cmsModerationCases: 'cmsModerationCases',
  cmsVerificationRecords: 'cmsVerificationRecords',
  cmsPublicationHistory: 'cmsPublicationHistory',
  cmsDistributionRules: 'cmsDistributionRules',
  cmsNotificationJobs: 'cmsNotificationJobs',
  cmsContributors: 'cmsContributors',
  cmsAuditLogs: 'cmsAuditLogs',
  notificationDevices: 'notificationDevices',
  notificationPreferences: 'notificationPreferences',
  notifications: 'notifications',
  notificationDeliveries: 'notificationDeliveries',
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

export function r2AvatarKey(userId: string, fileId: string): string {
  return `users/${userId}/avatar/${fileId}`;
}

export function r2PostImageKey(postId: string, fileId: string): string {
  return `posts/${postId}/images/${fileId}`;
}

export function r2PostVideoKey(postId: string, fileId: string): string {
  return `posts/${postId}/videos/${fileId}`;
}

export function r2NewsImageKey(newsId: string, fileId: string): string {
  return `news/${newsId}/images/${fileId}`;
}

export function r2BusinessImageKey(businessId: string, fileId: string): string {
  return `businesses/${businessId}/images/${fileId}`;
}

export function r2MarketplaceImageKey(listingId: string, fileId: string): string {
  return `marketplace/${listingId}/images/${fileId}`;
}

export const FIRESTORE_SUBCOLLECTIONS = {
  businessRecommendations: 'recommendations',
  businessPrivate: 'private',
  businessUpdates: 'updates',
  inquiryMessages: 'messages',
  userSavedListings: 'savedListings',
  userSavedSearches: 'savedSearches',
} as const;

export function r2EventImageKey(eventId: string, fileId: string): string {
  return `events/${eventId}/images/${fileId}`;
}

export function r2ReportImageKey(reportId: string, fileId: string): string {
  return `reports/${reportId}/images/${fileId}`;
}

export function r2VerificationProofKey(
  userId: string,
  requestId: string,
  fileId: string
): string {
  return `private/verifications/${userId}/${requestId}/${fileId}`;
}
