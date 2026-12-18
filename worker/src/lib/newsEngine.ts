import {
  firestoreGetDoc,
  firestoreListCollection,
  firestorePatchDoc,
  firestoreQueryByField,
  firestoreSetDoc,
} from './firebaseRestAdmin';
import {
  testExternalNewsSource,
  type ParsedFeedArticleSample,
  type SourceAdapterConfigInput,
  type WorkerContentClassification,
  type WorkerSourceType,
} from './feedDiscoveryAndParser';
import {
  canonicalizeArticleUrl,
  sha256Hex,
} from './urlSecurity';

export type NewsFeedCategory =
  | 'goa_news'
  | 'local_news'
  | 'government'
  | 'infrastructure'
  | 'roads'
  | 'education'
  | 'tourism'
  | 'environment'
  | 'business'
  | 'agriculture'
  | 'sports'
  | 'events';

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
  adapterConfig?: SourceAdapterConfigInput;
  lastTestedAt: number | null;
  lastAttemptedSyncAt: number | null;
  lastSuccessfulSyncAt: number | null;
  nextSyncAt: number | null;
  consecutiveFailures: number;
  backoffUntil: number | null;
  lastError: string | null;
  articleSampleCount: number;
  createdAt: number;
  updatedAt: number;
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

export interface GoaLocalityHint {
  id: string;
  name: string;
  level: 'state' | 'district' | 'taluka' | 'city_village' | 'ward';
  ancestors: string[];
  talukaName?: string;
  districtName?: string;
  keywords: string[];
}

export const GOA_LOCALITY_MATCHERS: readonly GoaLocalityHint[] = [
  {
    id: 'loc_in_ga_ng_tiswadi_panaji',
    name: 'Panaji',
    level: 'city_village',
    talukaName: 'Tiswadi',
    districtName: 'North Goa',
    ancestors: ['loc_in', 'loc_in_ga', 'loc_in_ga_ng', 'loc_in_ga_ng_tiswadi', 'loc_in_ga_ng_tiswadi_panaji'],
    keywords: ['panaji', 'panjim'],
  },
  {
    id: 'loc_in_ga_ng_bardez_mapusa',
    name: 'Mapusa',
    level: 'city_village',
    talukaName: 'Bardez',
    districtName: 'North Goa',
    ancestors: ['loc_in', 'loc_in_ga', 'loc_in_ga_ng', 'loc_in_ga_ng_bardez', 'loc_in_ga_ng_bardez_mapusa'],
    keywords: ['mapusa', 'mapuca'],
  },
  {
    id: 'loc_in_ga_ng_bardez_calangute',
    name: 'Calangute',
    level: 'city_village',
    talukaName: 'Bardez',
    districtName: 'North Goa',
    ancestors: ['loc_in', 'loc_in_ga', 'loc_in_ga_ng', 'loc_in_ga_ng_bardez', 'loc_in_ga_ng_bardez_calangute'],
    keywords: ['calangute'],
  },
  {
    id: 'loc_in_ga_ng_bardez_porvorim',
    name: 'Porvorim',
    level: 'city_village',
    talukaName: 'Bardez',
    districtName: 'North Goa',
    ancestors: ['loc_in', 'loc_in_ga', 'loc_in_ga_ng', 'loc_in_ga_ng_bardez', 'loc_in_ga_ng_bardez_porvorim'],
    keywords: ['porvorim'],
  },
  {
    id: 'loc_in_ga_sg_ponda_ponda_town',
    name: 'Ponda Town',
    level: 'city_village',
    talukaName: 'Ponda',
    districtName: 'South Goa',
    ancestors: ['loc_in', 'loc_in_ga', 'loc_in_ga_sg', 'loc_in_ga_sg_ponda', 'loc_in_ga_sg_ponda_ponda_town'],
    keywords: ['ponda'],
  },
  {
    id: 'loc_in_ga_ng_pernem_pernem',
    name: 'Pernem',
    level: 'city_village',
    talukaName: 'Pernem',
    districtName: 'North Goa',
    ancestors: ['loc_in', 'loc_in_ga', 'loc_in_ga_ng', 'loc_in_ga_ng_pernem', 'loc_in_ga_ng_pernem_pernem'],
    keywords: ['pernem', 'mopa'],
  },
  {
    id: 'loc_in_ga_ng_bicholim_bicholim',
    name: 'Bicholim',
    level: 'city_village',
    talukaName: 'Bicholim',
    districtName: 'North Goa',
    ancestors: ['loc_in', 'loc_in_ga', 'loc_in_ga_ng', 'loc_in_ga_ng_bicholim', 'loc_in_ga_ng_bicholim_bicholim'],
    keywords: ['bicholim'],
  },
  {
    id: 'loc_in_ga_sg_salcete_margao',
    name: 'Margao',
    level: 'city_village',
    talukaName: 'Salcete',
    districtName: 'South Goa',
    ancestors: ['loc_in', 'loc_in_ga', 'loc_in_ga_sg', 'loc_in_ga_sg_salcete', 'loc_in_ga_sg_salcete_margao'],
    keywords: ['margao', 'madgaon'],
  },
  {
    id: 'loc_in_ga_sg_mormugao_vasco_da_gama',
    name: 'Vasco da Gama',
    level: 'city_village',
    talukaName: 'Mormugao',
    districtName: 'South Goa',
    ancestors: ['loc_in', 'loc_in_ga', 'loc_in_ga_sg', 'loc_in_ga_sg_mormugao', 'loc_in_ga_sg_mormugao_vasco_da_gama'],
    keywords: ['vasco da gama', 'vasco', 'mormugao', 'dabolim'],
  },
  {
    id: 'loc_in_ga_kv_canacona_chaudi',
    name: 'Canacona',
    level: 'city_village',
    talukaName: 'Canacona',
    districtName: 'Kushavati',
    ancestors: ['loc_in', 'loc_in_ga', 'loc_in_ga_kv', 'loc_in_ga_kv_canacona', 'loc_in_ga_kv_canacona_chaudi'],
    keywords: ['canacona', 'chaudi', 'palolem'],
  },
  {
    id: 'loc_in_ga_kv_quepem_quepem',
    name: 'Quepem',
    level: 'city_village',
    talukaName: 'Quepem',
    districtName: 'Kushavati',
    ancestors: ['loc_in', 'loc_in_ga', 'loc_in_ga_kv', 'loc_in_ga_kv_quepem', 'loc_in_ga_kv_quepem_quepem'],
    keywords: ['quepem'],
  },
  {
    id: 'loc_in_ga_ng',
    name: 'North Goa',
    level: 'district',
    districtName: 'North Goa',
    ancestors: ['loc_in', 'loc_in_ga', 'loc_in_ga_ng'],
    keywords: ['north goa'],
  },
  {
    id: 'loc_in_ga_kv',
    name: 'Kushavati',
    level: 'district',
    districtName: 'Kushavati',
    ancestors: ['loc_in', 'loc_in_ga', 'loc_in_ga_kv'],
    keywords: ['kushavati'],
  },
  {
    id: 'loc_in_ga_sg',
    name: 'South Goa',
    level: 'district',
    districtName: 'South Goa',
    ancestors: ['loc_in', 'loc_in_ga', 'loc_in_ga_sg'],
    keywords: ['south goa'],
  },
];

export const GOA_STATE_LOC: GoaLocalityHint = {
  id: 'loc_in_ga',
  name: 'Goa',
  level: 'state',
  ancestors: ['loc_in', 'loc_in_ga'],
  keywords: ['goa'],
};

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

export function mapRawCategoryToFeedCategory(raw: string | null | undefined): {
  categoryId: NewsFeedCategory;
  categoryLabel: string;
} {
  const clean = (raw ?? '').trim();
  const lower = clean.toLowerCase();
  if (!lower) return { categoryId: 'goa_news', categoryLabel: 'Goa News' };
  if (lower.includes('politic') || lower.includes('govt') || lower.includes('government')) {
    return { categoryId: 'government', categoryLabel: clean || 'Politics & Govt' };
  }
  if (lower.includes('road') || lower.includes('traffic') || lower.includes('transport')) {
    return { categoryId: 'roads', categoryLabel: clean || 'Roads & Transport' };
  }
  if (lower.includes('infra')) return { categoryId: 'infrastructure', categoryLabel: clean };
  if (lower.includes('edu') || lower.includes('school') || lower.includes('college')) {
    return { categoryId: 'education', categoryLabel: clean };
  }
  if (lower.includes('tour')) return { categoryId: 'tourism', categoryLabel: clean };
  if (lower.includes('weather') || lower.includes('rain') || lower.includes('env') || lower.includes('forest')) {
    return { categoryId: 'environment', categoryLabel: clean };
  }
  if (lower.includes('busi') || lower.includes('econ')) {
    return { categoryId: 'business', categoryLabel: clean };
  }
  if (lower.includes('agri') || lower.includes('farm')) {
    return { categoryId: 'agriculture', categoryLabel: clean };
  }
  if (lower.includes('sport') || lower.includes('football') || lower.includes('cricket')) {
    return { categoryId: 'sports', categoryLabel: clean };
  }
  if (lower.includes('event') || lower.includes('entertain') || lower.includes('fest')) {
    return { categoryId: 'events', categoryLabel: clean };
  }
  if (lower.includes('crime') || lower.includes('local') || lower.includes('city')) {
    return { categoryId: 'local_news', categoryLabel: clean };
  }
  return { categoryId: 'goa_news', categoryLabel: clean };
}

/**
 * Conservatively assigns a locality ONLY when unambiguous textual evidence matches a Goa town/district
 * or the publisher is scoped to one exact locality; otherwise falls back to Goa state (`loc_in_ga`)
 * so administrators can assign specific villages manually.
 */
export function matchConservativeGoaLocality(params: {
  title: string;
  description: string;
  allowedLocalities?: readonly string[];
}): GoaLocalityHint {
  const haystack = `${params.title} ${params.description}`.toLowerCase();
  const specificAllowed = (params.allowedLocalities ?? []).filter((id) => id !== 'loc_in_ga');
  if (specificAllowed.length === 1) {
    const exactMatch = GOA_LOCALITY_MATCHERS.find((m) => m.id === specificAllowed[0]);
    if (exactMatch) return exactMatch;
  }

  const hits: GoaLocalityHint[] = [];
  for (const loc of GOA_LOCALITY_MATCHERS) {
    if (loc.keywords.some((kw) => new RegExp(`\\b${kw}\\b`, 'i').test(haystack))) {
      hits.push(loc);
    }
  }

  if (hits.length === 1) {
    return hits[0]!;
  }
  return GOA_STATE_LOC;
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

export function buildPublicNewsItemFromArticle(article: NewsArticleRecord): Record<string, unknown> {
  const firstLocId = article.localityIds[0] ?? GOA_STATE_LOC.id;
  const matchedLoc =
    GOA_LOCALITY_MATCHERS.find((l) => l.id === firstLocId) ?? GOA_STATE_LOC;

  return {
    id: article.id,
    headline: article.title.slice(0, 160),
    excerpt: (article.description || article.title).slice(0, 500),
    category: article.categoryId,
    categoryLabel: article.categoryLabel,
    label: article.publisherVerified ? 'verified_news' : 'under_review',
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
    sourcePublishedAt: article.originalPublishedAt,
    ingestedAt: article.importedAt,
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
  }
): Promise<void> {
  const now = Date.now();
  const id = `paud_${now}_${Math.random().toString(36).slice(2, 7)}`;
  await firestoreSetDoc(saJson, 'publisherAuditLogs', id, {
    id,
    ...entry,
    details: entry.details.slice(0, 500),
    createdAt: now,
  });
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
  }
): Promise<void> {
  const now = Date.now();
  const id = `palert_${now}_${Math.random().toString(36).slice(2, 7)}`;
  await firestoreSetDoc(saJson, 'publisherNotifications', id, {
    id,
    ...alert,
    isRead: false,
    createdAt: now,
  });
}

export async function getPublishingSettings(saJson: string): Promise<PublishingSettingsRecord> {
  const doc = await firestoreGetDoc<PublishingSettingsRecord>(saJson, 'newsPublishingSettings', 'global');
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
 * Runs a single source sync through fetch -> parse -> validation -> duplicate detection
 * -> publishing decision -> Firestore persistence & audit telemetry.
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
}): Promise<{
  logId: string;
  discovered: number;
  imported: number;
  published: number;
  queued: number;
  duplicates: number;
  errors: string[];
  queueReason?: string;
}> {
  const startedAt = Date.now();
  const jobId = `job_${startedAt}_${Math.random().toString(36).slice(2, 7)}`;
  const executionId = `exec_${startedAt}_${Math.random().toString(36).slice(2, 7)}`;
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
  const errors: string[] = [];

  try {
    const tested = await testExternalNewsSource({
      feedUrl: params.source.feedUrl,
      sourceType: params.source.sourceType,
      adapter: params.source.adapterConfig,
      respectRobotsTxt: params.settings.respectRobotsTxt,
      userAgent: params.userAgent,
    });

    if (tested.contentClassification === 'podcast_audio') {
      errors.push('Podcast audio feed skipped for news ingestion.');
    } else if (!tested.validStructure && tested.errors.length > 0) {
      errors.push(...tested.errors);
    } else {
      fetchSucceeded = true;
    }

    if (fetchSucceeded) {
      const existingArticles = await firestoreQueryByField<NewsArticleRecord>(
        params.saJson,
        'newsArticles',
        'publisherId',
        params.publisher.id,
        150
      );

      const batchSamples = tested.samples.slice(0, boundedMaxPerSync);
      discovered = batchSamples.length;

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
        const fingerprint = await computeArticleContentFingerprint({
          publisherId: params.publisher.id,
          title: sample.title || canonicalUrl,
        });

        const existing = detectDuplicateArticle({
          canonicalUrlHash,
          canonicalUrl,
          publisherId: params.publisher.id,
          externalArticleId: sample.externalArticleId,
          contentFingerprint: fingerprint,
          existingArticles,
        });

        if (existing) {
          duplicates += 1;
          // Track title/description updates cleanly without duplicating published entries
          const titleChanged = sample.title && sample.title !== existing.title;
          const descChanged = sample.description && sample.description !== existing.description;
          if ((titleChanged || descChanged) && !existing.isWithdrawn) {
            const nextRev = (existing.revisionCount ?? 0) + 1;
            await firestorePatchDoc(params.saJson, 'newsArticles', existing.id, {
              title: sample.title || existing.title,
              description: sample.description || existing.description,
              updatedAt: Date.now(),
              revisionCount: nextRev,
            });
            if (existing.publishingStatus === 'published') {
              await firestorePatchDoc(params.saJson, 'news', existing.id, {
                headline: (sample.title || existing.title).slice(0, 160),
                excerpt: (sample.description || sample.title || existing.description).slice(0, 500),
                updatedAt: Date.now(),
              }).catch(() => undefined);
            }
          }
          continue;
        }

        const { categoryId, categoryLabel } = mapRawCategoryToFeedCategory(sample.categoryRaw);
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
          if (decision.validationErrors.some((e) => e.toLowerCase().includes('malformed') || e.toLowerCase().includes('title'))) {
            malformedCount += 1;
          }
        }

        const matchedLoc = matchConservativeGoaLocality({
          title: sample.title,
          description: sample.description,
          allowedLocalities: params.publisher.allowedLocalities,
        });

        const nowMs = Date.now();
        const articleId = `art_${canonicalUrlHash.slice(0, 20)}`;
        const articleDoc: NewsArticleRecord = {
          id: articleId,
          publisherId: params.publisher.id,
          publisherName: params.publisher.name,
          publisherLogoUrl: params.publisher.logoUrl ?? null,
          publisherVerified:
            (params.publisher.verificationStatus ?? (params.publisher.isVerified ? 'verified' : 'unverified')) === 'verified',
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
          localityIds: [matchedLoc.id],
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

        await firestoreSetDoc(params.saJson, 'newsArticles', articleId, articleDoc);
        existingArticles.push(articleDoc);
        imported += 1;

        if (decision.publishingStatus === 'published') {
          await firestoreSetDoc(
            params.saJson,
            'news',
            articleId,
            buildPublicNewsItemFromArticle(articleDoc)
          );
          published += 1;
        } else if (decision.publishingStatus === 'queued') {
          queued += 1;
        }
      }
    }
  } catch (err) {
    errors.push(err instanceof Error ? err.message : 'Unexpected sync failure.');
  }

  const nowEnd = Date.now();
  const nextConsecutiveFailures = fetchSucceeded ? 0 : params.source.consecutiveFailures + 1;
  const backoffMs = fetchSucceeded
    ? 0
    : Math.min(12 * 3600_000, 5 * 60_000 * 2 ** (nextConsecutiveFailures - 1));
  const freqMs = Math.max(5, params.source.syncFrequencyMinutes) * 60_000;

  const updatedSource: PublisherSourceRecord = {
    ...params.source,
    contentClassification: params.source.contentClassification,
    lastAttemptedSyncAt: nowEnd,
    lastSuccessfulSyncAt: fetchSucceeded ? nowEnd : params.source.lastSuccessfulSyncAt,
    nextSyncAt: nowEnd + freqMs,
    consecutiveFailures: nextConsecutiveFailures,
    backoffUntil: backoffMs > 0 ? nowEnd + backoffMs : null,
    lastError: errors.length > 0 ? errors.join(' | ').slice(0, 500) : null,
    discoveryStatus: fetchSucceeded ? 'confirmed' : 'error',
    updatedAt: nowEnd,
  };

  await firestorePatchDoc(params.saJson, 'publisherSources', params.source.id, {
    lastAttemptedSyncAt: updatedSource.lastAttemptedSyncAt,
    lastSuccessfulSyncAt: updatedSource.lastSuccessfulSyncAt,
    nextSyncAt: updatedSource.nextSyncAt,
    consecutiveFailures: updatedSource.consecutiveFailures,
    backoffUntil: updatedSource.backoffUntil,
    lastError: updatedSource.lastError,
    discoveryStatus: updatedSource.discoveryStatus,
    updatedAt: nowEnd,
  });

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
  await firestorePatchDoc(params.saJson, 'publishers', params.publisher.id, publisherPatch);

  const executionStatus =
    !fetchSucceeded ? 'failed' : errors.length > 0 ? 'partial' : 'success';

  await firestoreSetDoc(params.saJson, 'newsImportJobs', jobId, {
    id: jobId,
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
  });

  const logId = `implog_${nowEnd}_${Math.random().toString(36).slice(2, 7)}`;
  await firestoreSetDoc(params.saJson, 'newsImportLogs', logId, {
    id: logId,
    jobId,
    executionId,
    publisherId: params.publisher.id,
    publisherName: params.publisher.name,
    sourceId: params.source.id,
    sourceUrl: params.source.feedUrl,
    startedAt,
    completedAt: nowEnd,
    articlesDiscovered: discovered,
    articlesImported: imported,
    articlesPublished: published,
    articlesQueuedForReview: queued,
    duplicatesSkipped: duplicates,
    errors,
    executionStatus,
  });

  if (!fetchSucceeded) {
    await createPublisherAdminAlert(params.saJson, {
      type: nextConsecutiveFailures >= 3 ? 'repeated_failures' : 'connection_failure',
      severity: nextConsecutiveFailures >= 3 ? 'critical' : 'warning',
      publisherId: params.publisher.id,
      publisherName: params.publisher.name,
      sourceId: params.source.id,
      title: `Source sync failed: ${params.publisher.name}`,
      message: errors[0] || `Failed to fetch ${params.source.feedUrl}`,
    });
  }
  if (reliability.shouldPauseAutoPublish && reliability.pauseReason) {
    await createPublisherAdminAlert(params.saJson, {
      type: 'trust_deterioration',
      severity: 'critical',
      publisherId: params.publisher.id,
      publisherName: params.publisher.name,
      sourceId: params.source.id,
      title: `Auto-publish paused for ${params.publisher.name}`,
      message: reliability.pauseReason,
    });
    await recordPublisherAuditLog(params.saJson, {
      actorId: 'system_cron',
      actorRole: 'system_cron',
      action: 'auto_publish_paused_reliability',
      targetType: 'publisher',
      targetId: params.publisher.id,
      publisherId: params.publisher.id,
      details: reliability.pauseReason,
    });
  }
  let queueReason: string | undefined;
  if (queued > 0) {
    const reasons: string[] = [];
    if (params.settings.pauseAllAutoPublishing) reasons.push('PAUSE_ALL_AUTO_PUBLISHING is ON');
    if (params.publisher.publishingMode !== 'AUTO_PUBLISH') reasons.push(`mode=${params.publisher.publishingMode ?? 'REVIEW_REQUIRED'}`);
    if (params.publisher.autoPublishEnabled !== true) reasons.push('autoPublishEnabled=false');
    const verStatus = params.publisher.verificationStatus ?? (params.publisher.isVerified ? 'verified' : 'unverified');
    if (verStatus !== 'verified') reasons.push(`verificationStatus=${verStatus}`);
    const tl = params.publisher.trustLevel ?? 'UNVERIFIED';
    if (tl !== 'VERIFIED' && tl !== 'TRUSTED') reasons.push(`trustLevel=${tl}`);
    queueReason = reasons.length > 0 ? reasons.join(', ') : 'article validation review required';

    await createPublisherAdminAlert(params.saJson, {
      type: 'review_needed',
      severity: 'info',
      publisherId: params.publisher.id,
      publisherName: params.publisher.name,
      sourceId: params.source.id,
      title: `${queued} imported article(s) queued for review`,
      message: `${params.publisher.name} added ${queued} article(s) to the Import Queue (${queueReason}).`,
    });
  }

  return {
    logId,
    discovered,
    imported,
    published,
    queued,
    duplicates,
    errors,
    ...(queueReason ? { queueReason } : {}),
  };
}

export async function runScheduledNewsSyncCycle(params: {
  saJson: string;
  triggeredBy: string;
  triggerType: 'cron' | 'bulk_sync';
  userAgent?: string;
  maxSources?: number;
  maxArticlesPerSource?: number;
}): Promise<{
  skippedReason?: string;
  sourcesChecked: number;
  sourcesSynced: number;
  totalPublished: number;
  totalQueued: number;
}> {
  const settings = await getPublishingSettings(params.saJson);
  if (params.triggerType === 'cron' && !settings.scheduledSyncEnabled) {
    return {
      skippedReason: 'scheduledSyncEnabled is false',
      sourcesChecked: 0,
      sourcesSynced: 0,
      totalPublished: 0,
      totalQueued: 0,
    };
  }

  const [publishers, sources] = await Promise.all([
    firestoreListCollection<PublisherRecord>(params.saJson, 'publishers', 200),
    firestoreListCollection<PublisherSourceRecord>(params.saJson, 'publisherSources', 300),
  ]);

  const pubById = new Map(publishers.map((p) => [p.id, p]));
  const now = Date.now();
  let sourcesSynced = 0;
  const cronWork = clampCronWork(params.maxSources ?? 3, params.maxArticlesPerSource ?? 10);
  const maxSources = cronWork.maxSources;
  let totalPublished = 0;
  let totalQueued = 0;

  // Fair rotation: sync never-synced or oldest-attempted due sources first so
  // bounded Free-tier Cron runs never starve sources #3, #4, etc.
  const orderedSources = [...sources].sort(
    (a, b) => (a.lastAttemptedSyncAt ?? 0) - (b.lastAttemptedSyncAt ?? 0)
  );

  for (const source of orderedSources) {
    if (sourcesSynced >= maxSources) break;
    if (!source.isActive || !source.autoSyncEnabled) continue;
    if (!isNewsOnlyPublisherSource(source)) continue;
    if (params.triggerType === 'cron') {
      if (source.backoffUntil && now < source.backoffUntil) continue;
      if (source.nextSyncAt && now < source.nextSyncAt) continue;
    }

    const publisher = pubById.get(source.publisherId);
    if (!publisher || publisher.isActive === false || publisher.status === 'suspended' || publisher.trustLevel === 'SUSPENDED') {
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
        maxArticlesOverride: params.triggerType === 'cron' ? cronWork.maxArticlesPerSource : undefined,
      });
      sourcesSynced += 1;
      totalPublished += res.published;
      totalQueued += res.queued;
    } catch (err) {
      sourcesSynced += 1;
      console.error(
        JSON.stringify({
          event: 'news_source_sync_error',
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
  };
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
