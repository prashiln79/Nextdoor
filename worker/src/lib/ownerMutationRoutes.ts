import type { D1DatabaseBinding, WorkerEnv } from '../types/env';
import type { VerifiedFirebaseUser } from './firebaseAuth';
import {
  rebuildBusinessesSnapshotR2,
  upsertBusinessD1,
} from './businessesD1Repository';
import {
  deleteMarketplaceListingD1,
  getMarketplaceListingD1,
  rebuildMarketplaceSnapshotR2,
  upsertMarketplaceListingD1,
} from './cmsEventsMarketD1';

export const DIRTY_BUSINESSES_KV_KEY = 'snapshot_dirty:businesses';
export const DIRTY_MARKETPLACE_KV_KEY = 'snapshot_dirty:marketplace';

function isStaff(user: VerifiedFirebaseUser): boolean {
  return user.role === 'admin' || user.role === 'moderator';
}

function jsonResp(
  status: number,
  body: unknown,
  corsHeaders: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

async function markSnapshotDirty(
  env: WorkerEnv,
  key: string
): Promise<void> {
  await env.RATE_LIMIT_KV?.put(key, String(Date.now()), {
    expirationTtl: 86_400,
  }).catch(() => undefined);
}

async function clearSnapshotDirty(
  env: WorkerEnv,
  key: string
): Promise<void> {
  await env.RATE_LIMIT_KV?.put(key, '', { expirationTtl: 60 }).catch(() => undefined);
}

/**
 * Scheduled reconciliation: rebuilds ONLY snapshots marked dirty (no full scans).
 * Clears each dirty marker only after the R2 rebuild succeeds.
 */
export async function reconcileDirtySnapshots(
  env: WorkerEnv,
  db: D1DatabaseBinding
): Promise<{ businessesRebuilt: boolean; marketplaceRebuilt: boolean; errors: string[] }> {
  const errors: string[] = [];
  let businessesRebuilt = false;
  let marketplaceRebuilt = false;

  const [bizDirty, mktDirty] = await Promise.all([
    env.RATE_LIMIT_KV?.get(DIRTY_BUSINESSES_KV_KEY).catch(() => null),
    env.RATE_LIMIT_KV?.get(DIRTY_MARKETPLACE_KV_KEY).catch(() => null),
  ]);

  if (bizDirty) {
    try {
      await rebuildBusinessesSnapshotR2(env, db);
      await clearSnapshotDirty(env, DIRTY_BUSINESSES_KV_KEY);
      businessesRebuilt = true;
    } catch (err) {
      errors.push(`businesses: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (mktDirty) {
    try {
      await rebuildMarketplaceSnapshotR2(env, db);
      await clearSnapshotDirty(env, DIRTY_MARKETPLACE_KV_KEY);
      marketplaceRebuilt = true;
    } catch (err) {
      errors.push(`marketplace: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return { businessesRebuilt, marketplaceRebuilt, errors };
}

export async function handleOwnerMutationRoutes(params: {
  request: Request;
  env: WorkerEnv;
  db: D1DatabaseBinding;
  user: VerifiedFirebaseUser;
  pathname: string;
  corsHeaders: Record<string, string>;
}): Promise<Response | null> {
  const { request, env, db, user, pathname, corsHeaders } = params;

  // POST /v1/community/businesses/sync — authenticated owner create/update in D1 + R2
  if (request.method === 'POST' && pathname === '/v1/community/businesses/sync') {
    if (user.isAnonymous) {
      return jsonResp(403, { error: 'Registered account required.' }, corsHeaders);
    }
    let body: { business?: Record<string, unknown> };
    try {
      body = (await request.json()) as { business?: Record<string, unknown> };
    } catch {
      return jsonResp(400, { error: 'Invalid JSON request body.' }, corsHeaders);
    }
    const incoming = body.business;
    if (!incoming || typeof incoming !== 'object') {
      return jsonResp(400, { error: 'business object is required.' }, corsHeaders);
    }
    const id = String(incoming['id'] ?? '').trim();
    const name = String(incoming['name'] ?? '').trim();
    if (!id || name.length < 2) {
      return jsonResp(400, { error: 'business.id and business.name (min 2 chars) are required.' }, corsHeaders);
    }

    const existingRow = await db
      .prepare(`SELECT data_json FROM businesses WHERE id = ?`)
      .bind(id)
      .first<{ data_json: string }>();
    const existing = existingRow?.data_json
      ? (JSON.parse(existingRow.data_json) as Record<string, unknown>)
      : null;

    if (existing && !isStaff(user)) {
      const ownerId = String(existing['ownerId'] ?? '');
      const reps = Array.isArray(existing['authorizedRepresentatives'])
        ? existing['authorizedRepresentatives'].map(String)
        : [];
      if (ownerId !== user.uid && !reps.includes(user.uid)) {
        return jsonResp(403, { error: 'You do not have permission to edit this business.' }, corsHeaders);
      }
    }

    // Prevent unauthorised status/verification escalation by non-staff owners
    const sanitized: Record<string, unknown> = existing
      ? {
          ...existing,
          ...incoming,
          id,
          name: name.slice(0, 140),
          ownerId: existing['ownerId'] ?? user.uid,
          status: isStaff(user) ? incoming['status'] ?? existing['status'] : existing['status'],
          isVerified: isStaff(user) ? Boolean(incoming['isVerified']) : Boolean(existing['isVerified']),
          verificationStatus: isStaff(user)
            ? incoming['verificationStatus'] ?? existing['verificationStatus']
            : existing['verificationStatus'],
          recommendationCount: existing['recommendationCount'] ?? 0,
          ratingAverage: existing['ratingAverage'] ?? null,
          ratingCount: existing['ratingCount'] ?? 0,
          updatedAt: Date.now(),
        }
      : {
          ...incoming,
          id,
          name: name.slice(0, 140),
          ownerId: user.uid,
          status: isStaff(user) ? incoming['status'] ?? 'pending' : 'pending',
          isVerified: isStaff(user) ? Boolean(incoming['isVerified']) : false,
          verificationStatus: isStaff(user)
            ? incoming['verificationStatus'] ?? 'unverified'
            : 'unverified',
          recommendationCount: 0,
          ratingAverage: null,
          ratingCount: 0,
          createdAt: Number(incoming['createdAt'] ?? Date.now()) || Date.now(),
          updatedAt: Date.now(),
        };

    await upsertBusinessD1(db, sanitized);
    await markSnapshotDirty(env, DIRTY_BUSINESSES_KV_KEY);

    let snapshotRebuilt = false;
    try {
      await rebuildBusinessesSnapshotR2(env, db);
      await clearSnapshotDirty(env, DIRTY_BUSINESSES_KV_KEY);
      snapshotRebuilt = true;
    } catch (err) {
      console.warn('[reconcile] deferred businesses snapshot rebuild:', err);
    }

    return jsonResp(
      200,
      { ok: true, id, status: sanitized['status'], snapshotRebuilt },
      corsHeaders
    );
  }

  // POST /v1/community/marketplace/sync — authenticated seller create/update in D1 + R2
  if (request.method === 'POST' && pathname === '/v1/community/marketplace/sync') {
    if (user.isAnonymous) {
      return jsonResp(403, { error: 'Registered account required.' }, corsHeaders);
    }
    let body: { listing?: Record<string, unknown> };
    try {
      body = (await request.json()) as { listing?: Record<string, unknown> };
    } catch {
      return jsonResp(400, { error: 'Invalid JSON request body.' }, corsHeaders);
    }
    const incoming = body.listing;
    if (!incoming || typeof incoming !== 'object') {
      return jsonResp(400, { error: 'listing object is required.' }, corsHeaders);
    }
    const id = String(incoming['id'] ?? '').trim();
    const title = String(incoming['title'] ?? '').trim();
    const priceInr = Number(incoming['priceInr'] ?? incoming['price'] ?? 0);
    if (!id || title.length < 2) {
      return jsonResp(400, { error: 'listing.id and listing.title (min 2 chars) are required.' }, corsHeaders);
    }
    if (!Number.isFinite(priceInr) || priceInr < 0) {
      return jsonResp(400, { error: 'listing.priceInr must be a non-negative number.' }, corsHeaders);
    }

    const existing = await getMarketplaceListingD1(db, id);
    if (existing && !isStaff(user) && String(existing['sellerId'] ?? '') !== user.uid) {
      return jsonResp(403, { error: 'You do not have permission to edit this listing.' }, corsHeaders);
    }

    const allowedOwnerStatuses = new Set(['active', 'sold', 'archived', 'pending']);
    const requestedStatus = String(incoming['status'] ?? existing?.['status'] ?? 'active');
    const resolvedStatus = isStaff(user)
      ? requestedStatus
      : existing?.['status'] === 'removed' || existing?.['status'] === 'suspended'
        ? existing['status']
        : allowedOwnerStatuses.has(requestedStatus)
          ? requestedStatus
          : 'active';

    const sanitized: Record<string, unknown> = existing
      ? {
          ...existing,
          ...incoming,
          id,
          title: title.slice(0, 140),
          sellerId: existing['sellerId'] ?? user.uid,
          priceInr,
          status: resolvedStatus,
          updatedAt: Date.now(),
        }
      : {
          ...incoming,
          id,
          title: title.slice(0, 140),
          sellerId: user.uid,
          priceInr,
          status: resolvedStatus,
          createdAt: Number(incoming['createdAt'] ?? Date.now()) || Date.now(),
          updatedAt: Date.now(),
        };

    await upsertMarketplaceListingD1(db, sanitized);
    await markSnapshotDirty(env, DIRTY_MARKETPLACE_KV_KEY);

    let snapshotRebuilt = false;
    try {
      await rebuildMarketplaceSnapshotR2(env, db);
      await clearSnapshotDirty(env, DIRTY_MARKETPLACE_KV_KEY);
      snapshotRebuilt = true;
    } catch (err) {
      console.warn('[reconcile] deferred marketplace snapshot rebuild:', err);
    }

    return jsonResp(
      200,
      { ok: true, id, status: sanitized['status'], snapshotRebuilt },
      corsHeaders
    );
  }

  // DELETE /v1/community/marketplace/:listingId — seller or staff delete
  if (request.method === 'DELETE' && pathname.startsWith('/v1/community/marketplace/')) {
    if (user.isAnonymous) {
      return jsonResp(403, { error: 'Registered account required.' }, corsHeaders);
    }
    const listingId = decodeURIComponent(
      pathname.slice('/v1/community/marketplace/'.length)
    ).trim();
    if (!listingId) {
      return jsonResp(400, { error: 'listingId is required.' }, corsHeaders);
    }
    const existing = await getMarketplaceListingD1(db, listingId);
    if (!existing) {
      return jsonResp(404, { error: 'Listing not found.' }, corsHeaders);
    }
    if (!isStaff(user) && String(existing['sellerId'] ?? '') !== user.uid) {
      return jsonResp(403, { error: 'You do not have permission to delete this listing.' }, corsHeaders);
    }
    await deleteMarketplaceListingD1(db, listingId);
    await markSnapshotDirty(env, DIRTY_MARKETPLACE_KV_KEY);

    let snapshotRebuilt = false;
    try {
      await rebuildMarketplaceSnapshotR2(env, db);
      await clearSnapshotDirty(env, DIRTY_MARKETPLACE_KV_KEY);
      snapshotRebuilt = true;
    } catch (err) {
      console.warn('[reconcile] deferred marketplace snapshot rebuild:', err);
    }

    return jsonResp(200, { ok: true, deletedId: listingId, snapshotRebuilt }, corsHeaders);
  }

  return null;
}
