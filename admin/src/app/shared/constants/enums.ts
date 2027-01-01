export const USER_ROLES = ['user', 'moderator', 'admin'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const CMS_ROLES = [
  'super_admin',
  'admin',
  'editor_in_chief',
  'news_editor',
  'content_editor',
  'moderator',
  'source_manager',
  'analyst',
] as const;
export type CmsRole = (typeof CMS_ROLES)[number];

export const CMS_PERMISSIONS = [
  'view_dashboard',
  'view_analytics',
  'manage_sources',
  'trigger_ingestion',
  'create_editorial_content',
  'edit_content',
  'approve_news_content',
  'publish_official_notice',
  'publish_public_alert',
  'publish_community_post',
  'moderate_community',
  'escalate_sensitive',
  'manage_events',
  'manage_localities',
  'manage_distribution',
  'manage_roles',
  'manage_system_settings',
  'view_audit_logs',
] as const;
export type CmsPermission = (typeof CMS_PERMISSIONS)[number];

export const LOCATION_ENTITY_TYPES = [
  'country',
  'state',
  'district',
  'taluka',
  'revenue_village',
  'panchayat',
  'municipality',
  'town',
  'ward',
  'neighbourhood',
  'landmark',
] as const;
export type LocationEntityType = (typeof LOCATION_ENTITY_TYPES)[number];

export const CMS_CONTENT_TYPES = [
  'news',
  'official_notice',
  'public_alert',
  'community_update',
  'local_guide',
  'event',
  'service_update',
  'sponsored_content',
  // Legacy aliases retained for backward compatibility with existing CMS records
  'publisher_news',
  'editorial_original',
  'guide',
  'sponsored',
] as const;
export type CmsContentType = (typeof CMS_CONTENT_TYPES)[number];

export const CMS_WORKFLOW_STATES = [
  'new',
  'processing',
  'needs_verification',
  'draft',
  'pending_approval',
  'approved',
  'scheduled',
  'published',
  'rejected',
  'archived',
  'expired',
] as const;
export type CmsWorkflowState = (typeof CMS_WORKFLOW_STATES)[number];

export const CMS_SOURCE_REGISTRY_TYPES = [
  'news_publisher',
  'government_department',
  'district_administration',
  'police',
  'weather_department',
  'electricity_department',
  'tourism_department',
  'event_organizer',
  'community_organization',
  'manual_source',
] as const;
export type CmsSourceRegistryType = (typeof CMS_SOURCE_REGISTRY_TYPES)[number];

export const CMS_COPYRIGHT_POLICIES = [
  'public_domain_govt',
  'link_and_excerpt_only',
  'licensed_syndication',
  'creative_commons',
  'community_consent',
  'restricted',
] as const;
export type CmsCopyrightPolicy = (typeof CMS_COPYRIGHT_POLICIES)[number];

export const ACCOUNT_STATUSES = ['active', 'suspended', 'deleted'] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export const AUTH_ACCOUNT_STATES = [
  'GUEST',
  'EMAIL_UNVERIFIED',
  'REGISTERED',
  'VERIFIED_MEMBER',
  'SUSPENDED',
] as const;
export type AuthAccountState = (typeof AUTH_ACCOUNT_STATES)[number];

export const RESTRICTED_ACTION_KINDS = [
  'create_post',
  'upload_media',
  'comment',
  'like',
  'bookmark',
  'follow_user',
  'join_locality',
  'verify_resident',
  'create_citizen_report',
  'create_event_or_group',
  'marketplace',
  'report_content',
  'select_locality',
  'follow_locality',
] as const;
export type RestrictedActionKind = (typeof RESTRICTED_ACTION_KINDS)[number];

export const LOCALITY_LEVELS = [
  'country',
  'state',
  'district',
  'taluka',
  'city_village',
  'ward',
] as const;
export type LocalityLevel = (typeof LOCALITY_LEVELS)[number];

export const POST_TYPES = [
  'text',
  'photo',
  'multi_photo',
  'video',
  'question',
  'recommendation',
  'announcement',
  'poll',
] as const;
export type PostType = (typeof POST_TYPES)[number];

export const POST_VISIBILITIES = ['public', 'locality', 'group'] as const;
export type PostVisibility = (typeof POST_VISIBILITIES)[number];

export const GROUP_VISIBILITIES = ['public', 'private'] as const;
export type GroupVisibility = (typeof GROUP_VISIBILITIES)[number];

export const MODERATION_STATUSES = [
  'active',
  'under_review',
  'hidden',
  'removed',
] as const;
export type ModerationStatus = (typeof MODERATION_STATUSES)[number];

export const NEWS_CATEGORIES = [
  'goa_news',
  'local_news',
  'government',
  'infrastructure',
  'roads',
  'education',
  'health',
  'tourism',
  'food',
  'environment',
  'business',
  'agriculture',
  'sports',
  'events',
  'global_emergency',
] as const;
export type NewsCategory = (typeof NEWS_CATEGORIES)[number];

export const NEWS_LABELS = [
  'verified_news',
  'official_update',
  'global_advisory',
  'citizen_report',
  'under_review',
  'sponsored',
] as const;
export type NewsLabel = (typeof NEWS_LABELS)[number];

export const NEWS_SOURCE_TYPES = [
  'publisher',
  'journalist',
  'official',
  'admin',
  'citizen',
] as const;
export type NewsSourceType = (typeof NEWS_SOURCE_TYPES)[number];

export const PUBLISHER_TYPES = [
  'news_media',
  'newspaper',
  'digital_news_portal',
  'tv_broadcaster',
  'radio_broadcaster',
  'government_department',
  'local_authority',
  'educational_institution',
  'ngo_association',
  'business',
  'event_organizer',
  'journalist_contributor',
  'podcast_media_creator',
  'other',
  // Legacy values remain valid for existing publisher records.
  'organization',
  'journalist',
  'official',
  'news_agency',
  'community_media',
] as const;
export type PublisherType = string;

export const PUBLISHER_VERIFICATION_STATUSES = [
  'unverified',
  'pending',
  'in_progress',
  'verified',
  'rejected',
  'suspended',
] as const;
export type PublisherVerificationStatus = (typeof PUBLISHER_VERIFICATION_STATUSES)[number];

export const PUBLISHER_TRUST_LEVELS = [
  'UNVERIFIED',
  'VERIFIED',
  'TRUSTED',
  'SUSPENDED',
] as const;
export type PublisherTrustLevel = (typeof PUBLISHER_TRUST_LEVELS)[number];

export const PUBLISHING_MODES = [
  'AUTO_PUBLISH',
  'REVIEW_REQUIRED',
  'IMPORT_ONLY',
] as const;
export type PublishingMode = (typeof PUBLISHING_MODES)[number];

export const PUBLISHER_SOURCE_TYPES = [
  'rss',
  'atom',
  'api',
  'sitemap',
  'manual_url',
  'podcast_rss',
] as const;
export type PublisherSourceType = (typeof PUBLISHER_SOURCE_TYPES)[number];

export const SOURCE_CONTENT_CLASSIFICATIONS = [
  'news_article',
  'podcast_audio',
  'video',
  'unknown',
] as const;
export type SourceContentClassification = (typeof SOURCE_CONTENT_CLASSIFICATIONS)[number];

export const SOURCE_DISCOVERY_STATUSES = [
  'detected',
  'tested',
  'confirmed',
  'error',
] as const;
export type SourceDiscoveryStatus = (typeof SOURCE_DISCOVERY_STATUSES)[number];

export const ARTICLE_VALIDATION_STATUSES = [
  'valid',
  'warning',
  'failed',
  'duplicate',
] as const;
export type ArticleValidationStatus = (typeof ARTICLE_VALIDATION_STATUSES)[number];

export const ARTICLE_PUBLISHING_STATUSES = [
  'queued',
  'imported_draft',
  'published',
  'unpublished',
  'archived',
  'rejected',
  'withdrawn',
  'duplicate',
] as const;
export type ArticlePublishingStatus = (typeof ARTICLE_PUBLISHING_STATUSES)[number];

export const IMAGE_RIGHTS_STATUSES = [
  'source_link_only',
  'publisher_permitted',
  'rehost_authorized',
  'restricted',
] as const;
export type ImageRightsStatus = (typeof IMAGE_RIGHTS_STATUSES)[number];

export const IMPORT_EXECUTION_STATUSES = [
  'running',
  'success',
  'partial',
  'failed',
  'paused',
] as const;
export type ImportExecutionStatus = (typeof IMPORT_EXECUTION_STATUSES)[number];

export const PUBLISHER_ALERT_TYPES = [
  'connection_failure',
  'rss_parse_failure',
  'repeated_failures',
  'duplicate_spike',
  'invalid_articles',
  'trust_deterioration',
  'auto_publish_paused',
  'review_needed',
] as const;
export type PublisherAlertType = (typeof PUBLISHER_ALERT_TYPES)[number];

export const NEWS_STATUSES = [
  'pending_review',
  'published',
  'rejected',
  'removed',
  'corrected',
] as const;
export type NewsStatus = (typeof NEWS_STATUSES)[number];

export const CITIZEN_REPORT_CATEGORIES = [
  'road_damage',
  'water_supply',
  'electricity',
  'garbage',
  'streetlight',
  'traffic',
  'infrastructure',
  'environment',
  'public_safety',
] as const;
export type CitizenReportCategory = (typeof CITIZEN_REPORT_CATEGORIES)[number];

export const CITIZEN_REPORT_STATUSES = [
  'submitted',
  'under_review',
  'verified',
  'forwarded_to_authority',
  'action_taken',
  'resolved',
  'rejected',
] as const;
export type CitizenReportStatus = (typeof CITIZEN_REPORT_STATUSES)[number];

/**
 * Valid server-enforced lifecycle transitions for citizen civic reports.
 */
export const CITIZEN_REPORT_TRANSITIONS: Record<
  CitizenReportStatus,
  readonly CitizenReportStatus[]
> = {
  submitted: ['under_review', 'verified', 'rejected'],
  under_review: ['verified', 'forwarded_to_authority', 'rejected'],
  verified: ['forwarded_to_authority', 'action_taken', 'resolved', 'rejected'],
  forwarded_to_authority: ['action_taken', 'resolved', 'rejected'],
  action_taken: ['resolved', 'rejected'],
  resolved: [],
  rejected: ['under_review'],
};

export const CONTENT_REPORT_TARGET_TYPES = [
  'post',
  'comment',
  'news',
  'citizenReport',
  'group',
  'user',
  'business',
  'businessRecommendation',
  'marketplaceListing',
] as const;
export type ContentReportTargetType = (typeof CONTENT_REPORT_TARGET_TYPES)[number];

export const CONTENT_REPORT_REASONS = [
  'spam',
  'harassment',
  'misinformation',
  'hate_speech',
  'privacy_violation',
  'inappropriate_media',
  'scam_or_fraud',
  'other',
] as const;
export type ContentReportReason = (typeof CONTENT_REPORT_REASONS)[number];

export const CONTENT_REPORT_STATUSES = [
  'pending',
  'reviewing',
  'action_taken',
  'dismissed',
] as const;
export type ContentReportStatus = (typeof CONTENT_REPORT_STATUSES)[number];

export const VERIFICATION_TYPES = ['resident', 'publisher', 'business'] as const;
export type VerificationType = (typeof VERIFICATION_TYPES)[number];

export const VERIFICATION_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const NOTIFICATION_TYPES = [
  'post_like',
  'post_comment',
  'comment_reply',
  'new_follower',
  'locality_post',
  'local_news',
  'emergency_alert',
  'citizen_report_update',
  'verification_update',
  'event_reminder',
  'group_activity',
  'marketplace_inquiry',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const SUPPORTED_LANGUAGES = ['en', 'kok', 'mr', 'hi'] as const;
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

export const MARKETPLACE_CATEGORIES = [
  'furniture',
  'electronics',
  'vehicles',
  'home_appliances',
  'household',
  'gardening',
  'sports_equipment',
  'free_items',
] as const;
export type MarketplaceCategory = (typeof MARKETPLACE_CATEGORIES)[number];

export const MARKETPLACE_CONDITIONS = [
  'new',
  'like_new',
  'good',
  'fair',
] as const;
export type MarketplaceCondition = (typeof MARKETPLACE_CONDITIONS)[number];

export const MARKETPLACE_CONTACT_PREFERENCES = [
  'in_app_inquiry',
  'phone',
  'both',
] as const;
export type MarketplaceContactPreference =
  (typeof MARKETPLACE_CONTACT_PREFERENCES)[number];

export const MARKETPLACE_LISTING_EXPIRY_DAYS = 30 as const;

export const BUSINESS_CATEGORIES = [
  'restaurants',
  'hotels',
  'shops',
  'electricians',
  'plumbers',
  'mechanics',
  'healthcare',
  'travel_operators',
  'local_professionals',
  'home_services',
  'beaches',
  'parks_zoos',
  'heritage_landmarks',
  'museums_culture',
  'public_services',
] as const;
export type BusinessCategory = (typeof BUSINESS_CATEGORIES)[number];

export const BUSINESS_CLAIMED_STATUSES = [
  'unclaimed',
  'claim_pending',
  'claimed',
] as const;
export type BusinessClaimedStatus = (typeof BUSINESS_CLAIMED_STATUSES)[number];

export const BUSINESS_VERIFICATION_STATUSES = [
  'unverified',
  'pending',
  'verified',
  'rejected',
] as const;
export type BusinessVerificationStatus =
  (typeof BUSINESS_VERIFICATION_STATUSES)[number];

export const BUSINESS_CLAIM_RELATIONSHIPS = [
  'owner',
  'manager',
  'authorized_representative',
] as const;
export type BusinessClaimRelationship =
  (typeof BUSINESS_CLAIM_RELATIONSHIPS)[number];

export const BUSINESS_CLAIM_STATUSES = [
  'pending',
  'under_review',
  'approved',
  'rejected',
  'withdrawn',
] as const;
export type BusinessClaimStatus = (typeof BUSINESS_CLAIM_STATUSES)[number];

export const BUSINESS_RECOMMENDATION_STATUSES = [
  'active',
  'hidden',
  'removed',
] as const;
export type BusinessRecommendationStatus =
  (typeof BUSINESS_RECOMMENDATION_STATUSES)[number];

export const EVENT_CATEGORIES = [
  'festivals',
  'cultural',
  'sports',
  'workshops',
  'music',
  'community_meetings',
  'religious_social',
  'educational',
] as const;
export type EventCategory = (typeof EVENT_CATEGORIES)[number];

export const ALERT_SEVERITIES = ['advisory', 'warning', 'emergency'] as const;
export type AlertSeverity = (typeof ALERT_SEVERITIES)[number];

export const CONTENT_LIMITS = {
  DISPLAY_NAME_MIN: 2,
  DISPLAY_NAME_MAX: 50,
  BIO_MAX: 250,
  POST_BODY_MAX: 3000,
  POST_MEDIA_MAX: 10,
  COMMENT_BODY_MAX: 1000,
  NEWS_HEADLINE_MAX: 160,
  NEWS_EXCERPT_MAX: 500,
  CITIZEN_REPORT_TITLE_MAX: 140,
  CITIZEN_REPORT_DESC_MAX: 2500,
  CITIZEN_REPORT_MEDIA_MAX: 5,
  CONTENT_REPORT_DETAILS_MAX: 1000,
  LOCALITY_ANCESTORS_MAX: 6,
  IMAGE_MAX_BYTES: 10 * 1024 * 1024,
  VIDEO_MAX_BYTES: 50 * 1024 * 1024,
  FEED_PAGE_SIZE: 20,
} as const;

export const REMOTE_CONFIG_DEFAULTS = {
  app_display_name: 'Goa Connect',
  marketplace_enabled: false,
  groups_enabled: false,
  events_enabled: false,
  businesses_enabled: false,
  rss_ingestion_enabled: false,
  video_posts_enabled: false,
  max_followed_localities: 15,
  guest_access_enabled: true,
  guest_can_post: false,
  guest_can_comment: false,
  guest_can_like: false,
  guest_can_bookmark: false,
  guest_can_upload_media: false,
  guest_can_follow_users: false,
  guest_can_join_neighbourhood: false,
  guest_can_events_and_groups: false,
  guest_can_marketplace: false,
  guest_can_create_citizen_report: false,
  guest_can_report_content: true,
  guest_can_select_locality: true,
  guest_can_follow_localities: true,
  guest_max_reports_per_hour: 5,
  guest_max_followed_localities: 5,
} as const;
