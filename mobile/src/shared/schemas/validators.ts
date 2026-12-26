import { z } from 'zod';
import {
  ALERT_SEVERITIES,
  BUSINESS_CATEGORIES,
  BUSINESS_CLAIM_RELATIONSHIPS,
  CITIZEN_REPORT_CATEGORIES,
  CITIZEN_REPORT_STATUSES,
  CONTENT_LIMITS,
  CONTENT_REPORT_REASONS,
  CONTENT_REPORT_TARGET_TYPES,
  LOCALITY_LEVELS,
  MARKETPLACE_CATEGORIES,
  MARKETPLACE_CONDITIONS,
  MARKETPLACE_CONTACT_PREFERENCES,
  NEWS_CATEGORIES,
  NEWS_LABELS,
  NEWS_SOURCE_TYPES,
  POST_TYPES,
  POST_VISIBILITIES,
  PUBLISHER_SOURCE_TYPES,
  PUBLISHER_TRUST_LEVELS,
  PUBLISHER_VERIFICATION_STATUSES,
  PUBLISHING_MODES,
  SUPPORTED_LANGUAGES,
  VERIFICATION_TYPES,
} from '../constants/enums';

const safeHttpUrl = z
  .string()
  .trim()
  .url()
  .refine((val) => val.startsWith('https://') || val.startsWith('http://'), {
    message: 'URL must start with https:// or http://',
  });

export const localitySnapshotSchema = z.object({
  id: z.string().min(2).max(120),
  name: z.string().min(1).max(100),
  level: z.enum(LOCALITY_LEVELS),
  talukaName: z.string().max(100).optional(),
  districtName: z.string().max(100).optional(),
  stateName: z.string().max(100).optional(),
});

export const mediaAttachmentSchema = z.object({
  mediaId: z.string().min(3).max(128),
  objectKey: z.string().min(5).max(300),
  url: safeHttpUrl,
  thumbUrl: safeHttpUrl.optional(),
  thumbnailObjectKey: z.string().min(5).max(300).optional(),
  type: z.enum(['image', 'video']),
  mimeType: z.string().min(3).max(100).optional(),
  fileSize: z.number().int().positive().max(CONTENT_LIMITS.VIDEO_MAX_BYTES).optional(),
  width: z.number().int().positive().max(10000).optional(),
  height: z.number().int().positive().max(10000).optional(),
  durationSec: z.number().positive().max(180).optional(),
});

export const mediaAssetSchema = z.object({
  mediaId: z.string().min(3).max(128),
  ownerId: z.string().min(2).max(128),
  postId: z.string().min(2).max(128).nullable(),
  objectKey: z.string().min(5).max(300),
  publicUrl: safeHttpUrl.nullable(),
  mediaType: z.enum(['image', 'video']),
  mimeType: z.string().min(3).max(100),
  fileSize: z.number().int().positive().max(CONTENT_LIMITS.VIDEO_MAX_BYTES),
  width: z.number().int().positive().max(10000).nullable(),
  height: z.number().int().positive().max(10000).nullable(),
  thumbnailUrl: safeHttpUrl.nullable(),
  thumbnailObjectKey: z.string().min(5).max(300).nullable(),
  createdAt: z.number().int().positive(),
  uploadStatus: z.enum(['pending', 'uploaded', 'failed', 'deleted']),
});

export const updateUserProfileSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(CONTENT_LIMITS.DISPLAY_NAME_MIN)
    .max(CONTENT_LIMITS.DISPLAY_NAME_MAX),
  bio: z.string().trim().max(CONTENT_LIMITS.BIO_MAX),
  homeLocalityId: z.string().min(2).max(120),
  preferredLanguage: z.enum(SUPPORTED_LANGUAGES).optional(),
});

export const createPostSchema = z
  .object({
    type: z.enum(POST_TYPES),
    body: z.string().trim().min(1).max(CONTENT_LIMITS.POST_BODY_MAX),
    media: z.array(mediaAttachmentSchema).max(CONTENT_LIMITS.POST_MEDIA_MAX).default([]),
    localityId: z.string().min(2).max(120),
    localityAncestors: z.array(z.string().min(2).max(120)).min(1).max(CONTENT_LIMITS.LOCALITY_ANCESTORS_MAX),
    localitySnapshot: localitySnapshotSchema,
    visibility: z.enum(POST_VISIBILITIES).default('locality'),
    groupId: z.string().min(2).max(120).nullable().default(null),
    categoryTag: z.string().trim().max(40).nullable().default(null),
  })
  .refine(
    (data) => data.visibility !== 'group' || Boolean(data.groupId),
    { message: 'groupId is required when visibility is group', path: ['groupId'] }
  );

export const createCommentSchema = z.object({
  body: z.string().trim().min(1).max(CONTENT_LIMITS.COMMENT_BODY_MAX),
  parentCommentId: z.string().min(1).max(120).nullable().default(null),
});

export const createNewsSchema = z.object({
  headline: z.string().trim().min(5).max(CONTENT_LIMITS.NEWS_HEADLINE_MAX),
  excerpt: z.string().trim().min(10).max(CONTENT_LIMITS.NEWS_EXCERPT_MAX),
  category: z.enum(NEWS_CATEGORIES),
  label: z.enum(NEWS_LABELS),
  sourceType: z.enum(NEWS_SOURCE_TYPES),
  publisherId: z.string().min(2).max(120).nullable().default(null),
  sourceName: z.string().trim().min(2).max(120),
  sourceUrl: safeHttpUrl,
  thumbnailUrl: safeHttpUrl.nullable().default(null),
  localityId: z.string().min(2).max(120),
  localityAncestors: z.array(z.string().min(2).max(120)).min(1).max(CONTENT_LIMITS.LOCALITY_ANCESTORS_MAX),
  localitySnapshot: localitySnapshotSchema,
  sourcePublishedAt: z.number().int().positive(),
});

export const createCitizenReportSchema = z.object({
  title: z.string().trim().min(5).max(CONTENT_LIMITS.CITIZEN_REPORT_TITLE_MAX),
  description: z.string().trim().min(10).max(CONTENT_LIMITS.CITIZEN_REPORT_DESC_MAX),
  category: z.enum(CITIZEN_REPORT_CATEGORIES),
  media: z.array(mediaAttachmentSchema).max(CONTENT_LIMITS.CITIZEN_REPORT_MEDIA_MAX).default([]),
  localityId: z.string().min(2).max(120),
  localityAncestors: z.array(z.string().min(2).max(120)).min(1).max(CONTENT_LIMITS.LOCALITY_ANCESTORS_MAX),
  localitySnapshot: localitySnapshotSchema,
  incidentCoords: z
    .object({
      lat: z.number().min(-90).max(90),
      lng: z.number().min(-180).max(180),
    })
    .nullable()
    .default(null),
  incidentAt: z.number().int().positive(),
  disclaimerAccepted: z.literal(true, {
    errorMap: () => ({
      message: 'You must acknowledge that submission does not imply official government receipt.',
    }),
  }),
});

export const transitionCitizenReportSchema = z.object({
  reportId: z.string().min(2).max(120),
  toStatus: z.enum(CITIZEN_REPORT_STATUSES),
  note: z.string().trim().min(3).max(500),
});

export const createContentReportSchema = z.object({
  targetType: z.enum(CONTENT_REPORT_TARGET_TYPES),
  targetId: z.string().min(2).max(120),
  targetPath: z.string().min(3).max(300),
  reason: z.enum(CONTENT_REPORT_REASONS),
  details: z.string().trim().max(CONTENT_LIMITS.CONTENT_REPORT_DETAILS_MAX).default(''),
});

export const verificationRequestSchema = z.object({
  type: z.enum(VERIFICATION_TYPES),
  localityId: z.string().min(2).max(120),
  proofObjectKeys: z.array(z.string().min(5).max(300)).min(1).max(4),
  proofMediaIds: z.array(z.string().min(3).max(128)).min(1).max(4).optional(),
  notes: z.string().trim().max(500).default(''),
});

export const localityNodeSchema = z.object({
  id: z.string().regex(/^[a-z0-9_]{3,120}$/, 'Structured locality ID must be lowercase alphanumeric/underscore'),
  name: z.string().trim().min(2).max(100),
  slug: z.string().regex(/^[a-z0-9-]{2,100}$/),
  level: z.enum(LOCALITY_LEVELS),
  parentId: z.string().min(2).max(120).nullable(),
  ancestors: z.array(z.string().min(2).max(120)).min(1).max(CONTENT_LIMITS.LOCALITY_ANCESTORS_MAX),
  isActive: z.boolean().default(true),
});

export const createLocalityAlertSchema = z.object({
  localityId: z.string().min(2).max(120),
  localityAncestors: z.array(z.string().min(2).max(120)).min(1).max(CONTENT_LIMITS.LOCALITY_ANCESTORS_MAX),
  localitySnapshot: localitySnapshotSchema,
  title: z.string().trim().min(5).max(140),
  body: z.string().trim().min(10).max(1000),
  severity: z.enum(ALERT_SEVERITIES),
  expiresAt: z.number().int().positive().nullable().default(null),
});

export const createPublisherSchema = z.object({
  name: z.string().trim().min(2).max(120),
  websiteUrl: safeHttpUrl,
  logoUrl: safeHttpUrl.nullable().default(null),
  description: z.string().trim().max(1000).default(''),
  country: z.string().trim().min(2).max(80).default('India'),
  stateId: z.string().min(2).max(120).default('loc_in_ga'),
  districtIds: z.array(z.string().min(2).max(120)).max(20).default([]),
  contactEmail: z.string().trim().email().nullable().default(null),
  contactPhone: z.string().trim().max(30).nullable().default(null),
  type: z.string().trim().min(1).max(80).default('news_agency'),
  allowedCategories: z.array(z.string().min(1).max(60)).max(30).default(['goa_news', 'local_news']),
  allowedLocalities: z.array(z.string().min(2).max(120)).max(50).default(['loc_in_ga']),
});

export const publisherPublishingConfigSchema = z.object({
  publishingMode: z.enum(PUBLISHING_MODES),
  autoPublishEnabled: z.boolean(),
  verificationStatus: z.enum(PUBLISHER_VERIFICATION_STATUSES).optional(),
  trustLevel: z.enum(PUBLISHER_TRUST_LEVELS).optional(),
  maxArticlesPerSync: z.number().int().min(1).max(100).default(20),
  allowedCategories: z.array(z.string().min(1).max(60)).min(1).max(30),
  allowedLocalities: z.array(z.string().min(2).max(120)).min(1).max(50),
});

export const registerPublisherSourceSchema = z.object({
  publisherId: z.string().min(3).max(120),
  sourceUrl: safeHttpUrl,
  feedUrl: safeHttpUrl,
  sourceType: z.enum(PUBLISHER_SOURCE_TYPES),
  title: z.string().trim().min(1).max(160).default('Primary News Feed'),
  description: z.string().trim().max(500).default(''),
  syncFrequencyMinutes: z.number().int().min(5).max(43200).default(1440),
  autoSyncEnabled: z.boolean().default(true),
  isActive: z.boolean().default(false),
});

export const guestAccessConfigSchema = z.object({
  guestAccessEnabled: z.boolean().default(true),
  allowGuestLocalitySelection: z.boolean().default(true),
  allowGuestFollowLocalities: z.boolean().default(true),
  allowGuestContentReports: z.boolean().default(true),
  allowGuestPostCreate: z.boolean().default(false),
  allowGuestMediaUpload: z.boolean().default(false),
  allowGuestComment: z.boolean().default(false),
  allowGuestLike: z.boolean().default(false),
  allowGuestBookmark: z.boolean().default(false),
  allowGuestFollowUsers: z.boolean().default(false),
  allowGuestJoinNeighbourhood: z.boolean().default(false),
  allowGuestCreateCitizenReport: z.boolean().default(false),
  allowGuestEventsAndGroups: z.boolean().default(false),
  allowGuestMarketplace: z.boolean().default(false),
  maxGuestReportsPerHour: z.number().int().min(1).max(100).default(5),
  maxGuestFollowedLocalities: z.number().int().min(1).max(15).default(5),
});

export const createMarketplaceListingSchema = z
  .object({
    title: z.string().trim().min(3).max(140),
    description: z.string().trim().min(5).max(2000),
    category: z.enum(MARKETPLACE_CATEGORIES),
    priceInr: z.number().min(0).max(100_000_000),
    originalPriceInr: z.number().min(0).max(100_000_000).nullable().optional(),
    isFree: z.boolean(),
    condition: z.enum(MARKETPLACE_CONDITIONS).nullable().optional(),
    contactPreference: z.enum(MARKETPLACE_CONTACT_PREFERENCES).optional(),
    localityId: z.string().min(2).max(120),
    expiresAt: z.number().int().positive().nullable().optional(),
  })
  .refine((v) => !v.isFree || v.priceInr === 0, {
    message: 'Free listings must have priceInr equal to 0',
  });

export const createBusinessProfileSchema = z.object({
  name: z.string().trim().min(2).max(120),
  category: z.enum(BUSINESS_CATEGORIES),
  description: z.string().trim().max(1500),
  serviceAreaText: z.string().trim().min(1).max(200),
  address: z.string().trim().max(240).nullable().optional(),
  localityId: z.string().min(2).max(120),
  contactPhone: z.string().trim().min(3).max(30).nullable().optional(),
  websiteUrl: safeHttpUrl.nullable().optional(),
  openingHours: z.string().trim().min(1).max(120).nullable().optional(),
  services: z.array(z.string().trim().min(2).max(60)).max(15).optional(),
});

export const businessRecommendationSchema = z.object({
  businessId: z.string().min(3).max(120),
  localityId: z.string().min(2).max(120),
  note: z.string().trim().max(500).default(''),
});

export const businessClaimSchema = z.object({
  businessId: z.string().min(3).max(120),
  relationship: z.enum(BUSINESS_CLAIM_RELATIONSHIPS),
  businessPhone: z.string().trim().min(3).max(30).nullable().optional(),
  businessEmail: z.string().trim().email().nullable().optional(),
  proofObjectKeys: z.array(z.string().min(10).max(300)).min(1).max(4),
  notes: z.string().trim().max(500).default(''),
});

export const businessUpdateSchema = z.object({
  businessId: z.string().min(3).max(120),
  title: z.string().trim().min(3).max(140),
  body: z.string().trim().min(5).max(1500),
});

export const marketplaceInquiryMessageSchema = z.object({
  body: z.string().trim().min(1).max(1000),
});
