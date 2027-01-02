export const DEFAULT_NEWS_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

import type { D1DatabaseBinding, KVNamespaceBinding } from '../types/env';
import {
  batchGetPublishersD1,
  getPublishingSettingsD1,
  insertNewsFetchLogD1,
  insertPublisherAuditLogD1,
  insertPublisherNotificationD1,
  listLocationAliasesD1,
  listSourcesD1,
  upsertNewsArticleD1,
  upsertPublishedNewsD1,
  upsertPublisherD1,
  upsertSourceD1,
} from './newsD1Repository';
import {
  FirestoreQuotaError,
  firestoreGetDoc,
  firestoreListCollection,
  firestorePatchDoc,
  firestoreQueryByField,
  firestoreSetDoc,
} from './firebaseRestAdmin';
import {
  FirestoreRequestSession,
  acquireSourceSyncLock,
  cacheShortSyncStatus,
  getCachedSharedReference,
  invalidateSharedReferenceCache,
  releaseSourceSyncLock,
  type FirestoreSessionMetrics,
} from './firestoreSession';
import {
  testExternalNewsSource,
  type FeedTestResult,
  type ParsedFeedArticleSample,
  type SourceAdapterConfigInput,
  type WorkerContentClassification,
  type WorkerSourceType,
} from './feedDiscoveryAndParser';
import {
  canonicalizeArticleUrl,
  isTemporaryHttpStatus,
  sanitizeUrlForLog,
  sha256Hex,
} from './urlSecurity';

import {
  GOA_LOCALITY_MATCHERS,
  GOA_STATE_LOC,
  NEWS_CATEGORY_LABELS,
  NEWS_TRUST_LABELS,
  detectGoaLocalities as detectGoaLocalitiesForNews,
  detectNewsCategory as detectNewsCategoryForNews,
  formatNewsCategoryLabel,
  formatNewsTrustLabel,
  mapRawCategoryToFeedCategory,
  resolveLocalityHintById,
  stripChannelBoilerplateForAutoDetect,
  type DetectedGoaLocalitiesResult,
  type DetectedNewsCategoryResult,
  type GoaLocalityHint,
  type LocationAliasHint,
  type NewsFeedCategory,
} from './newsAutoDetect';

export {
  GOA_LOCALITY_MATCHERS,
  GOA_STATE_LOC,
  NEWS_CATEGORY_LABELS,
  NEWS_TRUST_LABELS,
  detectGoaLocalitiesForNews,
  detectNewsCategoryForNews,
  formatNewsCategoryLabel,
  formatNewsTrustLabel,
  mapRawCategoryToFeedCategory,
  resolveLocalityHintById,
  stripChannelBoilerplateForAutoDetect,
  type DetectedGoaLocalitiesResult,
  type DetectedNewsCategoryResult,
  type GoaLocalityHint,
  type LocationAliasHint,
  type NewsFeedCategory,
};

export type PublisherTrustLevel = 'UNVERIFIED' | 'VERIFIED' | 'TRUSTED' | 'SUSPENDED';
export type PublishingMode = 'AUTO_PUBLISH' | 'REVIEW_REQUIRED' | 'IMPORT_ONLY';
export type PublisherVerificationStatus =
  | 'unverified'
  | 'pending'
  | 'in_progress'
  | 'verified'
  | 'rejected'
  | 'suspended';

export interface PublisherTypeRecord {
  id: string;
  label: string;
  isActive: boolean;
  isSystem: boolean;
  createdAt: number;
  updatedAt: number;
}

export const DEFAULT_PUBLISHER_TYPES: readonly PublisherTypeRecord[] = [
  ['news_media', 'News Media'],
  ['newspaper', 'Newspaper'],
  ['digital_news_portal', 'Digital News Portal'],
  ['news_agency', 'News Agency'],
  ['tv_broadcaster', 'TV Broadcaster'],
  ['radio_broadcaster', 'Radio Broadcaster'],
  ['government_department', 'Government Department'],
  ['local_authority', 'Local Authority'],
  ['educational_institution', 'Educational Institution'],
  ['ngo_association', 'NGO / Association'],
  ['business', 'Business'],
  ['event_organizer', 'Event Organizer'],
  ['journalist_contributor', 'Journalist / Individual Contributor'],
  ['podcast_media_creator', 'Podcast / Media Creator'],
  ['other', 'Other'],
  // Keep stored legacy publisher types selectable during migration.
  ['organization', 'Organization (legacy)'],
  ['journalist', 'Journalist (legacy)'],
  ['official', 'Official (legacy)'],
  ['community_media', 'Community Media (legacy)'],
].map(([id, label]) => ({
  id: id as string,
  label: label as string,
  isActive: true,
  isSystem: true,
  createdAt: 0,
  updatedAt: 0,
}));

export const DEFAULT_PUBLISHER_CONTENT_TYPES: readonly PublisherTypeRecord[] = [
  ['news', 'News'],
  ['government_notice', 'Government Notices'],
  ['public_alert', 'Public Alerts'],
  ['event', 'Events'],
  ['community_update', 'Community Updates'],
  ['video', 'Videos'],
  ['podcast', 'Podcasts'],
  ['guide', 'Articles & Guides'],
].map(([id, label]) => ({
  id: id as string,
  label: label as string,
  isActive: true,
  isSystem: true,
  createdAt: 0,
  updatedAt: 0,
}));

export interface PublisherRecord {
  id: string;
  name: string;
  type: string;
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
  verificationTracks?: Record<string, PublisherVerificationStatus>;
  connectedSourcesCount?: number;
  importedArticleCount?: number;
  publishedArticleCount?: number;
  lastSuccessfulSyncAt?: number | null;
  lastAttemptedSyncAt?: number | null;
  qualityMetrics?: {
    feedAvailabilityPct: number;
    invalidArticlePct: number;
    duplicateArticlePct: number;
    brokenUrlPct: number;
    malformedArticlePct: number;
    correctionWithdrawalCount: number;
    moderationIncidentsCount: number;
  };
  approvedBy?: string | null;
  approvedAt?: number | null;
  lastReviewedAt?: number | null;
  isActive?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface PublisherSourceRecord {
  id: string;
  publisherId: string;
  publisherName?: string;
  sourceUrl: string;
  feedUrl: string;
  sourceType: WorkerSourceType;
  contentClassification: WorkerContentClassification;
  contentTypes?: string[];
  verificationStatus?: PublisherVerificationStatus;
  verificationEvidenceUrl?: string | null;
  title: string;
  description: string;
  discoveryStatus: 'detected' | 'tested' | 'confirmed' | 'error';
  isActive: boolean;
  autoSyncEnabled: boolean;
  syncFrequencyMinutes: number;
  robotsAllowed: boolean;
  overrideRobotsTxt?: boolean;
  adapterConfig?: SourceAdapterConfigInput;
  lastTestedAt: number | null;
  lastAttemptedSyncAt: number | null;
  lastSuccessfulSyncAt: number | null;
  nextSyncAt: number | null;
  consecutiveFailures: number;
  backoffUntil: number | null;
  lastError: string | null;
  articleSampleCount: number;
  /** Compact checkpoint of recent `articleId -> contentFingerprint` hashes to avoid re-reading unchanged items. */
  recentArticleCheckpoints?: Record<string, string>;
  lastCheckpointAt?: number | null;
  createdAt: number;
  updatedAt: number;
}

export class SyncConflictError extends Error {
  readonly status = 409;
  readonly code = 'SYNC_IN_PROGRESS';
  constructor(
    message: string,
    public readonly sourceId: string
  ) {
    super(message);
    this.name = 'SyncConflictError';
  }
}

/** Legacy sources without contentTypes are treated as news only when the parser classified them as articles. */
export function isNewsOnlyPublisherSource(
  source: Pick<PublisherSourceRecord, 'contentClassification' | 'contentTypes'>
): boolean {
  return (
    source.contentClassification === 'news_article' &&
    (!source.contentTypes ||
      (source.contentTypes.length === 1 && source.contentTypes[0] === 'news'))
  );
}

export function isSyncableNewsOrAlertSource(
  source: Pick<PublisherSourceRecord, 'contentClassification' | 'contentTypes'>
): boolean {
  const isSyncableClass =
    source.contentClassification === 'news_article' ||
    source.contentClassification === 'video';
  return (
    isSyncableClass &&
    (!source.contentTypes ||
      source.contentTypes.length === 0 ||
      source.contentTypes.every(
        (t) =>
          t === 'news' ||
          t === 'video' ||
          t === 'public_alert' ||
          t === 'government_notice'
      ))
  );
}

export function isPublicAlertPublisherSource(
  source: Pick<PublisherSourceRecord, 'contentTypes'>
): boolean {
  return Array.isArray(source.contentTypes) && source.contentTypes.includes('public_alert');
}

export interface NewsArticleRecord {
  id: string;
  publisherId: string;
  publisherName: string;
  publisherLogoUrl: string | null;
  publisherVerified: boolean;
  sourceId: string | null;
  sourceType: WorkerSourceType | 'manual';
  externalArticleId: string;
  canonicalUrl: string;
  canonicalUrlHash: string;
  originalUrl: string;
  title: string;
  description: string;
  thumbnailUrl: string | null;
  imageRightsStatus: 'source_link_only' | 'publisher_permitted' | 'rehost_authorized' | 'restricted';
  author: string | null;
  categoryId: NewsFeedCategory;
  categoryLabel: string;
  localityIds: string[];
  originalPublishedAt: number;
  importedAt: number;
  publishedAt: number | null;
  expiresAt?: number | null;
  updatedAt: number;
  contentFingerprint: string;
  validationStatus: 'valid' | 'warning' | 'failed' | 'duplicate';
  validationErrors: string[];
  publishingStatus:
    | 'queued'
    | 'imported_draft'
    | 'published'
    | 'unpublished'
    | 'archived'
    | 'rejected'
    | 'withdrawn'
    | 'duplicate';
  reviewRequired: boolean;
  rejectionReason: string | null;
  isWithdrawn: boolean;
  duplicateOfArticleId?: string | null;
  revisionCount?: number;
}

export interface PublishingSettingsRecord {
  id: string;
  pauseAllAutoPublishing: boolean;
  scheduledSyncEnabled: boolean;
  communityPostSchedulingEnabled: boolean;
  defaultSyncFrequencyMinutes: number;
  defaultMaxArticlesPerSync: number;
  respectRobotsTxt: boolean;
  trustThresholds: {
    minTrustScoreForAutoPublish: number;
    maxInvalidArticlePct: number;
    maxDuplicateArticlePct: number;
    maxBrokenUrlPct: number;
    maxMalformedArticlePct: number;
    maxConsecutiveFailures: number;
  };
  pausedBy?: string | null;
  pausedAt?: number | null;
  pauseReason?: string | null;
  updatedBy?: string | null;
  updatedAt: number;
}

export const DEFAULT_PUBLISHING_SETTINGS: PublishingSettingsRecord = {
  id: 'global',
  pauseAllAutoPublishing: false,
  scheduledSyncEnabled: true,
  communityPostSchedulingEnabled: false,
  defaultSyncFrequencyMinutes: 30,
  defaultMaxArticlesPerSync: 20,
  respectRobotsTxt: true,
  trustThresholds: {
    minTrustScoreForAutoPublish: 65,
    maxInvalidArticlePct: 25,
    maxDuplicateArticlePct: 65,
    maxBrokenUrlPct: 20,
    maxMalformedArticlePct: 25,
    maxConsecutiveFailures: 3,
  },
  updatedAt: 0,
};

/**
 * Conservatively assigns a locality ONLY when textual evidence matches a Goa town/district
 * or the publisher is scoped to one exact locality; otherwise falls back to Goa state (`loc_in_ga`).
 */
export function matchConservativeGoaLocality(params: {
  title: string;
  description: string;
  url?: string | null;
  categoryRaw?: string | null;
  keywordsRaw?: string | null;
  allowedLocalities?: readonly string[];
}): GoaLocalityHint {
  return detectGoaLocalitiesForNews(params).primary;
}

export async function computeArticleContentFingerprint(params: {
  publisherId: string;
  title: string;
}): Promise<string> {
  const normTitle = params.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return sha256Hex(`${params.publisherId}::${normTitle}`);
}

export function detectDuplicateArticle(params: {
  canonicalUrlHash: string;
  canonicalUrl: string;
  publisherId: string;
  externalArticleId: string;
  contentFingerprint: string;
  existingArticles: readonly NewsArticleRecord[];
}): NewsArticleRecord | null {
  for (const existing of params.existingArticles) {
    if (existing.canonicalUrlHash === params.canonicalUrlHash) return existing;
    if (existing.canonicalUrl === params.canonicalUrl) return existing;
    if (
      existing.publisherId === params.publisherId &&
      existing.externalArticleId &&
      existing.externalArticleId === params.externalArticleId
    ) {
      return existing;
    }
    if (
      existing.publisherId === params.publisherId &&
      existing.contentFingerprint === params.contentFingerprint
    ) {
      return existing;
    }
  }
  return null;
}

export interface ValidationAndDecisionResult {
  validationStatus: 'valid' | 'warning' | 'failed';
  validationErrors: string[];
  publishingStatus: 'published' | 'queued' | 'imported_draft' | 'rejected';
  reviewRequired: boolean;
  rejectionReason: string | null;
}

export function evaluateArticleValidationAndDecision(params: {
  sample: ParsedFeedArticleSample;
  publisher: PublisherRecord;
  source: Pick<PublisherSourceRecord, 'isActive' | 'contentClassification' | 'sourceType'>;
  categoryId: NewsFeedCategory;
  categoryLabel: string;
  settings: PublishingSettingsRecord;
  nowMs?: number;
}): ValidationAndDecisionResult {
  const now = params.nowMs ?? Date.now();
  const hardErrors: string[] = [];
  const reviewReasons: string[] = [];

  if (!params.publisher.id) {
    hardErrors.push('Missing publisher association.');
  }
  if (params.publisher.isActive === false || params.publisher.status === 'suspended' || params.publisher.trustLevel === 'SUSPENDED') {
    hardErrors.push('Publisher is inactive or suspended.');
  }
  if (!params.source.isActive) {
    reviewReasons.push('Source is not currently active.');
  }
  if (params.source.contentClassification === 'podcast_audio' || params.source.sourceType === 'podcast_rss' || params.sample.isAudioEnclosure) {
    reviewReasons.push('Audio/Podcast item cannot auto-publish as written news.');
  }

  let safeOriginal = false;
  let safeCanonical = false;
  try {
    canonicalizeArticleUrl(params.sample.originalUrl);
    safeOriginal = true;
  } catch {
    hardErrors.push('Invalid or unsafe original article URL.');
  }
  try {
    canonicalizeArticleUrl(params.sample.canonicalUrl);
    safeCanonical = true;
  } catch {
    hardErrors.push('Invalid canonical URL.');
  }

  const title = params.sample.title.trim();
  if (title.length < 8) {
    hardErrors.push('Article title is missing or too short.');
  } else if (/^(404\b|page not found|access denied|just a moment|error\b)/i.test(title)) {
    hardErrors.push('Malformed or blocked web page title.');
  }

  if (!params.sample.publishedAt || !Number.isFinite(params.sample.publishedAt) || params.sample.publishedAt <= 0) {
    reviewReasons.push('Valid publication timestamp is required.');
  } else if (params.sample.publishedAt > now + 24 * 3600_000) {
    reviewReasons.push('Publication date is more than 24 hours in the future.');
  }

  if (/[<>]{1}(script|iframe|object|embed)/i.test(params.sample.description)) {
    hardErrors.push('Malformed script content detected.');
  }

  const allowedCats = params.publisher.allowedCategories ?? [];
  if (
    allowedCats.length > 0 &&
    !allowedCats.includes(params.categoryId) &&
    !allowedCats.some((c) => c.toLowerCase() === params.categoryLabel.toLowerCase())
  ) {
    reviewReasons.push(`Category "${params.categoryLabel}" is outside publisher's allowed categories.`);
  }

  if (hardErrors.length > 0 || !safeOriginal || !safeCanonical) {
    return {
      validationStatus: 'failed',
      validationErrors: [...hardErrors, ...reviewReasons],
      publishingStatus: 'rejected',
      reviewRequired: true,
      rejectionReason: hardErrors.join(' '),
    };
  }

  if (reviewReasons.length > 0) {
    return {
      validationStatus: 'failed',
      validationErrors: reviewReasons,
      publishingStatus: 'queued',
      reviewRequired: true,
      rejectionReason: null,
    };
  }

  if (params.settings.pauseAllAutoPublishing) {
    return {
      validationStatus: 'valid',
      validationErrors: [],
      publishingStatus: 'queued',
      reviewRequired: true,
      rejectionReason: null,
    };
  }

  const mode = params.publisher.publishingMode ?? 'REVIEW_REQUIRED';
  const trustLevel = params.publisher.trustLevel ?? 'UNVERIFIED';
  const verificationStatus = params.publisher.verificationStatus ?? (params.publisher.isVerified ? 'verified' : 'unverified');
  const explicitlyAuthorizedAuto =
    mode === 'AUTO_PUBLISH' &&
    params.publisher.autoPublishEnabled === true &&
    verificationStatus === 'verified' &&
    (trustLevel === 'VERIFIED' || trustLevel === 'TRUSTED');

  if (explicitlyAuthorizedAuto) {
    return {
      validationStatus: 'valid',
      validationErrors: [],
      publishingStatus: 'published',
      reviewRequired: false,
      rejectionReason: null,
    };
  }

  if (mode === 'IMPORT_ONLY') {
    return {
      validationStatus: 'valid',
      validationErrors: [],
      publishingStatus: 'imported_draft',
      reviewRequired: true,
      rejectionReason: null,
    };
  }

  return {
    validationStatus: 'valid',
    validationErrors: [],
    publishingStatus: 'queued',
    reviewRequired: true,
    rejectionReason: null,
  };
}

/**
 * Evaluates quality indicators after a sync. Can ONLY pause unreliable publishers
 * (`AUTO_PUBLISH` -> `REVIEW_REQUIRED`, `autoPublishEnabled -> false`); never
 * promotes or grants AUTO_PUBLISH automatically.
 */
export function evaluatePublisherReliability(params: {
  publisher: PublisherRecord;
  source: PublisherSourceRecord;
  runStats: {
    discovered: number;
    invalid: number;
    duplicates: number;
    brokenUrls: number;
    malformed: number;
    fetchSucceeded: boolean;
  };
  settings: PublishingSettingsRecord;
}): {
  trustScore: number;
  qualityMetrics: NonNullable<PublisherRecord['qualityMetrics']>;
  shouldPauseAutoPublish: boolean;
  pauseReason: string | null;
} {
  const prev = params.publisher.qualityMetrics ?? {
    feedAvailabilityPct: 100,
    invalidArticlePct: 0,
    duplicateArticlePct: 0,
    brokenUrlPct: 0,
    malformedArticlePct: 0,
    correctionWithdrawalCount: 0,
    moderationIncidentsCount: 0,
  };

  const denom = Math.max(1, params.runStats.discovered);
  const runInvalidPct = params.runStats.discovered > 0 ? Math.round((params.runStats.invalid / denom) * 100) : prev.invalidArticlePct;
  const runDupPct = params.runStats.discovered > 0 ? Math.round((params.runStats.duplicates / denom) * 100) : prev.duplicateArticlePct;
  const runBrokenPct = params.runStats.discovered > 0 ? Math.round((params.runStats.brokenUrls / denom) * 100) : prev.brokenUrlPct;
  const runMalformedPct = params.runStats.discovered > 0 ? Math.round((params.runStats.malformed / denom) * 100) : prev.malformedArticlePct;

  const feedAvailabilityPct = Math.round(prev.feedAvailabilityPct * 0.7 + (params.runStats.fetchSucceeded ? 100 : 0) * 0.3);
  const invalidArticlePct = Math.round(prev.invalidArticlePct * 0.5 + runInvalidPct * 0.5);
  const duplicateArticlePct = Math.round(prev.duplicateArticlePct * 0.5 + runDupPct * 0.5);
  const brokenUrlPct = Math.round(prev.brokenUrlPct * 0.5 + runBrokenPct * 0.5);
  const malformedArticlePct = Math.round(prev.malformedArticlePct * 0.5 + runMalformedPct * 0.5);

  const penalties =
    (100 - feedAvailabilityPct) * 0.4 +
    invalidArticlePct * 0.5 +
    brokenUrlPct * 0.8 +
    malformedArticlePct * 0.8 +
    prev.moderationIncidentsCount * 5 +
    prev.correctionWithdrawalCount * 3;
  const trustScore = Math.max(0, Math.min(100, Math.round(100 - penalties)));

  const qualityMetrics = {
    feedAvailabilityPct,
    invalidArticlePct,
    duplicateArticlePct,
    brokenUrlPct,
    malformedArticlePct,
    correctionWithdrawalCount: prev.correctionWithdrawalCount,
    moderationIncidentsCount: prev.moderationIncidentsCount,
  };

  const t = params.settings.trustThresholds;
  const reasons: string[] = [];
  if (params.source.consecutiveFailures >= t.maxConsecutiveFailures) {
    reasons.push(`Repeated source failures (${params.source.consecutiveFailures} consecutive errors)`);
  }
  if (invalidArticlePct > t.maxInvalidArticlePct) {
    reasons.push(`Invalid article rate (${invalidArticlePct}%) exceeded threshold (${t.maxInvalidArticlePct}%)`);
  }
  if (brokenUrlPct > t.maxBrokenUrlPct) {
    reasons.push(`Broken URL rate (${brokenUrlPct}%) exceeded threshold (${t.maxBrokenUrlPct}%)`);
  }
  if (malformedArticlePct > t.maxMalformedArticlePct) {
    reasons.push(`Malformed article rate (${malformedArticlePct}%) exceeded threshold (${t.maxMalformedArticlePct}%)`);
  }
  if (trustScore < t.minTrustScoreForAutoPublish && params.publisher.autoPublishEnabled) {
    reasons.push(`Trust score (${trustScore}) fell below minimum (${t.minTrustScoreForAutoPublish})`);
  }

  return {
    trustScore,
    qualityMetrics,
    shouldPauseAutoPublish: reasons.length > 0 && (params.publisher.autoPublishEnabled === true || params.publisher.publishingMode === 'AUTO_PUBLISH'),
    pauseReason: reasons.length > 0 ? reasons.join('; ') : null,
  };
}

export function buildNewsLocalityFields(localityId: string): {
  localityId: string;
  localityAncestors: string[];
  localitySnapshot: {
    id: string;
    name: string;
    level: GoaLocalityHint['level'];
    talukaName?: string;
    districtName?: string;
    stateName: string;
  };
} {
  const matchedLoc = resolveLocalityHintById(localityId);
  return {
    localityId: matchedLoc.id,
    localityAncestors: matchedLoc.ancestors,
    localitySnapshot: {
      id: matchedLoc.id,
      name: matchedLoc.name,
      level: matchedLoc.level,
      ...(matchedLoc.talukaName ? { talukaName: matchedLoc.talukaName } : {}),
      ...(matchedLoc.districtName ? { districtName: matchedLoc.districtName } : {}),
      stateName: 'Goa',
    },
  };
}

export function resolvePublicNewsLabel(
  article: Pick<NewsArticleRecord, 'publisherVerified' | 'publishingStatus' | 'reviewRequired' | 'categoryId'>,
  publisherType?: string | null
): 'verified_news' | 'official_update' | 'global_advisory' | 'under_review' {
  const pubType = (publisherType ?? '').trim().toLowerCase();
  const isTrustedOrPublished =
    article.publisherVerified ||
    (article.publishingStatus === 'published' && article.reviewRequired === false);
  if (article.categoryId === 'global_emergency' && isTrustedOrPublished) {
    return 'global_advisory';
  }
  if (
    pubType === 'government_department' ||
    pubType === 'local_authority' ||
    pubType === 'official'
  ) {
    return 'official_update';
  }
  if (isTrustedOrPublished) {
    return 'verified_news';
  }
  return 'under_review';
}

export function buildPublicNewsItemFromArticle(
  article: NewsArticleRecord,
  publisherType?: string | null
): Record<string, unknown> {
  const firstLocId = article.localityIds[0] ?? GOA_STATE_LOC.id;
  const localityFields = buildNewsLocalityFields(firstLocId);

  return {
    id: article.id,
    headline: article.title.slice(0, 160),
    excerpt: (article.description || article.title).slice(0, 500),
    category: article.categoryId,
    categoryLabel: formatNewsCategoryLabel(article.categoryId, article.categoryLabel),
    label: resolvePublicNewsLabel(article, publisherType),
    sourceType: 'publisher',
    publisherId: article.publisherId,
    publisherSnapshot: {
      name: article.publisherName,
      logoUrl: article.publisherLogoUrl ?? null,
      isVerified: article.publisherVerified,
    },
    authorId: `publisher:${article.publisherId}`,
    sourceName: article.publisherName,
    sourceUrl: article.originalUrl,
    canonicalUrl: article.canonicalUrl,
    thumbnailUrl: article.thumbnailUrl ?? null,
    imageRightsStatus: article.imageRightsStatus,
    ...localityFields,
    sourcePublishedAt: article.originalPublishedAt,
    ingestedAt: article.importedAt,
    // Default 30-day retention window unless explicitly pinned (null) or overridden
    expiresAt:
      article.expiresAt !== undefined
        ? article.expiresAt
        : (article.originalPublishedAt || article.publishedAt || article.importedAt) +
          DEFAULT_NEWS_RETENTION_MS,
    status: 'published',
    isWithdrawn: article.isWithdrawn,
    engagement: {
      likeCount: 0,
      commentCount: 0,
      shareCount: 0,
      bookmarkCount: 0,
    },
    createdAt: article.publishedAt ?? article.importedAt,
    updatedAt: article.updatedAt,
  };
}

export function getDeterministicPublisherAlertId(articleId: string): string {
  const safe = articleId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 100);
  return `pubalert_${safe || 'item'}`;
}

export function inferAlertSeverityFromNewsText(
  text: string
): 'advisory' | 'warning' | 'emergency' {
  const lower = text.toLowerCase();
  if (
    /\b(red alert|cyclone|evacuat|flood|landslide|curfew|emergency|wildfire|explosion|major accident)\b/.test(
      lower
    )
  ) {
    return 'emergency';
  }
  if (
    /\b(power outage|power cut|electricity|shutdown|water supply|road closed|diversion|orange alert|yellow alert|heavy rain|warning|alert|advisory|disruption|closure)\b/.test(
      lower
    )
  ) {
    return 'warning';
  }
  return 'advisory';
}

export function buildLocalityAlertFromNewsArticle(
  article: NewsArticleRecord,
  options?: {
    localityId?: string;
    severity?: 'advisory' | 'warning' | 'emergency';
    title?: string;
    body?: string;
    expiresAt?: number | null;
    actorUid?: string;
    nowMs?: number;
  }
): Record<string, unknown> {
  const now = options?.nowMs ?? Date.now();
  const targetLocId = options?.localityId || article.localityIds[0] || GOA_STATE_LOC.id;
  const matchedLoc = resolveLocalityHintById(targetLocId);
  let cleanTitle = (options?.title?.trim() || article.title).slice(0, 140);
  if (cleanTitle.length < 5) {
    cleanTitle = `${cleanTitle || 'Alert'} Advisory`.slice(0, 140);
  }
  let cleanBody = (options?.body?.trim() || article.description || article.title).trim();
  const pubName = article.publisherName.trim();
  if (pubName && !cleanBody.toLowerCase().includes(pubName.toLowerCase())) {
    const suffix = ` — Source: ${pubName}`;
    if (cleanBody.length + suffix.length <= 1000) {
      cleanBody = `${cleanBody}${suffix}`;
    }
  }
  if (cleanBody.length < 10) {
    cleanBody = `${cleanTitle} (${pubName || 'Goa Connect Advisory'})`.trim();
  }
  if (cleanBody.length < 10) {
    cleanBody = cleanBody.padEnd(10, '.');
  }
  const severity =
    options?.severity ?? inferAlertSeverityFromNewsText(`${cleanTitle} ${cleanBody}`);
  return {
    id: getDeterministicPublisherAlertId(article.id),
    localityId: matchedLoc.id,
    localityAncestors: matchedLoc.ancestors.slice(0, 6),
    localitySnapshot: {
      id: matchedLoc.id,
      name: matchedLoc.name,
      level: matchedLoc.level,
      ...(matchedLoc.talukaName ? { talukaName: matchedLoc.talukaName } : {}),
      ...(matchedLoc.districtName ? { districtName: matchedLoc.districtName } : {}),
      stateName: 'Goa',
    },
    title: cleanTitle,
    body: cleanBody.slice(0, 1000),
    severity,
    active: true,
    expiresAt: options?.expiresAt !== undefined ? options.expiresAt : article.expiresAt ?? null,
    createdBy: options?.actorUid ?? `publisher:${article.publisherId}`.slice(0, 128),
    createdAt: article.publishedAt ?? now,
  };
}

export async function recordPublisherAuditLog(
  saJson: string,
  entry: {
    actorId: string;
    actorRole: 'admin' | 'moderator' | 'system_cron';
    action: string;
    targetType: 'publisher' | 'source' | 'article' | 'settings' | 'category';
    targetId: string;
    publisherId: string | null;
    details: string;
  },
  session?: FirestoreRequestSession,
  db?: D1DatabaseBinding | null
): Promise<void> {
  const now = Date.now();
  const id = `paud_${now}_${Math.random().toString(36).slice(2, 7)}`;
  const payload = {
    id,
    ...entry,
    details: entry.details.slice(0, 500),
    createdAt: now,
  };
  if (db) {
    try {
      await insertPublisherAuditLogD1(db, payload);
    } catch (err) {
      console.warn('[newsEngine] D1 publisher_audit_logs write failed:', err instanceof Error ? err.message : err);
    }
  }
  if (session) {
    await session.setDoc('publisherAuditLogs', id, payload);
  } else {
    await firestoreSetDoc(saJson, 'publisherAuditLogs', id, payload);
  }
}

export async function createPublisherAdminAlert(
  saJson: string,
  alert: {
    type:
      | 'connection_failure'
      | 'rss_parse_failure'
      | 'repeated_failures'
      | 'duplicate_spike'
      | 'invalid_articles'
      | 'trust_deterioration'
      | 'auto_publish_paused'
      | 'review_needed';
    severity: 'info' | 'warning' | 'critical';
    publisherId: string | null;
    publisherName?: string | null;
    sourceId: string | null;
    title: string;
    message: string;
  },
  session?: FirestoreRequestSession,
  db?: D1DatabaseBinding | null
): Promise<void> {
  const now = Date.now();
  const id = `palert_${now}_${Math.random().toString(36).slice(2, 7)}`;
  const payload = {
    id,
    ...alert,
    isRead: false,
    createdAt: now,
  };
  if (db) {
    try {
      await insertPublisherNotificationD1(db, payload);
    } catch (err) {
      console.warn('[newsEngine] D1 publisher_notifications write failed:', err instanceof Error ? err.message : err);
    }
  }
  if (session) {
    await session.setDoc('publisherNotifications', id, payload);
  } else {
    await firestoreSetDoc(saJson, 'publisherNotifications', id, payload);
  }
}

const PUBLISHING_SETTINGS_CACHE_KEY = 'newsPublishingSettings:global';
const LOCATION_ALIASES_CACHE_KEY = 'cmsLocationAliases:all';

export async function invalidatePublishingSettingsCache(kv?: KVNamespaceBinding): Promise<void> {
  await invalidateSharedReferenceCache(PUBLISHING_SETTINGS_CACHE_KEY, kv);
}

export async function invalidateLocationAliasesCache(kv?: KVNamespaceBinding): Promise<void> {
  await invalidateSharedReferenceCache(LOCATION_ALIASES_CACHE_KEY, kv);
}

export async function getLocationAliasesCached(
  saJson: string,
  options: {
    kv?: KVNamespaceBinding;
    session?: FirestoreRequestSession;
    db?: D1DatabaseBinding | null;
  } = {}
): Promise<LocationAliasHint[]> {
  return getCachedSharedReference<LocationAliasHint[]>({
    cacheKey: LOCATION_ALIASES_CACHE_KEY,
    ttlMs: 15 * 60_000,
    kv: options.kv,
    session: options.session,
    loader: async () => {
      if (options.db) {
        try {
          const d1Rows = await listLocationAliasesD1<LocationAliasHint>(options.db, 200);
          if (d1Rows.length > 0) return d1Rows;
        } catch (err) {
          console.warn('[newsEngine] D1 cms_location_aliases read failed, falling back to Firestore:', err instanceof Error ? err.message : err);
        }
      }
      const rows = options.session
        ? await options.session.listCollection<LocationAliasHint>('cmsLocationAliases', 200)
        : await firestoreListCollection<LocationAliasHint>(saJson, 'cmsLocationAliases', 200);
      return rows;
    },
  }).catch(() => [] as LocationAliasHint[]);
}

export async function getPublishingSettings(
  saJson: string,
  options: {
    kv?: KVNamespaceBinding;
    session?: FirestoreRequestSession;
    db?: D1DatabaseBinding | null;
  } = {}
): Promise<PublishingSettingsRecord> {
  const doc = await getCachedSharedReference<PublishingSettingsRecord | null>({
    cacheKey: PUBLISHING_SETTINGS_CACHE_KEY,
    ttlMs: 60_000,
    kv: options.kv,
    session: options.session,
    loader: async () => {
      if (options.db) {
        try {
          const d1Doc = await getPublishingSettingsD1<PublishingSettingsRecord>(options.db);
          if (d1Doc && d1Doc.id) return d1Doc;
        } catch (err) {
          console.warn('[newsEngine] D1 news_publishing_settings read failed, falling back to Firestore:', err instanceof Error ? err.message : err);
        }
      }
      return options.session
        ? options.session.getDoc<PublishingSettingsRecord>('newsPublishingSettings', 'global')
        : firestoreGetDoc<PublishingSettingsRecord>(saJson, 'newsPublishingSettings', 'global');
    },
  });
  if (!doc || !doc.id) {
    return { ...DEFAULT_PUBLISHING_SETTINGS, updatedAt: Date.now() };
  }
  return {
    ...DEFAULT_PUBLISHING_SETTINGS,
    ...doc,
    trustThresholds: {
      ...DEFAULT_PUBLISHING_SETTINGS.trustThresholds,
      ...(doc.trustThresholds ?? {}),
    },
  };
}

/**
 * Runs a single source sync through lock -> fetch -> parse -> checkpoint/batchGet dedup
 * -> validation -> publishing decision -> batched Firestore persistence & telemetry.
 */
export async function syncPublisherSource(params: {
  saJson: string;
  publisher: PublisherRecord;
  source: PublisherSourceRecord;
  settings: PublishingSettingsRecord;
  triggerType: 'cron' | 'manual_source' | 'bulk_sync';
  triggeredBy: string;
  userAgent?: string;
  maxArticlesOverride?: number;
  locationAliases?: readonly LocationAliasHint[];
  session?: FirestoreRequestSession;
  kv?: KVNamespaceBinding;
  db?: D1DatabaseBinding | null;
  skipLock?: boolean;
}): Promise<{
  logId: string;
  jobId: string;
  requestId: string;
  discovered: number;
  imported: number;
  published: number;
  queued: number;
  duplicates: number;
  errors: string[];
  queueReason?: string;
  telemetry: FirestoreSessionMetrics & { durationMs: number };
}> {
  const startedAt = Date.now();
  const jobId = `job_${startedAt}_${Math.random().toString(36).slice(2, 7)}`;
  const executionId = `exec_${startedAt}_${Math.random().toString(36).slice(2, 7)}`;
  const session =
    params.session ??
    new FirestoreRequestSession(params.saJson, {
      jobId,
    });
  if (!session.metrics.jobId) {
    session.metrics.jobId = jobId;
  }

  // Seed session cache with caller-provided source & publisher so zero redundant reads happen.
  session.primeDoc('publisherSources', params.source.id, params.source);
  session.primeDoc('publishers', params.publisher.id, params.publisher);

  const lockAcquired = params.skipLock
    ? true
    : await acquireSourceSyncLock({
        sourceId: params.source.id,
        jobId,
        kv: params.kv,
        ttlSeconds: 120,
      });

  if (!lockAcquired) {
    session.recordConcurrentSyncAttempt();
    console.warn(
      JSON.stringify({
        event: 'concurrent_sync_blocked',
        requestId: session.metrics.requestId,
        jobId,
        sourceId: params.source.id,
        publisherId: params.publisher.id,
      })
    );
    throw new SyncConflictError(
      'Sync is already in progress for this source. Please wait for the active sync to complete.',
      params.source.id
    );
  }

  const maxPerSync = Math.min(
    100,
    Math.max(
      1,
      params.publisher.maxArticlesPerSync ?? params.settings.defaultMaxArticlesPerSync
    )
  );
  const boundedMaxPerSync = params.maxArticlesOverride === undefined
    ? maxPerSync
    : Math.max(1, Math.min(maxPerSync, Math.floor(params.maxArticlesOverride)));

  let discovered = 0;
  let imported = 0;
  let published = 0;
  let queued = 0;
  let duplicates = 0;
  let invalidCount = 0;
  let brokenUrlCount = 0;
  let malformedCount = 0;
  let fetchSucceeded = false;
  let lastTestedResult: FeedTestResult | null = null;
  const errors: string[] = [];
  const nextCheckpointEntries = new Map<string, string>(
    Object.entries(params.source.recentArticleCheckpoints ?? {})
  );

  try {
    const tested = await testExternalNewsSource({
      feedUrl: params.source.feedUrl,
      sourceType: params.source.sourceType,
      adapter: params.source.adapterConfig,
      respectRobotsTxt: params.settings.respectRobotsTxt && !params.source.overrideRobotsTxt,
      userAgent: params.userAgent,
    });
    lastTestedResult = tested;

    if (tested.contentClassification === 'podcast_audio') {
      errors.push('Podcast audio feed skipped for news ingestion.');
    } else if (!tested.validStructure && tested.errors.length > 0) {
      errors.push(...tested.errors);
    } else {
      fetchSucceeded = true;
    }

    if (fetchSucceeded) {
      const batchSamples = tested.samples.slice(0, boundedMaxPerSync);
      discovered = batchSamples.length;

      interface PreparedCandidate {
        sample: ParsedFeedArticleSample;
        canonicalUrl: string;
        canonicalUrlHash: string;
        articleId: string;
        fingerprint: string;
      }

      const candidates: PreparedCandidate[] = [];
      const seenBatchHashes = new Set<string>();
      const seenBatchFingerprints = new Set<string>();

      for (const sample of batchSamples) {
        let canonicalUrl = sample.canonicalUrl;
        if (!canonicalUrl && sample.originalUrl) {
          try {
            canonicalUrl = canonicalizeArticleUrl(sample.originalUrl);
          } catch {
            brokenUrlCount += 1;
            canonicalUrl = sample.originalUrl;
          }
        }
        const canonicalUrlHash = await sha256Hex(canonicalUrl || sample.originalUrl || sample.title);
        const articleId = `art_${canonicalUrlHash.slice(0, 20)}`;
        const fingerprint = await computeArticleContentFingerprint({
          publisherId: params.publisher.id,
          title: sample.title || canonicalUrl,
        });

        // Intra-batch deduplication (0 Firestore reads)
        if (seenBatchHashes.has(canonicalUrlHash) || seenBatchFingerprints.has(fingerprint)) {
          duplicates += 1;
          continue;
        }
        seenBatchHashes.add(canonicalUrlHash);
        seenBatchFingerprints.add(fingerprint);

        // Sync checkpoint fast-path: skip unchanged items seen in recent syncs (0 Firestore reads & 0 writes)
        const sampleHasCorruptPlaceholder =
          /\[object Object\]/i.test(sample.title || '') ||
          /\[object Object\]/i.test(sample.description || '');
        if (
          !sampleHasCorruptPlaceholder &&
          nextCheckpointEntries.get(articleId) === fingerprint
        ) {
          duplicates += 1;
          session.metrics.duplicateLookupsAvoided += 1;
          continue;
        }

        candidates.push({ sample, canonicalUrl, canonicalUrlHash, articleId, fingerprint });
      }

      if (candidates.length > 0) {
        // Fetch ONLY candidate deterministic IDs via chunked batchGet + lazy-load cached aliases.
        const [matchedDocs, locationAliases] = await Promise.all([
          session.batchGetDocs<NewsArticleRecord>(
            'newsArticles',
            candidates.map((c) => c.articleId)
          ),
          params.locationAliases
            ? Promise.resolve(params.locationAliases)
            : getLocationAliasesCached(params.saJson, { kv: params.kv, session, db: params.db }),
        ]);

        const matchedById = new Map<string, NewsArticleRecord>();
        for (let i = 0; i < candidates.length; i += 1) {
          const doc = matchedDocs[i];
          if (doc && doc.id) {
            matchedById.set(candidates[i]!.articleId, doc);
          }
        }

        const pendingBatchWrites: Array<{
          collectionPath: string;
          docId: string;
          data: object;
        }> = [];
        const createdArticlesInBatch: NewsArticleRecord[] = [];

        for (const cand of candidates) {
          const { sample, canonicalUrl, canonicalUrlHash, articleId, fingerprint } = cand;
          let existing: NewsArticleRecord | null = matchedById.get(articleId) ?? null;

          // Fallback same-publisher fingerprint check ONLY when deterministic URL ID missed
          // and the publisher already has imported history (0 document reads for brand-new articles).
          if (!existing && (params.publisher.importedArticleCount ?? 0) > 0) {
            existing =
              detectDuplicateArticle({
                canonicalUrlHash,
                canonicalUrl,
                publisherId: params.publisher.id,
                externalArticleId: sample.externalArticleId,
                contentFingerprint: fingerprint,
                existingArticles: createdArticlesInBatch,
              }) ?? null;
            if (!existing) {
              const fpMatches = await session.queryByField<NewsArticleRecord>(
                'newsArticles',
                'contentFingerprint',
                fingerprint,
                3
              );
              existing =
                fpMatches.find((row) => row.publisherId === params.publisher.id) ?? null;
            }
          }

          if (existing) {
            duplicates += 1;
            nextCheckpointEntries.set(articleId, fingerprint);
            if (existing.id && existing.id !== articleId) {
              nextCheckpointEntries.set(existing.id, fingerprint);
            }
            if (!existing.isWithdrawn) {
              const existingTitleCorrupt = /\[object Object\]/i.test(existing.title || '');
              const existingDescCorrupt = /\[object Object\]/i.test(existing.description || '');
              const cleanSampleTitle = sample.title.replace(/\[object Object\]/gi, '').trim();
              const cleanSampleDesc = sample.description.replace(/\[object Object\]/gi, '').trim();
              const cleanExistingTitle = (existing.title || '').replace(/\[object Object\]/gi, '').trim();
              const cleanExistingDesc = (existing.description || '').replace(/\[object Object\]/gi, '').trim();

              const titleChanged = Boolean(
                existingTitleCorrupt || (cleanSampleTitle && cleanSampleTitle !== existing.title)
              );
              const descChanged = Boolean(
                existingDescCorrupt || (cleanSampleDesc && cleanSampleDesc !== existing.description)
              );
              const nextTitle = cleanSampleTitle || cleanExistingTitle || existing.title;
              const nextDesc = cleanSampleDesc || cleanExistingDesc;

              const hasGenericLocality =
                existing.localityIds.length === 0 ||
                (existing.localityIds.length === 1 && existing.localityIds[0] === GOA_STATE_LOC.id);
              const refinedLocs = hasGenericLocality
                ? detectGoaLocalitiesForNews({
                    title: nextTitle,
                    description: nextDesc,
                    url: canonicalUrl || sample.originalUrl,
                    categoryRaw: sample.categoryRaw ?? null,
                    keywordsRaw: sample.keywordsRaw,
                    allowedLocalities: params.publisher.allowedLocalities,
                    customAliases: locationAliases,
                  })
                : null;
              const localityRefined = Boolean(
                refinedLocs &&
                  (existing.localityIds.length === 0 ||
                    refinedLocs.localityIds.some((id) => id !== GOA_STATE_LOC.id))
              );
              const nextLocalityIds = localityRefined
                ? refinedLocs!.localityIds
                : existing.localityIds;

              const hasGenericCategory = !existing.categoryId || existing.categoryId === 'goa_news';
              const refinedCat = hasGenericCategory
                ? detectNewsCategoryForNews({
                    title: nextTitle,
                    description: nextDesc,
                    url: canonicalUrl || sample.originalUrl,
                    categoryRaw: sample.categoryRaw ?? null,
                    keywordsRaw: sample.keywordsRaw,
                  })
                : null;
              const categoryRefined = Boolean(refinedCat && refinedCat.categoryId !== 'goa_news');
              const nextCategoryId = categoryRefined
                ? refinedCat!.categoryId
                : existing.categoryId;
              const nextCategoryLabel = categoryRefined
                ? refinedCat!.categoryLabel
                : existing.categoryLabel;

              if (titleChanged || descChanged || localityRefined || categoryRefined) {
                const nowUpdate = Date.now();
                const nextRev =
                  titleChanged || descChanged
                    ? (existing.revisionCount ?? 0) + 1
                    : existing.revisionCount ?? 0;
                await session.patchDoc('newsArticles', existing.id, {
                  title: nextTitle,
                  description: nextDesc,
                  localityIds: nextLocalityIds,
                  categoryId: nextCategoryId,
                  categoryLabel: nextCategoryLabel,
                  updatedAt: nowUpdate,
                  revisionCount: nextRev,
                });
                if (existing.publishingStatus === 'published') {
                  const localityFields = buildNewsLocalityFields(
                    nextLocalityIds[0] ?? GOA_STATE_LOC.id
                  );
                  await session
                    .patchDoc('news', existing.id, {
                      headline: nextTitle.slice(0, 160),
                      excerpt: (nextDesc || nextTitle).slice(0, 500),
                      category: nextCategoryId,
                      categoryLabel: nextCategoryLabel,
                      ...localityFields,
                      updatedAt: nowUpdate,
                    })
                    .catch(() => undefined);
                }
              }
            }
            continue;
          }

          const { categoryId, categoryLabel } = detectNewsCategoryForNews({
            title: sample.title,
            description: sample.description,
            url: canonicalUrl || sample.originalUrl,
            categoryRaw: sample.categoryRaw,
            keywordsRaw: sample.keywordsRaw,
          });
          const decision = evaluateArticleValidationAndDecision({
            sample: { ...sample, canonicalUrl },
            publisher: params.publisher,
            source: params.source,
            categoryId,
            categoryLabel,
            settings: params.settings,
          });

          if (decision.validationStatus === 'failed') {
            invalidCount += 1;
            if (decision.validationErrors.some((e) => e.toLowerCase().includes('url'))) {
              brokenUrlCount += 1;
            }
            if (
              decision.validationErrors.some(
                (e) => e.toLowerCase().includes('malformed') || e.toLowerCase().includes('title')
              )
            ) {
              malformedCount += 1;
            }
          }

          const detectedLocs = detectGoaLocalitiesForNews({
            title: sample.title,
            description: sample.description,
            url: canonicalUrl || sample.originalUrl,
            categoryRaw: sample.categoryRaw,
            keywordsRaw: sample.keywordsRaw,
            allowedLocalities: params.publisher.allowedLocalities,
            customAliases: locationAliases,
          });

          const nowMs = Date.now();
          const articleDoc: NewsArticleRecord = {
            id: articleId,
            publisherId: params.publisher.id,
            publisherName: params.publisher.name,
            publisherLogoUrl: params.publisher.logoUrl ?? null,
            publisherVerified:
              (params.publisher.verificationStatus ??
                (params.publisher.isVerified ? 'verified' : 'unverified')) === 'verified',
            sourceId: params.source.id,
            sourceType: params.source.sourceType,
            externalArticleId: sample.externalArticleId || articleId,
            canonicalUrl,
            canonicalUrlHash,
            originalUrl: sample.originalUrl,
            title: sample.title.slice(0, 180) || 'Untitled article',
            description: sample.description.slice(0, 500),
            thumbnailUrl: sample.thumbnailUrl ?? null,
            imageRightsStatus: 'source_link_only',
            author: sample.author,
            categoryId,
            categoryLabel,
            localityIds: detectedLocs.localityIds,
            originalPublishedAt: sample.publishedAt ?? nowMs,
            importedAt: nowMs,
            publishedAt: decision.publishingStatus === 'published' ? nowMs : null,
            updatedAt: nowMs,
            contentFingerprint: fingerprint,
            validationStatus: decision.validationStatus,
            validationErrors: decision.validationErrors,
            publishingStatus: decision.publishingStatus,
            reviewRequired: decision.reviewRequired,
            rejectionReason: decision.rejectionReason,
            isWithdrawn: false,
            revisionCount: 0,
          };

          pendingBatchWrites.push({
            collectionPath: 'newsArticles',
            docId: articleId,
            data: articleDoc,
          });
          createdArticlesInBatch.push(articleDoc);
          nextCheckpointEntries.set(articleId, fingerprint);
          imported += 1;

          if (decision.publishingStatus === 'published') {
            pendingBatchWrites.push({
              collectionPath: 'news',
              docId: articleId,
              data: buildPublicNewsItemFromArticle(articleDoc, params.publisher.type),
            });
            if (isPublicAlertPublisherSource(params.source)) {
              const alertDoc = buildLocalityAlertFromNewsArticle(articleDoc);
              pendingBatchWrites.push({
                collectionPath: 'localityAlerts',
                docId: String(alertDoc['id']),
                data: alertDoc,
              });
            }
            published += 1;
          } else if (decision.publishingStatus === 'queued') {
            queued += 1;
          }
        }

        // Flush new articles in atomic Firestore batches of up to 20 docs per commit call
        for (let offset = 0; offset < pendingBatchWrites.length; offset += 20) {
          await session.batchSetDocs(pendingBatchWrites.slice(offset, offset + 20));
        }

        // Mirror newly synced articles & published news items into D1 when available
        if (params.db && pendingBatchWrites.length > 0) {
          for (const write of pendingBatchWrites) {
            try {
              if (write.collectionPath === 'newsArticles') {
                await upsertNewsArticleD1(params.db, write.data as Record<string, unknown>);
              } else if (write.collectionPath === 'news') {
                await upsertPublishedNewsD1(params.db, write.data as Record<string, unknown>);
              }
            } catch (err) {
              console.warn('[newsEngine] D1 article mirror failed:', err instanceof Error ? err.message : err);
            }
          }
        }
      }
    }
  } catch (err) {
    if (err instanceof FirestoreQuotaError) {
      throw err;
    }
    errors.push(err instanceof Error ? err.message : 'Unexpected sync failure.');
  }

  try {
    const nowEnd = Date.now();
    const nextConsecutiveFailures = fetchSucceeded ? 0 : params.source.consecutiveFailures + 1;
    const backoffMs = fetchSucceeded
      ? 0
      : Math.min(12 * 3600_000, 5 * 60_000 * 2 ** (nextConsecutiveFailures - 1));
    const freqMs = Math.max(5, params.source.syncFrequencyMinutes) * 60_000;

    const isTemporaryFailure =
      !fetchSucceeded &&
      (lastTestedResult?.failureCategory === 'temporary' ||
        isTemporaryHttpStatus(lastTestedResult?.httpStatus));

    const preservedTitle =
      fetchSucceeded && lastTestedResult?.feedTitle
        ? lastTestedResult.feedTitle.slice(0, 160)
        : params.source.title;
    const preservedDescription =
      fetchSucceeded && lastTestedResult?.feedDescription
        ? lastTestedResult.feedDescription.slice(0, 500)
        : params.source.description;
    const preservedSampleCount = fetchSucceeded
      ? discovered || params.source.articleSampleCount
      : params.source.articleSampleCount;
    const preservedDiscoveryStatus: PublisherSourceRecord['discoveryStatus'] = fetchSucceeded
      ? 'confirmed'
      : isTemporaryFailure && params.source.discoveryStatus === 'confirmed'
        ? 'confirmed'
        : 'error';

    const errorPrefix =
      !fetchSucceeded && lastTestedResult?.httpStatus
        ? `[${isTemporaryFailure ? 'Temporary' : 'Permanent'} HTTP ${lastTestedResult.httpStatus}${lastTestedResult.retryAttempts ? `, retries=${lastTestedResult.retryAttempts}` : ''}${lastTestedResult.responseTimeMs ? `, ${lastTestedResult.responseTimeMs}ms` : ''}] `
        : '';

    // Trim checkpoint map to the most recent 40 keys so source documents remain compact.
    const checkpointEntriesArr = Array.from(nextCheckpointEntries.entries());
    const boundedCheckpoints = Object.fromEntries(
      checkpointEntriesArr.slice(Math.max(0, checkpointEntriesArr.length - 40))
    );

    const updatedSource: PublisherSourceRecord = {
      ...params.source,
      contentClassification: params.source.contentClassification,
      title: preservedTitle,
      description: preservedDescription,
      articleSampleCount: preservedSampleCount,
      lastAttemptedSyncAt: nowEnd,
      lastSuccessfulSyncAt: fetchSucceeded ? nowEnd : params.source.lastSuccessfulSyncAt,
      nextSyncAt: nowEnd + freqMs,
      consecutiveFailures: nextConsecutiveFailures,
      backoffUntil: backoffMs > 0 ? nowEnd + backoffMs : null,
      lastError: errors.length > 0 ? `${errorPrefix}${errors.join(' | ')}`.slice(0, 500) : null,
      discoveryStatus: preservedDiscoveryStatus,
      recentArticleCheckpoints: boundedCheckpoints,
      lastCheckpointAt: fetchSucceeded ? nowEnd : params.source.lastCheckpointAt ?? null,
      updatedAt: nowEnd,
    };

    await session.patchDoc('publisherSources', params.source.id, {
      title: updatedSource.title,
      description: updatedSource.description,
      articleSampleCount: updatedSource.articleSampleCount,
      lastAttemptedSyncAt: updatedSource.lastAttemptedSyncAt,
      lastSuccessfulSyncAt: updatedSource.lastSuccessfulSyncAt,
      nextSyncAt: updatedSource.nextSyncAt,
      consecutiveFailures: updatedSource.consecutiveFailures,
      backoffUntil: updatedSource.backoffUntil,
      lastError: updatedSource.lastError,
      discoveryStatus: updatedSource.discoveryStatus,
      recentArticleCheckpoints: updatedSource.recentArticleCheckpoints,
      lastCheckpointAt: updatedSource.lastCheckpointAt,
      updatedAt: nowEnd,
    });
    if (params.db) {
      try {
        await upsertSourceD1(params.db, updatedSource as unknown as Record<string, unknown>);
      } catch (err) {
        console.warn('[newsEngine] D1 source mirror failed:', err instanceof Error ? err.message : err);
      }
    }

    const reliability = evaluatePublisherReliability({
      publisher: params.publisher,
      source: updatedSource,
      runStats: {
        discovered,
        invalid: invalidCount,
        duplicates,
        brokenUrls: brokenUrlCount,
        malformed: malformedCount,
        fetchSucceeded,
      },
      settings: params.settings,
    });

    const publisherPatch: Record<string, unknown> = {
      trustScore: reliability.trustScore,
      qualityMetrics: reliability.qualityMetrics,
      lastAttemptedSyncAt: nowEnd,
      importedArticleCount: (params.publisher.importedArticleCount ?? 0) + imported,
      publishedArticleCount: (params.publisher.publishedArticleCount ?? 0) + published,
      updatedAt: nowEnd,
    };
    if (fetchSucceeded) {
      publisherPatch.lastSuccessfulSyncAt = nowEnd;
    }
    if (reliability.shouldPauseAutoPublish) {
      publisherPatch.autoPublishEnabled = false;
      publisherPatch.publishingMode = 'REVIEW_REQUIRED';
    }
    await session.patchDoc('publishers', params.publisher.id, publisherPatch);
    if (params.db) {
      try {
        await upsertPublisherD1(params.db, {
          ...params.publisher,
          ...publisherPatch,
        } as unknown as Record<string, unknown>);
      } catch (err) {
        console.warn('[newsEngine] D1 publisher mirror failed:', err instanceof Error ? err.message : err);
      }
    }

    const executionStatus =
      !fetchSucceeded ? 'failed' : errors.length > 0 ? 'partial' : 'success';

    const logId = `implog_${nowEnd}_${Math.random().toString(36).slice(2, 7)}`;
    const preFinalizeSummary = session.summary(nowEnd);
    const jobPayload = {
      id: jobId,
      requestId: session.metrics.requestId,
      publisherId: params.publisher.id,
      sourceId: params.source.id,
      triggerType: params.triggerType,
      triggeredBy: params.triggeredBy,
      status: executionStatus,
      startedAt,
      completedAt: nowEnd,
      articlesDiscovered: discovered,
      articlesImported: imported,
      articlesPublished: published,
      articlesQueuedForReview: queued,
      duplicatesSkipped: duplicates,
      errorCount: errors.length,
      firestoreReads: preFinalizeSummary.reads,
      firestoreWrites: preFinalizeSummary.writes + 2,
      cacheHits: preFinalizeSummary.cacheHits,
      cacheMisses: preFinalizeSummary.cacheMisses,
    };
    if (params.db) {
      try {
        await insertNewsFetchLogD1(params.db, jobPayload);
      } catch (err) {
        console.warn('[newsEngine] D1 news_fetch_logs mirror failed:', err instanceof Error ? err.message : err);
      }
    }

    await session.batchSetDocs([
      {
        collectionPath: 'newsImportJobs',
        docId: jobId,
        data: jobPayload,
      },
      {
        collectionPath: 'newsImportLogs',
        docId: logId,
        data: {
          id: logId,
          jobId,
          requestId: session.metrics.requestId,
          executionId,
          publisherId: params.publisher.id,
          publisherName: params.publisher.name,
          sourceId: params.source.id,
          sourceUrl: sanitizeUrlForLog(params.source.feedUrl),
          startedAt,
          completedAt: nowEnd,
          httpStatus: lastTestedResult?.httpStatus ?? null,
          responseTimeMs: lastTestedResult?.responseTimeMs ?? nowEnd - startedAt,
          retryAttempts: lastTestedResult?.retryAttempts ?? 0,
          failureCategory: lastTestedResult?.failureCategory ?? (fetchSucceeded ? 'none' : 'temporary'),
          articlesDiscovered: discovered,
          articlesImported: imported,
          articlesPublished: published,
          articlesQueuedForReview: queued,
          duplicatesSkipped: duplicates,
          errors,
          executionStatus,
          firestoreReads: preFinalizeSummary.reads,
          firestoreWrites: preFinalizeSummary.writes + 2,
          cacheHits: preFinalizeSummary.cacheHits,
          cacheMisses: preFinalizeSummary.cacheMisses,
          errors429: preFinalizeSummary.errors429,
        },
      },
    ]);

    if (!fetchSucceeded) {
      await createPublisherAdminAlert(
        params.saJson,
        {
          type: nextConsecutiveFailures >= 3 ? 'repeated_failures' : 'connection_failure',
          severity: nextConsecutiveFailures >= 3 ? 'critical' : 'warning',
          publisherId: params.publisher.id,
          publisherName: params.publisher.name,
          sourceId: params.source.id,
          title: `Source sync failed: ${params.publisher.name}`,
          message: errors[0] || `Failed to fetch ${params.source.feedUrl}`,
        },
        session,
        params.db
      );
    }
    if (reliability.shouldPauseAutoPublish && reliability.pauseReason) {
      await createPublisherAdminAlert(
        params.saJson,
        {
          type: 'trust_deterioration',
          severity: 'critical',
          publisherId: params.publisher.id,
          publisherName: params.publisher.name,
          sourceId: params.source.id,
          title: `Auto-publish paused for ${params.publisher.name}`,
          message: reliability.pauseReason,
        },
        session,
        params.db
      );
      await recordPublisherAuditLog(
        params.saJson,
        {
          actorId: 'system_cron',
          actorRole: 'system_cron',
          action: 'auto_publish_paused_reliability',
          targetType: 'publisher',
          targetId: params.publisher.id,
          publisherId: params.publisher.id,
          details: reliability.pauseReason,
        },
        session,
        params.db
      );
    }

    let queueReason: string | undefined;
    if (queued > 0) {
      const reasons: string[] = [];
      if (params.settings.pauseAllAutoPublishing) reasons.push('PAUSE_ALL_AUTO_PUBLISHING is ON');
      if (params.publisher.publishingMode !== 'AUTO_PUBLISH') {
        reasons.push(`mode=${params.publisher.publishingMode ?? 'REVIEW_REQUIRED'}`);
      }
      if (params.publisher.autoPublishEnabled !== true) reasons.push('autoPublishEnabled=false');
      const verStatus =
        params.publisher.verificationStatus ?? (params.publisher.isVerified ? 'verified' : 'unverified');
      if (verStatus !== 'verified') reasons.push(`verificationStatus=${verStatus}`);
      const tl = params.publisher.trustLevel ?? 'UNVERIFIED';
      if (tl !== 'VERIFIED' && tl !== 'TRUSTED') reasons.push(`trustLevel=${tl}`);
      queueReason = reasons.length > 0 ? reasons.join(', ') : 'article validation review required';

      await createPublisherAdminAlert(
        params.saJson,
        {
          type: 'review_needed',
          severity: 'info',
          publisherId: params.publisher.id,
          publisherName: params.publisher.name,
          sourceId: params.source.id,
          title: `${queued} imported article(s) queued for review`,
          message: `${params.publisher.name} added ${queued} article(s) to the Import Queue (${queueReason}).`,
        },
        session,
        params.db
      );
    }

    const finalTelemetry = session.summary();
    console.info(
      JSON.stringify({
        event: 'sync_source_metrics',
        requestId: finalTelemetry.requestId,
        jobId,
        sourceId: params.source.id,
        publisherId: params.publisher.id,
        ok: fetchSucceeded,
        httpStatus: lastTestedResult?.httpStatus ?? null,
        failureCategory: lastTestedResult?.failureCategory ?? 'none',
        retries: lastTestedResult?.retryAttempts ?? 0,
        discovered,
        imported,
        published,
        queued,
        duplicates,
        reads: finalTelemetry.reads,
        writes: finalTelemetry.writes,
        queries: finalTelemetry.queries,
        cacheHits: finalTelemetry.cacheHits,
        cacheMisses: finalTelemetry.cacheMisses,
        duplicateLookupsAvoided: finalTelemetry.duplicateLookupsAvoided,
        errors429: finalTelemetry.errors429,
        durationMs: finalTelemetry.durationMs,
        url: sanitizeUrlForLog(params.source.feedUrl),
      })
    );

    await cacheShortSyncStatus({
      sourceId: params.source.id,
      kv: params.kv,
      status: {
        sourceId: params.source.id,
        jobId,
        lastSyncAt: nowEnd,
        ok: fetchSucceeded,
        discovered,
        imported,
        published,
        queued,
        duplicates,
        reads: finalTelemetry.reads,
        writes: finalTelemetry.writes,
        durationMs: finalTelemetry.durationMs,
      },
    });

    return {
      logId,
      jobId,
      requestId: finalTelemetry.requestId,
      discovered,
      imported,
      published,
      queued,
      duplicates,
      errors,
      ...(queueReason ? { queueReason } : {}),
      telemetry: finalTelemetry,
    };
  } finally {
    if (!params.skipLock) {
      await releaseSourceSyncLock({
        sourceId: params.source.id,
        jobId,
        kv: params.kv,
      });
    }
  }
}

export interface SourceSyncPriority {
  source: PublisherSourceRecord;
  isOverdue: boolean;
  overdueMs: number;
  neverSynced: boolean;
  hasRecentFailures: boolean;
  waitedSince: number;
}

/**
 * Deterministically ranks eligible sources for scheduled/bulk sync:
 * 1. Overdue for their configured sync frequency (most overdue first)
 * 2. Never successfully synced
 * 3. Recent failures (after backoff expires)
 * 4. Longest wait since last attempted sync
 */
export function rankSourcesForSync(
  sources: ReadonlyArray<PublisherSourceRecord>,
  now: number,
  triggerType: 'cron' | 'bulk_sync'
): SourceSyncPriority[] {
  const ranked: SourceSyncPriority[] = [];
  for (const source of sources) {
    if (!source.isActive || !source.autoSyncEnabled) continue;
    if (!isSyncableNewsOrAlertSource(source)) continue;
    if (triggerType === 'cron') {
      if (source.backoffUntil && now < source.backoffUntil) continue;
      if (source.nextSyncAt && now < source.nextSyncAt) continue;
    }
    const freqMs = Math.max(15, Number(source.syncFrequencyMinutes ?? 1440)) * 60_000;
    const neverSynced = !(typeof source.lastSuccessfulSyncAt === 'number' && source.lastSuccessfulSyncAt > 0);
    const dueAt =
      typeof source.nextSyncAt === 'number' && source.nextSyncAt > 0
        ? source.nextSyncAt
        : !neverSynced
          ? Number(source.lastSuccessfulSyncAt) + freqMs
          : typeof source.createdAt === 'number' && source.createdAt > 0
            ? source.createdAt
            : typeof source.lastAttemptedSyncAt === 'number' && source.lastAttemptedSyncAt > 0
              ? source.lastAttemptedSyncAt
              : now - freqMs;
    const overdueMs = Math.max(0, now - dueAt);
    ranked.push({
      source,
      isOverdue: overdueMs > 0 || neverSynced,
      overdueMs,
      neverSynced,
      hasRecentFailures: Number(source.consecutiveFailures ?? 0) > 0,
      waitedSince: source.lastAttemptedSyncAt ?? 0,
    });
  }

  ranked.sort((a, b) => {
    if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
    if (a.isOverdue && b.isOverdue && a.overdueMs !== b.overdueMs) {
      return b.overdueMs - a.overdueMs;
    }
    if (a.neverSynced !== b.neverSynced) return a.neverSynced ? -1 : 1;
    if (a.hasRecentFailures !== b.hasRecentFailures) return a.hasRecentFailures ? -1 : 1;
    if (a.hasRecentFailures && b.hasRecentFailures) {
      const failDiff =
        Number(b.source.consecutiveFailures ?? 0) - Number(a.source.consecutiveFailures ?? 0);
      if (failDiff !== 0) return failDiff;
    }
    if (a.waitedSince !== b.waitedSince) return a.waitedSince - b.waitedSince;
    return a.source.id.localeCompare(b.source.id);
  });

  return ranked;
}

export async function runScheduledNewsSyncCycle(params: {
  saJson: string;
  triggeredBy: string;
  triggerType: 'cron' | 'bulk_sync';
  userAgent?: string;
  maxSources?: number;
  maxArticlesPerSource?: number;
  kv?: KVNamespaceBinding;
  db?: D1DatabaseBinding | null;
  requestId?: string;
}): Promise<{
  skippedReason?: string;
  sourcesChecked: number;
  sourcesSynced: number;
  totalPublished: number;
  totalQueued: number;
  telemetry: FirestoreSessionMetrics & { durationMs: number };
}> {
  const session = new FirestoreRequestSession(params.saJson, {
    requestId: params.requestId,
  });
  const settings = await getPublishingSettings(params.saJson, {
    kv: params.kv,
    session,
    db: params.db,
  });
  if (params.triggerType === 'cron' && !settings.scheduledSyncEnabled) {
    return {
      skippedReason: 'scheduledSyncEnabled is false',
      sourcesChecked: 0,
      sourcesSynced: 0,
      totalPublished: 0,
      totalQueued: 0,
      telemetry: session.summary(),
    };
  }

  // Prefer D1 news_sources when available; fall back to Firestore publisherSources if empty
  let sources: PublisherSourceRecord[] = [];
  if (params.db) {
    try {
      sources = await listSourcesD1<PublisherSourceRecord>(params.db, 300);
    } catch (err) {
      console.warn('[newsEngine] D1 news_sources read failed, falling back to Firestore:', err instanceof Error ? err.message : err);
    }
  }
  if (sources.length === 0) {
    sources = await session.listCollection<PublisherSourceRecord>('publisherSources', 300);
  }
  const now = Date.now();
  const cronWork = clampCronWork(params.maxSources ?? 3, params.maxArticlesPerSource ?? 10);
  const maxSources = cronWork.maxSources;

  const candidateSources = rankSourcesForSync(sources, now, params.triggerType)
    .slice(0, maxSources)
    .map((entry) => entry.source);

  if (candidateSources.length === 0) {
    return {
      sourcesChecked: sources.length,
      sourcesSynced: 0,
      totalPublished: 0,
      totalQueued: 0,
      telemetry: session.summary(),
    };
  }

  const uniquePublisherIds = Array.from(new Set(candidateSources.map((s) => s.publisherId)));
  const locationAliases = await getLocationAliasesCached(params.saJson, {
    kv: params.kv,
    session,
    db: params.db,
  });

  const pubById = new Map<string, PublisherRecord>();
  let missingPublisherIds = uniquePublisherIds;
  if (params.db && uniquePublisherIds.length > 0) {
    try {
      const d1Pubs = await batchGetPublishersD1<PublisherRecord>(params.db, uniquePublisherIds);
      missingPublisherIds = [];
      for (let i = 0; i < uniquePublisherIds.length; i += 1) {
        const pub = d1Pubs[i];
        if (pub && pub.id) {
          pubById.set(uniquePublisherIds[i]!, pub);
        } else {
          missingPublisherIds.push(uniquePublisherIds[i]!);
        }
      }
    } catch (err) {
      console.warn('[newsEngine] D1 news_publishers batchGet failed, falling back to Firestore:', err instanceof Error ? err.message : err);
    }
  }
  if (missingPublisherIds.length > 0) {
    const fetchedPublishers = await session.batchGetDocs<PublisherRecord>(
      'publishers',
      missingPublisherIds
    );
    for (let i = 0; i < missingPublisherIds.length; i += 1) {
      const pub = fetchedPublishers[i];
      if (pub && pub.id) {
        pubById.set(missingPublisherIds[i]!, pub);
      }
    }
  }

  let sourcesSynced = 0;
  let totalPublished = 0;
  let totalQueued = 0;

  for (const source of candidateSources) {
    const publisher = pubById.get(source.publisherId);
    if (
      !publisher ||
      publisher.isActive === false ||
      publisher.status === 'suspended' ||
      publisher.trustLevel === 'SUSPENDED'
    ) {
      continue;
    }

    try {
      const res = await syncPublisherSource({
        saJson: params.saJson,
        publisher,
        source,
        settings,
        triggerType: params.triggerType,
        triggeredBy: params.triggeredBy,
        userAgent: params.userAgent,
        maxArticlesOverride:
          params.triggerType === 'cron' ? cronWork.maxArticlesPerSource : undefined,
        locationAliases,
        session,
        kv: params.kv,
        db: params.db,
      });
      sourcesSynced += 1;
      totalPublished += res.published;
      totalQueued += res.queued;
    } catch (err) {
      if (err instanceof SyncConflictError) {
        continue;
      }
      if (err instanceof FirestoreQuotaError) {
        console.error(
          JSON.stringify({
            event: 'scheduled_sync_aborted_quota_429',
            requestId: session.metrics.requestId,
            sourceId: source.id,
            publisherId: publisher.id,
            error: err.message,
          })
        );
        break;
      }
      sourcesSynced += 1;
      console.error(
        JSON.stringify({
          event: 'news_source_sync_error',
          requestId: session.metrics.requestId,
          sourceId: source.id,
          publisherId: publisher.id,
          error: err instanceof Error ? err.message : String(err),
        })
      );
    }
  }

  return {
    sourcesChecked: sources.length,
    sourcesSynced,
    totalPublished,
    totalQueued,
    telemetry: session.summary(),
  };
}

export async function expireStaleAlertsAndNews(
  saJson: string,
  now = Date.now(),
  session?: FirestoreRequestSession
): Promise<{ expiredAlerts: number; expiredNews: number }> {
  const activeSession = session ?? new FirestoreRequestSession(saJson);
  const [alerts, newsItems] = await Promise.all([
    activeSession
      .queryFieldOp<{ id?: string; active?: boolean; expiresAt?: number | null }>(
        'localityAlerts',
        'expiresAt',
        'LESS_THAN_OR_EQUAL',
        now,
        40
      )
      .catch(() => []),
    activeSession
      .queryFieldOp<{
        id?: string;
        status?: string;
        expiresAt?: number | null;
      }>('news', 'expiresAt', 'LESS_THAN_OR_EQUAL', now, 40)
      .catch(() => []),
  ]);

  let expiredAlerts = 0;
  for (const alert of alerts) {
    if (
      alert.id &&
      alert.active === true &&
      typeof alert.expiresAt === 'number' &&
      alert.expiresAt > 0 &&
      alert.expiresAt <= now
    ) {
      await activeSession.patchDoc('localityAlerts', alert.id, { active: false }).catch(
        () => undefined
      );
      expiredAlerts += 1;
    }
  }

  let expiredNews = 0;
  for (const item of newsItems) {
    if (
      item.id &&
      (item.status === 'published' || item.status === 'corrected') &&
      typeof item.expiresAt === 'number' &&
      item.expiresAt > 0 &&
      item.expiresAt <= now
    ) {
      await activeSession
        .patchDoc('news', item.id, {
          status: 'removed',
          updatedAt: now,
        })
        .catch(() => undefined);
      await activeSession
        .patchDoc('newsArticles', item.id, {
          publishingStatus: 'archived',
          updatedAt: now,
        })
        .catch(() => undefined);
      expiredNews += 1;
    }
  }

  return { expiredAlerts, expiredNews };
}

export function clampCronWork(maxSources: number, maxArticlesPerSource: number): {
  maxSources: number;
  maxArticlesPerSource: number;
} {
  return {
    maxSources: Number.isFinite(maxSources) ? Math.max(1, Math.min(10, Math.floor(maxSources))) : 2,
    maxArticlesPerSource: Number.isFinite(maxArticlesPerSource)
      ? Math.max(1, Math.min(25, Math.floor(maxArticlesPerSource)))
      : 10,
  };
}
