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
  hasCmsPermission,
  resolveEffectiveCmsRole,
  type CmsContentType,
  type CmsPermission,
  type CmsRole,
  type CmsWorkflowState,
  type NewsCategory,
  type NewsPublishingSettings,
  type PublisherAuditLog,
  type SupportedLanguage,
  type UserRole,
} from '../../shared';
export { hasCmsPermission };
import {
  DEFAULT_PUBLISHING_SETTINGS,
  GOA_LOCALITY_MATCHERS,
  GOA_STATE_LOC,
  SENSITIVE_ESCALATION_KEYWORDS,
  type GoaLocalityHint,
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

export function matchConservativeGoaLocalityLocal(params: {
  title: string;
  description: string;
  allowedLocalities?: readonly string[];
}): GoaLocalityHint {
  const titleText = (params.title || '').toLowerCase();
  const descText = (params.description || '').toLowerCase();
  const scored: Array<{ loc: GoaLocalityHint; score: number }> = [];

  for (const loc of GOA_LOCALITY_MATCHERS) {
    let score = 0;
    for (const kw of loc.keywords) {
      const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`\\b${escaped}\\b`, 'i');
      if (re.test(titleText)) score += 10;
      if (re.test(descText)) score += 5;
    }
    if (score > 0) {
      const bonus = loc.level === 'ward' ? 4 : loc.level === 'city_village' ? 3 : loc.level === 'taluka' ? 2 : 1;
      scored.push({ loc, score: score + bonus });
    }
  }

  const specificMatches = scored.filter(
    (s) => s.loc.level === 'city_village' || s.loc.level === 'ward'
  );
  let filtered = scored;
  if (specificMatches.length > 0) {
    const coveredAncestors = new Set<string>();
    for (const m of specificMatches) {
      for (const anc of m.loc.ancestors) {
        if (anc !== m.loc.id) coveredAncestors.add(anc);
      }
    }
    filtered = scored.filter(
      (s) =>
        !(
          (s.loc.level === 'district' || s.loc.level === 'taluka') &&
          coveredAncestors.has(s.loc.id)
        )
    );
  }

  const specificAllowed = (params.allowedLocalities ?? []).filter((id) => id !== 'loc_in_ga');
  if (specificAllowed.length > 0) {
    const allowedSet = new Set(specificAllowed);
    const scoped = filtered.filter(
      (s) => allowedSet.has(s.loc.id) || s.loc.ancestors.some((anc) => allowedSet.has(anc))
    );
    if (scoped.length > 0) {
      scoped.sort((a, b) => b.score - a.score);
      return scoped[0]!.loc;
    }
    if (specificAllowed.length === 1) {
      const exact = GOA_LOCALITY_MATCHERS.find((m) => m.id === specificAllowed[0]);
      if (exact) return exact;
    }
  }

  if (filtered.length === 0) return GOA_STATE_LOC;
  filtered.sort((a, b) => b.score - a.score);
  return filtered[0]!.loc;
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
    if (contentType === 'official_notice') return 'publish_official_notice';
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
      (contentType === 'official_notice' || contentType === 'public_alert'),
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
    doc.contentType === 'official_notice' || doc.contentType === 'public_alert'
      ? 'official_update'
      : doc.contentType === 'sponsored'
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
    thumbnailUrl: featuredImageUrl,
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
  hasCmsPermission,
  resolveEffectiveCmsRole,
  type CmsContentType,
  type CmsPermission,
  type CmsRole,
  type CmsWorkflowState,
  type NewsCategory,
  type NewsPublishingSettings,
  type PublisherAuditLog,
  type SupportedLanguage,
  type UserRole,
} from '../../shared';
export { hasCmsPermission };
import {
  DEFAULT_PUBLISHING_SETTINGS,
  GOA_LOCALITY_MATCHERS,
  GOA_STATE_LOC,
  SENSITIVE_ESCALATION_KEYWORDS,
  type GoaLocalityHint,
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

export function matchConservativeGoaLocalityLocal(params: {
  title: string;
  description: string;
  allowedLocalities?: readonly string[];
}): GoaLocalityHint {
  const haystack = `${params.title} ${params.description}`.toLowerCase();
  const specificAllowed = (params.allowedLocalities ?? []).filter(
    (id) => id !== 'loc_in_ga'
  );
  if (specificAllowed.length === 1) {
    const exact = GOA_LOCALITY_MATCHERS.find((m) => m.id === specificAllowed[0]);
    if (exact) return exact;
  }
  const hits = GOA_LOCALITY_MATCHERS.filter((loc) =>
    loc.keywords.some((kw) => new RegExp(`\\b${kw}\\b`, 'i').test(haystack))
  );
  return hits.length === 1 ? hits[0]! : GOA_STATE_LOC;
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
    if (contentType === 'official_notice') return 'publish_official_notice';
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
      (contentType === 'official_notice' || contentType === 'public_alert'),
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
    doc.contentType === 'official_notice' || doc.contentType === 'public_alert'
      ? 'official_update'
      : doc.contentType === 'sponsored'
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
    thumbnailUrl: featuredImageUrl,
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
