import {
  buildUserTokenFirestoreAuth,
  firestoreBatchDeleteDocs,
  firestoreDeleteDoc,
  firestoreGetDoc,
  firestoreBatchSetDocs,
  firestoreListCollection,
  firestorePatchDoc,
  firestoreQueryByField,
  firestoreSetDoc,
} from './firebaseRestAdmin';
import { extractBearerToken, type VerifiedFirebaseUser } from './firebaseAuth';
import {
  discoverPublisherSources,
  extractYouTubeChannelIdFromInput,
  isYouTubeFeedUrl,
  resolveYouTubeChannelFeed,
  testExternalNewsSource,
  type SourceAdapterConfigInput,
  type WorkerSourceType,
} from './feedDiscoveryAndParser';
import { PolicyError } from './mediaPolicy';
import {
  FirestoreRequestSession,
  getCachedSharedReference,
  invalidateSharedReferenceCache,
} from './firestoreSession';
import {
  dispatchNotificationToRecipients,
  findActiveLocalityRecipients,
  sanitizePushText,
} from './notifications';
import {
  countAllNewsD1Tables,
  deleteNewsArticleD1,
  deletePublisherD1,
  deleteSourceD1,
  getNewsArticleByIdD1,
  getNewsD1,
  listNewsArticlesD1,
  listNewsFetchLogsD1,
  listPublishedNewsD1,
  listPublisherAuditLogsD1,
  listPublisherNotificationsD1,
  listPublishersD1,
  listSourcesD1,
  markPublisherNotificationReadD1,
  upsertLocationAliasD1,
  upsertNewsArticleD1,
  upsertPublishedNewsD1,
  upsertPublishingSettingsD1,
  upsertPublisherD1,
  upsertSourceD1,
} from './newsD1Repository';
import {
  getQueueNewsSnapshot,
  rebuildPublishedNewsSnapshot,
  rebuildQueueNewsSnapshot,
  refreshNewsSnapshotsBestEffort,
} from './newsSnapshotCache';
import {
  buildLocalityAlertFromNewsArticle,
  buildPublicNewsItemFromArticle,
  computeArticleContentFingerprint,
  createPublisherAdminAlert,
  DEFAULT_PUBLISHER_CONTENT_TYPES,
  DEFAULT_PUBLISHER_TYPES,
  DEFAULT_PUBLISHING_SETTINGS,
  detectDuplicateArticle,
  detectGoaLocalitiesForNews,
  detectNewsCategoryForNews,
  evaluateArticleValidationAndDecision,
  formatNewsCategoryLabel,
  getDeterministicPublisherAlertId,
  getLocationAliasesCached,
  getPublishingSettings,
  invalidatePublishingSettingsCache,
  isSyncableNewsOrAlertSource,
  mapRawCategoryToFeedCategory,
  recordPublisherAuditLog,
  runScheduledNewsSyncCycle,
  syncPublisherSource,
  type LocationAliasHint,
  type NewsArticleRecord,
  type NewsFeedCategory,
  type PublisherRecord,
  type PublisherSourceRecord,
  type PublisherTypeRecord,
  type PublisherTrustLevel,
  type PublisherVerificationStatus,
  type PublishingMode,
  type PublishingSettingsRecord,
} from './newsEngine';
import { assertSafeExternalUrl, canonicalizeArticleUrl, sha256Hex } from './urlSecurity';
import type { WorkerEnv } from '../types/env';

type JsonResponder = (
  status: number,
  body: unknown,
  extraHeaders?: Record<string, string>
) => Response;

function requireStaff(user: VerifiedFirebaseUser): void {
  if (user.accountStatus === 'suspended' || user.accountStatus === 'deleted') {
    throw new PolicyError(403, 'Staff account is suspended.');
  }
  if (user.role !== 'admin' && user.role !== 'moderator') {
    throw new PolicyError(403, 'Admin or moderator authorization required.');
  }
}

function requireAdmin(user: VerifiedFirebaseUser): void {
  requireStaff(user);
  if (user.role !== 'admin') {
    throw new PolicyError(403, 'Administrator role required for publisher governance.');
  }
}

function resolveFirestoreCredential(env: WorkerEnv, request: Request): string {
  if (env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    return env.FIREBASE_SERVICE_ACCOUNT_JSON;
  }
  const bearer = extractBearerToken(request);
  return buildUserTokenFirestoreAuth(env.FIREBASE_PROJECT_ID, bearer);
}

async function parseJson<T>(request: Request): Promise<T> {
  try {
    return (await request.json()) as T;
  } catch {
    throw new PolicyError(400, 'Invalid JSON body.');
  }
}

async function syncPublisherDimensionDocs(
  saJson: string,
  publisherId: string,
  collectionPath: 'publisherCategories' | 'publisherLocations',
  fieldName: 'categoryId' | 'localityId',
  values: string[]
): Promise<void> {
  const selected = Array.from(new Set(values.map((value) => value.trim()).filter(Boolean))).slice(0, 50);
  const existing = await firestoreQueryByField<Record<string, unknown>>(
    saJson,
    collectionPath,
    'publisherId',
    publisherId,
    100
  );
  const wantedIds = new Set(selected.map((value) => `${publisherId}_${value}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 140)));
  const stale = existing.filter((doc) => typeof doc['id'] === 'string' && !wantedIds.has(String(doc['id'])));
  for (let offset = 0; offset < stale.length; offset += 20) {
    await firestoreBatchDeleteDocs(
      saJson,
      stale.slice(offset, offset + 20).map((doc) => ({ collectionPath, docId: String(doc['id']) }))
    );
  }
  const existingIds = new Set(existing.map((doc) => String(doc['id'] ?? '')));
  const now = Date.now();
  const missing = selected
    .map((value) => ({
      id: `${publisherId}_${value}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 140),
      publisherId,
      [fieldName]: value,
      updatedAt: now,
    }))
    .filter((doc) => !existingIds.has(doc.id));
  for (let offset = 0; offset < missing.length; offset += 20) {
    await firestoreBatchSetDocs(
      saJson,
      missing.slice(offset, offset + 20).map((doc) => ({
        collectionPath,
        docId: doc.id,
        data: doc,
      }))
    );
  }
}

async function adjustPublisherArticleCountsWorker(
  saJson: string,
  deltasByPublisher: Map<string, { importedDelta?: number; publishedDelta?: number }>,
  nowMs: number
): Promise<void> {
  for (const [publisherId, delta] of deltasByPublisher.entries()) {
    if (!publisherId || (!delta.importedDelta && !delta.publishedDelta)) continue;
    try {
      const pub = await firestoreGetDoc<PublisherRecord>(saJson, 'publishers', publisherId);
      if (!pub || !pub.id) continue;
      await firestorePatchDoc(saJson, 'publishers', publisherId, {
        ...(delta.importedDelta
          ? { importedArticleCount: Math.max(0, (pub.importedArticleCount ?? 0) + delta.importedDelta) }
          : {}),
        ...(delta.publishedDelta
          ? { publishedArticleCount: Math.max(0, (pub.publishedArticleCount ?? 0) + delta.publishedDelta) }
          : {}),
        updatedAt: nowMs,
      });
    } catch {
      // Non-blocking counter reconciliation
    }
  }
}

async function applySingleArticleDecision(params: {
  saJson: string;
  env?: WorkerEnv;
  user: VerifiedFirebaseUser;
  articleId: string;
  action:
    | 'approve_publish'
    | 'reject'
    | 'ignore'
    | 'mark_duplicate'
    | 'unpublish'
    | 'archive'
    | 'withdraw'
    | 'correct'
    | 'edit_metadata'
    | 'flag_source';
  title?: string;
  description?: string;
  categoryId?: NewsFeedCategory;
  categoryLabel?: string;
  localityIds?: string[];
  expiresAt?: number | null;
  note?: string;
  duplicateOfArticleId?: string;
}): Promise<NewsArticleRecord> {
  let existing = await firestoreGetDoc<NewsArticleRecord>(
    params.saJson,
    'newsArticles',
    params.articleId
  );
  if (!existing || !existing.id) {
    const d1Lookup = params.env ? getNewsD1(params.env) : null;
    if (d1Lookup) {
      const fromD1 = await getNewsArticleByIdD1(d1Lookup, params.articleId).catch(() => null);
      if (fromD1 && fromD1['id']) {
        existing = fromD1 as unknown as NewsArticleRecord;
      }
    }
  }
  if (!existing || !existing.id) {
    throw new PolicyError(404, `Article "${params.articleId}" not found.`);
  }

  const now = Date.now();
  const nextTitle = params.title?.trim() ? params.title.trim().slice(0, 180) : existing.title;
  const nextDesc =
    typeof params.description === 'string'
      ? params.description.trim().slice(0, 500)
      : existing.description;
  const nextCategoryId = params.categoryId ?? existing.categoryId;
  const nextCategoryLabel = formatNewsCategoryLabel(
    nextCategoryId,
    params.categoryLabel?.trim() || existing.categoryLabel
  );
  const nextLocalityIds =
    Array.isArray(params.localityIds) && params.localityIds.length > 0
      ? params.localityIds
      : existing.localityIds;

  let publishingStatus = existing.publishingStatus;
  let reviewRequired = existing.reviewRequired;
  let isWithdrawn = existing.isWithdrawn;
  let publishedAt = existing.publishedAt;
  let rejectionReason = existing.rejectionReason;
  let duplicateOf = existing.duplicateOfArticleId ?? null;
  let validationStatus = existing.validationStatus;

  if (params.action === 'approve_publish') {
    publishingStatus = 'published';
    reviewRequired = false;
    isWithdrawn = false;
    publishedAt = publishedAt ?? now;
    rejectionReason = null;
    validationStatus = 'valid';
  } else if (params.action === 'reject') {
    publishingStatus = 'rejected';
    reviewRequired = false;
    rejectionReason = params.note?.trim() || 'Rejected by moderator';
  } else if (params.action === 'ignore') {
    publishingStatus = 'archived';
    reviewRequired = false;
  } else if (params.action === 'mark_duplicate') {
    publishingStatus = 'duplicate';
    validationStatus = 'duplicate';
    reviewRequired = false;
    duplicateOf = params.duplicateOfArticleId ?? null;
  } else if (params.action === 'unpublish') {
    publishingStatus = 'unpublished';
  } else if (params.action === 'archive') {
    publishingStatus = 'archived';
  } else if (params.action === 'withdraw') {
    publishingStatus = 'withdrawn';
    isWithdrawn = true;
  } else if (params.action === 'correct') {
    publishingStatus = 'published';
    isWithdrawn = false;
  } else if (params.action === 'edit_metadata') {
    // Metadata fields updated below while preserving current publishingStatus
  }

  const updated: NewsArticleRecord = {
    ...existing,
    title: nextTitle,
    description: nextDesc,
    categoryId: nextCategoryId,
    categoryLabel: nextCategoryLabel,
    localityIds: nextLocalityIds,
    publishingStatus,
    reviewRequired,
    isWithdrawn,
    publishedAt,
    expiresAt:
      params.expiresAt !== undefined ? params.expiresAt : existing.expiresAt ?? null,
    rejectionReason,
    duplicateOfArticleId: duplicateOf,
    validationStatus,
    ...(['correct', 'edit_metadata'].includes(params.action)
      ? { revisionCount: (existing.revisionCount ?? 0) + 1 }
      : {}),
    updatedAt: now,
  };

  // Editorial edits are the common slow path. Commit the article, public projection,
  // correction record, and audit entry together to avoid several sequential REST calls.
  if (params.action === 'correct' || params.action === 'edit_metadata') {
    const docs: Array<{ collectionPath: string; docId: string; data: object }> = [
      { collectionPath: 'newsArticles', docId: updated.id, data: updated },
    ];
    if (updated.publishingStatus === 'published' && !updated.isWithdrawn) {
      const publicNews = buildPublicNewsItemFromArticle(updated);
      if (params.action === 'correct') publicNews.status = 'corrected';
      docs.push({ collectionPath: 'news', docId: updated.id, data: publicNews });
    }
    if (params.action === 'correct') {
      const corrId = `corr_${now}`;
      docs.push({
        collectionPath: `news/${updated.id}/corrections`,
        docId: corrId,
        data: {
          id: corrId,
          summary: params.note?.trim() || 'Editorial metadata correction',
          ...(updated.title !== existing.title ? { previousHeadline: existing.title } : {}),
          correctedBy: params.user.uid,
          correctedAt: now,
        },
      });
    }
    const auditId = `paud_${now}_${Math.random().toString(36).slice(2, 7)}`;
    docs.push({
      collectionPath: 'publisherAuditLogs',
      docId: auditId,
      data: {
        id: auditId,
        actorId: params.user.uid,
        actorRole: params.user.role === 'admin' ? 'admin' : 'moderator',
        action: `article_${params.action}`,
        targetType: 'article',
        targetId: updated.id,
        publisherId: updated.publisherId,
        details: (params.note?.trim() || `${params.action}: ${updated.title}`).slice(0, 500),
        createdAt: now,
      },
    });
    await firestoreBatchSetDocs(params.saJson, docs);
    const d1 = params.env ? getNewsD1(params.env) : null;
    if (d1) {
      await upsertNewsArticleD1(d1, updated as unknown as Record<string, unknown>).catch((err) => {
        console.warn('[d1-sync] news_articles upsert failed in applySingleArticleDecision:', updated.id, err instanceof Error ? err.message : err);
        throw new PolicyError(502, `Saved in Firestore, but Cloudflare D1 sync failed for news_articles/${updated.id}: ${err instanceof Error ? err.message : String(err)}`);
      });
      if (updated.publishingStatus === 'published' && !updated.isWithdrawn) {
        await upsertPublishedNewsD1(
          d1,
          buildPublicNewsItemFromArticle(updated) as unknown as Record<string, unknown>
        ).catch((err) => {
          console.warn('[d1-sync] news_published upsert failed in applySingleArticleDecision:', updated.id, err instanceof Error ? err.message : err);
          throw new PolicyError(502, `Saved in Firestore, but Cloudflare D1 sync failed for news_published/${updated.id}: ${err instanceof Error ? err.message : String(err)}`);
        });
      }
    }
    return updated;
  }

  await firestoreSetDoc(params.saJson, 'newsArticles', updated.id, updated);
  const d1 = params.env ? getNewsD1(params.env) : null;
  if (d1) {
    await upsertNewsArticleD1(d1, updated as unknown as Record<string, unknown>).catch((err) => {
      console.warn('[d1-sync] news_articles upsert failed in applySingleArticleDecision:', updated.id, err instanceof Error ? err.message : err);
      throw new PolicyError(502, `Saved in Firestore, but Cloudflare D1 sync failed for news_articles/${updated.id}: ${err instanceof Error ? err.message : String(err)}`);
    });
  }

  if (updated.publishingStatus === 'published' && !updated.isWithdrawn) {
    const publicNews = buildPublicNewsItemFromArticle(updated);
    await firestoreSetDoc(params.saJson, 'news', updated.id, publicNews);
    if (d1) {
      await upsertPublishedNewsD1(d1, publicNews as unknown as Record<string, unknown>).catch((err) => {
        console.warn('[d1-sync] news_published upsert failed in applySingleArticleDecision:', updated.id, err instanceof Error ? err.message : err);
        throw new PolicyError(502, `Saved in Firestore, but Cloudflare D1 sync failed for news_published/${updated.id}: ${err instanceof Error ? err.message : String(err)}`);
      });
    }
  } else if (
    params.action === 'unpublish' ||
    params.action === 'archive' ||
    params.action === 'withdraw' ||
    params.action === 'reject' ||
    params.action === 'mark_duplicate'
  ) {
    await firestorePatchDoc(params.saJson, 'news', updated.id, {
      status: 'removed',
      isWithdrawn: updated.isWithdrawn,
      updatedAt: now,
    }).catch(() => undefined);
    if (d1) {
      await upsertPublishedNewsD1(d1, {
        ...buildPublicNewsItemFromArticle(updated),
        status: 'removed',
        isWithdrawn: updated.isWithdrawn,
        updatedAt: now,
      } as unknown as Record<string, unknown>).catch((err) => {
        console.warn('[d1-sync] news_published removal failed in applySingleArticleDecision:', updated.id, err instanceof Error ? err.message : err);
        throw new PolicyError(502, `Removed in Firestore, but Cloudflare D1 sync failed for news_published/${updated.id}: ${err instanceof Error ? err.message : String(err)}`);
      });
    }
    await firestorePatchDoc(
      params.saJson,
      'localityAlerts',
      getDeterministicPublisherAlertId(updated.id),
      { active: false }
    ).catch(() => undefined);
  }

  if (params.action === 'withdraw' || params.action === 'flag_source') {
    const pub = await firestoreGetDoc<PublisherRecord>(
      params.saJson,
      'publishers',
      existing.publisherId
    );
    if (pub) {
      const prevMetrics = pub.qualityMetrics ?? {
        feedAvailabilityPct: 100,
        invalidArticlePct: 0,
        duplicateArticlePct: 0,
        brokenUrlPct: 0,
        malformedArticlePct: 0,
        correctionWithdrawalCount: 0,
        moderationIncidentsCount: 0,
      };
      await firestorePatchDoc(params.saJson, 'publishers', pub.id, {
        qualityMetrics: {
          ...prevMetrics,
          correctionWithdrawalCount:
            params.action === 'withdraw'
              ? prevMetrics.correctionWithdrawalCount + 1
              : prevMetrics.correctionWithdrawalCount,
          moderationIncidentsCount:
            params.action === 'flag_source'
              ? prevMetrics.moderationIncidentsCount + 1
              : prevMetrics.moderationIncidentsCount,
        },
        updatedAt: now,
      });
    }
  }

  const wasPublished = existing.publishingStatus === 'published' && !existing.isWithdrawn;
  const isNowPublished = updated.publishingStatus === 'published' && !updated.isWithdrawn;
  if (wasPublished !== isNowPublished && existing.publisherId) {
    await adjustPublisherArticleCountsWorker(
      params.saJson,
      new Map([[existing.publisherId, { publishedDelta: isNowPublished ? 1 : -1 }]]),
      now
    );
  }

  await recordPublisherAuditLog(params.saJson, {
    actorId: params.user.uid,
    actorRole: params.user.role === 'admin' ? 'admin' : 'moderator',
    action: `article_${params.action}`,
    targetType: 'article',
    targetId: updated.id,
    publisherId: updated.publisherId,
    details: params.note?.trim() || `${params.action}: ${updated.title}`,
  });

  return updated;
}

export async function handleNewsAdminRoutes(params: {
  request: Request;
  env: WorkerEnv;
  user: VerifiedFirebaseUser;
  pathname: string;
  respond: JsonResponder;
}): Promise<Response | null> {
  const { request, env, user, pathname, respond } = params;
  if (!pathname.startsWith('/v1/admin/news/')) {
    return null;
  }

  // Enforce staff authorization before touching service configuration or URLs
  requireStaff(user);

  // ── Source Discovery & Test (No Service Account required purely to probe URLs) ─
  const resolveEffectiveRespectRobotsTxt = async (explicit?: boolean): Promise<boolean> => {
    if (typeof explicit === 'boolean') return explicit;
    try {
      const cred = resolveFirestoreCredential(env, request);
      const settings = await getPublishingSettings(cred, { kv: env.RATE_LIMIT_KV });
      return settings.respectRobotsTxt;
    } catch {
      return true;
    }
  };

  if (request.method === 'POST' && pathname === '/v1/admin/news/sources/discover') {
    const body = await parseJson<{ websiteUrl?: string; respectRobotsTxt?: boolean }>(request);
    if (!body.websiteUrl) {
      throw new PolicyError(400, 'websiteUrl is required.');
    }
    const respectRobotsTxt = await resolveEffectiveRespectRobotsTxt(body.respectRobotsTxt);
    const discovered = await discoverPublisherSources({
      websiteUrl: body.websiteUrl,
      respectRobotsTxt,
      userAgent: env.NEWS_BOT_USER_AGENT,
    });
    return respond(200, discovered);
  }

  if (request.method === 'POST' && pathname === '/v1/admin/news/sources/test') {
    const body = await parseJson<{
      feedUrl?: string;
      sourceType?: WorkerSourceType;
      youtubeMode?: boolean;
      adapterConfig?: SourceAdapterConfigInput;
      respectRobotsTxt?: boolean;
    }>(request);
    if (!body.feedUrl) {
      throw new PolicyError(400, 'feedUrl is required.');
    }
    const respectRobotsTxt = await resolveEffectiveRespectRobotsTxt(body.respectRobotsTxt);
    const result = await testExternalNewsSource({
      feedUrl: body.feedUrl,
      sourceType: body.sourceType,
      youtubeMode: Boolean(body.youtubeMode),
      adapter: body.adapterConfig,
      respectRobotsTxt,
      userAgent: env.NEWS_BOT_USER_AGENT,
    });
    const enrichedSamples = result.samples.map((sample) => {
      const detected = detectGoaLocalitiesForNews({
        title: sample.title,
        description: sample.description,
        url: sample.canonicalUrl || sample.originalUrl,
        categoryRaw: sample.categoryRaw,
        keywordsRaw: sample.keywordsRaw,
      });
      const detectedCat = detectNewsCategoryForNews({
        title: sample.title,
        description: sample.description,
        url: sample.canonicalUrl || sample.originalUrl,
        categoryRaw: sample.categoryRaw,
        keywordsRaw: sample.keywordsRaw,
      });
      return {
        ...sample,
        suggestedLocalityIds: detected.localityIds,
        suggestedLocalityNames: detected.matchedNames,
        matchedLocalityKeywords: detected.matchedKeywords,
        suggestedCategoryId: detectedCat.categoryId,
        suggestedCategoryLabel: detectedCat.categoryLabel,
        matchedCategoryKeywords: detectedCat.matchedKeywords,
      };
    });
    return respond(200, { ...result, samples: enrichedSamples });
  }

  // Enforce Admin-only routes before inspecting Service Account secret
  const isAdminOnlyRoute =
    (request.method === 'POST' && pathname === '/v1/admin/news/publishers') ||
    (request.method === 'POST' && pathname === '/v1/admin/news/publisher-types') ||
    (request.method === 'POST' && pathname === '/v1/admin/news/content-types') ||
    (request.method === 'POST' && pathname === '/v1/admin/news/sources') ||
    (request.method === 'PATCH' && pathname === '/v1/admin/news/settings') ||
    (request.method === 'POST' && pathname === '/v1/admin/news/categories') ||
    (request.method === 'POST' && pathname === '/v1/admin/news/sync-due') ||
    (request.method === 'DELETE' && /^\/v1\/admin\/news\/publishers\/[^/]+\/permanent$/.test(pathname)) ||
    /^\/v1\/admin\/news\/publishers\/[^/]+(\/(verify|publishing-config))?$/.test(pathname) ||
    /^\/v1\/admin\/news\/publishers\/[^/]+\/verifications$/.test(pathname) ||
    /^\/v1\/admin\/news\/sources\/[^/]+(\/sync)?$/.test(pathname);
  if (isAdminOnlyRoute && request.method !== 'GET') {
    requireAdmin(user);
  }

  // Use Service Account when configured; otherwise use the verified staff member's Firebase ID Token
  const saJson = resolveFirestoreCredential(env, request);
  const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const session = new FirestoreRequestSession(saJson, { requestId });
  const PUBLISHER_TYPES_CACHE_KEY = 'publisherTypes:all';
  const CONTENT_TYPES_CACHE_KEY = 'contentTypes:all';
  const NEWS_CATEGORIES_CACHE_KEY = 'newsCategories:all';

  const loadPublisherTypesCached = async (): Promise<PublisherTypeRecord[]> =>
    getCachedSharedReference<PublisherTypeRecord[]>({
      cacheKey: PUBLISHER_TYPES_CACHE_KEY,
      ttlMs: 10 * 60_000,
      kv: env.RATE_LIMIT_KV,
      session,
      loader: async () => {
        const configured = await session.listCollection<PublisherTypeRecord>('publisherTypes', 200);
        const byId = new Map(DEFAULT_PUBLISHER_TYPES.map((type) => [type.id, type]));
        for (const type of configured) byId.set(type.id, type);
        return [...byId.values()].filter((type) => type.isActive !== false);
      },
    });

  // ── Publishers Collection ─────────────────────────────────────────────────
  if (request.method === 'GET' && pathname === '/v1/admin/news/publisher-types') {
    requireStaff(user);
    return respond(200, {
      types: await loadPublisherTypesCached(),
    });
  }

  if (request.method === 'POST' && pathname === '/v1/admin/news/publisher-types') {
    requireAdmin(user);
    const body = await parseJson<{ label?: string; id?: string }>(request);
    const label = body.label?.trim().replace(/\s+/g, ' ').slice(0, 80) ?? '';
    if (label.length < 2) throw new PolicyError(400, 'Publisher type label must be at least 2 characters.');
    const id = (body.id?.trim() || label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''))
      .slice(0, 60);
    if (!id) throw new PolicyError(400, 'A valid publisher type id could not be generated.');
    const existing = await session.getDoc<PublisherTypeRecord>('publisherTypes', id);
    if (existing?.isActive !== false) throw new PolicyError(409, 'That publisher type already exists.');
    const now = Date.now();
    const type: PublisherTypeRecord = {
      id,
      label,
      isActive: true,
      isSystem: false,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    await session.setDoc('publisherTypes', id, type);
    await invalidateSharedReferenceCache(PUBLISHER_TYPES_CACHE_KEY, env.RATE_LIMIT_KV);
    await recordPublisherAuditLog(saJson, {
      actorId: user.uid,
      actorRole: 'admin',
      action: 'publisher_type_created',
      targetType: 'settings',
      targetId: id,
      publisherId: null,
      details: `Created publisher type "${label}"`,
    }, session);
    return respond(201, { type });
  }

  if (request.method === 'GET' && pathname === '/v1/admin/news/content-types') {
    requireStaff(user);
    const types = await getCachedSharedReference<PublisherTypeRecord[]>({
      cacheKey: CONTENT_TYPES_CACHE_KEY,
      ttlMs: 10 * 60_000,
      kv: env.RATE_LIMIT_KV,
      session,
      loader: async () => {
        const configured = await session.listCollection<PublisherTypeRecord>('contentTypes', 200);
        const byId = new Map(DEFAULT_PUBLISHER_CONTENT_TYPES.map((type) => [type.id, type]));
        for (const type of configured) byId.set(type.id, type);
        return [...byId.values()].filter((type) => type.isActive !== false);
      },
    });
    return respond(200, { types });
  }

  if (request.method === 'POST' && pathname === '/v1/admin/news/content-types') {
    requireAdmin(user);
    const body = await parseJson<{ label?: string; id?: string }>(request);
    const label = body.label?.trim().replace(/\s+/g, ' ').slice(0, 80) ?? '';
    if (label.length < 2) throw new PolicyError(400, 'Content type label must be at least 2 characters.');
    const id = (body.id?.trim() || label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')).slice(0, 60);
    if (!id) throw new PolicyError(400, 'A valid content type id could not be generated.');
    const existing = await session.getDoc<PublisherTypeRecord>('contentTypes', id);
    if (existing?.isActive !== false) throw new PolicyError(409, 'That content type already exists.');
    const now = Date.now();
    const type: PublisherTypeRecord = { id, label, isActive: true, isSystem: false, createdAt: existing?.createdAt ?? now, updatedAt: now };
    await session.setDoc('contentTypes', id, type);
    await invalidateSharedReferenceCache(CONTENT_TYPES_CACHE_KEY, env.RATE_LIMIT_KV);
    await recordPublisherAuditLog(saJson, {
      actorId: user.uid, actorRole: 'admin', action: 'content_type_created', targetType: 'settings',
      targetId: id, publisherId: null, details: `Created content type "${label}"`,
    }, session);
    return respond(201, { type });
  }

  if (request.method === 'GET' && pathname === '/v1/admin/news/publishers') {
    requireStaff(user);
    const publishers = await session.listCollection<PublisherRecord>('publishers', 200);
    publishers.sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));
    return respond(200, { publishers });
  }

  if (request.method === 'POST' && pathname === '/v1/admin/news/publishers') {
    requireAdmin(user);
    const body = await parseJson<{
      name?: string;
      websiteUrl?: string;
      logoUrl?: string | null;
      description?: string;
      country?: string;
      stateId?: string;
      districtIds?: string[];
      contactEmail?: string | null;
      contactPhone?: string | null;
      type?: string;
      allowedCategories?: string[];
      allowedLocalities?: string[];
      languages?: string[];
      supportedContentTypes?: string[];
      supportedContentFormats?: string[];
      verificationEvidenceUrls?: string[];
    }>(request);

    const name = body.name?.trim() ?? '';
    if (name.length < 2) {
      throw new PolicyError(400, 'Publisher name must be at least 2 characters.');
    }
    const websiteUrl = assertSafeExternalUrl(body.websiteUrl ?? '').toString();
    const logoUrl = body.logoUrl?.trim() ? assertSafeExternalUrl(body.logoUrl).toString() : null;
    const publisherType = body.type?.trim() || 'news_agency';
    const configuredTypes = await loadPublisherTypesCached();
    if (!configuredTypes.some((type) => type.id === publisherType)) {
      throw new PolicyError(400, 'Select an active publisher type.');
    }
    const verificationEvidenceUrls = (body.verificationEvidenceUrls ?? [])
      .slice(0, 10)
      .map((url) => assertSafeExternalUrl(url).toString());
    const now = Date.now();
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 28);
    const id = `pub_${slug || 'news'}_${now}`;

    // Always default new publishers to unverified + REVIEW_REQUIRED + autoPublishEnabled=false
    const created: PublisherRecord = {
      id,
      name,
      type: publisherType,
      logoUrl,
      bio: (body.description ?? '').trim().slice(0, 500),
      description: (body.description ?? '').trim().slice(0, 1000),
      websiteUrl,
      country: body.country?.trim() || 'India',
      stateId: body.stateId?.trim() || 'loc_in_ga',
      districtIds: Array.isArray(body.districtIds) ? body.districtIds : [],
      contactEmail: body.contactEmail?.trim() || null,
      contactPhone: body.contactPhone?.trim() || null,
      approvedLocalityIds:
        Array.isArray(body.allowedLocalities) && body.allowedLocalities.length > 0
          ? body.allowedLocalities
          : ['loc_in_ga'],
      ownerUserIds: [],
      rssFeedUrl: null,
      rssApproved: false,
      isVerified: false,
      status: 'pending',
      verificationStatus: 'unverified',
      trustLevel: 'UNVERIFIED',
      trustScore: 0,
      publishingMode: 'REVIEW_REQUIRED',
      autoPublishEnabled: false,
      maxArticlesPerSync: 20,
      allowedCategories:
        Array.isArray(body.allowedCategories) && body.allowedCategories.length > 0
          ? body.allowedCategories
          : ['goa_news', 'local_news'],
      allowedLocalities:
        Array.isArray(body.allowedLocalities) && body.allowedLocalities.length > 0
          ? body.allowedLocalities
          : ['loc_in_ga'],
      languages: Array.from(new Set((body.languages ?? ['en']).map((value) => value.trim()).filter(Boolean))).slice(0, 10),
      supportedContentTypes: Array.from(new Set((body.supportedContentTypes ?? ['news']).map((value) => value.trim()).filter(Boolean))).slice(0, 20),
      supportedContentFormats: Array.from(new Set((body.supportedContentFormats ?? ['articles']).map((value) => value.trim()).filter(Boolean))).slice(0, 20),
      verificationEvidenceUrls,
      connectedSourcesCount: 0,
      importedArticleCount: 0,
      publishedArticleCount: 0,
      lastSuccessfulSyncAt: null,
      lastAttemptedSyncAt: null,
      qualityMetrics: {
        feedAvailabilityPct: 100,
        invalidArticlePct: 0,
        duplicateArticlePct: 0,
        brokenUrlPct: 0,
        malformedArticlePct: 0,
        correctionWithdrawalCount: 0,
        moderationIncidentsCount: 0,
      },
      approvedBy: null,
      approvedAt: null,
      lastReviewedAt: now,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };

    await firestoreSetDoc(saJson, 'publishers', id, created);
    await syncPublisherDimensionDocs(saJson, id, 'publisherCategories', 'categoryId', created.allowedCategories ?? []);
    await syncPublisherDimensionDocs(saJson, id, 'publisherLocations', 'localityId', created.allowedLocalities ?? []);
    await recordPublisherAuditLog(saJson, {
      actorId: user.uid,
      actorRole: 'admin',
      action: 'publisher_created',
      targetType: 'publisher',
      targetId: id,
      publisherId: id,
      details: `Created publisher "${created.name}" (${created.websiteUrl}) with REVIEW_REQUIRED default`,
    });
    return respond(201, { publisher: created });
  }

  const publisherContentMatch = /^\/v1\/admin\/news\/publishers\/([^/]+)\/content$/.exec(pathname);
  if (publisherContentMatch && request.method === 'GET') {
    requireStaff(user);
    const publisherId = decodeURIComponent(publisherContentMatch[1]!);
    const items = await firestoreQueryByField<NewsArticleRecord>(saJson, 'newsArticles', 'publisherId', publisherId, 100);
    items.sort((a, b) => (b.importedAt ?? 0) - (a.importedAt ?? 0));
    return respond(200, { items });
  }

  const publisherVerificationsMatch = /^\/v1\/admin\/news\/publishers\/([^/]+)\/verifications$/.exec(pathname);
  if (publisherVerificationsMatch && request.method === 'GET') {
    requireAdmin(user);
    const publisherId = decodeURIComponent(publisherVerificationsMatch[1]!);
    const items = await firestoreQueryByField<Record<string, unknown>>(
      saJson,
      'publisherVerifications',
      'publisherId',
      publisherId,
      100
    );
    items.sort((a, b) => Number(b['reviewedAt'] ?? 0) - Number(a['reviewedAt'] ?? 0));
    return respond(200, { items });
  }

  if (publisherVerificationsMatch && request.method === 'POST') {
    requireAdmin(user);
    const publisherId = decodeURIComponent(publisherVerificationsMatch[1]!);
    const publisher = await firestoreGetDoc<PublisherRecord>(saJson, 'publishers', publisherId);
    if (!publisher?.id) throw new PolicyError(404, 'Publisher not found.');
    const body = await parseJson<{
      verificationType?: 'publisher_identity' | 'publisher_authorization' | 'source_authenticity' | 'content_authenticity';
      verificationStatus?: PublisherVerificationStatus;
      targetId?: string;
      evidenceUrl?: string;
      note?: string;
    }>(request);
    const verificationTypes = ['publisher_identity', 'publisher_authorization', 'source_authenticity', 'content_authenticity'];
    const statuses: PublisherVerificationStatus[] = ['unverified', 'pending', 'in_progress', 'verified', 'rejected', 'suspended'];
    if (!body.verificationType || !verificationTypes.includes(body.verificationType)) {
      throw new PolicyError(400, 'Select a supported verification track.');
    }
    const verificationStatus = body.verificationStatus ?? 'pending';
    if (!statuses.includes(verificationStatus)) throw new PolicyError(400, 'Invalid verification status.');
    const needsTarget = body.verificationType === 'source_authenticity' || body.verificationType === 'content_authenticity' ||
      (body.verificationType === 'publisher_authorization' && verificationStatus === 'verified');
    const targetId = body.targetId?.trim() || '';
    if (needsTarget && !targetId) throw new PolicyError(400, 'Source or article ID is required for this verification track.');
    const evidenceUrl = body.evidenceUrl?.trim()
      ? assertSafeExternalUrl(body.evidenceUrl.trim()).toString()
      : null;
    if (body.verificationType === 'source_authenticity') {
      const source = await firestoreGetDoc<PublisherSourceRecord>(saJson, 'publisherSources', targetId);
      if (!source || source.publisherId !== publisherId) throw new PolicyError(404, 'Publisher source not found.');
      await firestorePatchDoc(saJson, 'publisherSources', source.id, {
        verificationStatus,
        verificationEvidenceUrl: evidenceUrl,
        updatedAt: Date.now(),
      });
    }
    if (body.verificationType === 'content_authenticity') {
      const article = await firestoreGetDoc<NewsArticleRecord>(saJson, 'newsArticles', targetId);
      if (!article || article.publisherId !== publisherId) throw new PolicyError(404, 'Publisher article not found.');
    }
    let authorizedOwnerUserIds = publisher.ownerUserIds ?? [];
    if (body.verificationType === 'publisher_authorization' && targetId) {
      if (targetId === user.uid && verificationStatus === 'verified') {
        throw new PolicyError(400, 'A reviewer cannot self-authorize a publisher account.');
      }
      const targetUser = await firestoreGetDoc<Record<string, unknown>>(saJson, 'users', targetId);
      if (!targetUser?.id || targetUser['accountStatus'] === 'suspended' || targetUser['accountStatus'] === 'deleted') {
        throw new PolicyError(404, 'Authorized Firebase user was not found or is inactive.');
      }
      if (verificationStatus === 'verified') {
        if (!evidenceUrl) throw new PolicyError(400, 'Authorization evidence URL is required before approval.');
        authorizedOwnerUserIds = Array.from(new Set([...authorizedOwnerUserIds, targetId]));
      } else if (verificationStatus === 'rejected' || verificationStatus === 'suspended') {
        authorizedOwnerUserIds = authorizedOwnerUserIds.filter((uid) => uid !== targetId);
      }
    }
    const now = Date.now();
    const id = `pver_${now}_${crypto.randomUUID().slice(0, 6)}`;
    const verification = {
      id,
      publisherId,
      verificationType: body.verificationType,
      verificationStatus,
      ...(targetId ? { targetId } : {}),
      evidenceUrl,
      note: body.note?.trim().slice(0, 500) ?? '',
      reviewerUid: user.uid,
      reviewerEmail: user.email,
      reviewedAt: now,
    };
    await firestoreSetDoc(saJson, 'publisherVerifications', id, verification);
    await firestorePatchDoc(saJson, 'publishers', publisherId, {
      verificationTracks: {
        ...(publisher.verificationTracks ?? {}),
        [body.verificationType]: verificationStatus,
      },
      ...(body.verificationType === 'publisher_authorization' && targetId
        ? { ownerUserIds: authorizedOwnerUserIds }
        : {}),
      ...(body.verificationType === 'publisher_identity' && evidenceUrl
        ? { verificationEvidenceUrls: Array.from(new Set([...(publisher.verificationEvidenceUrls ?? []), evidenceUrl])) }
        : {}),
      updatedAt: now,
    });
    await recordPublisherAuditLog(saJson, {
      actorId: user.uid,
      actorRole: 'admin',
      action: 'publisher_verification_recorded',
      targetType: body.verificationType === 'source_authenticity' ? 'source' : 'publisher',
      targetId: targetId || publisherId,
      publisherId,
      details: `${body.verificationType}=${verificationStatus}. ${verification.note}`.trim(),
    });
    return respond(201, { verification });
  }

  const pubVerifyMatch = /^\/v1\/admin\/news\/publishers\/([^/]+)\/verify$/.exec(pathname);
  if (request.method === 'POST' && pubVerifyMatch) {
    requireAdmin(user);
    const pubId = decodeURIComponent(pubVerifyMatch[1]!);
    const pub = await session.getDoc<PublisherRecord>('publishers', pubId);
    if (!pub || !pub.id) throw new PolicyError(404, 'Publisher not found.');

    const body = await parseJson<{
      verificationStatus?: PublisherVerificationStatus;
      trustLevel?: PublisherTrustLevel;
      reason?: string;
      evidenceUrl?: string;
    }>(request);

    const verificationStatus: PublisherVerificationStatus =
      body.verificationStatus ?? pub.verificationStatus ?? 'unverified';
    const trustLevel: PublisherTrustLevel =
      body.trustLevel ?? pub.trustLevel ?? 'UNVERIFIED';
    const now = Date.now();
    const isVerified = verificationStatus === 'verified';
    const isSuspended = trustLevel === 'SUSPENDED' || verificationStatus === 'suspended';
    const evidenceUrl = body.evidenceUrl?.trim()
      ? assertSafeExternalUrl(body.evidenceUrl.trim()).toString()
      : null;

    const patch: Record<string, unknown> = {
      verificationStatus,
      trustLevel,
      isVerified,
      status: isSuspended ? 'suspended' : isVerified ? 'active' : pub.status,
      approvedBy: isVerified ? user.uid : pub.approvedBy ?? null,
      approvedAt: isVerified ? now : pub.approvedAt ?? null,
      lastReviewedAt: now,
      updatedAt: now,
      ...(evidenceUrl
        ? { verificationEvidenceUrls: Array.from(new Set([...(pub.verificationEvidenceUrls ?? []), evidenceUrl])) }
        : {}),
    };

    // Downgrading / suspending immediately revokes auto-publish privilege
    if (isSuspended || !isVerified) {
      patch.autoPublishEnabled = false;
      if (pub.publishingMode === 'AUTO_PUBLISH') {
        patch.publishingMode = 'REVIEW_REQUIRED';
      }
    }

    await session.patchDoc('publishers', pubId, patch);
    await recordPublisherAuditLog(saJson, {
      actorId: user.uid,
      actorRole: 'admin',
      action: 'publisher_verification_updated',
      targetType: 'publisher',
      targetId: pubId,
      publisherId: pubId,
      details: `verification=${verificationStatus}, trust=${trustLevel}. ${body.reason ?? ''}`.trim(),
    }, session);
    const verificationId = `pver_${now}_${crypto.randomUUID().slice(0, 6)}`;
    await session.setDoc('publisherVerifications', verificationId, {
      id: verificationId,
      publisherId: pubId,
      verificationType: 'publisher_identity',
      verificationStatus,
      evidenceUrl,
      note: body.reason?.trim().slice(0, 500) ?? '',
      reviewerUid: user.uid,
      reviewerEmail: user.email,
      reviewedAt: now,
    });
    const updated = { ...pub, ...patch } as PublisherRecord;
    return respond(200, { publisher: updated });
  }

  const pubConfigMatch = /^\/v1\/admin\/news\/publishers\/([^/]+)\/publishing-config$/.exec(pathname);
  if (request.method === 'POST' && pubConfigMatch) {
    requireAdmin(user);
    const pubId = decodeURIComponent(pubConfigMatch[1]!);
    const pub = await session.getDoc<PublisherRecord>('publishers', pubId);
    if (!pub || !pub.id) throw new PolicyError(404, 'Publisher not found.');

    const body = await parseJson<{
      publishingMode?: PublishingMode;
      autoPublishEnabled?: boolean;
      maxArticlesPerSync?: number;
      allowedCategories?: string[];
      allowedLocalities?: string[];
      isActive?: boolean;
      note?: string;
    }>(request);

    const nextMode: PublishingMode = body.publishingMode ?? pub.publishingMode ?? 'REVIEW_REQUIRED';
    const wantsAuto =
      nextMode === 'AUTO_PUBLISH' && body.autoPublishEnabled !== false;

    const currentVerStatus =
      pub.verificationStatus ?? (pub.isVerified ? 'verified' : 'unverified');
    const currentTrust = pub.trustLevel ?? 'UNVERIFIED';

    if (wantsAuto) {
      if (currentTrust === 'SUSPENDED' || pub.status === 'suspended') {
        throw new PolicyError(400, 'Cannot enable AUTO_PUBLISH while publisher is SUSPENDED.');
      }
      if (currentVerStatus !== 'verified' || (currentTrust !== 'VERIFIED' && currentTrust !== 'TRUSTED')) {
        throw new PolicyError(
          400,
          'Publisher must be explicitly VERIFIED (VERIFIED or TRUSTED level) before AUTO_PUBLISH can be enabled.'
        );
      }
    }

    const now = Date.now();
    const maxArticlesPerSync = Math.min(
      100,
      Math.max(1, Number(body.maxArticlesPerSync ?? pub.maxArticlesPerSync ?? 20))
    );
    const patch: Record<string, unknown> = {
      publishingMode: nextMode,
      autoPublishEnabled: wantsAuto,
      rssApproved: wantsAuto || pub.rssApproved,
      maxArticlesPerSync,
      allowedCategories: body.allowedCategories ?? pub.allowedCategories ?? ['goa_news'],
      allowedLocalities: body.allowedLocalities ?? pub.allowedLocalities ?? ['loc_in_ga'],
      approvedLocalityIds: body.allowedLocalities ?? pub.approvedLocalityIds ?? ['loc_in_ga'],
      ...(typeof body.isActive === 'boolean'
        ? {
            isActive: body.isActive,
            status: body.isActive ? 'active' : 'suspended',
          }
        : {}),
      lastReviewedAt: now,
      updatedAt: now,
    };

    await session.patchDoc('publishers', pubId, patch);
    if (Array.isArray(body.allowedCategories)) {
      await syncPublisherDimensionDocs(
        saJson,
        pubId,
        'publisherCategories',
        'categoryId',
        body.allowedCategories
      );
    }
    if (Array.isArray(body.allowedLocalities)) {
      await syncPublisherDimensionDocs(
        saJson,
        pubId,
        'publisherLocations',
        'localityId',
        body.allowedLocalities
      );
    }
    await recordPublisherAuditLog(saJson, {
      actorId: user.uid,
      actorRole: 'admin',
      action: 'publisher_publishing_config_updated',
      targetType: 'publisher',
      targetId: pubId,
      publisherId: pubId,
      details: `mode=${nextMode}, autoPublish=${wantsAuto}, maxPerSync=${maxArticlesPerSync}. ${body.note ?? ''}`.trim(),
    }, session);
    const updated = { ...pub, ...patch } as PublisherRecord;
    return respond(200, { publisher: updated });
  }

  const pubIdMatch = /^\/v1\/admin\/news\/publishers\/([^/]+)$/.exec(pathname);
  if (pubIdMatch && request.method === 'PATCH') {
    requireAdmin(user);
    const pubId = decodeURIComponent(pubIdMatch[1]!);
    const pub = await session.getDoc<PublisherRecord>('publishers', pubId);
    if (!pub || !pub.id) throw new PolicyError(404, 'Publisher not found.');

    const body = await parseJson<{
      name?: string;
      websiteUrl?: string;
      logoUrl?: string | null;
      description?: string;
      type?: PublisherRecord['type'];
      country?: string;
      stateId?: string;
      districtIds?: string[];
      contactEmail?: string | null;
      contactPhone?: string | null;
      isActive?: boolean;
      allowedCategories?: string[];
      allowedLocalities?: string[];
      languages?: string[];
      supportedContentTypes?: string[];
      supportedContentFormats?: string[];
      verificationEvidenceUrls?: string[];
    }>(request);

    if (body.type) {
      const configuredTypes = await loadPublisherTypesCached();
      if (!configuredTypes.some((type) => type.id === body.type)) {
        throw new PolicyError(400, 'Select an active publisher type.');
      }
    }

    const now = Date.now();
    const patch: Record<string, unknown> = {
      updatedAt: now,
      ...(body.name ? { name: body.name.trim().slice(0, 120) } : {}),
      ...(body.websiteUrl ? { websiteUrl: assertSafeExternalUrl(body.websiteUrl).toString() } : {}),
      ...(body.logoUrl !== undefined
        ? { logoUrl: body.logoUrl ? assertSafeExternalUrl(body.logoUrl).toString() : null }
        : {}),
      ...(typeof body.description === 'string'
        ? { description: body.description.trim().slice(0, 1000), bio: body.description.trim().slice(0, 500) }
        : {}),
      ...(body.type ? { type: body.type } : {}),
      ...(body.country ? { country: body.country.trim() } : {}),
      ...(body.stateId ? { stateId: body.stateId.trim() } : {}),
      ...(Array.isArray(body.districtIds) ? { districtIds: body.districtIds } : {}),
      ...(body.contactEmail !== undefined ? { contactEmail: body.contactEmail } : {}),
      ...(body.contactPhone !== undefined ? { contactPhone: body.contactPhone } : {}),
      ...(Array.isArray(body.allowedCategories) ? { allowedCategories: body.allowedCategories } : {}),
      ...(Array.isArray(body.allowedLocalities)
        ? { allowedLocalities: body.allowedLocalities, approvedLocalityIds: body.allowedLocalities }
        : {}),
      ...(Array.isArray(body.languages) ? { languages: body.languages.slice(0, 10) } : {}),
      ...(Array.isArray(body.supportedContentTypes)
        ? { supportedContentTypes: body.supportedContentTypes.slice(0, 20) }
        : {}),
      ...(Array.isArray(body.supportedContentFormats)
        ? { supportedContentFormats: body.supportedContentFormats.slice(0, 20) }
        : {}),
      ...(Array.isArray(body.verificationEvidenceUrls)
        ? { verificationEvidenceUrls: body.verificationEvidenceUrls.slice(0, 10).map((url) => assertSafeExternalUrl(url).toString()) }
        : {}),
      ...(typeof body.isActive === 'boolean'
        ? {
            isActive: body.isActive,
            ...(body.isActive ? {} : { autoPublishEnabled: false, status: 'suspended' }),
          }
        : {}),
    };

    await session.patchDoc('publishers', pubId, patch);
    if (Array.isArray(body.allowedCategories)) {
      await syncPublisherDimensionDocs(
        saJson,
        pubId,
        'publisherCategories',
        'categoryId',
        body.allowedCategories
      );
    }
    if (Array.isArray(body.allowedLocalities)) {
      await syncPublisherDimensionDocs(
        saJson,
        pubId,
        'publisherLocations',
        'localityId',
        body.allowedLocalities
      );
    }
    await recordPublisherAuditLog(saJson, {
      actorId: user.uid,
      actorRole: 'admin',
      action: 'publisher_edited',
      targetType: 'publisher',
      targetId: pubId,
      publisherId: pubId,
      details: `Updated metadata/scope for publisher "${pub.name}"`,
    }, session);
    const updated = { ...pub, ...patch } as PublisherRecord;
    return respond(200, { publisher: updated });
  }

  const permanentPubDeleteMatch = /^\/v1\/admin\/news\/publishers\/([^/]+)\/permanent$/.exec(pathname);
  if (permanentPubDeleteMatch && request.method === 'DELETE') {
    requireAdmin(user);
    const pubId = decodeURIComponent(permanentPubDeleteMatch[1]!);
    const pub = await firestoreGetDoc<PublisherRecord>(saJson, 'publishers', pubId);
    if (!pub?.id) throw new PolicyError(404, 'Publisher not found.');

    const sources = await firestoreQueryByField<PublisherSourceRecord>(
      saJson,
      'publisherSources',
      'publisherId',
      pubId,
      300
    );
    if (sources.length >= 300) {
      throw new PolicyError(
        409,
        'Publisher has a large source history. Disconnect it first and ask an administrator to review source cleanup.'
      );
    }

    for (let offset = 0; offset < sources.length; offset += 20) {
      await firestoreBatchDeleteDocs(
        saJson,
        sources.slice(offset, offset + 20).map((source) => ({
          collectionPath: 'publisherSources',
          docId: source.id,
        }))
      );
    }
    await firestoreBatchDeleteDocs(saJson, [{ collectionPath: 'publishers', docId: pubId }]);
    await recordPublisherAuditLog(saJson, {
      actorId: user.uid,
      actorRole: 'admin',
      action: 'publisher_deleted',
      targetType: 'publisher',
      targetId: pubId,
      publisherId: pubId,
      details: `Permanently deleted publisher "${pub.name}" and ${sources.length} source(s); imported article history was preserved.`,
    });
    return respond(200, { ok: true, publisherId: pubId, deletedSources: sources.length });
  }

  if (pubIdMatch && request.method === 'DELETE') {
    requireAdmin(user);
    const pubId = decodeURIComponent(pubIdMatch[1]!);
    const pub = await firestoreGetDoc<PublisherRecord>(saJson, 'publishers', pubId);
    if (!pub || !pub.id) throw new PolicyError(404, 'Publisher not found.');

    const now = Date.now();
    await firestorePatchDoc(saJson, 'publishers', pubId, {
      isActive: false,
      status: 'suspended',
      autoPublishEnabled: false,
      publishingMode: 'IMPORT_ONLY',
      updatedAt: now,
    });

    const sources = await firestoreQueryByField<PublisherSourceRecord>(
      saJson,
      'publisherSources',
      'publisherId',
      pubId,
      50
    );
    await Promise.all(
      sources.map((s) =>
        firestorePatchDoc(saJson, 'publisherSources', s.id, {
          isActive: false,
          autoSyncEnabled: false,
          updatedAt: now,
        })
      )
    );

    await recordPublisherAuditLog(saJson, {
      actorId: user.uid,
      actorRole: 'admin',
      action: 'publisher_disconnected',
      targetType: 'publisher',
      targetId: pubId,
      publisherId: pubId,
      details: `Disconnected publisher "${pub.name}" and disabled ${sources.length} connected source(s); imported history preserved.`,
    });
    return respond(200, { ok: true, publisherId: pubId });
  }

  // ── Publisher Sources Endpoints ───────────────────────────────────────────
  if (request.method === 'GET' && pathname === '/v1/admin/news/sources') {
    requireStaff(user);
    const sources = await firestoreListCollection<PublisherSourceRecord>(
      saJson,
      'publisherSources',
      250
    );
    sources.sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));
    return respond(200, { sources });
  }

  if (request.method === 'POST' && pathname === '/v1/admin/news/sources') {
    requireAdmin(user);
    const body = await parseJson<{
      publisherId?: string;
      sourceUrl?: string;
      feedUrl?: string;
      sourceType?: WorkerSourceType;
      contentClassification?: PublisherSourceRecord['contentClassification'];
      contentTypes?: string[];
      title?: string;
      description?: string;
      syncFrequencyMinutes?: number;
      autoSyncEnabled?: boolean;
      isActive?: boolean;
      discoveryStatus?: PublisherSourceRecord['discoveryStatus'];
      overrideRobotsTxt?: boolean;
      adapterConfig?: SourceAdapterConfigInput;
    }>(request);

    const publisherId = body.publisherId?.trim() ?? '';
    const pub = await firestoreGetDoc<PublisherRecord>(saJson, 'publishers', publisherId);
    if (!pub || !pub.id) throw new PolicyError(404, 'Target publisher does not exist.');

    let rawFeedInput = (body.feedUrl ?? '').trim();
    let resolvedSourceFromYt: string | null = null;
    if (
      body.sourceType !== 'api' &&
      body.sourceType !== 'manual_url' &&
      (extractYouTubeChannelIdFromInput(rawFeedInput) ||
        /^@[A-Za-z0-9._-]{3,50}$/.test(rawFeedInput) ||
        /youtube\.com/i.test(rawFeedInput))
    ) {
      const yt = await resolveYouTubeChannelFeed({
        input: rawFeedInput,
        userAgent: env.NEWS_BOT_USER_AGENT,
      });
      rawFeedInput = yt.feedUrl;
      resolvedSourceFromYt = yt.sourceUrl;
    }

    const feedUrl = assertSafeExternalUrl(rawFeedInput).toString();
    const sourceUrl = body.sourceUrl
      ? assertSafeExternalUrl(body.sourceUrl).toString()
      : resolvedSourceFromYt ?? feedUrl;
    const isPodcast =
      body.sourceType === 'podcast_rss' || body.contentClassification === 'podcast_audio';
    const isVideoSource =
      !isPodcast && (body.contentClassification === 'video' || isYouTubeFeedUrl(feedUrl));
    const effectiveClassification =
      body.contentClassification ?? (isPodcast ? 'podcast_audio' : isVideoSource ? 'video' : 'news_article');
    const contentTypes = Array.from(
      new Set(
        (body.contentTypes ?? [
          isPodcast ? 'podcast' : effectiveClassification === 'video' ? 'video' : 'news',
        ])
          .map((value) => value.trim())
          .filter(Boolean)
      )
    ).slice(0, 10);
    const syncableSource = isSyncableNewsOrAlertSource({
      contentTypes,
      contentClassification: effectiveClassification,
    });

    const now = Date.now();
    const hash = await sha256Hex(`${publisherId}::${feedUrl}`);
    const id = `src_${hash.slice(0, 18)}`;

    const doc: PublisherSourceRecord = {
      id,
      publisherId,
      publisherName: pub.name,
      sourceUrl,
      feedUrl,
      sourceType: body.sourceType ?? (isVideoSource ? 'atom' : 'rss'),
      contentClassification: effectiveClassification,
      contentTypes,
      verificationStatus: 'pending',
      verificationEvidenceUrl: null,
      title: (body.title ?? feedUrl).trim().slice(0, 160),
      description: (body.description ?? '').trim().slice(0, 500),
      discoveryStatus: body.discoveryStatus ?? 'confirmed',
      isActive:
        (body.discoveryStatus ?? 'confirmed') === 'confirmed'
          ? Boolean(body.isActive ?? true)
          : false,
      autoSyncEnabled:
        (body.discoveryStatus ?? 'confirmed') === 'confirmed' &&
        syncableSource &&
        Boolean(body.autoSyncEnabled ?? true),
      syncFrequencyMinutes: Math.min(43200, Math.max(5, Number(body.syncFrequencyMinutes ?? 1440))),
      robotsAllowed: true,
      ...(body.overrideRobotsTxt === true ? { overrideRobotsTxt: true } : {}),
      ...(body.adapterConfig ? { adapterConfig: body.adapterConfig } : {}),
      lastTestedAt: now,
      lastAttemptedSyncAt: null,
      lastSuccessfulSyncAt: null,
      nextSyncAt: now,
      consecutiveFailures: 0,
      backoffUntil: null,
      lastError: null,
      articleSampleCount: 0,
      createdAt: now,
      updatedAt: now,
    };

    await firestoreSetDoc(saJson, 'publisherSources', id, doc);

    const pubSources = await firestoreQueryByField<PublisherSourceRecord>(
      saJson,
      'publisherSources',
      'publisherId',
      publisherId,
      100
    );
    await firestorePatchDoc(saJson, 'publishers', publisherId, {
      connectedSourcesCount: pubSources.length,
      rssFeedUrl: doc.isActive ? doc.feedUrl : pub.rssFeedUrl,
      updatedAt: now,
    });

    await recordPublisherAuditLog(saJson, {
      actorId: user.uid,
      actorRole: 'admin',
      action: 'source_connected',
      targetType: 'source',
      targetId: id,
      publisherId,
      details: `Connected ${doc.sourceType} (${contentTypes.join(', ')} / ${doc.contentClassification}): ${doc.feedUrl}`,
    });

    return respond(201, { source: doc });
  }

  const sourceSyncMatch = /^\/v1\/admin\/news\/sources\/([^/]+)\/sync$/.exec(pathname);
  if (request.method === 'POST' && sourceSyncMatch) {
    requireAdmin(user);
    const sourceId = decodeURIComponent(sourceSyncMatch[1]!);
    const source = await session.getDoc<PublisherSourceRecord>('publisherSources', sourceId);
    if (!source || !source.id) throw new PolicyError(404, 'Publisher source not found.');
    if (!isSyncableNewsOrAlertSource(source)) {
      throw new PolicyError(400, 'This source is registered for non-news content and cannot be imported into the news feed.');
    }
    const pub = await session.getDoc<PublisherRecord>('publishers', source.publisherId);
    if (!pub || !pub.id) throw new PolicyError(404, 'Parent publisher not found.');

    const settings = await getPublishingSettings(saJson, {
      kv: env.RATE_LIMIT_KV,
      session,
      db: getNewsD1(env),
    });
    const summary = await syncPublisherSource({
      saJson,
      publisher: pub,
      source,
      settings,
      triggerType: 'manual_source',
      triggeredBy: user.uid,
      userAgent: env.NEWS_BOT_USER_AGENT,
      session,
      kv: env.RATE_LIMIT_KV,
      db: getNewsD1(env),
    });
    if (summary.published > 0 || summary.queued > 0) {
      await refreshNewsSnapshotsBestEffort(
        env,
        env.FIREBASE_SERVICE_ACCOUNT_JSON,
        summary.published > 0 ? 'both' : 'queue',
        { force: true }
      );
    }
    return respond(200, summary);
  }

  const sourceIdMatch = /^\/v1\/admin\/news\/sources\/([^/]+)$/.exec(pathname);
  if (sourceIdMatch && request.method === 'PATCH') {
    requireAdmin(user);
    const sourceId = decodeURIComponent(sourceIdMatch[1]!);
    const source = await firestoreGetDoc<PublisherSourceRecord>(saJson, 'publisherSources', sourceId);
    if (!source || !source.id) throw new PolicyError(404, 'Source not found.');

    const body = await parseJson<{
      publisherId?: string;
      sourceUrl?: string;
      feedUrl?: string;
      sourceType?: WorkerSourceType;
      contentClassification?: PublisherSourceRecord['contentClassification'];
      contentTypes?: string[];
      description?: string;
      verificationStatus?: PublisherVerificationStatus;
      verificationEvidenceUrl?: string | null;
      discoveryStatus?: PublisherSourceRecord['discoveryStatus'];
      lastTestedAt?: number | null;
      isActive?: boolean;
      autoSyncEnabled?: boolean;
      syncFrequencyMinutes?: number;
      title?: string;
      overrideRobotsTxt?: boolean;
      adapterConfig?: SourceAdapterConfigInput | null;
    }>(request);

    const nextPublisherId = body.publisherId?.trim() || source.publisherId;
    let nextPublisherName = source.publisherName;
    if (nextPublisherId !== source.publisherId) {
      const nextPub = await firestoreGetDoc<PublisherRecord>(saJson, 'publishers', nextPublisherId);
      if (!nextPub || !nextPub.id) throw new PolicyError(404, 'Target publisher does not exist.');
      nextPublisherName = nextPub.name;
    }

    const nextFeedUrl =
      body.feedUrl !== undefined ? assertSafeExternalUrl(body.feedUrl).toString() : source.feedUrl;
    const nextSourceUrl =
      body.sourceUrl !== undefined
        ? body.sourceUrl.trim()
          ? assertSafeExternalUrl(body.sourceUrl).toString()
          : nextFeedUrl
        : source.sourceUrl;
    const nextSourceType = body.sourceType ?? source.sourceType;
    const nextClassification = body.contentClassification ?? source.contentClassification;
    const nextContentTypes =
      body.contentTypes !== undefined
        ? Array.from(new Set(body.contentTypes.map((value) => value.trim()).filter(Boolean))).slice(0, 10)
        : source.contentTypes;

    if (body.title !== undefined && !body.title.trim()) {
      throw new PolicyError(400, 'Source title cannot be empty.');
    }
    const nextEvidenceUrl =
      body.verificationEvidenceUrl !== undefined
        ? body.verificationEvidenceUrl?.trim()
          ? assertSafeExternalUrl(body.verificationEvidenceUrl).toString()
          : null
        : source.verificationEvidenceUrl;

    const syncableSource = isSyncableNewsOrAlertSource({
      contentTypes: nextContentTypes,
      contentClassification: nextClassification,
    });
    if (!syncableSource && body.autoSyncEnabled === true) {
      throw new PolicyError(
        400,
        'Only written news, video/YouTube, government notice, and public alert sources can be enabled for automated sync.'
      );
    }

    const { adapterConfig: existingAdapter, overrideRobotsTxt: existingOverride, ...baseSource } = source;
    const nextOverrideRobotsTxt =
      typeof body.overrideRobotsTxt === 'boolean' ? body.overrideRobotsTxt : existingOverride;
    const nextAdapter =
      body.adapterConfig === null
        ? undefined
        : body.adapterConfig !== undefined
          ? body.adapterConfig
          : nextSourceType === 'api'
            ? existingAdapter
            : undefined;

    const now = Date.now();
    const updatedDoc: PublisherSourceRecord = {
      ...baseSource,
      publisherId: nextPublisherId,
      ...(nextPublisherName ? { publisherName: nextPublisherName } : {}),
      sourceUrl: nextSourceUrl,
      feedUrl: nextFeedUrl,
      sourceType: nextSourceType,
      contentClassification: nextClassification,
      ...(nextContentTypes !== undefined ? { contentTypes: nextContentTypes } : {}),
      ...(body.verificationStatus !== undefined ? { verificationStatus: body.verificationStatus } : {}),
      ...(nextEvidenceUrl !== undefined ? { verificationEvidenceUrl: nextEvidenceUrl } : {}),
      ...(body.discoveryStatus !== undefined ? { discoveryStatus: body.discoveryStatus } : {}),
      ...(body.lastTestedAt !== undefined ? { lastTestedAt: body.lastTestedAt } : {}),
      title: body.title !== undefined ? body.title.trim().slice(0, 160) : source.title,
      description:
        body.description !== undefined ? body.description.trim().slice(0, 500) : source.description,
      updatedAt: now,
      isActive:
        (body.discoveryStatus ?? source.discoveryStatus) === 'confirmed'
          ? typeof body.isActive === 'boolean'
            ? body.isActive
            : source.isActive
          : false,
      autoSyncEnabled:
        (body.discoveryStatus ?? source.discoveryStatus) === 'confirmed' && syncableSource
          ? typeof body.autoSyncEnabled === 'boolean'
            ? body.autoSyncEnabled
            : source.autoSyncEnabled
          : false,
      syncFrequencyMinutes:
        typeof body.syncFrequencyMinutes === 'number'
          ? Math.round(Math.min(43200, Math.max(5, body.syncFrequencyMinutes)))
          : Math.round(source.syncFrequencyMinutes),
      ...(nextAdapter ? { adapterConfig: nextAdapter } : {}),
      ...(nextOverrideRobotsTxt === true ? { overrideRobotsTxt: true } : {}),
    };

    await firestoreSetDoc(saJson, 'publisherSources', sourceId, updatedDoc);
    if (nextPublisherId !== source.publisherId) {
      const [nextPubSources, prevPubSources] = await Promise.all([
        firestoreQueryByField<PublisherSourceRecord>(saJson, 'publisherSources', 'publisherId', nextPublisherId, 100),
        firestoreQueryByField<PublisherSourceRecord>(saJson, 'publisherSources', 'publisherId', source.publisherId, 100),
      ]);
      await Promise.all([
        firestorePatchDoc(saJson, 'publishers', nextPublisherId, {
          connectedSourcesCount: nextPubSources.length,
          ...(updatedDoc.isActive ? { rssFeedUrl: updatedDoc.feedUrl } : {}),
          updatedAt: now,
        }),
        firestorePatchDoc(saJson, 'publishers', source.publisherId, {
          connectedSourcesCount: prevPubSources.length,
          updatedAt: now,
        }),
      ]);
    }
    await recordPublisherAuditLog(saJson, {
      actorId: user.uid,
      actorRole: 'admin',
      action: 'source_updated',
      targetType: 'source',
      targetId: sourceId,
      publisherId: nextPublisherId,
      details: `Updated source configuration (${updatedDoc.feedUrl})`,
    });
    return respond(200, { source: updatedDoc });
  }

  if (sourceIdMatch && request.method === 'DELETE') {
    requireAdmin(user);
    const sourceId = decodeURIComponent(sourceIdMatch[1]!);
    const source = await firestoreGetDoc<PublisherSourceRecord>(saJson, 'publisherSources', sourceId);
    if (!source || !source.id) throw new PolicyError(404, 'Source not found.');

    await firestoreDeleteDoc(saJson, 'publisherSources', sourceId);
    const now = Date.now();
    try {
      const pub = await firestoreGetDoc<PublisherRecord>(saJson, 'publishers', source.publisherId);
      if (pub && pub.id) {
        const remaining = await firestoreQueryByField<PublisherSourceRecord>(
          saJson,
          'publisherSources',
          'publisherId',
          source.publisherId,
          500
        );
        const nextActiveFeed =
          remaining.find((s) => s.isActive)?.feedUrl ?? remaining[0]?.feedUrl ?? null;
        const currentFeedExists =
          Boolean(pub.rssFeedUrl) && remaining.some((s) => s.feedUrl === pub.rssFeedUrl);
        await firestorePatchDoc(saJson, 'publishers', source.publisherId, {
          connectedSourcesCount: remaining.length,
          ...(pub.rssFeedUrl === source.feedUrl || !currentFeedExists
            ? { rssFeedUrl: nextActiveFeed }
            : {}),
          updatedAt: now,
        });
      }
    } catch {
      // Non-blocking: source deletion already succeeded.
    }
    try {
      const notifs = await firestoreQueryByField<{ id: string }>(
        saJson,
        'publisherNotifications',
        'sourceId',
        sourceId,
        100
      );
      if (notifs.length > 0) {
        await firestoreBatchDeleteDocs(
          saJson,
          notifs.map((n) => ({ collectionPath: 'publisherNotifications', docId: n.id }))
        );
      }
    } catch {
      // Non-blocking notification cleanup.
    }
    try {
      await recordPublisherAuditLog(saJson, {
        actorId: user.uid,
        actorRole: 'admin',
        action: 'source_deleted',
        targetType: 'source',
        targetId: sourceId,
        publisherId: source.publisherId,
        details: `Deleted source "${source.title}" (${source.feedUrl})`,
      });
    } catch {
      // Non-blocking audit log write.
    }
    return respond(200, { deleted: true, sourceId });
  }

  // ── Manual URL Article Submission, Queue & Published News ─────────────────
  if (request.method === 'POST' && pathname === '/v1/admin/news/articles/manual-url') {
    requireStaff(user);
    const body = await parseJson<{
      publisherId?: string;
      articleUrl?: string;
      categoryOverride?: NewsFeedCategory;
      localityIds?: string[];
    }>(request);

    const publisherId = body.publisherId?.trim() ?? '';
    const pub = await session.getDoc<PublisherRecord>('publishers', publisherId);
    if (!pub || !pub.id) throw new PolicyError(404, 'Publisher not found.');
    if (pub.supportedContentTypes && !pub.supportedContentTypes.includes('news')) {
      throw new PolicyError(400, 'This publisher is not configured to submit news content.');
    }

    const settings = await getPublishingSettings(saJson, { kv: env.RATE_LIMIT_KV, session });
    const tested = await testExternalNewsSource({
      feedUrl: body.articleUrl ?? '',
      sourceType: 'manual_url',
      respectRobotsTxt: settings.respectRobotsTxt,
      userAgent: env.NEWS_BOT_USER_AGENT,
    });
    if (!tested.validStructure || tested.samples.length === 0) {
      throw new PolicyError(400, tested.errors[0] || 'Could not extract article metadata from URL.');
    }

    const sample = tested.samples[0]!;
    const canonicalUrl = canonicalizeArticleUrl(sample.canonicalUrl || sample.originalUrl);
    const canonicalUrlHash = await sha256Hex(canonicalUrl);
    const articleId = `art_${canonicalUrlHash.slice(0, 20)}`;
    const fingerprint = await computeArticleContentFingerprint({
      publisherId: pub.id,
      title: sample.title,
    });

    // Deterministic ID lookup first (1 read vs 150-doc publisher query)
    let dup = await session.getDoc<NewsArticleRecord>('newsArticles', articleId);
    if (!dup && (pub.importedArticleCount ?? 0) > 0) {
      const fpMatches = await session.queryByField<NewsArticleRecord>(
        'newsArticles',
        'contentFingerprint',
        fingerprint,
        3
      );
      dup = fpMatches.find((row) => row.publisherId === pub.id) ?? null;
    }
    if (dup) {
      throw new PolicyError(409, `Duplicate article already exists ("${dup.title}").`);
    }

    const mappedCat = body.categoryOverride
      ? {
          categoryId: body.categoryOverride,
          categoryLabel: formatNewsCategoryLabel(body.categoryOverride),
        }
      : detectNewsCategoryForNews({
          title: sample.title,
          description: sample.description,
          url: canonicalUrl || sample.originalUrl,
          categoryRaw: sample.categoryRaw,
          keywordsRaw: sample.keywordsRaw,
        });

    const decision = evaluateArticleValidationAndDecision({
      sample: { ...sample, canonicalUrl },
      publisher: pub,
      source: { isActive: true, contentClassification: 'news_article', sourceType: 'manual_url' },
      categoryId: mappedCat.categoryId,
      categoryLabel: mappedCat.categoryLabel,
      settings,
    });

    const hasExplicitLocalities = Array.isArray(body.localityIds) && body.localityIds.length > 0;
    const locationAliases = hasExplicitLocalities
      ? []
      : await getLocationAliasesCached(saJson, { kv: env.RATE_LIMIT_KV, session });

    const detectedLocs = detectGoaLocalitiesForNews({
      title: sample.title,
      description: sample.description,
      url: canonicalUrl || sample.originalUrl,
      categoryRaw: sample.categoryRaw,
      keywordsRaw: sample.keywordsRaw,
      allowedLocalities: hasExplicitLocalities ? body.localityIds : pub.allowedLocalities,
      customAliases: locationAliases,
    });

    const now = Date.now();
    const articleDoc: NewsArticleRecord = {
      id: articleId,
      publisherId: pub.id,
      publisherName: pub.name,
      publisherLogoUrl: pub.logoUrl ?? null,
      publisherVerified:
        (pub.verificationStatus ?? (pub.isVerified ? 'verified' : 'unverified')) === 'verified',
      sourceId: null,
      sourceType: 'manual_url',
      externalArticleId: sample.externalArticleId || articleId,
      canonicalUrl,
      canonicalUrlHash,
      originalUrl: sample.originalUrl,
      title: sample.title.slice(0, 180),
      description: sample.description.slice(0, 500),
      thumbnailUrl: sample.thumbnailUrl,
      imageRightsStatus: 'source_link_only',
      author: sample.author,
      categoryId: mappedCat.categoryId,
      categoryLabel: mappedCat.categoryLabel,
      localityIds: hasExplicitLocalities ? body.localityIds! : detectedLocs.localityIds,
      originalPublishedAt: sample.publishedAt ?? now,
      importedAt: now,
      publishedAt: decision.publishingStatus === 'published' ? now : null,
      updatedAt: now,
      contentFingerprint: fingerprint,
      validationStatus: decision.validationStatus,
      validationErrors: decision.validationErrors,
      publishingStatus: decision.publishingStatus,
      reviewRequired: decision.reviewRequired,
      rejectionReason: decision.rejectionReason,
      isWithdrawn: false,
      revisionCount: 0,
    };

    await firestoreSetDoc(saJson, 'newsArticles', articleId, articleDoc);
    const d1Import = getNewsD1(env);
    if (d1Import) {
      await upsertNewsArticleD1(d1Import, articleDoc as unknown as Record<string, unknown>).catch((err) => {
        console.warn('[d1-sync] news_articles upsert failed in manual-url:', articleId, err instanceof Error ? err.message : err);
        throw new PolicyError(502, `Saved in Firestore, but Cloudflare D1 sync failed for news_articles/${articleId}: ${err instanceof Error ? err.message : String(err)}`);
      });
    }
    if (articleDoc.publishingStatus === 'published') {
      const publicDoc = buildPublicNewsItemFromArticle(articleDoc, pub.type);
      await firestoreSetDoc(saJson, 'news', articleId, publicDoc);
      if (d1Import) {
        await upsertPublishedNewsD1(d1Import, publicDoc as unknown as Record<string, unknown>).catch((err) => {
          console.warn('[d1-sync] news_published upsert failed in manual-url:', articleId, err instanceof Error ? err.message : err);
          throw new PolicyError(502, `Saved in Firestore, but Cloudflare D1 sync failed for news_published/${articleId}: ${err instanceof Error ? err.message : String(err)}`);
        });
      }
    }

    await adjustPublisherArticleCountsWorker(
      saJson,
      new Map([
        [
          pub.id,
          {
            importedDelta: 1,
            publishedDelta: articleDoc.publishingStatus === 'published' ? 1 : 0,
          },
        ],
      ]),
      now
    );

    await recordPublisherAuditLog(saJson, {
      actorId: user.uid,
      actorRole: user.role === 'admin' ? 'admin' : 'moderator',
      action: 'manual_article_submitted',
      targetType: 'article',
      targetId: articleId,
      publisherId: pub.id,
      details: `Submitted manual URL -> ${articleDoc.publishingStatus}: ${articleDoc.title}`,
    });

    await refreshNewsSnapshotsBestEffort(env, env.FIREBASE_SERVICE_ACCOUNT_JSON, 'both');
    return respond(201, { article: articleDoc });
  }

  if (request.method === 'GET' && pathname === '/v1/admin/news/queue-snapshot') {
    requireStaff(user);
    const cached = await getQueueNewsSnapshot(env);
    if (cached) {
      return respond(200, cached, { 'X-Cache': 'R2-HIT' });
    }
    const built = await rebuildQueueNewsSnapshot(env, saJson);
    return respond(200, built, { 'X-Cache': 'R2-MISS-BUILT' });
  }

  if (request.method === 'GET' && pathname === '/v1/admin/news/d1/status') {
    const d1 = getNewsD1(env);
    if (!d1) {
      return respond(200, { bound: false, counts: null });
    }
    const counts = await countAllNewsD1Tables(d1);
    return respond(200, { bound: true, database: 'goa-connect-news', counts });
  }

  if (request.method === 'GET' && pathname === '/v1/admin/news/d1/published') {
    const d1 = getNewsD1(env);
    if (!d1) {
      throw new PolicyError(503, 'NEWS_DB D1 binding is not configured.');
    }
    const url = new URL(request.url);
    const maxItems = Math.min(500, Math.max(1, Number(url.searchParams.get('limit') ?? 200)));
    const offset = Math.max(0, Number(url.searchParams.get('offset') ?? 0));
    const items = await listPublishedNewsD1(d1, { maxItems, offset });
    return respond(200, {
      source: 'd1',
      count: items.length,
      limit: maxItems,
      offset,
      hasMore: items.length === maxItems,
      items,
    });
  }

  if (request.method === 'GET' && pathname === '/v1/admin/news/d1/articles') {
    const d1 = getNewsD1(env);
    if (!d1) {
      throw new PolicyError(503, 'NEWS_DB D1 binding is not configured.');
    }
    const url = new URL(request.url);
    const maxItems = Math.min(500, Math.max(1, Number(url.searchParams.get('limit') ?? 200)));
    const offset = Math.max(0, Number(url.searchParams.get('offset') ?? 0));
    const statusFilter = (url.searchParams.get('status') ?? '').trim() || null;
    const items = await listNewsArticlesD1(d1, {
      maxItems,
      offset,
      publishingStatus: statusFilter,
    });
    return respond(200, {
      source: 'd1',
      count: items.length,
      limit: maxItems,
      offset,
      hasMore: items.length === maxItems,
      items,
    });
  }

  if (request.method === 'GET' && pathname === '/v1/admin/news/d1/publishers') {
    const d1 = getNewsD1(env);
    if (!d1) throw new PolicyError(503, 'NEWS_DB D1 binding is not configured.');
    const url = new URL(request.url);
    const maxItems = Math.min(500, Math.max(1, Number(url.searchParams.get('limit') ?? 200)));
    const offset = Math.max(0, Number(url.searchParams.get('offset') ?? 0));
    const items = await listPublishersD1(d1, maxItems, offset);
    return respond(200, {
      source: 'd1',
      count: items.length,
      limit: maxItems,
      offset,
      hasMore: items.length === maxItems,
      items,
    });
  }

  if (request.method === 'GET' && pathname === '/v1/admin/news/d1/sources') {
    const d1 = getNewsD1(env);
    if (!d1) throw new PolicyError(503, 'NEWS_DB D1 binding is not configured.');
    const url = new URL(request.url);
    const maxItems = Math.min(500, Math.max(1, Number(url.searchParams.get('limit') ?? 300)));
    const offset = Math.max(0, Number(url.searchParams.get('offset') ?? 0));
    const publisherId = (url.searchParams.get('publisherId') ?? '').trim() || null;
    const items = await listSourcesD1(d1, maxItems, offset, publisherId);
    return respond(200, {
      source: 'd1',
      count: items.length,
      limit: maxItems,
      offset,
      hasMore: items.length === maxItems,
      items,
    });
  }

  if (request.method === 'GET' && pathname === '/v1/admin/news/d1/fetch-logs') {
    const d1 = getNewsD1(env);
    if (!d1) throw new PolicyError(503, 'NEWS_DB D1 binding is not configured.');
    const url = new URL(request.url);
    const maxItems = Math.min(500, Math.max(1, Number(url.searchParams.get('limit') ?? 120)));
    const offset = Math.max(0, Number(url.searchParams.get('offset') ?? 0));
    const items = await listNewsFetchLogsD1(d1, maxItems, offset);
    return respond(200, {
      source: 'd1',
      count: items.length,
      limit: maxItems,
      offset,
      hasMore: items.length === maxItems,
      items,
    });
  }

  if (request.method === 'GET' && pathname === '/v1/admin/news/d1/audit-logs') {
    const d1 = getNewsD1(env);
    if (!d1) throw new PolicyError(503, 'NEWS_DB D1 binding is not configured.');
    const url = new URL(request.url);
    const maxItems = Math.min(500, Math.max(1, Number(url.searchParams.get('limit') ?? 120)));
    const offset = Math.max(0, Number(url.searchParams.get('offset') ?? 0));
    const items = await listPublisherAuditLogsD1(d1, maxItems, offset);
    return respond(200, {
      source: 'd1',
      count: items.length,
      limit: maxItems,
      offset,
      hasMore: items.length === maxItems,
      items,
    });
  }

  if (request.method === 'GET' && pathname === '/v1/admin/news/d1/notifications') {
    const d1 = getNewsD1(env);
    if (!d1) throw new PolicyError(503, 'NEWS_DB D1 binding is not configured.');
    const url = new URL(request.url);
    const maxItems = Math.min(500, Math.max(1, Number(url.searchParams.get('limit') ?? 80)));
    const offset = Math.max(0, Number(url.searchParams.get('offset') ?? 0));
    const unreadOnly = url.searchParams.get('unreadOnly') === '1';
    const items = await listPublisherNotificationsD1(d1, { maxItems, offset, unreadOnly });
    return respond(200, {
      source: 'd1',
      count: items.length,
      limit: maxItems,
      offset,
      hasMore: items.length === maxItems,
      items,
    });
  }

  if (request.method === 'POST' && pathname === '/v1/admin/news/d1/upsert') {
    requireStaff(user);
    const d1 = getNewsD1(env);
    if (!d1) {
      throw new PolicyError(503, 'NEWS_DB D1 binding is not configured on this Worker.');
    }
    const body = await parseJson<{
      type?: 'article' | 'published' | 'publisher' | 'source' | 'settings' | 'notification_read';
      record?: Record<string, unknown>;
      rebuild?: boolean;
    }>(request);
    const type = body?.type;
    const record = body?.record;
    if (!type || !record) {
      throw new PolicyError(400, 'type and record are required.');
    }
    const id = String(record['id'] ?? '').trim();
    if (type === 'settings') {
      requireAdmin(user);
      await upsertPublishingSettingsD1(d1, record);
      invalidatePublishingSettingsCache(env.RATE_LIMIT_KV);
    } else if (type === 'notification_read') {
      if (!id) throw new PolicyError(400, 'record.id is required for notification_read.');
      await markPublisherNotificationReadD1(d1, id, Number(record['readAt'] ?? Date.now()));
    } else if (type === 'article') {
      if (!id) throw new PolicyError(400, 'record.id is required.');
      await upsertNewsArticleD1(d1, { ...record, id });
    } else if (type === 'published') {
      if (!id) throw new PolicyError(400, 'record.id is required.');
      await upsertPublishedNewsD1(d1, { ...record, id });
    } else if (type === 'publisher') {
      if (!id) throw new PolicyError(400, 'record.id is required.');
      await upsertPublisherD1(d1, { ...record, id });
    } else if (type === 'source') {
      if (!id) throw new PolicyError(400, 'record.id is required.');
      await upsertSourceD1(d1, { ...record, id });
    } else {
      throw new PolicyError(400, `Unsupported news D1 upsert type: ${String(type)}`);
    }
    if (body.rebuild) {
      await refreshNewsSnapshotsBestEffort(env, env.FIREBASE_SERVICE_ACCOUNT_JSON, 'both');
    }
    return respond(200, { ok: true, type, id: id || 'global' });
  }

  const newsD1DeleteMatch = /^\/v1\/admin\/news\/d1\/(article|publisher|source)\/([^/]+)$/.exec(
    pathname
  );
  if (newsD1DeleteMatch && request.method === 'DELETE') {
    requireStaff(user);
    const d1 = getNewsD1(env);
    if (!d1) {
      throw new PolicyError(503, 'NEWS_DB D1 binding is not configured on this Worker.');
    }
    const type = newsD1DeleteMatch[1]!;
    const targetId = decodeURIComponent(newsD1DeleteMatch[2]!);
    if (type === 'publisher') {
      requireAdmin(user);
      await deletePublisherD1(d1, targetId);
    } else if (type === 'source') {
      await deleteSourceD1(d1, targetId);
    } else {
      await deleteNewsArticleD1(d1, targetId);
    }
    return respond(200, { ok: true, type, id: targetId, deleted: true });
  }

  if (request.method === 'POST' && pathname === '/v1/admin/news/d1/backfill') {
    if (user.role !== 'admin') {
      throw new PolicyError(403, 'Admin access required to run D1 backfill.');
    }
    const d1 = getNewsD1(env);
    if (!d1) {
      throw new PolicyError(503, 'NEWS_DB D1 binding is not configured on this Worker.');
    }
    const url = new URL(request.url);
    const only = (url.searchParams.get('only') ?? 'all').trim().toLowerCase();
    const shouldRun = (key: string) => only === 'all' || only === key;
    const now = Date.now();
    const BATCH_SIZE = 50;

    const runBatched = async (
      stmts: ReturnType<typeof d1.prepare>[],
      collection: string,
      errors: Array<{ collection: string; id: string; error: string }>
    ): Promise<number> => {
      let okCount = 0;
      for (let i = 0; i < stmts.length; i += BATCH_SIZE) {
        const chunk = stmts.slice(i, i + BATCH_SIZE);
        try {
          await d1.batch(chunk);
          okCount += chunk.length;
        } catch (err) {
          errors.push({ collection, id: `batch_${i}`, error: String(err) });
        }
      }
      return okCount;
    };

    const [publishers, sources, articles, published, locationAliases, publishingSettings] = await Promise.all([
      shouldRun('publishers') ? firestoreListCollection<Record<string, unknown>>(saJson, 'publishers', 500) : Promise.resolve([]),
      shouldRun('sources') ? firestoreListCollection<Record<string, unknown>>(saJson, 'publisherSources', 300) : Promise.resolve([]),
      shouldRun('articles') ? firestoreListCollection<Record<string, unknown>>(saJson, 'newsArticles', 500) : Promise.resolve([]),
      shouldRun('published') ? firestoreListCollection<Record<string, unknown>>(saJson, 'news', 500) : Promise.resolve([]),
      shouldRun('aliases') ? firestoreListCollection<Record<string, unknown>>(saJson, 'cmsLocationAliases', 300) : Promise.resolve([]),
      shouldRun('settings') ? firestoreGetDoc<Record<string, unknown>>(saJson, 'newsPublishingSettings', 'global') : Promise.resolve(null),
    ]);

    const errors: Array<{ collection: string; id: string; error: string }> = [];

    const pubStmts = publishers
      .filter((p) => String(p['id'] ?? '').trim())
      .map((p) => {
        const id = String(p['id']).trim();
        return d1
          .prepare(
            `INSERT INTO news_publishers (id, name, status, is_verified, updated_at, data_json)
             VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               name = excluded.name, status = excluded.status, is_verified = excluded.is_verified,
               updated_at = excluded.updated_at, data_json = excluded.data_json`
          )
          .bind(
            id,
            String(p['name'] ?? id).trim(),
            String(p['status'] ?? 'active'),
            p['isVerified'] ? 1 : 0,
            Number(p['updatedAt'] ?? now) || now,
            JSON.stringify(p)
          );
      });

    const srcStmts = sources
      .filter((s) => String(s['id'] ?? '').trim())
      .map((s) => {
        const id = String(s['id']).trim();
        return d1
          .prepare(
            `INSERT INTO news_sources (
               id, publisher_id, source_type, feed_url, auto_sync_enabled,
               status, last_synced_at, next_sync_at, updated_at, data_json
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               publisher_id = excluded.publisher_id, source_type = excluded.source_type,
               feed_url = excluded.feed_url, auto_sync_enabled = excluded.auto_sync_enabled,
               status = excluded.status, last_synced_at = excluded.last_synced_at,
               next_sync_at = excluded.next_sync_at, updated_at = excluded.updated_at,
               data_json = excluded.data_json`
          )
          .bind(
            id,
            String(s['publisherId'] ?? '').trim(),
            String(s['sourceType'] ?? 'rss'),
            String(s['feedUrl'] ?? '').trim(),
            s['autoSyncEnabled'] === false ? 0 : 1,
            String(s['status'] ?? 'active'),
            typeof s['lastSyncedAt'] === 'number' ? s['lastSyncedAt'] : null,
            typeof s['nextSyncAt'] === 'number' ? s['nextSyncAt'] : null,
            Number(s['updatedAt'] ?? now) || now,
            JSON.stringify(s)
          );
      });

    const artStmts = articles
      .filter((a) => String(a['id'] ?? '').trim())
      .map((doc) => {
        const id = String(doc['id']).trim();
        return d1
          .prepare(
            `INSERT INTO news_articles (
               id, publisher_id, source_id, canonical_url_hash, canonical_url,
               publishing_status, category_id, is_withdrawn, is_breaking,
               original_published_at, imported_at, published_at, expires_at,
               updated_at, data_json
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               publisher_id = excluded.publisher_id, source_id = excluded.source_id,
               canonical_url_hash = excluded.canonical_url_hash, canonical_url = excluded.canonical_url,
               publishing_status = excluded.publishing_status, category_id = excluded.category_id,
               is_withdrawn = excluded.is_withdrawn, is_breaking = excluded.is_breaking,
               original_published_at = excluded.original_published_at, imported_at = excluded.imported_at,
               published_at = excluded.published_at, expires_at = excluded.expires_at,
               updated_at = excluded.updated_at, data_json = excluded.data_json`
          )
          .bind(
            id,
            String(doc['publisherId'] ?? 'unknown'),
            doc['sourceId'] ? String(doc['sourceId']) : null,
            doc['canonicalUrlHash'] ? String(doc['canonicalUrlHash']) : null,
            doc['canonicalUrl'] ? String(doc['canonicalUrl']) : null,
            String(doc['publishingStatus'] ?? 'queued'),
            String(doc['categoryId'] ?? 'goa_news'),
            doc['isWithdrawn'] === true ? 1 : 0,
            doc['isBreaking'] === true ? 1 : 0,
            Number(doc['originalPublishedAt'] ?? doc['importedAt'] ?? now),
            Number(doc['importedAt'] ?? now),
            typeof doc['publishedAt'] === 'number' ? doc['publishedAt'] : null,
            typeof doc['expiresAt'] === 'number' ? doc['expiresAt'] : null,
            Number(doc['updatedAt'] ?? now),
            JSON.stringify(doc)
          );
      });

    const pubNewsStmts = published
      .filter((n) => String(n['id'] ?? '').trim())
      .map((doc) => {
        const id = String(doc['id']).trim();
        return d1
          .prepare(
            `INSERT INTO news_published (
               id, status, category, locality_id, publisher_id, source_name,
               canonical_url, source_published_at, ingested_at, expires_at,
               is_withdrawn, is_breaking, updated_at, data_json
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               status = excluded.status, category = excluded.category,
               locality_id = excluded.locality_id, publisher_id = excluded.publisher_id,
               source_name = excluded.source_name, canonical_url = excluded.canonical_url,
               source_published_at = excluded.source_published_at, ingested_at = excluded.ingested_at,
               expires_at = excluded.expires_at, is_withdrawn = excluded.is_withdrawn,
               is_breaking = excluded.is_breaking, updated_at = excluded.updated_at,
               data_json = excluded.data_json`
          )
          .bind(
            id,
            String(doc['status'] ?? 'published'),
            String(doc['category'] ?? 'goa_news'),
            String(doc['localityId'] ?? 'loc_in_ga'),
            doc['publisherId'] ? String(doc['publisherId']) : null,
            doc['sourceName'] ? String(doc['sourceName']) : null,
            doc['canonicalUrl'] ? String(doc['canonicalUrl']) : doc['sourceUrl'] ? String(doc['sourceUrl']) : null,
            Number(doc['sourcePublishedAt'] ?? doc['ingestedAt'] ?? now),
            Number(doc['ingestedAt'] ?? now),
            typeof doc['expiresAt'] === 'number' ? doc['expiresAt'] : null,
            doc['isWithdrawn'] === true ? 1 : 0,
            doc['isBreaking'] === true ? 1 : 0,
            Number(doc['updatedAt'] ?? now),
            JSON.stringify(doc)
          );
      });

    const aliasStmts = locationAliases
      .filter((a) => String(a['id'] ?? '').trim())
      .map((doc) => {
        const id = String(doc['id']).trim();
        return d1
          .prepare(
            `INSERT INTO cms_location_aliases (id, alias, locality_id, updated_at, data_json)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               alias = excluded.alias, locality_id = excluded.locality_id,
               updated_at = excluded.updated_at, data_json = excluded.data_json`
          )
          .bind(
            id,
            String(doc['alias'] ?? doc['name'] ?? id).trim().toLowerCase(),
            String(doc['localityId'] ?? doc['canonicalLocalityId'] ?? 'loc_in_ga'),
            Number(doc['updatedAt'] ?? now),
            JSON.stringify(doc)
          );
      });

    const syncedPublishers = pubStmts.length ? await runBatched(pubStmts, 'publishers', errors) : 0;
    const syncedSources = srcStmts.length ? await runBatched(srcStmts, 'publisherSources', errors) : 0;
    const syncedArticles = artStmts.length ? await runBatched(artStmts, 'newsArticles', errors) : 0;
    const syncedPublished = pubNewsStmts.length ? await runBatched(pubNewsStmts, 'news', errors) : 0;
    const syncedAliases = aliasStmts.length ? await runBatched(aliasStmts, 'cmsLocationAliases', errors) : 0;
    let syncedSettings = 0;
    if (publishingSettings && publishingSettings['id']) {
      try {
        await upsertPublishingSettingsD1(d1, publishingSettings);
        syncedSettings = 1;
      } catch (err) {
        errors.push({ collection: 'newsPublishingSettings', id: 'global', error: String(err) });
      }
    }

    const counts = await countAllNewsD1Tables(d1);
    return respond(200, {
      ok: errors.length === 0,
      only,
      sourceCounts: {
        publishers: publishers.length,
        sources: sources.length,
        articles: articles.length,
        published: published.length,
        locationAliases: locationAliases.length,
        publishingSettings: publishingSettings && publishingSettings['id'] ? 1 : 0,
      },
      synced: {
        publishers: syncedPublishers,
        sources: syncedSources,
        articles: syncedArticles,
        published: syncedPublished,
        locationAliases: syncedAliases,
        publishingSettings: syncedSettings,
      },
      d1Counts: counts,
      errors: errors.slice(0, 25),
    });
  }

  if (request.method === 'POST' && pathname === '/v1/admin/news/snapshots/rebuild') {
    requireStaff(user);
    const [published, queue] = await Promise.all([
      rebuildPublishedNewsSnapshot(env, saJson),
      rebuildQueueNewsSnapshot(env, saJson),
    ]);
    return respond(200, {
      ok: true,
      published: { count: published.count, generatedAt: published.generatedAt },
      queue: { count: queue.count, generatedAt: queue.generatedAt },
    });
  }

  if (request.method === 'GET' && pathname === '/v1/admin/news/articles') {
    requireStaff(user);
    const url = new URL(request.url);
    const forceRefresh = url.searchParams.get('refresh') === '1';
    if (!forceRefresh) {
      const cached = await getQueueNewsSnapshot(env);
      if (cached) {
        return respond(200, { articles: cached.items, generatedAt: cached.generatedAt }, { 'X-Cache': 'R2-HIT' });
      }
    }
    const built = await rebuildQueueNewsSnapshot(env, saJson);
    return respond(200, { articles: built.items, generatedAt: built.generatedAt }, { 'X-Cache': 'R2-MISS-BUILT' });
  }

  if (request.method === 'POST' && pathname === '/v1/admin/news/articles/bulk-decision') {
    requireStaff(user);
    const body = await parseJson<{
      articleIds?: string[];
      action?: 'approve_publish' | 'reject';
      note?: string;
    }>(request);

    const ids = Array.isArray(body.articleIds) ? body.articleIds.slice(0, 20) : [];
    const action = body.action;
    if (ids.length === 0 || (action !== 'approve_publish' && action !== 'reject')) {
      throw new PolicyError(400, 'articleIds[] and action (approve_publish | reject) are required.');
    }

    const d1 = getNewsD1(env);
    const existingList = await Promise.all(
      ids.map(async (id) => {
        const fsDoc = await firestoreGetDoc<NewsArticleRecord>(saJson, 'newsArticles', id);
        if (fsDoc && fsDoc.id) return fsDoc;
        if (d1) {
          const d1Doc = await getNewsArticleByIdD1(d1, id).catch(() => null);
          if (d1Doc && d1Doc['id']) return d1Doc as unknown as NewsArticleRecord;
        }
        return null;
      })
    );

    const now = Date.now();
    const updated: NewsArticleRecord[] = [];
    const docsToCommit: Array<{ collectionPath: string; docId: string; data: object }> = [];
    const d1ArticleDocs: Array<Record<string, unknown>> = [];
    const d1PublishedDocs: Array<Record<string, unknown>> = [];
    const pubDeltas = new Map<string, { publishedDelta: number }>();

    for (const existing of existingList) {
      if (!existing || !existing.id) continue;
      const nextDoc: NewsArticleRecord =
        action === 'approve_publish'
          ? {
              ...existing,
              publishingStatus: 'published',
              reviewRequired: false,
              isWithdrawn: false,
              publishedAt: existing.publishedAt ?? now,
              rejectionReason: null,
              validationStatus: 'valid',
              updatedAt: now,
            }
          : {
              ...existing,
              publishingStatus: 'rejected',
              reviewRequired: false,
              rejectionReason: body.note?.trim() || 'Rejected by moderator',
              updatedAt: now,
            };

      const wasPublished = existing.publishingStatus === 'published' && !existing.isWithdrawn;
      const isNowPublished = nextDoc.publishingStatus === 'published' && !nextDoc.isWithdrawn;
      if (wasPublished !== isNowPublished && existing.publisherId) {
        const prev = pubDeltas.get(existing.publisherId) ?? { publishedDelta: 0 };
        prev.publishedDelta += isNowPublished ? 1 : -1;
        pubDeltas.set(existing.publisherId, prev);
      }

      updated.push(nextDoc);
      d1ArticleDocs.push(nextDoc as unknown as Record<string, unknown>);
      docsToCommit.push({
        collectionPath: 'newsArticles',
        docId: nextDoc.id,
        data: nextDoc,
      });
      if (action === 'approve_publish') {
        const pubItem = buildPublicNewsItemFromArticle(nextDoc);
        d1PublishedDocs.push(pubItem as unknown as Record<string, unknown>);
        docsToCommit.push({
          collectionPath: 'news',
          docId: nextDoc.id,
          data: pubItem,
        });
      } else if (existing.publishingStatus === 'published') {
        const removedItem = {
          ...buildPublicNewsItemFromArticle(nextDoc),
          status: 'removed',
          updatedAt: now,
        };
        d1PublishedDocs.push(removedItem as unknown as Record<string, unknown>);
        docsToCommit.push({
          collectionPath: 'news',
          docId: nextDoc.id,
          data: removedItem,
        });
      }
    }

    for (let i = 0; i < docsToCommit.length; i += 20) {
      await firestoreBatchSetDocs(saJson, docsToCommit.slice(i, i + 20));
    }

    const d1Warnings: string[] = [];
    if (d1) {
      await Promise.all([
        ...d1ArticleDocs.map((doc) =>
          upsertNewsArticleD1(d1, doc).catch((err) => {
            const msg = `news_articles/${String(doc['id'] ?? '?')}: ${err instanceof Error ? err.message : String(err)}`;
            console.warn('[d1-sync] bulk-decision failed:', msg);
            d1Warnings.push(msg);
          })
        ),
        ...d1PublishedDocs.map((doc) =>
          upsertPublishedNewsD1(d1, doc).catch((err) => {
            const msg = `news_published/${String(doc['id'] ?? '?')}: ${err instanceof Error ? err.message : String(err)}`;
            console.warn('[d1-sync] bulk-decision failed:', msg);
            d1Warnings.push(msg);
          })
        ),
      ]);
    }

    if (pubDeltas.size > 0) {
      await adjustPublisherArticleCountsWorker(saJson, pubDeltas, now);
    }

    if (updated.length > 0) {
      await recordPublisherAuditLog(saJson, {
        actorId: user.uid,
        actorRole: user.role === 'admin' ? 'admin' : 'moderator',
        action: `articles_bulk_${action}`,
        targetType: 'article',
        targetId: updated[0]!.id,
        publisherId: updated[0]!.publisherId,
        details: `Bulk ${action} on ${updated.length} article(s). ${body.note ?? ''}`.trim(),
      });
    }

    if (action === 'approve_publish') {
      const publishedBatch = updated.filter((a) => a.publishingStatus === 'published');
      if (publishedBatch.length === 1) {
        const art = publishedBatch[0]!;
        const newsLocalities =
          Array.isArray(art.localityIds) && art.localityIds.length > 0
            ? art.localityIds
            : ['loc_in_ga'];
        const recipients = await findActiveLocalityRecipients(saJson, newsLocalities).catch(
          () => [] as string[]
        );
        if (recipients.length > 0) {
          await dispatchNotificationToRecipients({
            env,
            type: 'local_news',
            actorId: user.uid,
            actorName: sanitizePushText(String(art.publisherName || 'Goa Connect News'), 60),
            targetType: 'news',
            targetId: String(art.id),
            categoryTag: String(art.categoryId || 'local_updates'),
            title: sanitizePushText(String(art.title || 'New local update'), 100),
            body: sanitizePushText(
              String(art.description || ''),
              140,
              'Tap to read the latest update on Goa Connect.'
            ),
            dedupeKey: `news_pub_${String(art.id)}`,
            recipientUserIds: recipients,
            preferQueue: true,
          }).catch((err) => {
            console.warn('[push] bulk-decision dispatch failed:', err instanceof Error ? err.message : err);
          });
        }
      } else if (publishedBatch.length > 1) {
        // Send a single digest push instead of flooding users with back-to-back alerts
        const allLocalities = Array.from(
          new Set(
            publishedBatch.flatMap((a) =>
              Array.isArray(a.localityIds) && a.localityIds.length > 0 ? a.localityIds : ['loc_in_ga']
            )
          )
        );
        const recipients = await findActiveLocalityRecipients(saJson, allLocalities).catch(
          () => [] as string[]
        );
        if (recipients.length > 0) {
          const lead = publishedBatch[0]!;
          await dispatchNotificationToRecipients({
            env,
            type: 'local_news',
            actorId: user.uid,
            actorName: 'Goa Connect News',
            targetType: 'news',
            targetId: 'latest',
            categoryTag: 'local_news',
            title: `${publishedBatch.length} new Goa news stories`,
            body: sanitizePushText(
              String(lead.title || 'Tap to read the latest verified updates.'),
              140,
              'Tap to read the latest verified updates on Goa Connect.'
            ),
            dedupeKey: `news_bulk_${Math.floor(Date.now() / 60_000)}`,
            recipientUserIds: recipients,
            preferQueue: true,
          }).catch((err) => {
            console.warn('[push] bulk-decision digest dispatch failed:', err instanceof Error ? err.message : err);
          });
        }
      }
    }

    await refreshNewsSnapshotsBestEffort(env, env.FIREBASE_SERVICE_ACCOUNT_JSON, 'both');
    if (d1Warnings.length > 0) {
      return respond(502, {
        error: `Updated ${updated.length} article(s) in Firestore, but Cloudflare D1 sync failed for ${d1Warnings.length} record(s): ${d1Warnings.slice(0, 5).join(', ')}. Retry safely via POST /v1/admin/news/d1/backfill`,
        count: updated.length,
        articles: updated,
        d1Synced: false,
        d1Warnings,
      });
    }
    return respond(200, { count: updated.length, articles: updated, d1Synced: true });
  }

  const artDecisionMatch = /^\/v1\/admin\/news\/articles\/([^/]+)\/decision$/.exec(pathname);
  if (request.method === 'POST' && artDecisionMatch) {
    requireStaff(user);
    const articleId = decodeURIComponent(artDecisionMatch[1]!);
    const body = await parseJson<{
      action?: Parameters<typeof applySingleArticleDecision>[0]['action'];
      title?: string;
      description?: string;
      categoryId?: NewsFeedCategory;
      categoryLabel?: string;
      localityIds?: string[];
      expiresAt?: number | null;
      note?: string;
      duplicateOfArticleId?: string;
      createAlert?: boolean;
      alertSeverity?: 'advisory' | 'warning' | 'emergency';
      alertLocalityId?: string;
      alertTitle?: string;
      alertBody?: string;
      alertExpiresAt?: number | null;
    }>(request);

    if (!body.action) {
      throw new PolicyError(400, 'action is required.');
    }

    const updated = await applySingleArticleDecision({
      saJson,
      env,
      user,
      articleId,
      action: body.action,
      title: body.title,
      description: body.description,
      categoryId: body.categoryId,
      categoryLabel: body.categoryLabel,
      localityIds: body.localityIds,
      expiresAt: body.expiresAt,
      note: body.note,
      duplicateOfArticleId: body.duplicateOfArticleId,
    });
    if (body.createAlert) {
      const alertDoc = buildLocalityAlertFromNewsArticle(updated, {
        localityId: body.alertLocalityId ?? body.localityIds?.[0],
        severity: body.alertSeverity,
        title: body.alertTitle,
        body: body.alertBody,
        expiresAt: body.alertExpiresAt !== undefined ? body.alertExpiresAt : body.expiresAt,
        actorUid: user.uid,
      });
      await firestoreSetDoc(saJson, 'localityAlerts', String(alertDoc['id']), alertDoc);
      const alertLocalities = Array.isArray(alertDoc['localityAncestors'])
        ? (alertDoc['localityAncestors'] as string[])
        : [String(alertDoc['localityId'] ?? 'loc_in_ga')];
      const recipients = await findActiveLocalityRecipients(saJson, alertLocalities).catch(
        () => [] as string[]
      );
      if (recipients.length > 0) {
        await dispatchNotificationToRecipients({
          env,
          type: 'emergency_alert',
          actorId: user.uid,
          actorName: 'Goa Connect Civic Alert',
          targetType: 'alert',
          targetId: String(alertDoc['id']),
          categoryTag: 'public_safety',
          title: sanitizePushText(String(alertDoc['title'] ?? 'Local Alert'), 100),
          body: sanitizePushText(String(alertDoc['body'] ?? ''), 140, 'Tap to view local alert.'),
          dedupeKey: `news_alert_${String(alertDoc['id'])}`,
          recipientUserIds: recipients,
          preferQueue: true,
        }).catch(() => undefined);
      }
    } else if (body.action === 'approve_publish' && updated.publishingStatus === 'published') {
      const newsLocalities = Array.isArray(updated.localityIds) && updated.localityIds.length > 0
        ? updated.localityIds
        : ['loc_in_ga'];
      const recipients = await findActiveLocalityRecipients(saJson, newsLocalities).catch(
        () => [] as string[]
      );
      if (recipients.length > 0) {
        await dispatchNotificationToRecipients({
          env,
          type: 'local_news',
          actorId: user.uid,
          actorName: sanitizePushText(String(updated.publisherName || 'Goa Connect News'), 60),
          targetType: 'post',
          targetId: String(updated.id),
          categoryTag: String(updated.categoryId || 'local_updates'),
          title: sanitizePushText(String(updated.title || 'New local update'), 100),
          body: sanitizePushText(
            String(updated.description || ''),
            140,
            'Tap to read the latest update on Goa Connect.'
          ),
          dedupeKey: `news_pub_${String(updated.id)}`,
          recipientUserIds: recipients,
          preferQueue: true,
        }).catch(() => undefined);
      }
    }
    await refreshNewsSnapshotsBestEffort(env, env.FIREBASE_SERVICE_ACCOUNT_JSON, 'both');
    return respond(200, { article: updated });
  }

  // ── Global Publishing Settings & Categories ───────────────────────────────
  if (request.method === 'GET' && pathname === '/v1/admin/news/settings') {
    requireStaff(user);
    const settings = await getPublishingSettings(saJson, { kv: env.RATE_LIMIT_KV, session });
    return respond(200, { settings });
  }

  if (request.method === 'PATCH' && pathname === '/v1/admin/news/settings') {
    requireAdmin(user);
    const current = await getPublishingSettings(saJson, { kv: env.RATE_LIMIT_KV, session });
    const body = await parseJson<Partial<PublishingSettingsRecord> & { pauseReason?: string }>(request);
    const now = Date.now();
    const nextPaused =
      typeof body.pauseAllAutoPublishing === 'boolean'
        ? body.pauseAllAutoPublishing
        : current.pauseAllAutoPublishing;

    const updated: PublishingSettingsRecord = {
      ...DEFAULT_PUBLISHING_SETTINGS,
      ...current,
      ...(typeof body.pauseAllAutoPublishing === 'boolean'
        ? { pauseAllAutoPublishing: body.pauseAllAutoPublishing }
        : {}),
      ...(typeof body.scheduledSyncEnabled === 'boolean'
        ? { scheduledSyncEnabled: body.scheduledSyncEnabled }
        : {}),
      ...(typeof body.communityPostSchedulingEnabled === 'boolean'
        ? { communityPostSchedulingEnabled: body.communityPostSchedulingEnabled }
        : {}),
      ...(typeof body.defaultSyncFrequencyMinutes === 'number'
        ? { defaultSyncFrequencyMinutes: Math.min(43200, Math.max(5, body.defaultSyncFrequencyMinutes)) }
        : {}),
      ...(typeof body.defaultMaxArticlesPerSync === 'number'
        ? { defaultMaxArticlesPerSync: Math.min(100, Math.max(1, body.defaultMaxArticlesPerSync)) }
        : {}),
      ...(typeof body.respectRobotsTxt === 'boolean'
        ? { respectRobotsTxt: body.respectRobotsTxt }
        : {}),
      trustThresholds: {
        ...DEFAULT_PUBLISHING_SETTINGS.trustThresholds,
        ...current.trustThresholds,
        ...(body.trustThresholds ?? {}),
      },
      ...(nextPaused && !current.pauseAllAutoPublishing
        ? {
            pausedBy: user.uid,
            pausedAt: now,
            pauseReason: body.pauseReason?.trim() || 'Paused globally by administrator',
          }
        : !nextPaused
          ? { pausedBy: null, pausedAt: null, pauseReason: null }
          : {}),
      updatedBy: user.uid,
      updatedAt: now,
    };

    await session.setDoc('newsPublishingSettings', 'global', updated);
    await invalidatePublishingSettingsCache(env.RATE_LIMIT_KV);
    if (nextPaused !== current.pauseAllAutoPublishing) {
      await createPublisherAdminAlert(saJson, {
        type: 'auto_publish_paused',
        severity: nextPaused ? 'critical' : 'info',
        publisherId: null,
        sourceId: null,
        title: nextPaused
          ? 'PAUSE_ALL_AUTO_PUBLISHING enabled'
          : 'Global auto-publishing resumed',
        message: nextPaused
          ? 'All newly imported articles are held in Import Queue until resumed.'
          : 'Trusted, authorized publishers may now resume auto-publishing.',
      }, session);
    }
    await recordPublisherAuditLog(saJson, {
      actorId: user.uid,
      actorRole: 'admin',
      action: 'news_publishing_settings_updated',
      targetType: 'settings',
      targetId: 'global',
      publisherId: null,
      details: `pauseAllAutoPublishing=${updated.pauseAllAutoPublishing}, scheduledSync=${updated.scheduledSyncEnabled}`,
    }, session);
    const d1Settings = getNewsD1(env);
    let d1SettingsSynced = true;
    if (d1Settings) {
      try {
        await upsertPublishingSettingsD1(d1Settings, updated as unknown as Record<string, unknown>);
      } catch (err) {
        d1SettingsSynced = false;
        const msg = err instanceof Error ? err.message : String(err);
        console.warn('[d1-sync] news_publishing_settings upsert failed:', msg);
        throw new PolicyError(502, `Settings saved in Firestore, but Cloudflare D1 sync failed: ${msg}`);
      }
    }

    return respond(200, { settings: updated, d1Synced: d1SettingsSynced });
  }

  if (request.method === 'GET' && pathname === '/v1/admin/news/categories') {
    requireStaff(user);
    const categories = await getCachedSharedReference<Record<string, unknown>[]>({
      cacheKey: NEWS_CATEGORIES_CACHE_KEY,
      ttlMs: 10 * 60_000,
      kv: env.RATE_LIMIT_KV,
      session,
      loader: () => session.listCollection<Record<string, unknown>>('newsCategories', 100),
    });
    return respond(200, { categories });
  }

  if (request.method === 'POST' && pathname === '/v1/admin/news/categories') {
    requireAdmin(user);
    const body = await parseJson<{
      id?: string;
      slug?: string;
      label?: string;
      mappedFeedCategory?: NewsFeedCategory;
      isActive?: boolean;
      sortOrder?: number;
    }>(request);

    const label = body.label?.trim() ?? '';
    if (label.length < 2) throw new PolicyError(400, 'Category label is required.');
    const slug = (body.slug || label)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '');
    const id = body.id || `cat_${slug}`;
    const catDoc = {
      id,
      slug,
      label,
      mappedFeedCategory: body.mappedFeedCategory ?? 'local_news',
      isDefault: false,
      isActive: body.isActive ?? true,
      sortOrder: body.sortOrder ?? 100,
      updatedAt: Date.now(),
    };
    await session.setDoc('newsCategories', id, catDoc);
    await invalidateSharedReferenceCache(NEWS_CATEGORIES_CACHE_KEY, env.RATE_LIMIT_KV);
    await recordPublisherAuditLog(saJson, {
      actorId: user.uid,
      actorRole: 'admin',
      action: 'news_category_upserted',
      targetType: 'category',
      targetId: id,
      publisherId: null,
      details: `${catDoc.label} -> ${catDoc.mappedFeedCategory} (active=${catDoc.isActive})`,
    });
    return respond(200, { category: catDoc });
  }

  // ── Logs, Admin Notifications & Bulk Cron Trigger ─────────────────────────
  if (request.method === 'GET' && pathname === '/v1/admin/news/logs') {
    requireStaff(user);
    const [logs, jobs, auditLogs, notifications] = await Promise.all([
      firestoreListCollection<Record<string, unknown>>(saJson, 'newsImportLogs', 120),
      firestoreListCollection<Record<string, unknown>>(saJson, 'newsImportJobs', 80),
      firestoreListCollection<Record<string, unknown>>(saJson, 'publisherAuditLogs', 120),
      firestoreListCollection<Record<string, unknown>>(saJson, 'publisherNotifications', 80),
    ]);
    const sortByTsDesc = (a: Record<string, unknown>, b: Record<string, unknown>) =>
      Number(b.createdAt ?? b.startedAt ?? 0) - Number(a.createdAt ?? a.startedAt ?? 0);
    logs.sort(sortByTsDesc);
    jobs.sort(sortByTsDesc);
    auditLogs.sort(sortByTsDesc);
    notifications.sort(sortByTsDesc);
    return respond(200, { logs, jobs, auditLogs, notifications });
  }

  if (request.method === 'POST' && pathname === '/v1/admin/news/notifications/read') {
    requireStaff(user);
    const body = await parseJson<{ notificationId?: string }>(request);
    if (!body.notificationId) throw new PolicyError(400, 'notificationId is required.');
    await firestorePatchDoc(saJson, 'publisherNotifications', body.notificationId, {
      isRead: true,
    });
    const d1Notif = getNewsD1(env);
    let d1NotifSynced = true;
    if (d1Notif) {
      try {
        await markPublisherNotificationReadD1(d1Notif, body.notificationId);
      } catch (err) {
        d1NotifSynced = false;
        const msg = err instanceof Error ? err.message : String(err);
        console.warn('[d1-sync] publisher_notifications mark read failed:', body.notificationId, msg);
        throw new PolicyError(502, `Notification marked read in Firestore, but Cloudflare D1 sync failed: ${msg}`);
      }
    }
    return respond(200, { ok: true, d1Synced: d1NotifSynced });
  }

  if (request.method === 'POST' && pathname === '/v1/admin/news/sync-due') {
    requireAdmin(user);
    const result = await runScheduledNewsSyncCycle({
      saJson,
      triggeredBy: user.uid,
      triggerType: 'bulk_sync',
      userAgent: env.NEWS_BOT_USER_AGENT,
      maxSources: 10,
      kv: env.RATE_LIMIT_KV,
      requestId: session.metrics.requestId,
      db: getNewsD1(env),
    });
    if (result.totalPublished > 0) {
      const recipients = await findActiveLocalityRecipients(saJson, ['loc_in_ga']).catch(
        () => [] as string[]
      );
      if (recipients.length > 0) {
        const count = result.totalPublished;
        await dispatchNotificationToRecipients({
          env,
          type: 'local_news',
          actorId: 'system:news-sync',
          actorName: 'Goa Connect News',
          targetType: 'news',
          targetId: 'latest',
          categoryTag: 'local_news',
          title: count === 1 ? '1 new Goa news story' : `${count} new Goa news stories`,
          body: 'Tap to read the latest verified updates from your locality and Goa.',
          dedupeKey: `news_sync_${Math.floor(Date.now() / 300_000)}`,
          recipientUserIds: recipients,
          preferQueue: true,
        }).catch((err) => {
          console.warn('[push] sync-due dispatch failed:', err instanceof Error ? err.message : err);
        });
      }
    }
    await refreshNewsSnapshotsBestEffort(env, env.FIREBASE_SERVICE_ACCOUNT_JSON, 'both');
    return respond(200, result);
  }

  return null;
}
