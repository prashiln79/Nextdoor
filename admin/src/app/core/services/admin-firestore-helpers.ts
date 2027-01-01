import {
  getDoc,
  getDocs,
  query,
  where,
  writeBatch,
  type Firestore,
  type WriteBatch,
} from 'firebase/firestore';
import { adminCollection, adminDoc } from '../firebase/firestore-paths';
import type { FirebaseService } from '../firebase/firebase.service';
import {
  BUSINESS_CATEGORIES,
  GOA_LOCALITIES_SEED,
  GOA_LOCALITY_MATCHERS,
  GOA_STATE_LOC,
  MARKETPLACE_CATEGORIES,
  MARKETPLACE_CONDITIONS,
  MARKETPLACE_CONTACT_PREFERENCES,
  buildLocalitySnapshot,
  buildYouTubeThumbnailUrl,
  computeDefaultListingExpiry,
  detectGoaLocalities,
  detectNewsCategory,
  extractYouTubeVideoId,
  hasCmsPermission,
  resolveCanonicalLocalityId,
  resolveEffectiveCmsRole,
  type AuthorSnapshot,
  type BusinessCategory,
  type BusinessProfile,
  type CmsContentType,
  type CmsPermission,
  type CmsRole,
  type CmsWorkflowState,
  type GoaLocalityHint,
  type MarketplaceCategory,
  type MarketplaceCondition,
  type MarketplaceContactPreference,
  type MarketplaceListing,
  type MediaAttachment,
  type NewsCategory,
  type NewsPublishingSettings,
  type PublisherAuditLog,
  type SupportedLanguage,
  type UserRole,
} from '../../shared';
export { hasCmsPermission };
import {
  DEFAULT_PUBLISHING_SETTINGS,
  SENSITIVE_ESCALATION_KEYWORDS,
} from './cms-seed-constants';

export interface StaffActorContext {
  uid: string;
  email: string | null;
  tokenRole: UserRole;
  cmsRole: CmsRole;
  isAdmin: boolean;
}

export async function requireStaffContext(
  fb: FirebaseService,
  options: { requireAdmin?: boolean; permission?: CmsPermission } = {}
): Promise<StaffActorContext> {
  const user = fb.auth.currentUser ?? (await fb.waitForAuthState());
  if (!user) {
    throw new Error('Authentication required.');
  }
  const token = await user.getIdTokenResult(false);
  const accountStatus = token.claims['accountStatus'];
  if (accountStatus === 'suspended' || accountStatus === 'deleted') {
    throw new Error('Staff account is inactive.');
  }
  const rawRole = token.claims['role'];
  const tokenRole: UserRole =
    rawRole === 'admin' || rawRole === 'moderator' ? rawRole : 'user';
  const rawCmsRole =
    typeof token.claims['cmsRole'] === 'string'
      ? (token.claims['cmsRole'] as CmsRole)
      : null;
  const cmsRole = resolveEffectiveCmsRole(tokenRole, rawCmsRole);
  if (!cmsRole) {
    throw new Error('Admin or Moderator privileges are required.');
  }
  const isAdmin =
    tokenRole === 'admin' || cmsRole === 'super_admin' || cmsRole === 'admin';
  if (options.requireAdmin && !isAdmin) {
    throw new Error('Administrator privileges are required for this action.');
  }
  if (options.permission && !hasCmsPermission(cmsRole, options.permission)) {
    throw new Error(`Missing CMS permission: ${options.permission}`);
  }
  return {
    uid: user.uid,
    email: user.email ?? null,
    tokenRole,
    cmsRole,
    isAdmin,
  };
}

function isPrivateOrLocalHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.startsWith('fe80:') ||
    host.startsWith('fc') ||
    host.startsWith('fd')
  ) {
    return true;
  }
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!ipv4Match) return false;
  const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  );
}

/**
 * Browser-safe external HTTP(S) validation matching Worker `assertSafeExternalUrl`.
 */
export function assertSafeExternalHttpUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error(`Invalid URL: ${rawUrl}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only HTTP and HTTPS external URLs are permitted.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URLs with embedded credentials are not allowed.');
  }
  if (isPrivateOrLocalHostname(parsed.hostname)) {
    throw new Error('Private or loopback hostnames are not allowed.');
  }
  return parsed.toString();
}

export function safeCommunityExternalLinks(rawLinks: unknown): string[] {
  if (!Array.isArray(rawLinks)) return [];
  const valid: string[] = [];
  for (const item of rawLinks) {
    if (typeof item !== 'string' || !item.trim()) continue;
    const normalized = assertSafeExternalHttpUrl(item.trim());
    if (!valid.includes(normalized)) valid.push(normalized);
    if (valid.length >= 5) break;
  }
  return valid;
}

export async function sha256HexBrowser(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function syncPublisherDimensionDocsFirestore(params: {
  fb: FirebaseService;
  publisherId: string;
  collectionName: 'publisherCategories' | 'publisherLocations';
  fieldName: 'categoryId' | 'localityId';
  values: string[];
}): Promise<void> {
  const { fb, publisherId, collectionName, fieldName, values } = params;
  const selected = Array.from(
    new Set(values.map((v) => v.trim()).filter(Boolean))
  ).slice(0, 50);

  const snap = await getDocs(
    query(adminCollection(fb.db, collectionName), where('publisherId', '==', publisherId))
  );
  const wantedIds = new Set(
    selected.map((v) =>
      `${publisherId}_${v}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 140)
    )
  );
  const staleDocs = snap.docs.filter((d) => !wantedIds.has(d.id));
  const existingIds = new Set(snap.docs.map((d) => d.id));
  const now = Date.now();
  const missingDocs = selected
    .map((v) => ({
      id: `${publisherId}_${v}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 140),
      data: {
        id: `${publisherId}_${v}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 140),
        publisherId,
        [fieldName]: v,
        updatedAt: now,
      },
    }))
    .filter((item) => !existingIds.has(item.id));

  const ops: Array<(batch: WriteBatch) => void> = [
    ...staleDocs.map((d) => (batch: WriteBatch) => batch.delete(d.ref)),
    ...missingDocs.map(
      (item) => (batch: WriteBatch) =>
        batch.set(adminDoc(fb.db, collectionName, item.id), item.data)
    ),
  ];

  for (let i = 0; i < ops.length; i += 400) {
    const batch = writeBatch(fb.db);
    for (const op of ops.slice(i, i + 400)) {
      op(batch);
    }
    await batch.commit();
  }
}

export function randomShortId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID().slice(0, 6)
    : Math.random().toString(36).slice(2, 8);
}

export function addPublisherAuditLogToBatch(
  batch: WriteBatch,
  db: Firestore,
  params: {
    staff: StaffActorContext;
    action: string;
    targetType: PublisherAuditLog['targetType'];
    targetId: string;
    publisherId: string | null;
    details: string;
    nowMs?: number;
  }
): void {
  const now = params.nowMs ?? Date.now();
  const id = `paudit_${now}_${randomShortId()}`;
  const actorRole: UserRole =
    params.staff.tokenRole === 'user'
      ? params.staff.isAdmin
        ? 'admin'
        : 'moderator'
      : params.staff.tokenRole;
  const entry: PublisherAuditLog = {
    id,
    actorId: params.staff.uid,
    actorRole,
    action: params.action,
    targetType: params.targetType,
    targetId: params.targetId,
    publisherId: params.publisherId,
    details: params.details.trim().slice(0, 500),
    createdAt: now,
  };
  batch.set(adminDoc(db, 'publisherAuditLogs', id), entry);
}

export function addCmsAuditLogToBatch(
  batch: WriteBatch,
  db: Firestore,
  params: {
    actorUid: string;
    actorCmsRole: CmsRole | 'system';
    action: string;
    targetCollection: string;
    targetId: string;
    summary: string;
    nowMs?: number;
  }
): void {
  const now = params.nowMs ?? Date.now();
  const id = `cmsaudit_${now.toString(36)}_${randomShortId()}`;
  batch.set(adminDoc(db, 'cmsAuditLogs', id), {
    id,
    actorUid: params.actorUid,
    actorCmsRole: params.actorCmsRole,
    action: params.action,
    targetCollection: params.targetCollection,
    targetId: params.targetId,
    summary: params.summary.trim().slice(0, 500),
    createdAt: now,
  });
}

export async function fetchPublishingSettingsFirestore(
  db: Firestore
): Promise<NewsPublishingSettings> {
  const snap = await getDoc(adminDoc(db, 'newsPublishingSettings', 'global')).catch(() => null);
  if (!snap || !snap.exists()) {
    return { ...DEFAULT_PUBLISHING_SETTINGS, updatedAt: Date.now() };
  }
  const raw = snap.data() as Partial<NewsPublishingSettings>;
  return {
    ...DEFAULT_PUBLISHING_SETTINGS,
    ...raw,
    trustThresholds: {
      ...DEFAULT_PUBLISHING_SETTINGS.trustThresholds,
      ...(raw.trustThresholds ?? {}),
    },
  };
}

export interface DetectedGoaLocalitiesLocalResult {
  primary: GoaLocalityHint;
  localityIds: string[];
  matchedKeywords: string[];
  matchedNames: string[];
}

const AMBIGUOUS_SEED_TOKENS = new Set([
  'goa',
  'cola',
  'bali',
  'onda',
  'querim',
  'surla',
  'nerul',
  'vela',
  'verem',
]);

const CURATED_LOCALITY_IDS = new Set(GOA_LOCALITY_MATCHERS.map((m) => m.id));

const SEED_EXTRA_LOCALITY_HINTS: readonly GoaLocalityHint[] = GOA_LOCALITIES_SEED.filter(
  (node) =>
    node.id !== GOA_STATE_LOC.id &&
    !CURATED_LOCALITY_IDS.has(node.id) &&
    (node.level === 'city_village' || node.level === 'ward' || node.level === 'taluka')
)
  .map((node): GoaLocalityHint | null => {
    const rawParts = node.name
      .split(/[()/]+/)
      .map((p) => p.trim().toLowerCase())
      .filter((p) => p.length >= 4 && !AMBIGUOUS_SEED_TOKENS.has(p));
    const keywords = Array.from(new Set(rawParts));
    if (keywords.length === 0) return null;
    const level: GoaLocalityHint['level'] =
      node.level === 'ward' || node.level === 'taluka' ? node.level : 'city_village';
    return {
      id: node.id,
      name: node.name,
      level,
      ancestors: [...node.ancestors],
      keywords,
    };
  })
  .filter((hint): hint is GoaLocalityHint => hint !== null);

export function detectGoaLocalitiesLocal(params: {
  title: string;
  description: string;
  url?: string | null;
  categoryRaw?: string | null;
  keywordsRaw?: string | null;
  allowedLocalities?: readonly string[];
  customAliases?: ReadonlyArray<{ locationId: string; alias: string }>;
  maxLocalities?: number;
}): DetectedGoaLocalitiesLocalResult {
  return detectGoaLocalities({
    ...params,
    extraLocalityHints: SEED_EXTRA_LOCALITY_HINTS,
  });
}

export function matchConservativeGoaLocalityLocal(params: {
  title: string;
  description: string;
  allowedLocalities?: readonly string[];
}): GoaLocalityHint {
  return detectGoaLocalitiesLocal(params).primary;
}

export function detectNewsCategoryLocal(params: {
  title: string;
  description: string;
  url?: string | null;
  categoryRaw?: string | null;
  keywordsRaw?: string | null;
}): { categoryId: NewsCategory; categoryLabel: string; matchedKeywords: string[] } {
  return detectNewsCategory(params);
}

export function requiresSensitiveEscalationLocal(text: string): {
  escalate: boolean;
  matchedKeywords: string[];
} {
  const lower = text.toLowerCase();
  const matchedKeywords = SENSITIVE_ESCALATION_KEYWORDS.filter((kw) =>
    lower.includes(kw)
  );
  return {
    escalate: matchedKeywords.length > 0,
    matchedKeywords: [...matchedKeywords],
  };
}

export function buildAiEditorialSuggestionLocal(params: {
  title: string;
  body: string;
}): Record<string, unknown> {
  const combined = `${params.title} ${params.body}`.toLowerCase();
  let suggestedCategory: NewsCategory = 'local_news';
  if (/power|electricity|water|feeder|pipeline/.test(combined)) {
    suggestedCategory = 'infrastructure';
  } else if (/road|traffic|highway|bridge|accident/.test(combined)) {
    suggestedCategory = 'roads';
  } else if (/circular|gazette|collector|govt|government|panchayat/.test(combined)) {
    suggestedCategory = 'government';
  } else if (/festival|carnival|shigmo|zatra|feast|event/.test(combined)) {
    suggestedCategory = 'events';
  }

  const loc = matchConservativeGoaLocalityLocal({
    title: params.title,
    description: params.body,
  });
  const esc = requiresSensitiveEscalationLocal(combined);
  const warnings: string[] = [];
  if (esc.escalate) {
    warnings.push(
      `Sensitive keywords detected (${esc.matchedKeywords.join(', ')}): human verification mandatory before publishing.`
    );
  }
  if (params.body.trim().length < 40) {
    warnings.push('Body text is very short; verify factual context and source URL.');
  }

  const cleanBody = params.body.trim().replace(/\s+/g, ' ');
  return {
    isAiDraft: true,
    requiresHumanReview: true,
    suggestedCategory,
    suggestedLocalityId: loc.id,
    suggestedLocalityName: loc.name,
    suggestedSummary: cleanBody
      ? cleanBody.slice(0, 220)
      : params.title.trim().slice(0, 160),
    warnings,
  };
}

export interface CmsContentDoc {
  id: string;
  contentType: CmsContentType;
  workflowState: CmsWorkflowState;
  title: string;
  summary: string;
  body: string;
  categoryId: string;
  mappedFeedCategory: NewsCategory;
  language: SupportedLanguage;
  primaryLocalityId: string;
  localityIds: string[];
  sourceId: string | null;
  sourceUrl: string | null;
  sourceAttribution: string | null;
  requiresHumanVerification: boolean;
  verificationChecklist: {
    sourceCrossChecked: boolean;
    localityConfirmed: boolean;
    safetyReviewed: boolean;
  };
  verifiedBy: string | null;
  verifiedAt: number | null;
  scheduledAt: number | null;
  publishedAt: number | null;
  expiresAt: number | null;
  currentVersion: number;
  templateFields: Record<string, unknown>;
  authorUid: string;
  updatedBy: string;
  createdAt: number;
  updatedAt: number;
}

export const ALLOWED_CMS_WORKFLOW_TRANSITIONS: Record<
  CmsWorkflowState,
  readonly CmsWorkflowState[]
> = {
  new: ['processing', 'needs_verification', 'draft', 'rejected', 'archived'],
  processing: ['needs_verification', 'draft', 'pending_approval', 'rejected', 'archived'],
  needs_verification: ['draft', 'pending_approval', 'approved', 'rejected', 'archived'],
  draft: ['needs_verification', 'pending_approval', 'approved', 'scheduled', 'published', 'archived'],
  pending_approval: ['needs_verification', 'draft', 'approved', 'scheduled', 'published', 'rejected', 'archived'],
  approved: ['scheduled', 'published', 'draft', 'archived'],
  scheduled: ['published', 'draft', 'archived'],
  published: ['archived', 'expired', 'draft'],
  rejected: ['draft', 'archived'],
  archived: ['draft'],
  expired: ['archived', 'draft'],
};

export function requiredPermissionForTransitionLocal(
  contentType: CmsContentType,
  targetState: CmsWorkflowState
): CmsPermission {
  if (targetState === 'published' || targetState === 'scheduled' || targetState === 'approved') {
    if (contentType === 'official_notice' || contentType === 'service_update') {
      return 'publish_official_notice';
    }
    if (contentType === 'public_alert') return 'publish_public_alert';
    if (contentType === 'community_update') return 'moderate_community';
    return 'approve_news_content';
  }
  if (targetState === 'rejected') {
    return contentType === 'community_update' ? 'moderate_community' : 'approve_news_content';
  }
  if (targetState === 'archived' || targetState === 'expired') {
    return 'edit_content';
  }
  return 'create_editorial_content';
}

export function sanitizeCmsContentInputLocal(params: {
  input: Partial<CmsContentDoc>;
  existing?: CmsContentDoc | null;
  uid: string;
  nowMs?: number;
}): CmsContentDoc {
  const now = params.nowMs ?? Date.now();
  const { input, existing } = params;

  const title = (input.title ?? existing?.title ?? '').trim().slice(0, 180);
  if (title.length < 3) {
    throw new Error('Content title must be at least 3 characters.');
  }
  const summary = (input.summary ?? existing?.summary ?? '').trim().slice(0, 500);
  const body = (input.body ?? existing?.body ?? '').trim().slice(0, 15000);
  const contentType = input.contentType ?? existing?.contentType ?? 'editorial_original';

  if (typeof input.sourceUrl === 'string' && input.sourceUrl.trim()) {
    assertSafeExternalHttpUrl(input.sourceUrl.trim());
  }
  const tf = (input.templateFields ?? {}) as Record<string, unknown>;
  if (typeof tf['officialDocumentUrl'] === 'string' && tf['officialDocumentUrl'].trim()) {
    assertSafeExternalHttpUrl(tf['officialDocumentUrl'].trim());
  }
  if (typeof tf['registrationUrl'] === 'string' && tf['registrationUrl'].trim()) {
    assertSafeExternalHttpUrl(tf['registrationUrl'].trim());
  }
  if (typeof tf['featuredImageUrl'] === 'string' && tf['featuredImageUrl'].trim()) {
    assertSafeExternalHttpUrl(tf['featuredImageUrl'].trim());
  }

  const localityIds =
    Array.isArray(input.localityIds) && input.localityIds.length > 0
      ? [...new Set(input.localityIds.map((id) => id.trim()).filter(Boolean))]
      : existing?.localityIds?.length
        ? existing.localityIds
        : ['loc_in_ga_sg_ponda'];

  const primaryLocalityId =
    input.primaryLocalityId?.trim() || localityIds[0] || 'loc_in_ga_sg_ponda';

  const id =
    existing?.id ??
    (input.id?.trim() || `cmsc_${now.toString(36)}_${randomShortId()}`);

  return {
    id,
    contentType,
    workflowState: existing?.workflowState ?? input.workflowState ?? 'draft',
    title,
    summary,
    body,
    categoryId: input.categoryId?.trim() || existing?.categoryId || 'cat_local_news',
    mappedFeedCategory:
      input.mappedFeedCategory ?? existing?.mappedFeedCategory ?? 'local_news',
    language: input.language ?? existing?.language ?? 'en',
    primaryLocalityId,
    localityIds,
    sourceId: input.sourceId !== undefined ? input.sourceId : existing?.sourceId ?? null,
    sourceUrl:
      input.sourceUrl !== undefined
        ? input.sourceUrl?.trim() || null
        : existing?.sourceUrl ?? null,
    sourceAttribution:
      input.sourceAttribution !== undefined
        ? input.sourceAttribution?.trim() || null
        : existing?.sourceAttribution ?? null,
    requiresHumanVerification:
      input.requiresHumanVerification ??
      existing?.requiresHumanVerification ??
      (contentType === 'official_notice' ||
        contentType === 'public_alert' ||
        contentType === 'service_update'),
    verificationChecklist: {
      sourceCrossChecked: Boolean(
        input.verificationChecklist?.sourceCrossChecked ??
          existing?.verificationChecklist?.sourceCrossChecked
      ),
      localityConfirmed: Boolean(
        input.verificationChecklist?.localityConfirmed ??
          existing?.verificationChecklist?.localityConfirmed
      ),
      safetyReviewed: Boolean(
        input.verificationChecklist?.safetyReviewed ??
          existing?.verificationChecklist?.safetyReviewed
      ),
    },
    verifiedBy: existing?.verifiedBy ?? null,
    verifiedAt: existing?.verifiedAt ?? null,
    scheduledAt:
      input.scheduledAt !== undefined ? input.scheduledAt : existing?.scheduledAt ?? null,
    publishedAt: existing?.publishedAt ?? null,
    expiresAt:
      input.expiresAt !== undefined ? input.expiresAt : existing?.expiresAt ?? null,
    currentVersion: (existing?.currentVersion ?? 0) + 1,
    templateFields: {
      ...(existing?.templateFields ?? {}),
      ...(input.templateFields ?? {}),
    },
    authorUid: existing?.authorUid ?? params.uid,
    updatedBy: params.uid,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
}

export function buildMobileNewsProjectionLocal(
  doc: CmsContentDoc,
  nowMs = Date.now()
): Record<string, unknown> {
  const loc = matchConservativeGoaLocalityLocal({
    title: doc.title,
    description: doc.summary,
  });
  const localityId = doc.primaryLocalityId || loc.id;
  const label =
    doc.contentType === 'official_notice' ||
    doc.contentType === 'public_alert' ||
    doc.contentType === 'service_update'
      ? 'official_update'
      : doc.contentType === 'sponsored' || doc.contentType === 'sponsored_content'
        ? 'sponsored'
        : doc.contentType === 'community_update'
          ? 'citizen_report'
          : 'verified_news';
  const status =
    doc.workflowState === 'published'
      ? 'published'
      : doc.workflowState === 'archived' || doc.workflowState === 'expired'
        ? 'removed'
        : 'pending_review';
  const featuredImageUrl =
    typeof doc.templateFields['featuredImageUrl'] === 'string'
      ? doc.templateFields['featuredImageUrl']
      : null;
  const ytId = extractYouTubeVideoId(doc.sourceUrl);
  const resolvedThumbUrl = featuredImageUrl || (ytId ? buildYouTubeThumbnailUrl(ytId) : null);

  return {
    id: `cms_${doc.id}`,
    headline: doc.title.slice(0, 160),
    excerpt: (doc.summary || doc.body).slice(0, 500),
    category: doc.mappedFeedCategory,
    categoryLabel: doc.contentType.replace(/_/g, ' '),
    label,
    sourceType: doc.contentType === 'official_notice' ? 'official' : 'admin',
    publisherId: doc.sourceId,
    publisherSnapshot: {
      name: doc.sourceAttribution || 'Goa Connect Editorial',
      logoUrl: null,
      isVerified:
        doc.contentType === 'official_notice' ||
        doc.contentType === 'editorial_original',
    },
    authorId: doc.authorUid,
    sourceName: doc.sourceAttribution || 'Goa Connect',
    sourceUrl: doc.sourceUrl || 'https://prashiln79.github.io/Nextdoor/',
    thumbnailUrl: resolvedThumbUrl,
    localityId,
    localityAncestors: Array.from(
      new Set(['loc_in', 'loc_in_ga', ...doc.localityIds])
    ),
    localitySnapshot: {
      id: localityId,
      name: loc.name,
      level: 'city_village',
    },
    sourcePublishedAt: doc.publishedAt ?? nowMs,
    ingestedAt: doc.createdAt,
    status,
    isWithdrawn: false,
    engagement: {
      likeCount: 0,
      commentCount: 0,
      shareCount: 0,
      bookmarkCount: 0,
    },
    createdAt: doc.createdAt,
    updatedAt: nowMs,
  };
}

export function buildMobilePostProjectionLocal(
  doc: CmsContentDoc,
  nowMs = Date.now()
): Record<string, unknown> {
  const loc = matchConservativeGoaLocalityLocal({
    title: doc.title,
    description: doc.summary,
  });
  const localityId = doc.primaryLocalityId || loc.id;
  const postType =
    doc.contentType === 'official_notice' || doc.contentType === 'service_update'
      ? 'announcement'
      : doc.contentType === 'local_guide'
        ? 'recommendation'
        : 'text';
  const moderationStatus =
    doc.workflowState === 'published' ? 'active' : 'hidden';
  const body = doc.body?.trim()
    ? `${doc.title}\n\n${doc.body.trim()}`
    : doc.summary?.trim()
      ? `${doc.title}\n\n${doc.summary.trim()}`
      : doc.title;
  const ytId = extractYouTubeVideoId(doc.sourceUrl);
  const ytThumb = ytId ? buildYouTubeThumbnailUrl(ytId) : null;

  return {
    id: `cms_${doc.id}`,
    authorId: doc.authorUid,
    authorSnapshot: {
      displayName: doc.sourceAttribution || 'Goa Connect Editorial',
      avatarUrl: null,
      badges: {
        verifiedResident: false,
        verifiedPublisher: doc.contentType === 'news' || doc.contentType === 'official_notice',
        verifiedBusiness: false,
      },
    },
    type: postType,
    body: body.slice(0, 4000),
    ...(ytId && doc.sourceUrl ? { externalLinks: [doc.sourceUrl] } : {}),
    media:
      ytId && doc.sourceUrl && ytThumb
        ? [
            {
              mediaId: `cms_yt_${doc.id}`,
              objectKey: '',
              url: doc.sourceUrl,
              thumbUrl: ytThumb,
              type: 'video',
              mimeType: 'image/jpeg',
              fileSize: 1,
              width: 1200,
              height: 675,
            },
          ]
        : [],
    localityId,
    localityAncestors: Array.from(
      new Set(['loc_in', 'loc_in_ga', ...doc.localityIds])
    ),
    localitySnapshot: {
      id: localityId,
      name: loc.name,
      level: 'city_village',
    },
    visibility: 'public',
    groupId: null,
    groupVisibility: null,
    categoryTag: doc.mappedFeedCategory || 'local_updates',
    moderationStatus,
    engagement: { likeCount: 0, commentCount: 0, shareCount: 0 },
    isEdited: false,
    editedAt: null,
    createdAt: doc.publishedAt ?? doc.createdAt ?? nowMs,
    updatedAt: nowMs,
  };
}

export function buildMobileAlertProjectionLocal(
  doc: CmsContentDoc,
  nowMs = Date.now()
): Record<string, unknown> {
  const severity =
    typeof doc.templateFields['severity'] === 'string'
      ? doc.templateFields['severity']
      : 'warning';
  return {
    id: `cmsalert_${doc.id}`,
    localityId: doc.primaryLocalityId,
    localityAncestors: Array.from(
      new Set(['loc_in', 'loc_in_ga', ...doc.localityIds])
    ),
    localitySnapshot: {
      id: doc.primaryLocalityId,
      name: doc.primaryLocalityId,
      level: 'city_village',
    },
    title: doc.title,
    body: doc.summary || doc.body.slice(0, 500),
    severity,
    active: doc.workflowState === 'published',
    expiresAt: doc.expiresAt,
    createdBy: doc.authorUid,
    createdAt: doc.publishedAt ?? nowMs,
  };
}

export function buildStoryClustersLocal(
  items: ReadonlyArray<{
    id: string;
    title: string;
    localityIds: string[];
    publishedAt: number;
  }>,
  nowMs = Date.now()
): Array<{
  id: string;
  canonicalTitle: string;
  primaryArticleId: string;
  articleIds: string[];
  localityIds: string[];
  sourceCount: number;
  updatedAt: number;
}> {
  const clusters: Array<{
    tokens: Set<string>;
    items: Array<{ id: string; title: string; localityIds: string[]; publishedAt: number }>;
  }> = [];

  for (const item of items) {
    const words = item.title
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4);
    const tokens = new Set(words);
    if (tokens.size === 0) continue;

    let matched: (typeof clusters)[number] | null = null;
    for (const c of clusters) {
      let overlap = 0;
      for (const t of tokens) {
        if (c.tokens.has(t)) overlap += 1;
      }
      const ratio = overlap / Math.min(tokens.size, c.tokens.size);
      if (overlap >= 2 && ratio >= 0.45) {
        matched = c;
        break;
      }
    }

    if (matched) {
      matched.items.push(item);
      for (const t of tokens) matched.tokens.add(t);
    } else {
      clusters.push({ tokens, items: [item] });
    }
  }

  return clusters
    .map((c, idx) => {
      const sorted = [...c.items].sort((a, b) => b.publishedAt - a.publishedAt);
      const primary = sorted[0]!;
      const locSet = new Set<string>();
      for (const it of sorted) {
        for (const l of it.localityIds) locSet.add(l);
      }
      return {
        id: `cluster_${nowMs.toString(36)}_${idx}`,
        canonicalTitle: primary.title,
        primaryArticleId: primary.id,
        articleIds: sorted.map((it) => it.id),
        localityIds: [...locSet],
        sourceCount: sorted.length,
        updatedAt: nowMs,
      };
    })
    .sort((a, b) => b.sourceCount - a.sourceCount);
}

const seedLocalityById = new Map(GOA_LOCALITIES_SEED.map((loc) => [loc.id, loc]));

const BUSINESS_CATEGORY_ALIASES: Record<string, BusinessCategory> = {
  // Beaches & Nature
  beach: 'beaches',
  beaches: 'beaches',
  coast: 'beaches',
  coastline: 'beaches',
  zoo: 'parks_zoos',
  zoos: 'parks_zoos',
  park: 'parks_zoos',
  parks: 'parks_zoos',
  wildlife: 'parks_zoos',
  wildlife_sanctuary: 'parks_zoos',
  sanctuary: 'parks_zoos',
  nature_park: 'parks_zoos',
  nature_wildlife: 'parks_zoos',
  nature_attraction: 'parks_zoos',
  nature_attractions: 'parks_zoos',
  scenic_spot: 'parks_zoos',
  viewpoint: 'parks_zoos',
  botanical_garden: 'parks_zoos',
  waterfall: 'parks_zoos',
  waterfalls: 'parks_zoos',
  // Heritage & Culture
  fort: 'heritage_landmarks',
  forts: 'heritage_landmarks',
  heritage: 'heritage_landmarks',
  landmark: 'heritage_landmarks',
  landmarks: 'heritage_landmarks',
  monument: 'heritage_landmarks',
  heritage_site: 'heritage_landmarks',
  tourist_attraction: 'heritage_landmarks',
  attraction: 'heritage_landmarks',
  temple: 'heritage_landmarks',
  church: 'heritage_landmarks',
  museum: 'museums_culture',
  museums: 'museums_culture',
  gallery: 'museums_culture',
  art_gallery: 'museums_culture',
  cultural_center: 'museums_culture',
  cultural_centre: 'museums_culture',
  // Home Services & Repairs
  ac_repair: 'home_services',
  ac_service: 'home_services',
  ac_servicing: 'home_services',
  hvac: 'home_services',
  appliance_repair: 'home_services',
  fridge_repair: 'home_services',
  refrigerator_repair: 'home_services',
  washing_machine_repair: 'home_services',
  tv_repair: 'home_services',
  carpenter: 'home_services',
  carpentry: 'home_services',
  painter: 'home_services',
  painting: 'home_services',
  cleaning: 'home_services',
  deep_cleaning: 'home_services',
  house_cleaning: 'home_services',
  pest_control: 'home_services',
  waterproofing: 'home_services',
  handyman: 'home_services',
  ro_service: 'home_services',
  water_purifier: 'home_services',
  solar: 'home_services',
  solar_installation: 'home_services',
  cctv: 'home_services',
  security_systems: 'home_services',
  interior_design: 'home_services',
  packers_movers: 'home_services',
  movers: 'home_services',
  laundry: 'home_services',
  dry_cleaning: 'home_services',
  tailor: 'home_services',
  locksmith: 'home_services',
  home_repair: 'home_services',
  maintenance: 'home_services',
  // Electricians
  electrician: 'electricians',
  electrical: 'electricians',
  electrical_services: 'electricians',
  wiring: 'electricians',
  inverter: 'electricians',
  // Plumbers
  plumber: 'plumbers',
  plumbing: 'plumbers',
  water_tank_cleaning: 'plumbers',
  borewell: 'plumbers',
  drain_cleaning: 'plumbers',
  // Mechanics & Auto
  mechanic: 'mechanics',
  auto_repair: 'mechanics',
  car_repair: 'mechanics',
  bike_repair: 'mechanics',
  two_wheeler_repair: 'mechanics',
  garage: 'mechanics',
  workshop: 'mechanics',
  car_wash: 'mechanics',
  tyre: 'mechanics',
  tyres: 'mechanics',
  tyre_shop: 'mechanics',
  puncture: 'mechanics',
  battery_shop: 'mechanics',
  towing: 'mechanics',
  auto_service: 'mechanics',
  automobile: 'mechanics',
  // Healthcare
  hospital: 'healthcare',
  hospitals: 'healthcare',
  clinic: 'healthcare',
  clinics: 'healthcare',
  doctor: 'healthcare',
  doctors: 'healthcare',
  dentist: 'healthcare',
  dental: 'healthcare',
  dental_clinic: 'healthcare',
  pharmacy: 'healthcare',
  pharmacies: 'healthcare',
  medical: 'healthcare',
  medical_store: 'healthcare',
  chemist: 'healthcare',
  diagnostic: 'healthcare',
  diagnostics: 'healthcare',
  lab: 'healthcare',
  pathology: 'healthcare',
  physiotherapy: 'healthcare',
  physio: 'healthcare',
  ayurveda: 'healthcare',
  ayurvedic: 'healthcare',
  vet: 'healthcare',
  veterinary: 'healthcare',
  pet_clinic: 'healthcare',
  optician: 'healthcare',
  eye_clinic: 'healthcare',
  nursing_home: 'healthcare',
  health: 'healthcare',
  health_clinics: 'healthcare',
  // Food & Dining
  restaurant: 'restaurants',
  cafe: 'restaurants',
  cafes: 'restaurants',
  bakery: 'restaurants',
  bakeries: 'restaurants',
  fast_food: 'restaurants',
  bar: 'restaurants',
  pub: 'restaurants',
  bistro: 'restaurants',
  diner: 'restaurants',
  eatery: 'restaurants',
  catering: 'restaurants',
  caterer: 'restaurants',
  cloud_kitchen: 'restaurants',
  sweet_shop: 'restaurants',
  sweets: 'restaurants',
  ice_cream: 'restaurants',
  juice_bar: 'restaurants',
  food: 'restaurants',
  food_dining: 'restaurants',
  dining: 'restaurants',
  // Stays & Hospitality
  hotel: 'hotels',
  resort: 'hotels',
  resorts: 'hotels',
  homestay: 'hotels',
  homestays: 'hotels',
  villa: 'hotels',
  villas: 'hotels',
  guesthouse: 'hotels',
  guest_house: 'hotels',
  hostel: 'hotels',
  hostels: 'hotels',
  lodge: 'hotels',
  accommodation: 'hotels',
  stays: 'hotels',
  hospitality: 'hotels',
  // Shops & Everyday Retail / Wellness
  shop: 'shops',
  store: 'shops',
  supermarket: 'shops',
  grocery: 'shops',
  groceries: 'shops',
  kirana: 'shops',
  hardware: 'shops',
  stationery: 'shops',
  bookshop: 'shops',
  electronics: 'shops',
  mobile_shop: 'shops',
  mobile_repair: 'shops',
  computer_repair: 'shops',
  furniture: 'shops',
  clothing: 'shops',
  boutique: 'shops',
  jewellery: 'shops',
  jewelry: 'shops',
  florist: 'shops',
  nursery: 'shops',
  pet_shop: 'shops',
  salon: 'shops',
  barber: 'shops',
  beauty_parlour: 'shops',
  spa: 'shops',
  gym: 'shops',
  fitness: 'shops',
  yoga: 'shops',
  // Travel & Transport
  travel: 'travel_operators',
  travel_agency: 'travel_operators',
  travel_agent: 'travel_operators',
  tour_operator: 'travel_operators',
  tours: 'travel_operators',
  taxi: 'travel_operators',
  cab: 'travel_operators',
  car_rental: 'travel_operators',
  bike_rental: 'travel_operators',
  scooter_rental: 'travel_operators',
  rental: 'travel_operators',
  transport: 'travel_operators',
  ferry: 'travel_operators',
  boat_tour: 'travel_operators',
  airport_transfer: 'travel_operators',
  // Local Professionals & Education
  lawyer: 'local_professionals',
  advocate: 'local_professionals',
  legal: 'local_professionals',
  chartered_accountant: 'local_professionals',
  ca: 'local_professionals',
  accountant: 'local_professionals',
  accounting: 'local_professionals',
  tax_consultant: 'local_professionals',
  architect: 'local_professionals',
  real_estate: 'local_professionals',
  property: 'local_professionals',
  insurance: 'local_professionals',
  tutor: 'local_professionals',
  tuition: 'local_professionals',
  coaching: 'local_professionals',
  music_class: 'local_professionals',
  dance_class: 'local_professionals',
  driving_school: 'local_professionals',
  photographer: 'local_professionals',
  photography: 'local_professionals',
  event_planner: 'local_professionals',
  decorator: 'local_professionals',
  printer: 'local_professionals',
  printing: 'local_professionals',
  courier: 'local_professionals',
  consultant: 'local_professionals',
  it_services: 'local_professionals',
  web_design: 'local_professionals',
  public_services: 'public_services',
  public_service: 'public_services',
  government: 'public_services',
  govt: 'public_services',
  government_office: 'public_services',
  civic: 'public_services',
  utilities: 'public_services',
  utility: 'public_services',
  municipality: 'public_services',
  panchayat: 'public_services',
  post_office: 'public_services',
  emergency: 'public_services',
  police: 'public_services',
  fire_station: 'public_services',
  bank: 'local_professionals',
  atm: 'local_professionals',
  library: 'museums_culture',
  // Catch-all general services
  services: 'home_services',
  local_services: 'home_services',
  repair: 'home_services',
  repairs: 'home_services',
};

function normalizeBusinessCategoryValue(rawCategory: unknown): BusinessCategory {
  const normalized = String(rawCategory ?? 'local_professionals')
    .trim()
    .toLowerCase()
    .replace(/[&/]+/g, '_')
    .replace(/[\s-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if ((BUSINESS_CATEGORIES as readonly string[]).includes(normalized)) {
    return normalized as BusinessCategory;
  }
  const aliased = BUSINESS_CATEGORY_ALIASES[normalized];
  if (aliased) {
    return aliased;
  }
  throw new Error(
    `Unsupported Local Fave category "${String(rawCategory ?? '')}". Allowed: ${BUSINESS_CATEGORIES.join(', ')}`
  );
}

function assertOptionalNullableUrl(rawValue: unknown, fieldName: string): string | null {
  if (typeof rawValue !== 'string' || !rawValue.trim()) return null;
  const normalized = assertSafeExternalHttpUrl(rawValue.trim());
  if (normalized.length < 10 || normalized.length > 600) {
    throw new Error(`${fieldName} must be between 10 and 600 characters.`);
  }
  return normalized;
}

/**
 * Validates and normalizes an Admin/JSON Local Fave entry into a strict `BusinessProfile` record
 * compatible with Firestore `isValidBusinessProfile` rules.
 */
export function buildLocalFavBusinessProfileLocal(params: {
  id?: string;
  ownerId: string;
  name: unknown;
  category: unknown;
  description?: unknown;
  serviceAreaText?: unknown;
  address?: unknown;
  services?: unknown;
  localityId?: unknown;
  contactPhone?: unknown;
  websiteUrl?: unknown;
  openingHours?: unknown;
  logoUrl?: unknown;
  coverUrl?: unknown;
  isVerified?: unknown;
  status?: unknown;
  nowMs?: number;
}): BusinessProfile {
  const now = params.nowMs ?? Date.now();
  const name = typeof params.name === 'string' ? params.name.trim().slice(0, 120) : '';
  if (name.length < 2) {
    throw new Error('Business name must be at least 2 characters.');
  }

  const category = normalizeBusinessCategoryValue(params.category);
  const requestedLoc =
    typeof params.localityId === 'string' && params.localityId.trim()
      ? resolveCanonicalLocalityId(params.localityId.trim())
      : 'loc_in_ga_sg_ponda';
  const locNode = seedLocalityById.get(requestedLoc) ?? seedLocalityById.get('loc_in_ga')!;
  const localityAncestors = Array.from(
    new Set([...(locNode.ancestors ?? []), locNode.id])
  ).slice(0, 6);
  const localitySnapshot = buildLocalitySnapshot(locNode, seedLocalityById);

  const rawServiceArea =
    typeof params.serviceAreaText === 'string' ? params.serviceAreaText.trim() : '';
  const serviceAreaText = (rawServiceArea || localitySnapshot.name).slice(0, 200);

  const address =
    typeof params.address === 'string' && params.address.trim()
      ? params.address.trim().slice(0, 240)
      : null;

  const services = Array.isArray(params.services)
    ? params.services
        .map((s) => (typeof s === 'string' ? s.trim().slice(0, 60) : ''))
        .filter(Boolean)
        .slice(0, 15)
    : typeof params.services === 'string'
      ? params.services
          .split(',')
          .map((s) => s.trim().slice(0, 60))
          .filter(Boolean)
          .slice(0, 15)
      : [];

  const description =
    typeof params.description === 'string' ? params.description.trim().slice(0, 1500) : '';

  let contactPhone: string | null = null;
  if (typeof params.contactPhone === 'string' && params.contactPhone.trim()) {
    const cleanPhone = params.contactPhone.trim().slice(0, 30);
    if (cleanPhone.length < 3) {
      throw new Error('Contact phone must be at least 3 characters when provided.');
    }
    contactPhone = cleanPhone;
  }

  let openingHours: string | null = null;
  if (typeof params.openingHours === 'string' && params.openingHours.trim()) {
    openingHours = params.openingHours.trim().slice(0, 120);
  }

  const websiteUrl = assertOptionalNullableUrl(params.websiteUrl, 'Website URL');
  const logoUrl = assertOptionalNullableUrl(params.logoUrl, 'Logo URL');
  const coverUrl = assertOptionalNullableUrl(params.coverUrl, 'Cover URL');

  const id =
    typeof params.id === 'string' && params.id.trim().length >= 3
      ? params.id.trim().slice(0, 120)
      : `biz_${now.toString(36)}_${randomShortId()}`;

  const rawStatus = typeof params.status === 'string' ? params.status : 'pending';
  const status: BusinessProfile['status'] =
    rawStatus === 'active' || rawStatus === 'suspended' ? rawStatus : 'pending';
  const isVerified = Boolean(params.isVerified);

  return {
    id,
    ownerId: params.ownerId,
    name,
    logoUrl,
    coverUrl,
    gallery: [],
    description,
    category,
    serviceAreaText,
    address,
    localityId: localitySnapshot.id,
    localityAncestors,
    localitySnapshot,
    contactPhone,
    websiteUrl,
    openingHours,
    services,
    authorizedRepresentatives: [],
    claimedStatus: 'unclaimed',
    claimedBy: null,
    claimedAt: null,
    verificationStatus: isVerified ? 'verified' : 'unverified',
    verifiedBy: isVerified ? params.ownerId : null,
    verifiedAt: isVerified ? now : null,
    isVerified,
    recommendationCount: 0,
    ratingAverage: null,
    ratingCount: 0,
    status,
    createdAt: now,
    updatedAt: now,
  };
}

function normalizeMarketplaceCategoryValue(rawCategory: unknown): MarketplaceCategory {
  const normalized = String(rawCategory ?? 'household')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if ((MARKETPLACE_CATEGORIES as readonly string[]).includes(normalized)) {
    return normalized as MarketplaceCategory;
  }
  throw new Error(
    `Unsupported Marketplace category "${String(rawCategory ?? '')}". Allowed: ${MARKETPLACE_CATEGORIES.join(', ')}`
  );
}

/**
 * Validates and normalizes an Admin/JSON Marketplace entry into a strict `MarketplaceListing` record
 * compatible with Firestore `isValidMarketplaceListing` rules.
 */
export function buildSeededMarketplaceListingLocal(params: {
  id?: string;
  sellerId: string;
  sellerName?: string;
  title: unknown;
  description: unknown;
  category: unknown;
  priceInr?: unknown;
  originalPriceInr?: unknown;
  isFree?: unknown;
  condition?: unknown;
  contactPreference?: unknown;
  localityId?: unknown;
  media?: MediaAttachment[];
  imageUrl?: unknown;
  status?: unknown;
  expiresAt?: unknown;
  nowMs?: number;
}): MarketplaceListing {
  const now = params.nowMs ?? Date.now();
  const title = typeof params.title === 'string' ? params.title.trim().slice(0, 140) : '';
  if (title.length < 3) {
    throw new Error('Listing title must be at least 3 characters.');
  }
  const description =
    typeof params.description === 'string' ? params.description.trim().slice(0, 2000) : '';
  if (description.length < 5) {
    throw new Error('Listing description must be at least 5 characters.');
  }

  const isFree = Boolean(params.isFree);
  const parsedPrice = Number(params.priceInr ?? 0);
  const priceInr = isFree
    ? 0
    : Number.isFinite(parsedPrice) && parsedPrice >= 0
      ? Math.min(100_000_000, Math.round(parsedPrice))
      : 0;
  const parsedOrig = params.originalPriceInr !== undefined && params.originalPriceInr !== null && params.originalPriceInr !== ''
    ? Number(params.originalPriceInr)
    : null;
  const originalPriceInr =
    !isFree && parsedOrig !== null && Number.isFinite(parsedOrig) && parsedOrig > priceInr
      ? Math.min(100_000_000, Math.round(parsedOrig))
      : null;

  const category: MarketplaceCategory = isFree
    ? 'free_items'
    : normalizeMarketplaceCategoryValue(params.category);

  const rawCond =
    typeof params.condition === 'string' ? params.condition.trim().toLowerCase().replace(/[\s-]+/g, '_') : '';
  const condition: MarketplaceCondition | null = (MARKETPLACE_CONDITIONS as readonly string[]).includes(rawCond)
    ? (rawCond as MarketplaceCondition)
    : null;

  const rawContactPref =
    typeof params.contactPreference === 'string'
      ? params.contactPreference.trim().toLowerCase()
      : 'in_app_inquiry';
  const contactPreference: MarketplaceContactPreference = (
    MARKETPLACE_CONTACT_PREFERENCES as readonly string[]
  ).includes(rawContactPref)
    ? (rawContactPref as MarketplaceContactPreference)
    : 'in_app_inquiry';

  const requestedLoc =
    typeof params.localityId === 'string' && params.localityId.trim()
      ? resolveCanonicalLocalityId(params.localityId.trim())
      : 'loc_in_ga_sg_ponda';
  const locNode = seedLocalityById.get(requestedLoc) ?? seedLocalityById.get('loc_in_ga')!;
  const localityAncestors = Array.from(
    new Set([...(locNode.ancestors ?? []), locNode.id])
  ).slice(0, 6);
  const localitySnapshot = buildLocalitySnapshot(locNode, seedLocalityById);

  const media: MediaAttachment[] = Array.isArray(params.media) ? [...params.media] : [];
  const imageUrl = assertOptionalNullableUrl(params.imageUrl, 'Image URL');
  if (imageUrl && media.length === 0) {
    media.push({
      mediaId: `seed_${now.toString(36)}_${randomShortId()}`,
      objectKey: `marketplace/seed/${now.toString(36)}.jpg`,
      url: imageUrl,
      type: 'image',
      mimeType: 'image/jpeg',
      fileSize: 1024,
    });
  }

  const rawStatus = typeof params.status === 'string' ? params.status : 'active';
  const status: MarketplaceListing['status'] =
    rawStatus === 'reserved' || rawStatus === 'sold' ? rawStatus : 'active';

  const id =
    typeof params.id === 'string' && params.id.trim().length >= 3
      ? params.id.trim().slice(0, 120)
      : `mkt_${now.toString(36)}_${randomShortId()}`;

  const sellerSnapshot: AuthorSnapshot = {
    displayName: (params.sellerName || 'Goa Connect Seller').trim().slice(0, 60),
    avatarUrl: null,
    badges: {
      verifiedResident: false,
      verifiedLocalityId: null,
      verifiedPublisher: false,
      verifiedBusiness: false,
    },
  };

  const expiresAt =
    typeof params.expiresAt === 'number' && params.expiresAt > now
      ? params.expiresAt
      : computeDefaultListingExpiry(now);

  return {
    id,
    sellerId: params.sellerId,
    sellerSnapshot,
    title,
    description,
    category,
    priceInr,
    originalPriceInr,
    isFree,
    condition,
    contactPreference,
    media: media.slice(0, 10),
    localityId: localitySnapshot.id,
    localityAncestors,
    localitySnapshot,
    status,
    expiresAt,
    createdAt: now,
    updatedAt: now,
  };
}

export function normalizeSeedingText(value: unknown): string {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function normalizeDedupeUrlValue(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const keepParams = Array.from(parsed.searchParams.entries())
      .filter(([k]) => !/^utm_|^fbclid$|^gclid$/i.test(k))
      .sort(([a], [b]) => a.localeCompare(b));
    const search = keepParams.length > 0 ? `?${new URLSearchParams(keepParams).toString()}` : '';
    const pathname = parsed.pathname.replace(/\/+$/, '') || '';
    return `${parsed.protocol.toLowerCase()}//${parsed.hostname.toLowerCase()}${pathname}${search}`;
  } catch {
    return trimmed.toLowerCase().replace(/\/+$/, '');
  }
}

export function buildCmsContentDedupeKeys(item: {
  id?: unknown;
  title?: unknown;
  contentType?: unknown;
  primaryLocalityId?: unknown;
  localityIds?: unknown;
  sourceUrl?: unknown;
}): string[] {
  const keys: string[] = [];
  if (typeof item.id === 'string' && item.id.trim().length >= 3) {
    keys.push(`id:${item.id.trim()}`);
  }
  const titleKey = normalizeSeedingText(item.title);
  const typeKey = String(item.contentType ?? 'local_guide').trim().toLowerCase();
  const locs = new Set<string>();
  if (typeof item.primaryLocalityId === 'string' && item.primaryLocalityId.trim()) {
    locs.add(resolveCanonicalLocalityId(item.primaryLocalityId.trim()));
  }
  if (Array.isArray(item.localityIds)) {
    for (const loc of item.localityIds) {
      if (typeof loc === 'string' && loc.trim()) {
        locs.add(resolveCanonicalLocalityId(loc.trim()));
      }
    }
  }
  if (locs.size === 0) locs.add('loc_in_ga');
  if (titleKey) {
    for (const loc of locs) {
      keys.push(`cms:${typeKey}:${loc}:${titleKey}`);
    }
    const urlKey = normalizeDedupeUrlValue(item.sourceUrl);
    if (urlKey) {
      keys.push(`cmsurl:${typeKey}:${urlKey}:${titleKey}`);
    }
  }
  return keys;
}

export function buildLocalFavDedupeKeys(item: {
  id?: unknown;
  name?: unknown;
  localityId?: unknown;
  contactPhone?: unknown;
}): string[] {
  const keys: string[] = [];
  if (typeof item.id === 'string' && item.id.trim().length >= 3) {
    keys.push(`id:${item.id.trim()}`);
  }
  const nameKey = normalizeSeedingText(item.name);
  const locKey =
    typeof item.localityId === 'string' && item.localityId.trim()
      ? resolveCanonicalLocalityId(item.localityId.trim())
      : 'loc_in_ga';
  if (nameKey) {
    keys.push(`biz:${locKey}:${nameKey}`);
    const phoneDigits = String(item.contactPhone ?? '').replace(/\D+/g, '');
    if (phoneDigits.length >= 6) {
      keys.push(`bizphone:${nameKey}:${phoneDigits}`);
    }
  }
  return keys;
}

export function buildMarketplaceDedupeKeys(item: {
  id?: unknown;
  title?: unknown;
  localityId?: unknown;
  priceInr?: unknown;
  isFree?: unknown;
  description?: unknown;
}): string[] {
  const keys: string[] = [];
  if (typeof item.id === 'string' && item.id.trim().length >= 3) {
    keys.push(`id:${item.id.trim()}`);
  }
  const titleKey = normalizeSeedingText(item.title);
  const locKey =
    typeof item.localityId === 'string' && item.localityId.trim()
      ? resolveCanonicalLocalityId(item.localityId.trim())
      : 'loc_in_ga';
  const pricePart = item.isFree ? 'free' : String(Math.max(0, Math.round(Number(item.priceInr ?? 0))));
  if (titleKey) {
    keys.push(`mkt:${locKey}:${titleKey}:${pricePart}`);
    const descKey = normalizeSeedingText(item.description);
    if (descKey) {
      keys.push(`mktdesc:${locKey}:${titleKey}:${descKey.slice(0, 140)}`);
    }
  }
  return keys;
}

const VALID_EVENT_RECURRENCE_PATTERNS = new Set([
  'one_time',
  'annual_fixed',
  'annual_lunar',
  'annual_movable',
]);

const VALID_EVENT_CATEGORIES = new Set([
  'festivals',
  'cultural',
  'music',
  'sports',
  'workshops',
  'community_meetings',
  'religious_social',
  'educational',
]);

const VALID_EVENT_CONFIRMATION_STATUSES = new Set([
  'confirmed',
  'tentative',
  'estimated',
]);

export interface CmsEventSeriesImportResult {
  series: {
    id: string;
    name: string;
    category: string;
    recurrencePattern: string;
    typicalMonth: number;
    localityIds: string[];
    venue?: string;
    description: string;
    coverUrl: string | null;
    defaultConfirmationStatus: string;
    createdBy: string;
    updatedAt: number;
  };
  occurrence: {
    id: string;
    eventId: string;
    eventName: string;
    year: number;
    month: number;
    localityIds: string[];
    confirmationStatus: string;
    startDateIso: string;
    venue?: string;
    coverUrl?: string | null;
    updatedAt: number;
  } | null;
}

/**
 * Normalizes a JSON or Admin event entry into canonical `cmsEvents` (+ optional `cmsEventOccurrences`) docs.
 */
export function buildCmsEventSeriesRecordLocal(params: {
  id?: unknown;
  name?: unknown;
  title?: unknown;
  category?: unknown;
  recurrencePattern?: unknown;
  typicalMonth?: unknown;
  startDateIso?: unknown;
  year?: unknown;
  confirmationStatus?: unknown;
  defaultConfirmationStatus?: unknown;
  localityIds?: unknown;
  localityId?: unknown;
  venue?: unknown;
  description?: unknown;
  coverUrl?: unknown;
  createOccurrence?: unknown;
  createdBy: string;
  nowMs?: number;
}): CmsEventSeriesImportResult {
  const now = params.nowMs ?? Date.now();
  const rawName =
    typeof params.name === 'string' && params.name.trim()
      ? params.name
      : typeof params.title === 'string'
        ? params.title
        : '';
  const name = rawName.trim().slice(0, 140);
  if (name.length < 2) {
    throw new Error('Event name/title is required (min 2 chars).');
  }

  const rawStartDate =
    typeof params.startDateIso === 'string' ? params.startDateIso.trim() : '';
  let parsedYear: number | null = null;
  let parsedMonth: number | null = null;
  if (rawStartDate) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(rawStartDate);
    if (!match) {
      throw new Error(`Invalid startDateIso "${rawStartDate}" (expected YYYY-MM-DD).`);
    }
    const y = Number(match[1]);
    const m = Number(match[2]);
    const d = Number(match[3]);
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
      throw new Error(`Invalid calendar date "${rawStartDate}".`);
    }
    parsedYear = y;
    parsedMonth = m;
  }

  const rawPattern =
    typeof params.recurrencePattern === 'string'
      ? params.recurrencePattern.trim().toLowerCase()
      : '';
  const recurrencePattern = VALID_EVENT_RECURRENCE_PATTERNS.has(rawPattern)
    ? rawPattern
    : rawStartDate
      ? 'one_time'
      : 'annual_fixed';

  const rawMonth =
    params.typicalMonth !== undefined && params.typicalMonth !== null && params.typicalMonth !== ''
      ? Number(params.typicalMonth)
      : parsedMonth ?? new Date(now).getUTCMonth() + 1;
  if (!Number.isFinite(rawMonth) || rawMonth < 1 || rawMonth > 12) {
    throw new Error(`Invalid typicalMonth "${String(params.typicalMonth ?? '')}" (must be 1-12).`);
  }
  const typicalMonth = Math.round(rawMonth);

  const rawCategory = String(params.category ?? 'cultural')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  const category = VALID_EVENT_CATEGORIES.has(rawCategory) ? rawCategory : 'cultural';

  const locSet = new Set<string>();
  if (Array.isArray(params.localityIds)) {
    for (const loc of params.localityIds) {
      if (typeof loc === 'string' && loc.trim()) {
        locSet.add(resolveCanonicalLocalityId(loc.trim()));
      }
    }
  }
  if (typeof params.localityId === 'string' && params.localityId.trim()) {
    locSet.add(resolveCanonicalLocalityId(params.localityId.trim()));
  }
  const localityIds = locSet.size > 0 ? Array.from(locSet).slice(0, 10) : ['loc_in_ga'];

  const rawCover = typeof params.coverUrl === 'string' ? params.coverUrl.trim() : '';
  const coverUrl = rawCover ? assertOptionalNullableUrl(rawCover, 'Cover URL') : null;

  const rawConf = String(
    params.confirmationStatus ??
      params.defaultConfirmationStatus ??
      (rawStartDate ? 'confirmed' : 'tentative')
  )
    .trim()
    .toLowerCase();
  const confirmationStatus = VALID_EVENT_CONFIRMATION_STATUSES.has(rawConf)
    ? rawConf
    : 'tentative';

  const venue =
    typeof params.venue === 'string' && params.venue.trim()
      ? params.venue.trim().slice(0, 120)
      : undefined;
  const description =
    typeof params.description === 'string' ? params.description.trim().slice(0, 1000) : '';

  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 40);
  const id =
    typeof params.id === 'string' && params.id.trim().length >= 3
      ? params.id.trim().slice(0, 120)
      : `evt_${slug || 'event'}_${typicalMonth}_${now.toString(36).slice(-4)}${randomShortId().slice(0, 3)}`;

  const shouldCreateOcc = Boolean(rawStartDate) || params.createOccurrence === true;
  const occYear =
    parsedYear ??
    (params.year !== undefined && Number.isFinite(Number(params.year))
      ? Math.round(Number(params.year))
      : new Date(now).getUTCFullYear());
  const startDateIso =
    rawStartDate || `${occYear}-${String(typicalMonth).padStart(2, '0')}-01`;

  return {
    series: {
      id,
      name,
      category,
      recurrencePattern,
      typicalMonth,
      localityIds,
      ...(venue ? { venue } : {}),
      description,
      coverUrl,
      defaultConfirmationStatus: confirmationStatus,
      createdBy: params.createdBy,
      updatedAt: now,
    },
    occurrence: shouldCreateOcc
      ? {
          id: `${id}_${occYear}`,
          eventId: id,
          eventName: name,
          year: occYear,
          month: typicalMonth,
          localityIds,
          confirmationStatus,
          startDateIso,
          ...(venue ? { venue } : {}),
          ...(coverUrl ? { coverUrl } : {}),
          updatedAt: now,
        }
      : null,
  };
}

export function buildCmsEventSeriesDedupeKeys(item: {
  id?: unknown;
  name?: unknown;
  title?: unknown;
  typicalMonth?: unknown;
  startDateIso?: unknown;
}): string[] {
  const keys: string[] = [];
  if (typeof item.id === 'string' && item.id.trim().length >= 3) {
    keys.push(`id:${item.id.trim()}`);
  }
  const nameKey = normalizeSeedingText(
    typeof item.name === 'string' && item.name.trim() ? item.name : item.title
  );
  if (nameKey) {
    keys.push(`evtname:${nameKey}`);
    let monthNum =
      item.typicalMonth !== undefined && item.typicalMonth !== null && item.typicalMonth !== ''
        ? Math.round(Number(item.typicalMonth))
        : NaN;
    if (!Number.isFinite(monthNum) && typeof item.startDateIso === 'string') {
      const m = /^\d{4}-(\d{2})-\d{2}$/.exec(item.startDateIso.trim());
      if (m) monthNum = Number(m[1]);
    }
    if (Number.isFinite(monthNum) && monthNum >= 1 && monthNum <= 12) {
      keys.push(`evtmonth:${monthNum}:${nameKey}`);
    }
  }
  return keys;
}

export function findDuplicateMatch(
  keys: readonly string[],
  existingKeyMap: ReadonlyMap<string, string>,
  batchKeyMap: ReadonlyMap<string, string>
): { source: 'existing' | 'batch'; matchedLabel: string } | null {
  for (const key of keys) {
    const existingLabel = existingKeyMap.get(key);
    if (existingLabel) {
      return { source: 'existing', matchedLabel: existingLabel };
    }
    const batchLabel = batchKeyMap.get(key);
    if (batchLabel) {
      return { source: 'batch', matchedLabel: batchLabel };
    }
  }
  return null;
}
