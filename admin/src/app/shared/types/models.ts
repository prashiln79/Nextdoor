import type {
  AccountStatus,
  AlertSeverity,
  ArticlePublishingStatus,
  ArticleValidationStatus,
  AuthAccountState,
  BusinessCategory,
  BusinessClaimRelationship,
  BusinessClaimStatus,
  BusinessClaimedStatus,
  BusinessRecommendationStatus,
  BusinessVerificationStatus,
  CitizenReportCategory,
  CitizenReportStatus,
  CmsContentType,
  CmsCopyrightPolicy,
  CmsPermission,
  CmsRole,
  CmsSourceRegistryType,
  CmsWorkflowState,
  ContentReportReason,
  ContentReportStatus,
  ContentReportTargetType,
  EventCategory,
  GroupVisibility,
  ImageRightsStatus,
  ImportExecutionStatus,
  LocalityLevel,
  LocationEntityType,
  MarketplaceCategory,
  MarketplaceCondition,
  MarketplaceContactPreference,
  ModerationStatus,
  NewsCategory,
  NewsLabel,
  NewsSourceType,
  NewsStatus,
  NotificationType,
  PostType,
  PostVisibility,
  PublisherAlertType,
  PublisherSourceType,
  PublisherTrustLevel,
  PublisherType,
  PublisherVerificationStatus,
  PublishingMode,
  SourceContentClassification,
  SourceDiscoveryStatus,
  SupportedLanguage,
  UserRole,
  VerificationStatus,
  VerificationType,
} from '../constants/enums';

export type TimestampMillis = number;

export interface LocalitySnapshot {
  id: string;
  name: string;
  level: LocalityLevel;
  talukaName?: string;
  districtName?: string;
  stateName?: string;
}

export interface UserBadges {
  verifiedResident: boolean;
  verifiedLocalityId: string | null;
  verifiedPublisher: boolean;
  verifiedBusiness: boolean;
}

export interface AuthorSnapshot {
  displayName: string;
  avatarUrl: string | null;
  badges: UserBadges;
}

/**
 * Public user document stored at `users/{userId}`.
 * NEVER stores email, phone, street address, or coordinates.
 */
export interface UserPublic {
  id: string;
  displayName: string;
  handle: string;
  avatarUrl: string | null;
  bio: string;
  homeLocalityId: string | null;
  homeLocalitySnapshot: LocalitySnapshot | null;
  role: UserRole;
  badges: UserBadges;
  followerCount: number;
  followingCount: number;
  postCount: number;
  accountStatus: AccountStatus;
  /** Informational UI hint only; never trust for client/server authorization. */
  isGuest?: boolean;
  authProviders?: string[];
  createdAt: TimestampMillis;
  updatedAt: TimestampMillis;
  lastActiveAt?: TimestampMillis | null;
}

export interface NotificationPreferences {
  postLikes: boolean;
  postComments: boolean;
  commentReplies: boolean;
  newFollowers: boolean;
  localityPosts: boolean;
  localNews: boolean;
  citizenReportUpdates: boolean;
  emergencyAlerts: boolean;
  eventReminders: boolean;
  groupActivity: boolean;
  marketplaceInquiries?: boolean;
  pushEnabled: boolean;
}

/**
 * Private user document stored at `users/{userId}/private/profile`.
 * Readable only by owner or trusted admin/moderator.
 */
export interface UserPrivate {
  email: string | null;
  phone: string | null;
  preferredLanguage: SupportedLanguage;
  verificationStatus: VerificationStatus | 'unverified';
  notificationPrefs: NotificationPreferences;
  accountState?: AuthAccountState;
  linkedProviders?: string[];
  accountLinkedAt?: TimestampMillis | null;
  migratedFromGuestUid?: string | null;
  updatedAt: TimestampMillis;
}

export interface Locality {
  id: string;
  name: string;
  slug: string;
  level: LocalityLevel;
  entityType?: LocationEntityType;
  parentId: string | null;
  ancestors: string[];
  panchayatName?: string;
  municipalityName?: string;
  censusCode?: string;
  pinCode?: string;
  boundaryVersion?: number;
  legacyIds?: string[];
  coordinates?: { lat: number; lng: number } | null;
  polygonGeoJson?: string | null;
  pilotPriority?: boolean;
  localizedNames?: {
    kok?: string;
    mr?: string;
    hi?: string;
  };
  isActive: boolean;
  createdAt: TimestampMillis;
  updatedAt: TimestampMillis;
}

export type MediaUploadStatus = 'pending' | 'uploaded' | 'failed' | 'deleted';

export interface MediaAsset {
  mediaId: string;
  ownerId: string;
  postId: string | null;
  objectKey: string;
  publicUrl: string | null;
  mediaType: 'image' | 'video';
  mimeType: string;
  fileSize: number;
  width: number | null;
  height: number | null;
  thumbnailUrl: string | null;
  thumbnailObjectKey: string | null;
  createdAt: TimestampMillis;
  uploadStatus: MediaUploadStatus;
}

export interface MediaAttachment {
  mediaId: string;
  objectKey: string;
  url: string;
  thumbUrl?: string;
  thumbnailObjectKey?: string;
  type: 'image' | 'video';
  mimeType?: string;
  fileSize?: number;
  width?: number;
  height?: number;
  durationSec?: number;
}

export interface EngagementCounters {
  likeCount: number;
  commentCount: number;
  shareCount: number;
  bookmarkCount: number;
}

export interface Post {
  id: string;
  authorId: string;
  authorSnapshot: AuthorSnapshot;
  type: PostType;
  body: string;
  media: MediaAttachment[];
  localityId: string;
  localityAncestors: string[];
  localitySnapshot: LocalitySnapshot;
  visibility: PostVisibility;
  groupId: string | null;
  groupVisibility: GroupVisibility | null;
  categoryTag: string | null;
  externalLinks?: string[];
  workflowState?: 'draft' | 'pending_approval' | 'scheduled' | 'published' | 'hidden' | 'archived';
  scheduledAt?: TimestampMillis | null;
  publisherIdentity?: {
    id: string;
    kind: 'goa_connect_official' | 'verified_organization' | 'government_institution' | 'authorized_community_account';
    label: string;
    avatarUrl: string | null;
    verified: boolean;
  };
  moderationStatus: ModerationStatus;
  engagement: EngagementCounters;
  isEdited: boolean;
  editedAt: TimestampMillis | null;
  createdAt: TimestampMillis;
  updatedAt: TimestampMillis;
}

export interface Comment {
  id: string;
  authorId: string;
  authorSnapshot: AuthorSnapshot;
  parentCommentId: string | null;
  body: string;
  replyCount: number;
  moderationStatus: ModerationStatus;
  createdAt: TimestampMillis;
  updatedAt: TimestampMillis;
}

export interface Reaction {
  userId: string;
  type: 'like';
  createdAt: TimestampMillis;
}

export interface Bookmark {
  id: string;
  targetType: 'post' | 'news' | 'event';
  targetId: string;
  titleSnapshot: string;
  localityName: string;
  createdAt: TimestampMillis;
}

export interface FollowEdge {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  createdAt: TimestampMillis;
}

export interface FollowedLocality {
  localityId: string;
  localitySnapshot: LocalitySnapshot;
  ancestors: string[];
  notificationsEnabled: boolean;
  createdAt: TimestampMillis;
}

export interface PublisherQualityMetrics {
  feedAvailabilityPct: number;
  invalidArticlePct: number;
  duplicateArticlePct: number;
  brokenUrlPct: number;
  malformedArticlePct: number;
  correctionWithdrawalCount: number;
  moderationIncidentsCount: number;
}

export interface Publisher {
  id: string;
  name: string;
  type: PublisherType;
  logoUrl: string | null;
  bio: string;
  description?: string;
  websiteUrl: string;
  country?: string;
  stateId?: string;
  districtIds?: string[];
  contactEmail?: string | null;
  contactPhone?: string | null;
  approvedLocalityIds: string[];
  ownerUserIds: string[];
  rssFeedUrl: string | null;
  rssApproved: boolean;
  isVerified: boolean;
  status: 'pending' | 'active' | 'suspended';
  verificationStatus?: PublisherVerificationStatus;
  trustLevel?: PublisherTrustLevel;
  trustScore?: number;
  publishingMode?: PublishingMode;
  autoPublishEnabled?: boolean;
  maxArticlesPerSync?: number;
  allowedCategories?: string[];
  allowedLocalities?: string[];
  languages?: string[];
  supportedContentTypes?: string[];
  supportedContentFormats?: string[];
  verificationEvidenceUrls?: string[];
  connectedSourcesCount?: number;
  importedArticleCount?: number;
  publishedArticleCount?: number;
  lastSuccessfulSyncAt?: TimestampMillis | null;
  lastAttemptedSyncAt?: TimestampMillis | null;
  qualityMetrics?: PublisherQualityMetrics;
  approvedBy?: string | null;
  approvedAt?: TimestampMillis | null;
  lastReviewedAt?: TimestampMillis | null;
  isActive?: boolean;
  createdAt: TimestampMillis;
  updatedAt: TimestampMillis;
}

export interface PublisherSourceAdapterConfig {
  kind: 'rss_atom' | 'sitemap' | 'json_api' | 'manual_url';
  itemsPath?: string;
  titleField?: string;
  urlField?: string;
  summaryField?: string;
  publishedAtField?: string;
  thumbnailField?: string;
  authorField?: string;
  categoryField?: string;
  customHeaders?: Record<string, string>;
}

export interface PublisherSource {
  id: string;
  publisherId: string;
  publisherName?: string;
  sourceUrl: string;
  feedUrl: string;
  sourceType: PublisherSourceType;
  contentClassification: SourceContentClassification;
  contentTypes?: string[];
  verificationStatus?: PublisherVerificationStatus;
  verificationEvidenceUrl?: string | null;
  title: string;
  description: string;
  discoveryStatus: SourceDiscoveryStatus;
  isActive: boolean;
  autoSyncEnabled: boolean;
  syncFrequencyMinutes: number;
  robotsAllowed: boolean;
  overrideRobotsTxt?: boolean;
  adapterConfig?: PublisherSourceAdapterConfig;
  lastTestedAt: TimestampMillis | null;
  lastAttemptedSyncAt: TimestampMillis | null;
  lastSuccessfulSyncAt: TimestampMillis | null;
  nextSyncAt: TimestampMillis | null;
  consecutiveFailures: number;
  backoffUntil: TimestampMillis | null;
  lastError: string | null;
  articleSampleCount: number;
  createdAt: TimestampMillis;
  updatedAt: TimestampMillis;
}

export interface NewsArticle {
  id: string;
  publisherId: string;
  publisherName: string;
  publisherLogoUrl: string | null;
  publisherVerified: boolean;
  sourceId: string | null;
  sourceType: PublisherSourceType | 'manual';
  externalArticleId: string;
  canonicalUrl: string;
  canonicalUrlHash: string;
  originalUrl: string;
  title: string;
  description: string;
  thumbnailUrl: string | null;
  imageRightsStatus: ImageRightsStatus;
  author: string | null;
  categoryId: NewsCategory;
  categoryLabel: string;
  localityIds: string[];
  localitySnapshots?: LocalitySnapshot[];
  originalPublishedAt: TimestampMillis;
  importedAt: TimestampMillis;
  publishedAt: TimestampMillis | null;
  expiresAt?: TimestampMillis | null;
  updatedAt: TimestampMillis;
  contentFingerprint: string;
  validationStatus: ArticleValidationStatus;
  validationErrors: string[];
  publishingStatus: ArticlePublishingStatus;
  reviewRequired: boolean;
  rejectionReason: string | null;
  isWithdrawn: boolean;
  duplicateOfArticleId?: string | null;
  revisionCount?: number;
}

export interface NewsImportJob {
  id: string;
  publisherId: string;
  sourceId: string | null;
  triggerType: 'cron' | 'manual_source' | 'manual_url' | 'bulk_sync';
  triggeredBy: string;
  status: ImportExecutionStatus;
  startedAt: TimestampMillis;
  completedAt: TimestampMillis | null;
  articlesDiscovered: number;
  articlesImported: number;
  articlesPublished: number;
  articlesQueuedForReview: number;
  duplicatesSkipped: number;
  errorCount: number;
}

export interface NewsImportLog {
  id: string;
  jobId: string;
  executionId: string;
  publisherId: string;
  publisherName?: string;
  sourceId: string | null;
  sourceUrl?: string;
  startedAt: TimestampMillis;
  completedAt: TimestampMillis | null;
  articlesDiscovered: number;
  articlesImported: number;
  articlesPublished: number;
  articlesQueuedForReview: number;
  duplicatesSkipped: number;
  errors: string[];
  executionStatus: ImportExecutionStatus;
}

export interface NewsCategoryConfig {
  id: string;
  slug: string;
  label: string;
  mappedFeedCategory: NewsCategory;
  isDefault: boolean;
  isActive: boolean;
  sortOrder: number;
  updatedAt: TimestampMillis;
}

export interface TrustThresholdConfig {
  minTrustScoreForAutoPublish: number;
  maxInvalidArticlePct: number;
  maxDuplicateArticlePct: number;
  maxBrokenUrlPct: number;
  maxMalformedArticlePct: number;
  maxConsecutiveFailures: number;
}

export interface NewsPublishingSettings {
  id: string;
  pauseAllAutoPublishing: boolean;
  scheduledSyncEnabled: boolean;
  communityPostSchedulingEnabled: boolean;
  defaultSyncFrequencyMinutes: number;
  defaultMaxArticlesPerSync: number;
  respectRobotsTxt: boolean;
  trustThresholds: TrustThresholdConfig;
  pausedBy?: string | null;
  pausedAt?: TimestampMillis | null;
  pauseReason?: string | null;
  updatedBy?: string | null;
  updatedAt: TimestampMillis;
}

export interface PublisherAuditLog {
  id: string;
  actorId: string;
  actorRole: UserRole | 'system_cron';
  action: string;
  targetType: 'publisher' | 'source' | 'article' | 'settings' | 'category';
  targetId: string;
  publisherId: string | null;
  details: string;
  createdAt: TimestampMillis;
}

export interface PublisherAdminNotification {
  id: string;
  type: PublisherAlertType;
  severity: 'info' | 'warning' | 'critical';
  publisherId: string | null;
  publisherName?: string | null;
  sourceId: string | null;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: TimestampMillis;
}

export interface NewsItem {
  id: string;
  headline: string;
  excerpt: string;
  category: NewsCategory;
  categoryLabel?: string;
  label: NewsLabel;
  sourceType: NewsSourceType;
  publisherId: string | null;
  publisherSnapshot: {
    name: string;
    logoUrl: string | null;
    isVerified: boolean;
  };
  authorId: string;
  sourceName: string;
  sourceUrl: string;
  canonicalUrl?: string;
  thumbnailUrl: string | null;
  imageRightsStatus?: ImageRightsStatus;
  localityId: string;
  localityAncestors: string[];
  localitySnapshot: LocalitySnapshot;
  sourcePublishedAt: TimestampMillis;
  ingestedAt: TimestampMillis;
  expiresAt?: TimestampMillis | null;
  status: NewsStatus;
  isWithdrawn?: boolean;
  engagement: EngagementCounters;
  createdAt: TimestampMillis;
  updatedAt: TimestampMillis;
}

export interface NewsCorrection {
  id: string;
  summary: string;
  previousHeadline?: string;
  correctedBy: string;
  correctedAt: TimestampMillis;
}

export interface CitizenReport {
  id: string;
  reporterId: string;
  reporterDisplay: {
    displayName: string;
    avatarUrl: string | null;
    isVerifiedResident: boolean;
  };
  title: string;
  description: string;
  category: CitizenReportCategory;
  media: MediaAttachment[];
  localityId: string;
  localityAncestors: string[];
  localitySnapshot: LocalitySnapshot;
  incidentCoords: {
    lat: number;
    lng: number;
  } | null;
  incidentAt: TimestampMillis;
  status: CitizenReportStatus;
  disclaimerAccepted: boolean;
  subscriberCount: number;
  commentCount: number;
  createdAt: TimestampMillis;
  updatedAt: TimestampMillis;
}

export interface CitizenReportStatusEvent {
  id: string;
  fromStatus: CitizenReportStatus | null;
  toStatus: CitizenReportStatus;
  note: string;
  actorId: string;
  actorRole: UserRole;
  createdAt: TimestampMillis;
}

export interface Group {
  id: string;
  name: string;
  description: string;
  coverUrl: string | null;
  localityId: string;
  localityAncestors: string[];
  localitySnapshot: LocalitySnapshot;
  visibility: GroupVisibility;
  category: string;
  memberCount: number;
  status: 'active' | 'archived' | 'removed';
  createdBy: string;
  createdAt: TimestampMillis;
  updatedAt: TimestampMillis;
}

export interface GroupMember {
  userId: string;
  role: 'member' | 'group_admin';
  status: 'active' | 'pending' | 'banned';
  joinedAt: TimestampMillis;
}

export interface EventItem {
  id: string;
  title: string;
  description: string;
  category: EventCategory;
  startAt: TimestampMillis;
  endAt: TimestampMillis | null;
  venue: string;
  localityId: string;
  localityAncestors: string[];
  localitySnapshot: LocalitySnapshot;
  coverUrl: string | null;
  organizerId: string;
  organizerName: string;
  groupId: string | null;
  status: 'upcoming' | 'ongoing' | 'cancelled' | 'completed';
  rsvpCount: number;
  createdAt: TimestampMillis;
  updatedAt: TimestampMillis;
}

export interface BusinessProfile {
  id: string;
  ownerId: string;
  name: string;
  logoUrl: string | null;
  coverUrl: string | null;
  gallery?: MediaAttachment[];
  description: string;
  category: BusinessCategory;
  serviceAreaText: string;
  address?: string | null;
  localityId: string;
  localityAncestors: string[];
  localitySnapshot: LocalitySnapshot;
  contactPhone: string | null;
  websiteUrl: string | null;
  openingHours: string | null;
  services?: string[];
  authorizedRepresentatives?: string[];
  claimedStatus?: BusinessClaimedStatus;
  claimedBy?: string | null;
  claimedAt?: TimestampMillis | null;
  verificationStatus?: BusinessVerificationStatus;
  verifiedBy?: string | null;
  verifiedAt?: TimestampMillis | null;
  isVerified: boolean;
  recommendationCount: number;
  ratingAverage?: number | null;
  ratingCount?: number;
  status: 'pending' | 'active' | 'suspended';
  createdAt: TimestampMillis;
  updatedAt: TimestampMillis;
}

export interface BusinessPrivateContact {
  ownerEmail: string | null;
  ownerPhone: string | null;
  privateNotes: string;
  updatedBy: string;
  updatedAt: TimestampMillis;
}

export interface BusinessRecommendation {
  id: string;
  businessId: string;
  userId: string;
  userSnapshot: AuthorSnapshot;
  localityId: string;
  localitySnapshot: LocalitySnapshot;
  note: string;
  rating?: number | null;
  status: BusinessRecommendationStatus;
  moderationNote?: string | null;
  createdAt: TimestampMillis;
  updatedAt: TimestampMillis;
}

export interface BusinessClaimRequest {
  id: string;
  businessId: string;
  businessName: string;
  claimantUserId: string;
  claimantSnapshot: AuthorSnapshot;
  relationship: BusinessClaimRelationship;
  businessPhone: string | null;
  businessEmail: string | null;
  proofObjectKeys: string[];
  notes: string;
  status: BusinessClaimStatus;
  reviewedBy: string | null;
  rejectionReason: string | null;
  createdAt: TimestampMillis;
  reviewedAt: TimestampMillis | null;
  updatedAt: TimestampMillis;
}

export interface BusinessUpdateItem {
  id: string;
  businessId: string;
  authorId: string;
  title: string;
  body: string;
  media: MediaAttachment[];
  status: 'active' | 'removed';
  createdAt: TimestampMillis;
  updatedAt: TimestampMillis;
}

export interface MarketplaceListing {
  id: string;
  sellerId: string;
  sellerSnapshot: AuthorSnapshot;
  title: string;
  description: string;
  category: MarketplaceCategory;
  priceInr: number;
  originalPriceInr?: number | null;
  isFree: boolean;
  condition?: MarketplaceCondition | null;
  contactPreference?: MarketplaceContactPreference;
  media: MediaAttachment[];
  localityId: string;
  localityAncestors: string[];
  localitySnapshot: LocalitySnapshot;
  status: 'active' | 'reserved' | 'sold' | 'removed';
  expiresAt?: TimestampMillis | null;
  createdAt: TimestampMillis;
  updatedAt: TimestampMillis;
}

export interface MarketplaceInquiry {
  id: string;
  listingId: string;
  listingTitle: string;
  listingPriceInr: number;
  listingIsFree: boolean;
  listingThumbnailUrl: string | null;
  sellerId: string;
  buyerId: string;
  participants: string[];
  buyerSnapshot: AuthorSnapshot;
  sellerSnapshot: AuthorSnapshot;
  lastMessage: string;
  lastMessageAt: TimestampMillis;
  status: 'open' | 'closed';
  createdAt: TimestampMillis;
  updatedAt: TimestampMillis;
}

export interface MarketplaceInquiryMessage {
  id: string;
  inquiryId: string;
  senderId: string;
  senderName: string;
  body: string;
  createdAt: TimestampMillis;
}

export interface SavedListingRecord {
  listingId: string;
  createdAt: TimestampMillis;
}

export interface SavedMarketplaceSearch {
  id: string;
  label: string;
  query: string;
  category: string;
  freeOnly: boolean;
  discountedOnly: boolean;
  distanceKm: number | 'all';
  minPriceInr: number | null;
  maxPriceInr: number | null;
  sortBy: 'relevant' | 'newest' | 'price_asc' | 'price_desc' | 'nearest';
  createdAt: TimestampMillis;
}

export interface NotificationItem {
  id: string;
  type: NotificationType;
  actorId: string;
  actorName: string;
  actorAvatarUrl: string | null;
  targetType:
    | 'post'
    | 'news'
    | 'citizenReport'
    | 'user'
    | 'alert'
    | 'verification'
    | 'marketplace'
    | 'event';
  targetId: string;
  commentId?: string | null;
  deepLink: string;
  title: string;
  body: string;
  readAt: TimestampMillis | null;
  createdAt: TimestampMillis;
}

export interface NotificationSummary {
  unreadCount: number;
  lastNotificationAt: TimestampMillis | null;
  lastPushSentAt: TimestampMillis | null;
}

export interface ContentReport {
  id: string;
  reporterId: string;
  targetType: ContentReportTargetType;
  targetId: string;
  targetPath: string;
  reason: ContentReportReason;
  details: string;
  status: ContentReportStatus;
  reviewedBy: string | null;
  resolutionNote: string | null;
  createdAt: TimestampMillis;
  resolvedAt: TimestampMillis | null;
}

export interface VerificationRequest {
  id: string;
  userId: string;
  type: VerificationType;
  localityId: string;
  proofObjectKeys: string[];
  proofMediaIds?: string[];
  notes: string;
  status: VerificationStatus;
  reviewedBy: string | null;
  rejectionReason: string | null;
  createdAt: TimestampMillis;
  reviewedAt: TimestampMillis | null;
}

export interface ModerationLog {
  id: string;
  actorId: string;
  actorRole: UserRole;
  action: string;
  targetType: string;
  targetId: string;
  note: string;
  createdAt: TimestampMillis;
}

export interface LocalityAlert {
  id: string;
  localityId: string;
  localityAncestors: string[];
  localitySnapshot: LocalitySnapshot;
  title: string;
  body: string;
  severity: AlertSeverity;
  active: boolean;
  expiresAt: TimestampMillis | null;
  createdBy: string;
  createdAt: TimestampMillis;
}

export interface AnalyticsDaily {
  dateId: string;
  totalUsers: number;
  dau: number;
  postsCreated: number;
  newsPublished: number;
  citizenReportsSubmitted: number;
  pendingContentReports: number;
  pendingVerifications: number;
  topLocalities: Array<{ localityId: string; name: string; activityCount: number }>;
  updatedAt: TimestampMillis;
}

export interface GuestAccessConfig {
  guestAccessEnabled: boolean;
  allowGuestLocalitySelection: boolean;
  allowGuestFollowLocalities: boolean;
  allowGuestContentReports: boolean;
  allowGuestPostCreate: boolean;
  allowGuestMediaUpload: boolean;
  allowGuestComment: boolean;
  allowGuestLike: boolean;
  allowGuestBookmark: boolean;
  allowGuestFollowUsers: boolean;
  allowGuestJoinNeighbourhood: boolean;
  allowGuestCreateCitizenReport: boolean;
  allowGuestEventsAndGroups: boolean;
  allowGuestMarketplace: boolean;
  maxGuestReportsPerHour: number;
  maxGuestFollowedLocalities: number;
}

export interface AppSettings {
  id: string;
  appDisplayName: string;
  featureFlags: {
    marketplaceEnabled: boolean;
    groupsEnabled: boolean;
    eventsEnabled: boolean;
    businessesEnabled: boolean;
  };
  guestAccess?: GuestAccessConfig;
  updatedAt: TimestampMillis;
}

// ── Phase 1 Goa Connect CMS Normalized Foundation Models ───────────────────

export interface CmsRoleDefinition {
  id: CmsRole;
  label: string;
  description: string;
  permissions: CmsPermission[];
  legacyClaimRole: UserRole;
  updatedAt: TimestampMillis;
}

export interface CmsAdminUserRecord {
  uid: string;
  email: string | null;
  displayName: string;
  cmsRole: CmsRole;
  legacyRole: UserRole;
  assignedLocalityIds: string[];
  isActive: boolean;
  assignedBy: string | null;
  createdAt: TimestampMillis;
  updatedAt: TimestampMillis;
}

export interface LocationAliasRecord {
  id: string;
  locationId: string;
  alias: string;
  language: SupportedLanguage;
  aliasType: 'traditional_name' | 'panchayat' | 'colony' | 'spelling_variant' | 'legacy_id';
  createdBy: string;
  createdAt: TimestampMillis;
}

export interface CmsCategoryRecord {
  id: string;
  slug: string;
  name: string;
  localizedNames?: {
    kok?: string;
    mr?: string;
    hi?: string;
  };
  contentTypes: CmsContentType[];
  mappedFeedCategory: NewsCategory;
  requiresHumanVerification: boolean;
  sortOrder: number;
  isActive: boolean;
  updatedAt: TimestampMillis;
}

export interface CmsSourceRegistryRecord {
  id: string;
  publisherId: string | null;
  name: string;
  sourceType: CmsSourceRegistryType;
  websiteUrl: string;
  feedUrl: string | null;
  apiEndpoint: string | null;
  logoUrl: string | null;
  languages: SupportedLanguage[];
  localityIds: string[];
  categoryIds: string[];
  ingestionMethod: 'rss' | 'atom' | 'api' | 'sitemap' | 'manual_monitor' | 'official_portal';
  fetchFrequencyMinutes: number;
  copyrightPolicy: CmsCopyrightPolicy;
  attributionRequirement: string;
  verificationStatus: PublisherVerificationStatus;
  trustLevel: PublisherTrustLevel;
  publishingMode: PublishingMode;
  isActive: boolean;
  lastSuccessfulFetchAt: TimestampMillis | null;
  lastError: string | null;
  itemsCollectedCount: number;
  createdBy: string;
  createdAt: TimestampMillis;
  updatedAt: TimestampMillis;
}

export interface CmsContentRecord {
  id: string;
  contentType: CmsContentType;
  workflowState: CmsWorkflowState;
  title: string;
  summary: string;
  body: string;
  categoryId: string;
  language: SupportedLanguage;
  primaryLocalityId: string;
  localityIds: string[];
  sourceId: string | null;
  sourceUrl: string | null;
  sourceAttribution: string | null;
  requiresHumanVerification: boolean;
  verifiedBy: string | null;
  verifiedAt: TimestampMillis | null;
  scheduledAt: TimestampMillis | null;
  publishedAt: TimestampMillis | null;
  expiresAt: TimestampMillis | null;
  currentVersion: number;
  authorUid: string;
  createdAt: TimestampMillis;
  updatedAt: TimestampMillis;
}

export interface CmsAuditLogRecord {
  id: string;
  actorUid: string;
  actorCmsRole: CmsRole | 'system';
  action: string;
  targetCollection: string;
  targetId: string;
  summary: string;
  createdAt: TimestampMillis;
}
