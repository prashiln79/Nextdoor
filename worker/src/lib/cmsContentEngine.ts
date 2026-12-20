import type { CmsRole, VerifiedFirebaseUser } from './firebaseAuth';
import { assertCmsPermission, type CmsPermission } from './cmsFoundation';
import { PolicyError } from './mediaPolicy';
import { matchConservativeGoaLocality, type NewsFeedCategory } from './newsEngine';
import { assertSafeExternalUrl } from './urlSecurity';

export type CmsContentType =
  | 'news'
  | 'official_notice'
  | 'public_alert'
  | 'community_update'
  | 'local_guide'
  | 'event'
  | 'service_update'
  | 'sponsored_content'
  | 'publisher_news'
  | 'editorial_original'
  | 'guide'
  | 'sponsored';

export type CmsWorkflowState =
  | 'new'
  | 'processing'
  | 'needs_verification'
  | 'draft'
  | 'pending_approval'
  | 'approved'
  | 'scheduled'
  | 'published'
  | 'rejected'
  | 'archived'
  | 'expired';

export interface CmsContentTemplateFields {
  // Official Notice
  department?: string;
  referenceNumber?: string;
  effectiveAt?: number | null;
  officialDocumentUrl?: string | null;
  // Public Alert
  alertType?: string;
  severity?: 'advisory' | 'warning' | 'emergency';
  notificationPriority?: 'normal' | 'high' | 'critical';
  // News / Editorial
  featuredImageUrl?: string | null;
  authorName?: string | null;
  tags?: string[];
  // Event
  organizerName?: string;
  venueName?: string;
  registrationUrl?: string | null;
  isRecurring?: boolean;
  // Guide
  lastVerifiedAt?: number | null;
  nextReviewAt?: number | null;
  // Sponsored
  sponsorName?: string;
}

export interface CmsContentDocument {
  id: string;
  contentType: CmsContentType;
  workflowState: CmsWorkflowState;
  title: string;
  summary: string;
  body: string;
  categoryId: string;
  mappedFeedCategory: NewsFeedCategory;
  language: 'en' | 'kok' | 'mr' | 'hi';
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
  templateFields: CmsContentTemplateFields;
  authorUid: string;
  updatedBy: string;
  createdAt: number;
  updatedAt: number;
}

export interface CmsContentVersionDocument {
  id: string;
  contentId: string;
  version: number;
  workflowState: CmsWorkflowState;
  title: string;
  summary: string;
  body: string;
  localityIds: string[];
  templateFields: CmsContentTemplateFields;
  editedBy: string;
  editedByRole: CmsRole;
  changeNote: string;
  createdAt: number;
}

export const ALLOWED_WORKFLOW_TRANSITIONS: Record<CmsWorkflowState, readonly CmsWorkflowState[]> = {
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

export function requiredPermissionForTransition(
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

export function validateContentTransition(params: {
  user: VerifiedFirebaseUser;
  doc: CmsContentDocument;
  targetState: CmsWorkflowState;
  verifyNow?: boolean;
}): { effectiveRole: CmsRole; verifiedBy: string | null; verifiedAt: number | null } {
  const { user, doc, targetState, verifyNow } = params;
  const allowed = ALLOWED_WORKFLOW_TRANSITIONS[doc.workflowState] ?? [];
  if (!allowed.includes(targetState)) {
    throw new PolicyError(
      400,
      `Invalid editorial transition from "${doc.workflowState}" to "${targetState}".`
    );
  }

  const requiredPerm = requiredPermissionForTransition(doc.contentType, targetState);
  const effectiveRole = assertCmsPermission(user, requiredPerm);

  const needsVerification =
    doc.requiresHumanVerification ||
    doc.contentType === 'official_notice' ||
    doc.contentType === 'public_alert' ||
    doc.contentType === 'service_update';

  const isVerifiedAlready = Boolean(doc.verifiedBy && doc.verifiedAt);
  const willBeVerified = isVerifiedAlready || Boolean(verifyNow);

  if (
    (targetState === 'published' || targetState === 'scheduled') &&
    needsVerification &&
    !willBeVerified
  ) {
    throw new PolicyError(
      400,
      'Official notices and public alerts require human verification before publishing or scheduling.'
    );
  }

  const now = Date.now();
  return {
    effectiveRole,
    verifiedBy: willBeVerified ? doc.verifiedBy ?? user.uid : null,
    verifiedAt: willBeVerified ? doc.verifiedAt ?? now : null,
  };
}

export function sanitizeCmsContentInput(params: {
  input: Partial<CmsContentDocument>;
  existing?: CmsContentDocument | null;
  uid: string;
  nowMs?: number;
}): CmsContentDocument {
  const now = params.nowMs ?? Date.now();
  const { input, existing } = params;

  const title = (input.title ?? existing?.title ?? '').trim().slice(0, 180);
  if (title.length < 3) {
    throw new PolicyError(400, 'Content title must be at least 3 characters.');
  }
  const summary = (input.summary ?? existing?.summary ?? '').trim().slice(0, 500);
  const body = (input.body ?? existing?.body ?? '').trim().slice(0, 15000);
  const contentType = input.contentType ?? existing?.contentType ?? 'editorial_original';

  if (input.sourceUrl && input.sourceUrl.trim()) {
    assertSafeExternalUrl(input.sourceUrl.trim());
  }
  if (input.templateFields?.officialDocumentUrl && input.templateFields.officialDocumentUrl.trim()) {
    assertSafeExternalUrl(input.templateFields.officialDocumentUrl.trim());
  }
  if (input.templateFields?.registrationUrl && input.templateFields.registrationUrl.trim()) {
    assertSafeExternalUrl(input.templateFields.registrationUrl.trim());
  }
  if (input.templateFields?.featuredImageUrl && input.templateFields.featuredImageUrl.trim()) {
    assertSafeExternalUrl(input.templateFields.featuredImageUrl.trim());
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
    (input.id?.trim() || `cmsc_${now.toString(36)}_${crypto.randomUUID().slice(0, 6)}`);

  return {
    id,
    contentType,
    workflowState: existing?.workflowState ?? input.workflowState ?? 'draft',
    title,
    summary,
    body,
    categoryId: input.categoryId?.trim() || existing?.categoryId || 'cat_local_news',
    mappedFeedCategory: input.mappedFeedCategory ?? existing?.mappedFeedCategory ?? 'local_news',
    language: input.language ?? existing?.language ?? 'en',
    primaryLocalityId,
    localityIds,
    sourceId: input.sourceId !== undefined ? input.sourceId : existing?.sourceId ?? null,
    sourceUrl: input.sourceUrl !== undefined ? input.sourceUrl?.trim() || null : existing?.sourceUrl ?? null,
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
        input.verificationChecklist?.safetyReviewed ?? existing?.verificationChecklist?.safetyReviewed
      ),
    },
    verifiedBy: existing?.verifiedBy ?? null,
    verifiedAt: existing?.verifiedAt ?? null,
    scheduledAt: input.scheduledAt !== undefined ? input.scheduledAt : existing?.scheduledAt ?? null,
    publishedAt: existing?.publishedAt ?? null,
    expiresAt: input.expiresAt !== undefined ? input.expiresAt : existing?.expiresAt ?? null,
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

/**
 * Projects published CMS content into backward-compatible mobile Firestore collections
 * (`nextdoor/data/news` or `nextdoor/data/localityAlerts`).
 */
export function buildMobileNewsProjection(doc: CmsContentDocument, nowMs = Date.now()): Record<string, unknown> {
  const loc = matchConservativeGoaLocality({ title: doc.title, description: doc.summary });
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
      isVerified: doc.contentType === 'official_notice' || doc.contentType === 'editorial_original',
    },
    authorId: doc.authorUid,
    sourceName: doc.sourceAttribution || 'Goa Connect',
    sourceUrl: doc.sourceUrl || 'https://prashiln79.github.io/Nextdoor/',
    thumbnailUrl: doc.templateFields.featuredImageUrl ?? null,
    localityId,
    localityAncestors: Array.from(new Set(['loc_in', 'loc_in_ga', ...doc.localityIds])),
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

export function buildMobileAlertProjection(doc: CmsContentDocument, nowMs = Date.now()): Record<string, unknown> {
  return {
    id: `cmsalert_${doc.id}`,
    localityId: doc.primaryLocalityId,
    localityAncestors: Array.from(new Set(['loc_in', 'loc_in_ga', ...doc.localityIds])),
    localitySnapshot: {
      id: doc.primaryLocalityId,
      name: doc.primaryLocalityId,
      level: 'city_village',
    },
    title: doc.title,
    body: doc.summary || doc.body.slice(0, 500),
    severity: doc.templateFields.severity ?? 'warning',
    active: doc.workflowState === 'published',
    expiresAt: doc.expiresAt,
    createdBy: doc.authorUid,
    createdAt: doc.publishedAt ?? nowMs,
  };
}
