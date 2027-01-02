import {
  AuthError,
  extractBearerToken,
  verifyFirebaseIdToken,
  type CmsRole,
  type VerifiedFirebaseUser,
} from './lib/firebaseAuth';
import { handleCmsFoundationRoutes, runScheduledCommunityPostPublication } from './lib/cmsRoutes';
import {
  FirestoreQuotaError,
  fetchMediaMetadataRecord,
  firestoreListCollection,
  listMediaRecordsByField,
  markMediaDeletedInFirestore,
  setFirebaseCustomClaimsViaRest,
} from './lib/firebaseRestAdmin';
import {
  PolicyError,
  canUserDeleteKeyDirectly,
  canUserReadPrivateObject,
  checkUploadRateLimit,
  checkAuthenticatedRequestLimit,
  validateAndPlanUpload,
  type PresignUploadRequest,
} from './lib/mediaPolicy';
import { handleNewsAdminRoutes } from './lib/newsRoutes';
import {
  BUSINESSES_SNAPSHOT_R2_KEY,
  countBusinessesD1,
  deleteBusinessD1,
  listAllBusinessesD1,
  rebuildBusinessesSnapshotR2,
  upsertBusinessD1,
  upsertBusinessRecommendationD1,
  validateBusinessesSnapshotJson,
} from './lib/businessesD1Repository';
import { getAdminOverviewStats } from './lib/overviewD1';
import {
  EVENTS_SNAPSHOT_R2_KEY,
  MARKETPLACE_SNAPSHOT_R2_KEY,
  countPhase5D1,
  deleteCmsContentD1,
  deleteCmsEventD1,
  deleteMarketplaceListingD1,
  listCmsContentAdminD1,
  listCmsEventsAdminD1,
  listCmsOccurrencesAdminD1,
  listMarketplaceListingsAdminD1,
  rebuildEventsSnapshotR2,
  rebuildMarketplaceSnapshotR2,
  rebuildPhase5SnapshotsR2,
  upsertCmsContentD1,
  upsertCmsEventD1,
  upsertCmsOccurrenceD1,
  upsertMarketplaceListingD1,
} from './lib/cmsEventsMarketD1';
import {
  POSTS_SNAPSHOT_R2_KEY,
  countPhase6D1,
  rebuildPostsSnapshotR2,
  upsertCommunityPostD1,
} from './lib/communityD1';
import { getNewsD1 } from './lib/newsD1Repository';
import { handleCommunityCommerceRoutes } from './lib/communityCommerceRoutes';
import {
  handleOwnerMutationRoutes,
  reconcileDirtySnapshots,
} from './lib/ownerMutationRoutes';
import { handleGroupRoutes } from './lib/groupRoutes';
import { handleInternalNotificationRoutes } from './lib/notificationOutboxD1';
import {
  dispatchNotificationToRecipients,
  findActiveLocalityRecipients,
  handleNotificationRoutes,
  processNotificationQueueBatch,
  processPendingExpoReceipts,
  runScheduledEventRemindersCycle,
  type NotificationQueueJobPayload,
} from './lib/notifications';
import { ExecutionBudgetTracker, acquireCronExecutionLock } from './lib/freeTierGuard';
import { FirestoreRequestSession } from './lib/firestoreSession';
import {
  SyncConflictError,
  expireStaleAlertsAndNews,
  runScheduledNewsSyncCycle,
} from './lib/newsEngine';
import {
  getPublishedNewsSnapshot,
  rebuildPublishedNewsSnapshot,
  refreshNewsSnapshotsBestEffort,
} from './lib/newsSnapshotCache';
import { createR2PresignedUrl } from './lib/r2SigV4';
import type {
  QueueMessageBatch,
  R2BucketBinding,
  WorkerEnv,
  WorkerExecutionContext,
  WorkerScheduledController,
} from './types/env';

function resolveCorsHeaders(request: Request, env: WorkerEnv): Record<string, string> {
  const origin = request.headers.get('Origin');
  const allowedList = (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

  const allowedOrigin =
    origin && (allowedList.length === 0 || allowedList.includes(origin))
      ? origin
      : allowedList[0] || '*';

  return {
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function jsonResponse(
  status: number,
  body: unknown,
  corsHeaders: Record<string, string>,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders,
      ...extraHeaders,
    },
  });
}

async function parseJsonBody<T>(request: Request): Promise<T> {
  try {
    const declaredLength = Number(request.headers.get('Content-Length') ?? 0);
    if (declaredLength > 64 * 1024) throw new PolicyError(413, 'Request body exceeds 64 KB.');
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > 64 * 1024) {
      throw new PolicyError(413, 'Request body exceeds 64 KB.');
    }
    return JSON.parse(raw) as T;
  } catch (err) {
    if (err instanceof PolicyError) throw err;
    throw new PolicyError(400, 'Invalid JSON request body.');
  }
}

function assertR2SigningSecrets(env: WorkerEnv): void {
  if (!env.R2_ACCOUNT_ID || !env.R2_ACCESS_KEY_ID || !env.R2_SECRET_ACCESS_KEY) {
    throw new PolicyError(
      500,
      'Cloudflare R2 credentials are not configured in Worker secrets.'
    );
  }
}

function buildPublicCdnUrl(baseUrl: string, objectKey: string): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const cleanKey = objectKey.replace(/^\/+/, '');
  return `${cleanBase}/${cleanKey}`;
}

async function deletePrefixFromR2(
  bucket: R2BucketBinding | undefined,
  prefix: string
): Promise<{ deleted: number; complete: boolean }> {
  if (!bucket) return { deleted: 0, complete: true };
  let cursor: string | undefined;
  let deleted = 0;
  let complete = true;

  let pages = 0;
  do {
    const listed = await bucket.list({ prefix, limit: 100, cursor });
    if (listed.objects.length > 0) {
      await bucket.delete(listed.objects.map((o) => o.key));
      deleted += listed.objects.length;
    }
    pages += 1;
    if (listed.truncated && pages >= 5) complete = false;
    cursor = listed.truncated && pages < 5 ? listed.cursor : undefined;
  } while (cursor);

  return { deleted, complete };
}

async function deleteKeysFromR2(
  env: WorkerEnv,
  keys: readonly string[]
): Promise<number> {
  const publicKeys: string[] = [];
  const privateKeys: string[] = [];

  for (const rawKey of keys) {
    const clean = rawKey.replace(/^\/+/, '');
    if (!clean) continue;
    if (clean.startsWith('private/')) privateKeys.push(clean);
    else publicKeys.push(clean);
  }

  let deleted = 0;
  if (publicKeys.length > 0 && env.R2_PUBLIC) {
    await env.R2_PUBLIC.delete(publicKeys);
    deleted += publicKeys.length;
  }
  if (privateKeys.length > 0 && env.R2_PRIVATE) {
    await env.R2_PRIVATE.delete(privateKeys);
    deleted += privateKeys.length;
  }
  return deleted;
}

async function handlePresignUpload(
  request: Request,
  env: WorkerEnv,
  user: VerifiedFirebaseUser,
  corsHeaders: Record<string, string>
): Promise<Response> {
  assertR2SigningSecrets(env);
  const rate = await checkUploadRateLimit(user.uid, env.RATE_LIMIT_KV);
  if (!rate.allowed) {
    return jsonResponse(
      429,
      { error: 'Upload rate limit exceeded. Please wait a few minutes before uploading again.' },
      corsHeaders,
      { 'Retry-After': String(Math.max(1, Math.ceil((rate.resetAtMs - Date.now()) / 1000))) }
    );
  }

  const body = await parseJsonBody<PresignUploadRequest>(request);
  const plan = validateAndPlanUpload(user, body);
  const bucketName = plan.isPrivate
    ? env.R2_PRIVATE_BUCKET_NAME
    : env.R2_PUBLIC_BUCKET_NAME;

  const uploadUrl = await createR2PresignedUrl({
    method: 'PUT',
    accountId: env.R2_ACCOUNT_ID,
    accessKeyId: env.R2_ACCESS_KEY_ID,
    secretAccessKey: env.R2_SECRET_ACCESS_KEY,
    bucketName,
    objectKey: plan.objectKey,
    expiresInSeconds: plan.expiresInSeconds,
    contentType: plan.mimeType,
    cacheControl: plan.cacheControl,
  });

  let thumbnailUploadUrl: string | null = null;
  if (plan.thumbnailObjectKey && plan.thumbMimeType) {
    thumbnailUploadUrl = await createR2PresignedUrl({
      method: 'PUT',
      accountId: env.R2_ACCOUNT_ID,
      accessKeyId: env.R2_ACCESS_KEY_ID,
      secretAccessKey: env.R2_SECRET_ACCESS_KEY,
      bucketName,
      objectKey: plan.thumbnailObjectKey,
      expiresInSeconds: plan.expiresInSeconds,
      contentType: plan.thumbMimeType,
      cacheControl: plan.cacheControl,
    });
  }

  return jsonResponse(
    200,
    {
      mediaId: plan.mediaId,
      bucketKind: plan.bucketKind,
      mediaType: plan.mediaType,
      objectKey: plan.objectKey,
      uploadUrl,
      publicUrl: plan.isPrivate ? null : buildPublicCdnUrl(env.R2_PUBLIC_BASE_URL, plan.objectKey),
      thumbnailObjectKey: plan.thumbnailObjectKey,
      thumbnailUploadUrl,
      thumbnailUrl:
        plan.thumbnailObjectKey && !plan.isPrivate
          ? buildPublicCdnUrl(env.R2_PUBLIC_BASE_URL, plan.thumbnailObjectKey)
          : null,
      requiredHeaders: {
        'Content-Type': plan.mimeType,
        'Cache-Control': plan.cacheControl,
      },
      thumbnailRequiredHeaders: plan.thumbMimeType
        ? {
            'Content-Type': plan.thumbMimeType,
            'Cache-Control': plan.cacheControl,
          }
        : null,
      expiresInSeconds: plan.expiresInSeconds,
      rateLimitRemaining: rate.remaining,
    },
    corsHeaders
  );
}

async function handlePresignRead(
  request: Request,
  env: WorkerEnv,
  user: VerifiedFirebaseUser,
  corsHeaders: Record<string, string>
): Promise<Response> {
  assertR2SigningSecrets(env);
  const body = await parseJsonBody<{ objectKey?: string }>(request);
  const objectKey = typeof body.objectKey === 'string' ? body.objectKey.trim() : '';

  if (!canUserReadPrivateObject(user, objectKey)) {
    throw new PolicyError(403, 'Not authorised to read this private media object.');
  }

  const expiresInSeconds = 120;
  const signedUrl = await createR2PresignedUrl({
    method: 'GET',
    accountId: env.R2_ACCOUNT_ID,
    accessKeyId: env.R2_ACCESS_KEY_ID,
    secretAccessKey: env.R2_SECRET_ACCESS_KEY,
    bucketName: env.R2_PRIVATE_BUCKET_NAME,
    objectKey,
    expiresInSeconds,
  });

  return jsonResponse(
    200,
    {
      objectKey,
      url: signedUrl,
      expiresInSeconds,
    },
    corsHeaders
  );
}

async function handleDeleteMedia(
  request: Request,
  env: WorkerEnv,
  user: VerifiedFirebaseUser,
  corsHeaders: Record<string, string>
): Promise<Response> {
  const body = await parseJsonBody<{ mediaId?: string; objectKey?: string }>(request);
  const mediaId = typeof body.mediaId === 'string' ? body.mediaId.trim() : '';
  const objectKey = typeof body.objectKey === 'string' ? body.objectKey.trim() : '';

  if (mediaId && env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    const record = await fetchMediaMetadataRecord(env.FIREBASE_SERVICE_ACCOUNT_JSON, mediaId);
    if (!record) {
      return jsonResponse(200, { deletedCount: 0, mediaId }, corsHeaders);
    }
    if (record.ownerId !== user.uid && user.role !== 'admin' && user.role !== 'moderator') {
      throw new PolicyError(403, 'You do not own this media object.');
    }
    const keys = [record.objectKey, record.thumbnailObjectKey].filter(
      (k): k is string => Boolean(k)
    );
    const deletedCount = await deleteKeysFromR2(env, keys);
    await markMediaDeletedInFirestore(env.FIREBASE_SERVICE_ACCOUNT_JSON, mediaId);
    return jsonResponse(200, { deletedCount, mediaId }, corsHeaders);
  }

  if (!objectKey) {
    throw new PolicyError(400, 'Provide mediaId or objectKey.');
  }
  if (!canUserDeleteKeyDirectly(user, objectKey)) {
    throw new PolicyError(
      403,
      'Unauthorized object deletion. Provide an owned mediaId or staff credentials.'
    );
  }

  const deletedCount = await deleteKeysFromR2(env, [objectKey]);
  return jsonResponse(200, { deletedCount, objectKey }, corsHeaders);
}

async function handleCleanupMedia(
  request: Request,
  env: WorkerEnv,
  user: VerifiedFirebaseUser,
  corsHeaders: Record<string, string>
): Promise<Response> {
  const body = await parseJsonBody<{
    scope?: 'post' | 'account';
    postId?: string;
    targetUid?: string;
  }>(request);

  if (body.scope === 'post') {
    const postId = typeof body.postId === 'string' ? body.postId.trim() : '';
    if (!postId) {
      throw new PolicyError(400, 'postId is required for post cleanup.');
    }

    if (env.FIREBASE_SERVICE_ACCOUNT_JSON) {
      const records = await listMediaRecordsByField(
        env.FIREBASE_SERVICE_ACCOUNT_JSON,
        'postId',
        postId
      );
      const unauthorized = records.find(
        (r) => r.ownerId !== user.uid && user.role !== 'admin' && user.role !== 'moderator'
      );
      if (unauthorized) {
        throw new PolicyError(403, 'Cannot clean up media belonging to another user.');
      }
      const keys = records.flatMap((r) =>
        [r.objectKey, r.thumbnailObjectKey].filter((k): k is string => Boolean(k))
      );
      const deletedCount = await deleteKeysFromR2(env, keys);
      await Promise.all(
        records.map((r) =>
          markMediaDeletedInFirestore(env.FIREBASE_SERVICE_ACCOUNT_JSON!, r.mediaId)
        )
      );
      return jsonResponse(200, { deletedCount, scope: 'post', postId }, corsHeaders);
    }

    if (user.role === 'admin' || user.role === 'moderator') {
      const cleanup = await deletePrefixFromR2(env.R2_PUBLIC, `posts/${postId}/`);
      return jsonResponse(200, { deletedCount: cleanup.deleted, cleanupComplete: cleanup.complete, scope: 'post', postId }, corsHeaders);
    }

    throw new PolicyError(
      403,
      'Server-side media metadata verification secret is required for non-staff post cleanup.'
    );
  }

  if (body.scope === 'account') {
    const targetUid =
      typeof body.targetUid === 'string' && body.targetUid.trim().length > 0
        ? body.targetUid.trim()
        : user.uid;
    if (targetUid !== user.uid && user.role !== 'admin') {
      throw new PolicyError(403, 'Cannot clean up another account.');
    }

    let deletedCount = 0;
    let cleanupComplete = true;
    const avatarCleanup = await deletePrefixFromR2(env.R2_PUBLIC, `users/${targetUid}/avatar/`);
    deletedCount += avatarCleanup.deleted;
    cleanupComplete &&= avatarCleanup.complete;
    const verificationCleanup = await deletePrefixFromR2(
      env.R2_PRIVATE,
      `private/verifications/${targetUid}/`
    );
    deletedCount += verificationCleanup.deleted;
    cleanupComplete &&= verificationCleanup.complete;

    if (env.FIREBASE_SERVICE_ACCOUNT_JSON) {
      const records = await listMediaRecordsByField(
        env.FIREBASE_SERVICE_ACCOUNT_JSON,
        'ownerId',
        targetUid
      );
      const keys = records.flatMap((r) =>
        [r.objectKey, r.thumbnailObjectKey].filter((k): k is string => Boolean(k))
      );
      deletedCount += await deleteKeysFromR2(env, keys);
      await Promise.all(
        records.map((r) =>
          markMediaDeletedInFirestore(env.FIREBASE_SERVICE_ACCOUNT_JSON!, r.mediaId)
        )
      );
    }

    return jsonResponse(200, { deletedCount, cleanupComplete, scope: 'account', targetUid }, corsHeaders);
  }

  throw new PolicyError(400, 'Unsupported cleanup scope. Use "post" or "account".');
}

async function handleAdminSetClaims(
  request: Request,
  env: WorkerEnv,
  user: VerifiedFirebaseUser,
  corsHeaders: Record<string, string>
): Promise<Response> {
  if (user.isAnonymous || user.role !== 'admin') {
    throw new PolicyError(403, 'Admin custom claim required.');
  }
  if (!env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    throw new PolicyError(
      501,
      'FIREBASE_SERVICE_ACCOUNT_JSON secret must be configured to update custom claims externally on Spark plan.'
    );
  }

  const body = await parseJsonBody<{
    targetUid?: string;
    role?: 'user' | 'moderator' | 'admin';
    cmsRole?: CmsRole | null;
    accountStatus?: 'active' | 'suspended' | 'deleted';
    verifiedResident?: boolean;
    verifiedLocalityId?: string | null;
    verifiedPublisher?: boolean;
    verifiedBusiness?: boolean;
  }>(request);

  if (!body.targetUid || typeof body.targetUid !== 'string') {
    throw new PolicyError(400, 'targetUid is required.');
  }

  const nextClaims: Record<string, unknown> = {
    role: body.role ?? 'user',
    ...(body.cmsRole !== undefined ? { cmsRole: body.cmsRole } : {}),
    accountStatus: body.accountStatus ?? 'active',
    verifiedResident: Boolean(body.verifiedResident),
    verifiedLocalityId: body.verifiedLocalityId ?? null,
    verifiedPublisher: Boolean(body.verifiedPublisher),
    verifiedBusiness: Boolean(body.verifiedBusiness),
  };

  await setFirebaseCustomClaimsViaRest(
    env.FIREBASE_SERVICE_ACCOUNT_JSON,
    body.targetUid.trim(),
    nextClaims
  );

  return jsonResponse(
    200,
    { ok: true, targetUid: body.targetUid.trim(), claims: nextClaims },
    corsHeaders
  );
}

export async function handleWorkerRequest(
  request: Request,
  env: WorkerEnv,
  authResolver?: (req: Request, env: WorkerEnv) => Promise<VerifiedFirebaseUser>
): Promise<Response> {
  const corsHeaders = resolveCorsHeaders(request, env);
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  const url = new URL(request.url);
  const normalizedPathname =
    url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname;
  if (request.method === 'GET' && normalizedPathname === '/health') {
    return jsonResponse(
      200,
      {
        ok: true,
        service: 'goa-connect-media-worker',
        storage: 'cloudflare-r2',
        timestamp: Date.now(),
      },
      corsHeaders
    );
  }

  // Public CDN-cached snapshot of active businesses / Local Faves (0 Firestore reads)
  if (normalizedPathname === '/v1/public/businesses') {
    if (request.method !== 'GET') {
      return jsonResponse(405, { error: 'Method not allowed.' }, corsHeaders, {
        Allow: 'GET, OPTIONS',
      });
    }
    const ifNoneMatch = request.headers.get('If-None-Match');
    const obj = env.R2_PUBLIC?.get
      ? await env.R2_PUBLIC.get(BUSINESSES_SNAPSHOT_R2_KEY).catch(() => null)
      : null;
    if (obj) {
      const text = await obj.text();
      const check = validateBusinessesSnapshotJson(text);
      if (check.valid && check.etag) {
        if (ifNoneMatch && ifNoneMatch === check.etag) {
          return new Response(null, {
            status: 304,
            headers: {
              ...corsHeaders,
              'Cache-Control': 'public, max-age=120, s-maxage=300',
              ETag: check.etag,
              'X-Cache': 'R2-HIT',
            },
          });
        }
        return new Response(text, {
          status: 200,
          headers: {
            ...corsHeaders,
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'public, max-age=120, s-maxage=300',
            ETag: check.etag,
            'X-Cache': 'R2-HIT',
          },
        });
      }
    }
    const d1 = getNewsD1(env);
    if (!d1) {
      return jsonResponse(503, { error: 'Businesses D1 database is not bound.' }, corsHeaders);
    }
    const built = await rebuildBusinessesSnapshotR2(env, d1);
    return new Response(built.payload, {
      status: 200,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=120, s-maxage=300',
        ETag: built.etag,
        'X-Cache': obj ? 'R2-REBUILT-CORRUPT' : 'R2-MISS-BUILT',
      },
    });
  }

  // Public CDN-cached snapshot of recent community posts (Phase 6, 0 Firestore reads)
  if (normalizedPathname === '/v1/public/posts') {
    if (request.method !== 'GET') {
      return jsonResponse(405, { error: 'Method not allowed.' }, corsHeaders, {
        Allow: 'GET, OPTIONS',
      });
    }
    const obj = env.R2_PUBLIC?.get
      ? await env.R2_PUBLIC.get(POSTS_SNAPSHOT_R2_KEY).catch(() => null)
      : null;
    if (obj) {
      const text = await obj.text();
      return new Response(text, {
        status: 200,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=60, s-maxage=120',
          'X-Cache': 'R2-HIT',
        },
      });
    }
    const d1 = getNewsD1(env);
    if (!d1) {
      return jsonResponse(503, { error: 'Phase 6 D1 database is not bound.' }, corsHeaders);
    }
    const built = await rebuildPostsSnapshotR2(env, d1);
    return new Response(built.payload, {
      status: 200,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=60, s-maxage=120',
        ETag: built.etag,
        'X-Cache': 'R2-MISS-BUILT',
      },
    });
  }

  // Public CDN-cached snapshots for Events & Marketplace (Phase 5, 0 Firestore reads)
  if (
    normalizedPathname === '/v1/public/events' ||
    normalizedPathname === '/v1/public/marketplace'
  ) {
    if (request.method !== 'GET') {
      return jsonResponse(405, { error: 'Method not allowed.' }, corsHeaders, {
        Allow: 'GET, OPTIONS',
      });
    }
    const isEvents = normalizedPathname === '/v1/public/events';
    const r2Key = isEvents ? EVENTS_SNAPSHOT_R2_KEY : MARKETPLACE_SNAPSHOT_R2_KEY;
    const obj = env.R2_PUBLIC?.get ? await env.R2_PUBLIC.get(r2Key).catch(() => null) : null;
    if (obj) {
      const text = await obj.text();
      return new Response(text, {
        status: 200,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=120, s-maxage=300',
          'X-Cache': 'R2-HIT',
        },
      });
    }
    const d1 = getNewsD1(env);
    if (!d1) {
      return jsonResponse(503, { error: 'Phase 5 D1 database is not bound.' }, corsHeaders);
    }
    const built = isEvents
      ? await rebuildEventsSnapshotR2(env, d1)
      : await rebuildMarketplaceSnapshotR2(env, d1);
    return new Response(built.payload, {
      status: 200,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=120, s-maxage=300',
        ETag: built.etag,
        'X-Cache': 'R2-MISS-BUILT',
      },
    });
  }

  // Public CDN-cached snapshot of published news articles (0 Firestore reads on cache hit)
  if (request.method === 'GET' && normalizedPathname === '/v1/news/published-snapshot') {
    const cached = await getPublishedNewsSnapshot(env);
    if (cached) {
      const etag = `W/"news-${cached.generatedAt ?? 0}-${cached.count ?? cached.items?.length ?? 0}"`;
      const ifNoneMatch = request.headers.get('If-None-Match');
      if (ifNoneMatch && ifNoneMatch.split(',').map((s) => s.trim()).includes(etag)) {
        return new Response(null, {
          status: 304,
          headers: {
            ...corsHeaders,
            ETag: etag,
            'Cache-Control': 'public, max-age=30, s-maxage=60',
            'X-Cache': 'R2-HIT',
          },
        });
      }
      return jsonResponse(200, cached, corsHeaders, {
        ETag: etag,
        'Cache-Control': 'public, max-age=30, s-maxage=60',
        'X-Cache': 'R2-HIT',
      });
    }
    if (!env.FIREBASE_SERVICE_ACCOUNT_JSON) {
      return jsonResponse(
        503,
        { error: 'News snapshot cache is empty and Firestore admin credentials are not configured.' },
        corsHeaders
      );
    }
    try {
      const built = await rebuildPublishedNewsSnapshot(env, env.FIREBASE_SERVICE_ACCOUNT_JSON);
      const etag = `W/"news-${built.generatedAt ?? 0}-${built.count ?? built.items?.length ?? 0}"`;
      return jsonResponse(200, built, corsHeaders, {
        ETag: etag,
        'Cache-Control': 'public, max-age=30, s-maxage=60',
        'X-Cache': 'R2-MISS-BUILT',
      });
    } catch (err) {
      if (err instanceof FirestoreQuotaError) {
        return jsonResponse(
          429,
          { error: err.message, code: 'FIRESTORE_DAILY_QUOTA_EXCEEDED', retryAfterSeconds: 3600 },
          corsHeaders
        );
      }
      return jsonResponse(
        502,
        { error: err instanceof Error ? err.message : 'Unable to build news snapshot.' },
        corsHeaders
      );
    }
  }

  if (normalizedPathname.startsWith('/v1/internal/notifications/')) {
    const internalRes = await handleInternalNotificationRoutes({
      request,
      env,
      pathname: normalizedPathname,
      respond: (status, body) => jsonResponse(status, body, corsHeaders),
    });
    if (internalRes) return internalRes;
  }

  const supportedMethod =
    request.method === 'POST' ||
    ((request.method === 'GET' || request.method === 'PATCH' || request.method === 'DELETE') &&
      (normalizedPathname.startsWith('/v1/admin/news/') ||
        normalizedPathname.startsWith('/v1/admin/cms/') ||
        normalizedPathname.startsWith('/v1/admin/businesses/') ||
        normalizedPathname.startsWith('/v1/admin/overview/') ||
        normalizedPathname.startsWith('/v1/admin/phase5/') ||
        normalizedPathname.startsWith('/v1/admin/phase6/') ||
        normalizedPathname.startsWith('/v1/community/') ||
        normalizedPathname === '/api/notifications' ||
        normalizedPathname.startsWith('/api/notifications/') ||
        normalizedPathname.startsWith('/api/admin/notifications/')));

  if (!supportedMethod) {
    return jsonResponse(405, { error: 'Method not allowed.' }, corsHeaders);
  }

  try {
    const user = authResolver
      ? await authResolver(request, env)
      : await verifyFirebaseIdToken(extractBearerToken(request), env.FIREBASE_PROJECT_ID);

    const requestRate = checkAuthenticatedRequestLimit(user.uid);
    if (!requestRate.allowed) {
      return jsonResponse(429, { error: 'Request rate limit exceeded.' }, corsHeaders, {
        'Retry-After': String(Math.max(1, Math.ceil((requestRate.resetAtMs - Date.now()) / 1000))),
      });
    }

    if (normalizedPathname.startsWith('/v1/admin/phase6/')) {
      if (user.role !== 'admin' && user.role !== 'moderator') {
        return jsonResponse(403, { error: 'Staff access required.' }, corsHeaders);
      }
      const d1 = getNewsD1(env);
      if (!d1) {
        return jsonResponse(503, { error: 'Phase 6 D1 database is not bound.' }, corsHeaders);
      }
      if (request.method === 'GET' && normalizedPathname === '/v1/admin/phase6/d1/status') {
        const counts = await countPhase6D1(d1);
        return jsonResponse(200, { bound: true, counts }, corsHeaders);
      }
      if (request.method === 'POST' && normalizedPathname === '/v1/admin/phase6/snapshots/rebuild') {
        const snapshot = await rebuildPostsSnapshotR2(env, d1);
        return jsonResponse(
          200,
          { ok: true, snapshot: { key: snapshot.key, count: snapshot.count, updatedAt: snapshot.updatedAt } },
          corsHeaders
        );
      }
      if (request.method === 'POST' && normalizedPathname === '/v1/admin/phase6/d1/backfill') {
        if (user.role !== 'admin') {
          return jsonResponse(403, { error: 'Admin access required.' }, corsHeaders);
        }
        if (!env.FIREBASE_SERVICE_ACCOUNT_JSON) {
          return jsonResponse(503, { error: 'FIREBASE_SERVICE_ACCOUNT_JSON is not configured.' }, corsHeaders);
        }
        const docs = await firestoreListCollection<Record<string, unknown>>(
          env.FIREBASE_SERVICE_ACCOUNT_JSON,
          'posts',
          1000
        );
        let synced = 0;
        const errors: Array<{ id: string; error: string }> = [];
        for (const p of docs) {
          try {
            await upsertCommunityPostD1(d1, p);
            synced += 1;
          } catch (err) {
            errors.push({ id: String(p['id'] ?? ''), error: String(err) });
          }
        }
        const snapshot = await rebuildPostsSnapshotR2(env, d1);
        const counts = await countPhase6D1(d1);
        return jsonResponse(
          200,
          {
            ok: errors.length === 0,
            sourceCount: docs.length,
            synced,
            counts,
            snapshot: { key: snapshot.key, count: snapshot.count, updatedAt: snapshot.updatedAt },
            errors: errors.slice(0, 20),
          },
          corsHeaders
        );
      }
      return jsonResponse(404, { error: 'Route not found.' }, corsHeaders);
    }

    if (normalizedPathname.startsWith('/v1/admin/phase5/')) {
      if (user.role !== 'admin' && user.role !== 'moderator') {
        return jsonResponse(403, { error: 'Staff access required.' }, corsHeaders);
      }
      const d1 = getNewsD1(env);
      if (!d1) {
        return jsonResponse(503, { error: 'Phase 5 D1 database is not bound.' }, corsHeaders);
      }
      if (request.method === 'GET' && normalizedPathname === '/v1/admin/phase5/d1/status') {
        const counts = await countPhase5D1(d1);
        return jsonResponse(200, { bound: true, counts }, corsHeaders);
      }
      if (request.method === 'GET' && normalizedPathname === '/v1/admin/phase5/d1/cms-content') {
        const u = new URL(request.url);
        const maxItems = Math.min(500, Math.max(1, Number(u.searchParams.get('limit') ?? 500)));
        const offset = Math.max(0, Number(u.searchParams.get('offset') ?? 0));
        const workflowState = (u.searchParams.get('workflowState') ?? '').trim() || null;
        const contentType = (u.searchParams.get('contentType') ?? '').trim() || null;
        const items = await listCmsContentAdminD1(d1, { maxItems, offset, workflowState, contentType });
        return jsonResponse(200, {
          source: 'd1',
          count: items.length,
          limit: maxItems,
          offset,
          hasMore: items.length === maxItems,
          items,
        }, corsHeaders);
      }
      if (request.method === 'GET' && normalizedPathname === '/v1/admin/phase5/d1/events') {
        const u = new URL(request.url);
        const maxItems = Math.min(500, Math.max(1, Number(u.searchParams.get('limit') ?? 500)));
        const offset = Math.max(0, Number(u.searchParams.get('offset') ?? 0));
        const status = (u.searchParams.get('status') ?? '').trim() || null;
        const [series, occurrences] = await Promise.all([
          listCmsEventsAdminD1(d1, { maxItems, offset, status }),
          listCmsOccurrencesAdminD1(d1, { maxItems, offset }),
        ]);
        return jsonResponse(200, {
          source: 'd1',
          count: series.length,
          occurrencesCount: occurrences.length,
          limit: maxItems,
          offset,
          hasMore: series.length === maxItems,
          series,
          occurrences,
        }, corsHeaders);
      }
      if (request.method === 'GET' && normalizedPathname === '/v1/admin/phase5/d1/marketplace') {
        const u = new URL(request.url);
        const maxItems = Math.min(500, Math.max(1, Number(u.searchParams.get('limit') ?? 500)));
        const offset = Math.max(0, Number(u.searchParams.get('offset') ?? 0));
        const status = (u.searchParams.get('status') ?? '').trim() || null;
        const category = (u.searchParams.get('category') ?? '').trim() || null;
        const items = await listMarketplaceListingsAdminD1(d1, { maxItems, offset, status, category });
        return jsonResponse(200, {
          source: 'd1',
          count: items.length,
          limit: maxItems,
          offset,
          hasMore: items.length === maxItems,
          items,
        }, corsHeaders);
      }
      if (request.method === 'POST' && normalizedPathname === '/v1/admin/phase5/d1/upsert') {
        const body = (await request.json().catch(() => null)) as {
          type?: string;
          record?: Record<string, unknown>;
          rebuild?: boolean;
        } | null;
        const type = body?.type ?? '';
        const record = body?.record;
        const id = String(record?.id ?? '').trim();
        if (!record || !id) {
          return jsonResponse(400, { error: 'record with non-empty id is required.' }, corsHeaders);
        }
        let snapshot: unknown = null;
        if (type === 'cms_content') {
          await upsertCmsContentD1(d1, record);
        } else if (type === 'cms_event') {
          await upsertCmsEventD1(d1, record);
          if (body?.rebuild) snapshot = await rebuildEventsSnapshotR2(env, d1);
        } else if (type === 'cms_occurrence') {
          await upsertCmsOccurrenceD1(d1, record);
          if (body?.rebuild) snapshot = await rebuildEventsSnapshotR2(env, d1);
        } else if (type === 'marketplace') {
          await upsertMarketplaceListingD1(d1, record);
          if (body?.rebuild) snapshot = await rebuildMarketplaceSnapshotR2(env, d1);
        } else {
          return jsonResponse(400, { error: `Unsupported phase5 type: ${type}` }, corsHeaders);
        }
        return jsonResponse(200, { ok: true, type, id, snapshot }, corsHeaders);
      }
      const p5DeleteMatch = /^\/v1\/admin\/phase5\/d1\/(cms_content|cms_event|marketplace)\/([^/]+)$/.exec(
        normalizedPathname
      );
      if (p5DeleteMatch && request.method === 'DELETE') {
        const type = p5DeleteMatch[1]!;
        const targetId = decodeURIComponent(p5DeleteMatch[2]!);
        let snapshot: unknown = null;
        if (type === 'cms_content') {
          await deleteCmsContentD1(d1, targetId);
        } else if (type === 'cms_event') {
          await deleteCmsEventD1(d1, targetId);
          snapshot = await rebuildEventsSnapshotR2(env, d1);
        } else if (type === 'marketplace') {
          await deleteMarketplaceListingD1(d1, targetId);
          snapshot = await rebuildMarketplaceSnapshotR2(env, d1);
        }
        return jsonResponse(200, { ok: true, type, id: targetId, deleted: true, snapshot }, corsHeaders);
      }
      if (request.method === 'POST' && normalizedPathname === '/v1/admin/phase5/snapshots/rebuild') {
        const body = (await request.json().catch(() => null)) as { target?: string } | null;
        if (body?.target === 'events') {
          const events = await rebuildEventsSnapshotR2(env, d1);
          return jsonResponse(200, { ok: true, snapshots: { events } }, corsHeaders);
        }
        if (body?.target === 'marketplace') {
          const marketplace = await rebuildMarketplaceSnapshotR2(env, d1);
          return jsonResponse(200, { ok: true, snapshots: { marketplace } }, corsHeaders);
        }
        const snapshots = await rebuildPhase5SnapshotsR2(env, d1);
        return jsonResponse(200, { ok: true, snapshots }, corsHeaders);
      }
      if (request.method === 'POST' && normalizedPathname === '/v1/admin/phase5/d1/backfill') {
        if (user.role !== 'admin') {
          return jsonResponse(403, { error: 'Admin access required.' }, corsHeaders);
        }
        if (!env.FIREBASE_SERVICE_ACCOUNT_JSON) {
          return jsonResponse(503, { error: 'FIREBASE_SERVICE_ACCOUNT_JSON is not configured.' }, corsHeaders);
        }
        const saJson = env.FIREBASE_SERVICE_ACCOUNT_JSON;
        const errors: Array<{ collection: string; id: string; error: string }> = [];
        const synced = { cmsContent: 0, cmsEvents: 0, cmsOccurrences: 0, marketplaceListings: 0 };

        const runOne = async (
          collection: string,
          key: keyof typeof synced,
          writer: (doc: Record<string, unknown>) => Promise<void>
        ) => {
          const docs = await firestoreListCollection<Record<string, unknown>>(saJson, collection, 1000);
          for (const d of docs) {
            try {
              await writer(d);
              synced[key] += 1;
            } catch (err) {
              errors.push({ collection, id: String(d['id'] ?? ''), error: String(err) });
            }
          }
        };

        await runOne('cmsContent', 'cmsContent', (d) => upsertCmsContentD1(d1, d));
        await runOne('cmsEvents', 'cmsEvents', (d) => upsertCmsEventD1(d1, d));
        await runOne('cmsEventOccurrences', 'cmsOccurrences', (d) => upsertCmsOccurrenceD1(d1, d));
        await runOne('marketplaceListings', 'marketplaceListings', (d) =>
          upsertMarketplaceListingD1(d1, d)
        );

        const snapshots = await rebuildPhase5SnapshotsR2(env, d1);
        const counts = await countPhase5D1(d1);
        return jsonResponse(
          200,
          { ok: errors.length === 0, synced, counts, snapshots, errors: errors.slice(0, 20) },
          corsHeaders
        );
      }
      return jsonResponse(404, { error: 'Route not found.' }, corsHeaders);
    }

    if (normalizedPathname.startsWith('/v1/admin/overview/')) {
      if (user.role !== 'admin' && user.role !== 'moderator') {
        return jsonResponse(403, { error: 'Staff access required.' }, corsHeaders);
      }
      const d1 = getNewsD1(env);
      if (!d1) {
        return jsonResponse(503, { error: 'Overview D1 database is not bound.' }, corsHeaders);
      }
      if (request.method === 'GET' && normalizedPathname === '/v1/admin/overview/stats') {
        const forceRefresh = url.searchParams.get('refresh') === 'true';
        const stats = await getAdminOverviewStats(env, d1, forceRefresh);
        return jsonResponse(200, stats, corsHeaders, {
          'Cache-Control': 'private, max-age=60',
          'X-Cache': stats.cache,
        });
      }
      return jsonResponse(404, { error: 'Route not found.' }, corsHeaders);
    }

    if (normalizedPathname.startsWith('/v1/admin/businesses/')) {
      if (user.role !== 'admin' && user.role !== 'moderator') {
        return jsonResponse(403, { error: 'Staff access required.' }, corsHeaders);
      }
      const d1 = getNewsD1(env);
      if (!d1) {
        return jsonResponse(503, { error: 'Businesses D1 database is not bound.' }, corsHeaders);
      }
      if (request.method === 'GET' && normalizedPathname === '/v1/admin/businesses/d1/status') {
        const counts = await countBusinessesD1(d1);
        return jsonResponse(200, { bound: true, counts }, corsHeaders);
      }
      if (request.method === 'GET' && normalizedPathname === '/v1/admin/businesses/d1/list') {
        const maxItems = Number(url.searchParams.get('maxItems') ?? '500');
        const items = await listAllBusinessesD1(d1, {
          maxItems: Number.isFinite(maxItems) ? maxItems : 500,
        });
        return jsonResponse(200, { source: 'd1', count: items.length, items }, corsHeaders);
      }
      if (request.method === 'POST' && normalizedPathname === '/v1/admin/businesses/d1/upsert') {
        let body: { business?: Record<string, unknown>; rebuild?: boolean };
        try {
          body = (await request.json()) as {
            business?: Record<string, unknown>;
            rebuild?: boolean;
          };
        } catch {
          return jsonResponse(400, { error: 'Invalid JSON request body.' }, corsHeaders);
        }
        if (!body.business || typeof body.business !== 'object') {
          return jsonResponse(400, { error: 'business object is required.' }, corsHeaders);
        }
        const businessId = String(body.business['id'] ?? '').trim();
        if (!businessId) {
          return jsonResponse(400, { error: 'business.id is required.' }, corsHeaders);
        }
        await upsertBusinessD1(d1, body.business);
        const snap = body.rebuild === false ? null : await rebuildBusinessesSnapshotR2(env, d1);
        return jsonResponse(
          200,
          {
            ok: true,
            id: businessId,
            snapshot: snap ? { key: snap.key, count: snap.count, updatedAt: snap.updatedAt } : null,
          },
          corsHeaders
        );
      }
      if (request.method === 'DELETE' && normalizedPathname.startsWith('/v1/admin/businesses/d1/')) {
        const businessId = decodeURIComponent(
          normalizedPathname.slice('/v1/admin/businesses/d1/'.length)
        ).trim();
        if (!businessId) {
          return jsonResponse(400, { error: 'businessId is required.' }, corsHeaders);
        }
        const result = await deleteBusinessD1(d1, businessId);
        if (!result.deleted) {
          return jsonResponse(404, { error: 'Business not found in D1.' }, corsHeaders);
        }
        const skipRebuild = url.searchParams.get('rebuild') === 'false';
        const snap = skipRebuild ? null : await rebuildBusinessesSnapshotR2(env, d1);
        return jsonResponse(
          200,
          {
            ok: true,
            deletedId: businessId,
            snapshot: snap ? { key: snap.key, count: snap.count, updatedAt: snap.updatedAt } : null,
          },
          corsHeaders
        );
      }
      if (request.method === 'POST' && normalizedPathname === '/v1/admin/businesses/snapshot/rebuild') {
        const snap = await rebuildBusinessesSnapshotR2(env, d1);
        return jsonResponse(
          200,
          { ok: true, snapshot: { key: snap.key, count: snap.count, updatedAt: snap.updatedAt } },
          corsHeaders
        );
      }
      if (request.method === 'POST' && normalizedPathname === '/v1/admin/businesses/d1/backfill') {
        if (user.role !== 'admin') {
          return jsonResponse(403, { error: 'Admin access required.' }, corsHeaders);
        }
        if (!env.FIREBASE_SERVICE_ACCOUNT_JSON) {
          return jsonResponse(503, { error: 'FIREBASE_SERVICE_ACCOUNT_JSON is not configured.' }, corsHeaders);
        }
        const items = await firestoreListCollection<Record<string, unknown>>(
          env.FIREBASE_SERVICE_ACCOUNT_JSON,
          'businesses',
          1000
        );
        let synced = 0;
        const errors: Array<{ id: string; error: string }> = [];
        for (const biz of items) {
          try {
            await upsertBusinessD1(d1, biz);
            synced += 1;
          } catch (err) {
            errors.push({ id: String(biz['id'] ?? ''), error: String(err) });
          }
        }
        const snapshot = await rebuildBusinessesSnapshotR2(env, d1);
        const counts = await countBusinessesD1(d1);
        return jsonResponse(
          200,
          { ok: errors.length === 0, sourceCount: items.length, synced, counts, snapshot: { key: snapshot.key, count: snapshot.count, updatedAt: snapshot.updatedAt }, errors: errors.slice(0, 20) },
          corsHeaders
        );
      }
      if (request.method === 'POST' && normalizedPathname === '/v1/admin/businesses/d1/backfill-recommendations') {
        if (user.role !== 'admin') {
          return jsonResponse(403, { error: 'Admin access required.' }, corsHeaders);
        }
        if (!env.FIREBASE_SERVICE_ACCOUNT_JSON) {
          return jsonResponse(503, { error: 'FIREBASE_SERVICE_ACCOUNT_JSON is not configured.' }, corsHeaders);
        }
        const businesses = await listAllBusinessesD1(d1, { maxItems: 1000 });
        let sourceCount = 0;
        let synced = 0;
        const errors: Array<{ businessId: string; id: string; error: string }> = [];
        for (const biz of businesses) {
          const businessId = String(biz['id'] ?? '').trim();
          if (!businessId) continue;
          try {
            const recs = await firestoreListCollection<Record<string, unknown>>(
              env.FIREBASE_SERVICE_ACCOUNT_JSON,
              `businesses/${businessId}/recommendations`,
              300
            );
            sourceCount += recs.length;
            for (const rec of recs) {
              try {
                await upsertBusinessRecommendationD1(d1, businessId, rec);
                synced += 1;
              } catch (err) {
                errors.push({ businessId, id: String(rec['id'] ?? rec['userId'] ?? ''), error: String(err) });
              }
            }
          } catch (err) {
            errors.push({ businessId, id: '', error: String(err) });
          }
        }
        const counts = await countBusinessesD1(d1);
        return jsonResponse(
          200,
          { ok: errors.length === 0, businessesScanned: businesses.length, sourceCount, synced, counts, errors: errors.slice(0, 20) },
          corsHeaders
        );
      }
      return jsonResponse(404, { error: 'Route not found.' }, corsHeaders);
    }

    if (normalizedPathname.startsWith('/v1/admin/cms/')) {
      const handled = await handleCmsFoundationRoutes({
        request,
        env,
        user,
        pathname: normalizedPathname,
        respond: (status, body, extraHeaders) =>
          jsonResponse(status, body, corsHeaders, extraHeaders),
      });
      if (handled) return handled;
    }

    if (normalizedPathname.startsWith('/v1/admin/news/')) {
      const handled = await handleNewsAdminRoutes({
        request,
        env,
        user,
        pathname: normalizedPathname,
        respond: (status, body, extraHeaders) =>
          jsonResponse(status, body, corsHeaders, extraHeaders),
      });
      if (handled) return handled;
    }

    if (normalizedPathname.startsWith('/v1/community/')) {
      if (env.FIREBASE_SERVICE_ACCOUNT_JSON && normalizedPathname.startsWith('/v1/community/groups/')) {
        const groupHandled = await handleGroupRoutes({
          request,
          saJson: env.FIREBASE_SERVICE_ACCOUNT_JSON,
          user,
          pathname: normalizedPathname,
          respond: (status, body) => jsonResponse(status, body, corsHeaders),
        });
        if (groupHandled) return groupHandled;
      }
      const ownerD1 = getNewsD1(env);
      if (ownerD1) {
        const ownerHandled = await handleOwnerMutationRoutes({
          request,
          env,
          db: ownerD1,
          user,
          pathname: normalizedPathname,
          corsHeaders,
        });
        if (ownerHandled) return ownerHandled;
      }
      const handled = await handleCommunityCommerceRoutes({
        request,
        env,
        user,
        pathname: normalizedPathname,
        respond: (status, body, extraHeaders) =>
          jsonResponse(status, body, corsHeaders, extraHeaders),
      });
      if (handled) return handled;
    }

    if (
      normalizedPathname === '/api/notifications' ||
      normalizedPathname.startsWith('/api/notifications/') ||
      normalizedPathname.startsWith('/api/admin/notifications/')
    ) {
      const handled = await handleNotificationRoutes({
        request,
        env,
        user,
        pathname: normalizedPathname,
        respond: (status, body, extraHeaders) =>
          jsonResponse(status, body, corsHeaders, extraHeaders),
      });
      if (handled) return handled;
    }

    if (normalizedPathname === '/v1/media/presign-upload') {
      return await handlePresignUpload(request, env, user, corsHeaders);
    }
    if (normalizedPathname === '/v1/media/presign-read') {
      return await handlePresignRead(request, env, user, corsHeaders);
    }
    if (normalizedPathname === '/v1/media/delete') {
      return await handleDeleteMedia(request, env, user, corsHeaders);
    }
    if (normalizedPathname === '/v1/media/cleanup') {
      return await handleCleanupMedia(request, env, user, corsHeaders);
    }
    if (normalizedPathname === '/v1/admin/set-claims') {
      return await handleAdminSetClaims(request, env, user, corsHeaders);
    }
    if (normalizedPathname === '/v1/guest/report-rate-check') {
      if (user.accountStatus !== 'active') {
        throw new PolicyError(403, 'Account is suspended or inactive.');
      }
      if (!user.isAnonymous) {
        return jsonResponse(200, { allowed: true, remaining: 100 }, corsHeaders);
      }
      const body = await parseJsonBody<{ maxPerHour?: number }>(request).catch(() => ({
        maxPerHour: 5,
      }));
      const cap = Math.max(1, Math.min(50, Number(body.maxPerHour ?? 5)));
      const rate = await checkUploadRateLimit(
        `guest_report:${user.uid}`,
        env.RATE_LIMIT_KV,
        cap,
        60 * 60 * 1000
      );
      if (!rate.allowed) {
        return jsonResponse(
          429,
          { error: 'Guest content-report hourly limit reached. Sign up for unlimited reporting.' },
          corsHeaders,
          { 'Retry-After': String(Math.max(1, Math.ceil((rate.resetAtMs - Date.now()) / 1000))) }
        );
      }
      return jsonResponse(200, { allowed: true, remaining: rate.remaining }, corsHeaders);
    }

    return jsonResponse(404, { error: 'Route not found.' }, corsHeaders);
  } catch (err) {
    if (err instanceof AuthError || err instanceof PolicyError) {
      return jsonResponse(err.status, { error: err.message }, corsHeaders);
    }
    if (err instanceof SyncConflictError) {
      return jsonResponse(
        409,
        { error: err.message, code: err.code, sourceId: err.sourceId },
        corsHeaders
      );
    }
    if (err instanceof FirestoreQuotaError) {
      console.error(
        JSON.stringify({
          event: 'firestore_quota_429',
          path: normalizedPathname,
          isDailyQuotaExceeded: err.isDailyQuotaExceeded,
          retryAfterSeconds: err.retryAfterSeconds,
          message: err.message,
        })
      );
      return jsonResponse(
        429,
        {
          error: err.isDailyQuotaExceeded
            ? 'Firestore daily free-tier read/write quota is exhausted. Please retry after quota resets or reduce repeated syncs.'
            : 'Firestore is temporarily rate-limiting requests. Please retry shortly.',
          code: err.isDailyQuotaExceeded ? 'FIRESTORE_DAILY_QUOTA_EXCEEDED' : 'FIRESTORE_RATE_LIMITED',
          retryAfterSeconds: err.retryAfterSeconds,
        },
        corsHeaders,
        { 'Retry-After': String(err.retryAfterSeconds) }
      );
    }
    const msg = err instanceof Error ? err.message : 'Internal worker error.';
    return jsonResponse(500, { error: msg }, corsHeaders);
  }
}

export default {
  fetch: (request: Request, env: WorkerEnv) => handleWorkerRequest(request, env),
  async scheduled(
    controller: WorkerScheduledController,
    env: WorkerEnv,
    ctx: WorkerExecutionContext
  ): Promise<void> {
    if (!env.FIREBASE_SERVICE_ACCOUNT_JSON) {
      console.log(
        JSON.stringify({
          event: 'news_cron_skipped',
          cron: controller.cron,
          reason: 'FIREBASE_SERVICE_ACCOUNT_JSON not configured',
        })
      );
      return;
    }
    const budget = new ExecutionBudgetTracker();
    const lockAcquired = await acquireCronExecutionLock(
      env.RATE_LIMIT_KV,
      `cron_lock:${controller.cron}:${Math.floor(controller.scheduledTime / 60_000)}`,
      600
    );
    if (!lockAcquired) {
      console.log(
        JSON.stringify({
          event: 'cron_duplicate_skipped',
          cron: controller.cron,
          scheduledTime: controller.scheduledTime,
        })
      );
      return;
    }

    const cronSession = new FirestoreRequestSession(env.FIREBASE_SERVICE_ACCOUNT_JSON, {
      requestId: `cron_${controller.scheduledTime}`,
    });
    const tasks: Promise<void>[] = [];
    tasks.push(runScheduledNewsSyncCycle({
      saJson: env.FIREBASE_SERVICE_ACCOUNT_JSON,
      triggeredBy: `cron:${controller.cron}`,
      triggerType: 'cron',
      userAgent: env.NEWS_BOT_USER_AGENT,
      maxSources: boundedConfig(env.CRON_MAX_SOURCES, 3, 1, 5),
      maxArticlesPerSource: boundedConfig(env.CRON_MAX_ARTICLES_PER_SOURCE, 10, 1, 15),
      kv: env.RATE_LIMIT_KV,
      requestId: cronSession.metrics.requestId,
      db: getNewsD1(env),
    }).then(async (res) => {
      if (res.totalPublished > 0 && env.FIREBASE_SERVICE_ACCOUNT_JSON) {
        const recipients = await findActiveLocalityRecipients(
          env.FIREBASE_SERVICE_ACCOUNT_JSON,
          ['loc_in_ga']
        ).catch(() => [] as string[]);
        if (recipients.length > 0) {
          const count = res.totalPublished;
          await dispatchNotificationToRecipients({
            env,
            type: 'local_news',
            actorId: 'system:news-cron',
            actorName: 'Goa Connect News',
            targetType: 'news',
            targetId: 'latest',
            categoryTag: 'local_news',
            title: count === 1 ? '1 new Goa news story' : `${count} new Goa news stories`,
            body: 'Tap to read the latest verified updates from your locality and Goa.',
            dedupeKey: `news_cron_${controller.scheduledTime}`,
            recipientUserIds: recipients,
            preferQueue: true,
          }).catch((err) => {
            console.warn('[push] cron news dispatch failed:', err instanceof Error ? err.message : err);
          });
        }
      }
      await refreshNewsSnapshotsBestEffort(env, env.FIREBASE_SERVICE_ACCOUNT_JSON, 'both');
      console.log(JSON.stringify({
        event: 'news_cron_completed',
        cron: controller.cron,
        scheduledTime: controller.scheduledTime,
        elapsedMs: budget.elapsedMs(),
        ...res,
      }));
    }).catch((err) => {
      controller.noRetry();
      console.error(JSON.stringify({ event: 'news_cron_failed', cron: controller.cron, error: err instanceof Error ? err.message : String(err) }));
    }));
    tasks.push(runScheduledCommunityPostPublication(
      env.FIREBASE_SERVICE_ACCOUNT_JSON,
      `cron:${controller.cron}:${controller.scheduledTime}`
    ).then((result) => {
      console.log(JSON.stringify({
        event: 'community_post_schedule_completed',
        cron: controller.cron,
        elapsedMs: budget.elapsedMs(),
        ...result,
      }));
    }).catch((err) => {
      controller.noRetry();
      console.error(JSON.stringify({ event: 'community_post_schedule_failed', cron: controller.cron, error: err instanceof Error ? err.message : String(err) }));
    }));
    tasks.push(expireStaleAlertsAndNews(
      env.FIREBASE_SERVICE_ACCOUNT_JSON,
      Date.now(),
      cronSession
    ).then((result) => {
      console.log(JSON.stringify({
        event: 'expiry_cleanup_completed',
        cron: controller.cron,
        elapsedMs: budget.elapsedMs(),
        ...result,
      }));
    }).catch((err) => {
      console.error(JSON.stringify({ event: 'expiry_cleanup_failed', cron: controller.cron, error: err instanceof Error ? err.message : String(err) }));
    }));
    tasks.push(
      processPendingExpoReceipts(env)
        .then((result) => {
          console.log(JSON.stringify({
            event: 'expo_receipts_completed',
            cron: controller.cron,
            elapsedMs: budget.elapsedMs(),
            ...result,
          }));
        })
        .catch((err) => {
          console.error(JSON.stringify({
            event: 'expo_receipts_failed',
            cron: controller.cron,
            error: err instanceof Error ? err.message : String(err),
          }));
        })
    );
    tasks.push(
      runScheduledEventRemindersCycle(env)
        .then((result) => {
          console.log(JSON.stringify({
            event: 'event_reminders_completed',
            cron: controller.cron,
            elapsedMs: budget.elapsedMs(),
            ...result,
          }));
        })
        .catch((err) => {
          console.error(JSON.stringify({
            event: 'event_reminders_failed',
            cron: controller.cron,
            error: err instanceof Error ? err.message : String(err),
          }));
        })
    );
    const reconD1 = getNewsD1(env);
    if (reconD1) {
      tasks.push(
        reconcileDirtySnapshots(env, reconD1)
          .then((result) => {
            if (result.businessesRebuilt || result.marketplaceRebuilt || result.errors.length > 0) {
              console.log(JSON.stringify({ event: 'snapshot_reconciliation', cron: controller.cron, ...result }));
            }
          })
          .catch((err) => {
            console.error(JSON.stringify({ event: 'snapshot_reconciliation_failed', error: String(err) }));
          })
      );
    }
    ctx.waitUntil(Promise.all(tasks));
  },
  async queue(
    batch: QueueMessageBatch<NotificationQueueJobPayload>,
    env: WorkerEnv,
    _ctx: WorkerExecutionContext
  ): Promise<void> {
    if (!env.FIREBASE_SERVICE_ACCOUNT_JSON) {
      return;
    }
    await processNotificationQueueBatch(batch, env);
  },
};

function boundedConfig(raw: string | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? Math.max(min, Math.min(max, Math.floor(parsed))) : fallback;
}
