import { getFirebaseDb } from '../../../config/firebase';
import { R2_WORKER_URL } from '../../../config/env';
import {
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from '../../../config/firestoreClient';
import { appCollection, appDoc } from '../../../config/firestorePaths';
import {
  buildLocalitySnapshot,
  canUserRecommendBusiness,
  computeBusinessRatingAggregate,
  GOA_LOCALITIES_SEED,
  normalizeBusinessStarRating,
  type BusinessCategory,
  type BusinessClaimRelationship,
  type BusinessClaimRequest,
  type BusinessPrivateContact,
  type BusinessProfile,
  type BusinessRecommendation,
  type BusinessUpdateItem,
  type ContentReportReason,
  type LocalitySnapshot,
  type MediaAttachment,
  type UserPublic,
} from '../../../shared';
import {
  callCommunityWorker,
  uploadCompressedImageToR2,
} from '../../../services/r2MediaClient';

const localityById = new Map(GOA_LOCALITIES_SEED.map((l) => [l.id, l]));

function resolveLocalityFields(locality: LocalitySnapshot) {
  const seed = localityById.get(locality.id) ?? localityById.get('loc_in_ga')!;
  const ancestors = Array.from(new Set([...seed.ancestors, locality.id])).slice(0, 6);
  const snapshot = buildLocalitySnapshot(seed, localityById);
  return { ancestors, snapshot };
}

let bizSnapshotMemCache: { items: BusinessProfile[]; cachedAt: number } | null = null;
const BIZ_SNAPSHOT_MEM_TTL_MS = 2 * 60_000;

export async function fetchAllActiveBusinesses(maxItems = 500): Promise<BusinessProfile[]> {
  if (
    bizSnapshotMemCache &&
    Date.now() - bizSnapshotMemCache.cachedAt < BIZ_SNAPSHOT_MEM_TTL_MS &&
    bizSnapshotMemCache.items.length > 0
  ) {
    return bizSnapshotMemCache.items.slice(0, maxItems);
  }

  // Fast path: R2/D1 public snapshot (0 Firestore reads)
  try {
    const res = await fetch(`${R2_WORKER_URL}/v1/public/businesses`, {
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      const payload = (await res.json()) as { items?: BusinessProfile[] };
      if (Array.isArray(payload.items) && payload.items.length > 0) {
        const active = payload.items.filter((b) => b.status === 'active');
        bizSnapshotMemCache = { items: active, cachedAt: Date.now() };
        return active.slice(0, maxItems);
      }
    }
  } catch {
    // Fall through to Firestore if snapshot endpoint is unreachable or empty
  }

  const db = getFirebaseDb();
  const snap = await getDocs(
    query(appCollection(db, 'businesses'), where('status', '==', 'active'), limit(maxItems))
  );
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<BusinessProfile, 'id'>) }))
    .filter((b) => b.status === 'active');
}

/**
 * Bounded locality-scoped query for Explore previews & tile counts.
 * Dramatically cuts Firestore reads compared to scanning all 500 businesses.
 */
export async function fetchBusinessesForExploreScope(
  localityId: string,
  ancestors: readonly string[],
  scope: 'my_locality' | 'nearby' | 'all_goa',
  maxItems = 40
): Promise<BusinessProfile[]> {
  // Fast path: reuse in-memory cache or R2/D1 public snapshot (0 Firestore reads when populated)
  const filterByScope = (active: BusinessProfile[]) => {
    if (scope === 'all_goa' || localityId === 'loc_in_ga') {
      return active.slice(0, Math.min(Math.max(maxItems, 500), 500));
    }
    const targetId =
      scope === 'nearby'
        ? ancestors[3] || ancestors[2] || localityId
        : localityId;
    return active
      .filter(
        (b) =>
          b.localityId === targetId ||
          (Array.isArray(b.localityAncestors) && b.localityAncestors.includes(targetId))
      )
      .slice(0, maxItems);
  };

  if (
    bizSnapshotMemCache &&
    Date.now() - bizSnapshotMemCache.cachedAt < BIZ_SNAPSHOT_MEM_TTL_MS &&
    bizSnapshotMemCache.items.length > 0
  ) {
    return filterByScope(bizSnapshotMemCache.items);
  }

  try {
    const cachedRes = await fetch(`${R2_WORKER_URL}/v1/public/businesses`, {
      headers: { Accept: 'application/json' },
    });
    if (cachedRes.ok) {
      const payload = (await cachedRes.json()) as { items?: BusinessProfile[] };
      if (Array.isArray(payload.items) && payload.items.length > 0) {
        const active = payload.items.filter((b) => b.status === 'active');
        bizSnapshotMemCache = { items: active, cachedAt: Date.now() };
        return filterByScope(active);
      }
    }
  } catch {
    // Fall through to Firestore if snapshot endpoint is unreachable or empty
  }

  const db = getFirebaseDb();
  const col = appCollection(db, 'businesses');

  if (scope === 'all_goa' || localityId === 'loc_in_ga') {
    const snap = await getDocs(
      query(col, where('status', '==', 'active'), limit(Math.min(Math.max(maxItems, 500), 500)))
    );
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<BusinessProfile, 'id'>) }))
      .filter((b) => b.status === 'active');
  }

  // For 'my_locality' scope on exact locality; for 'nearby' widen to taluka/district ancestor
  const targetId =
    scope === 'nearby'
      ? ancestors[3] || ancestors[2] || localityId
      : localityId;

  try {
    const snap = await getDocs(
      query(
        col,
        where('status', '==', 'active'),
        where('localityAncestors', 'array-contains', targetId),
        limit(maxItems)
      )
    );
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<BusinessProfile, 'id'>) }))
      .filter((b) => b.status === 'active');
  } catch {
    // Graceful fallback if composite index is absent in a dev project
    const fallbackSnap = await getDocs(
      query(col, where('status', '==', 'active'), limit(Math.min(maxItems * 2, 80)))
    );
    return fallbackSnap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<BusinessProfile, 'id'>) }))
      .filter((b) => b.status === 'active');
  }
}

export async function fetchBusinessByIdMobile(
  businessId: string
): Promise<BusinessProfile | null> {
  const snap = await getDoc(appDoc(getFirebaseDb(), 'businesses', businessId));
  if (!snap.exists()) return null;
  return { id: snap.id, ...(snap.data() as Omit<BusinessProfile, 'id'>) };
}

export async function createBusinessSubmissionMobile(input: {
  owner: UserPublic;
  name: string;
  category: BusinessCategory;
  description: string;
  serviceAreaText: string;
  address?: string;
  locality: LocalitySnapshot;
  contactPhone?: string;
  websiteUrl?: string;
  openingHours?: string;
  services?: string[];
  ownerEmail?: string;
  ownerPhone?: string;
  logoUri?: string | null;
  coverUri?: string | null;
  galleryUris?: string[];
}): Promise<string> {
  const db = getFirebaseDb();
  const ref = doc(appCollection(db, 'businesses'));
  const { ancestors, snapshot } = resolveLocalityFields(input.locality);
  const now = Date.now();

  let logoUrl: string | null = null;
  if (input.logoUri) {
    logoUrl = (
      await uploadCompressedImageToR2({
        localUri: input.logoUri,
        scope: 'business_image',
        entityId: ref.id,
        ownerId: input.owner.id,
      })
    ).url;
  }

  let coverUrl: string | null = null;
  if (input.coverUri) {
    coverUrl = (
      await uploadCompressedImageToR2({
        localUri: input.coverUri,
        scope: 'business_image',
        entityId: ref.id,
        ownerId: input.owner.id,
      })
    ).url;
  }

  const gallery: MediaAttachment[] = [];
  for (const uri of (input.galleryUris ?? []).slice(0, 6)) {
    const up = await uploadCompressedImageToR2({
      localUri: uri,
      scope: 'business_image',
      entityId: ref.id,
      ownerId: input.owner.id,
    });
    gallery.push({
      mediaId: up.mediaId,
      objectKey: up.objectKey,
      url: up.url,
      ...(up.thumbUrl ? { thumbUrl: up.thumbUrl } : {}),
      ...(up.thumbnailObjectKey ? { thumbnailObjectKey: up.thumbnailObjectKey } : {}),
      type: 'image',
      mimeType: up.mimeType,
      fileSize: up.fileSize,
      width: Math.round(up.width),
      height: Math.round(up.height),
    });
  }

  const businessPayload = {
    id: ref.id,
    ownerId: input.owner.id,
    name: input.name.trim(),
    logoUrl,
    coverUrl,
    gallery,
    description: input.description.trim(),
    category: input.category,
    serviceAreaText: input.serviceAreaText.trim() || snapshot.name,
    address: input.address?.trim() || null,
    localityId: snapshot.id,
    localityAncestors: ancestors,
    localitySnapshot: snapshot,
    contactPhone: input.contactPhone?.trim() || null,
    websiteUrl: input.websiteUrl?.trim() || null,
    openingHours: input.openingHours?.trim() || null,
    services: (input.services ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 15),
    authorizedRepresentatives: [],
    claimedStatus: 'unclaimed',
    claimedBy: null,
    claimedAt: null,
    verificationStatus: 'unverified',
    verifiedBy: null,
    verifiedAt: null,
    isVerified: false,
    recommendationCount: 0,
    ratingAverage: null,
    ratingCount: 0,
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  };

  await setDoc(ref, businessPayload);

  if (input.ownerEmail?.trim() || input.ownerPhone?.trim()) {
    await setDoc(appDoc(db, 'businesses', ref.id, 'private', 'contact'), {
      ownerEmail: input.ownerEmail?.trim() || null,
      ownerPhone: input.ownerPhone?.trim() || null,
      privateNotes: 'Submitted from mobile app',
      updatedBy: input.owner.id,
      updatedAt: now,
    } satisfies BusinessPrivateContact).catch(() => undefined);
  }

  // Mirror to D1/R2 via authenticated owner route (best-effort; cron reconciles dirty R2)
  await callCommunityWorker('/v1/community/businesses/sync', {
    business: businessPayload,
  }).catch((err) => {
    console.warn('[d1-sync] createBusinessSubmissionMobile:', err);
  });

  return ref.id;
}

export async function updateBusinessProfileMobile(
  businessId: string,
  ownerId: string,
  input: {
    name: string;
    description: string;
    address?: string | null;
    contactPhone?: string | null;
    websiteUrl?: string | null;
    openingHours?: string | null;
    services?: string[];
    existingLogoUrl?: string | null;
    existingCoverUrl?: string | null;
    existingGallery?: MediaAttachment[];
    logoUri?: string | null;
    coverUri?: string | null;
    newGalleryUris?: string[];
  }
): Promise<void> {
  let logoUrl = input.existingLogoUrl ?? null;
  if (input.logoUri) {
    logoUrl = (
      await uploadCompressedImageToR2({
        localUri: input.logoUri,
        scope: 'business_image',
        entityId: businessId,
        ownerId,
      })
    ).url;
  }

  let coverUrl = input.existingCoverUrl ?? null;
  if (input.coverUri) {
    coverUrl = (
      await uploadCompressedImageToR2({
        localUri: input.coverUri,
        scope: 'business_image',
        entityId: businessId,
        ownerId,
      })
    ).url;
  }

  const gallery = [...(input.existingGallery ?? [])];
  for (const uri of (input.newGalleryUris ?? []).slice(0, Math.max(0, 10 - gallery.length))) {
    const up = await uploadCompressedImageToR2({
      localUri: uri,
      scope: 'business_image',
      entityId: businessId,
      ownerId,
    });
    gallery.push({
      mediaId: up.mediaId,
      objectKey: up.objectKey,
      url: up.url,
      ...(up.thumbUrl ? { thumbUrl: up.thumbUrl } : {}),
      ...(up.thumbnailObjectKey ? { thumbnailObjectKey: up.thumbnailObjectKey } : {}),
      type: 'image',
      mimeType: up.mimeType,
      fileSize: up.fileSize,
      width: Math.round(up.width),
      height: Math.round(up.height),
    });
  }

  const patch = {
    name: input.name.trim(),
    description: input.description.trim(),
    address: input.address?.trim() || null,
    contactPhone: input.contactPhone?.trim() || null,
    websiteUrl: input.websiteUrl?.trim() || null,
    openingHours: input.openingHours?.trim() || null,
    services: (input.services ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 15),
    logoUrl,
    coverUrl,
    gallery,
    updatedAt: Date.now(),
  };

  await updateDoc(appDoc(getFirebaseDb(), 'businesses', businessId), patch);

  await callCommunityWorker('/v1/community/businesses/sync', {
    business: { id: businessId, ownerId, ...patch },
  }).catch((err) => {
    console.warn('[d1-sync] updateBusinessProfileMobile:', err);
  });
}

export async function fetchBusinessRecommendationsMobile(
  businessId: string
): Promise<BusinessRecommendation[]> {
  const db = getFirebaseDb();
  const snap = await getDocs(
    query(
      appCollection(db, 'businesses', businessId, 'recommendations'),
      where('status', '==', 'active'),
      limit(60)
    )
  ).catch(() => getDocs(query(appCollection(db, 'businesses', businessId, 'recommendations'), limit(60))).catch(() => null));
  if (!snap) return [];
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<BusinessRecommendation, 'id'>) }))
    .filter((r) => r.status === 'active')
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function submitBusinessRecommendationMobile(
  business: BusinessProfile,
  user: UserPublic,
  locality: LocalitySnapshot,
  note: string,
  rating?: number | null
): Promise<{
  recommendation: BusinessRecommendation;
  recommendationCount: number;
  ratingAverage: number | null;
  ratingCount: number;
}> {
  if (!canUserRecommendBusiness(business, user.id)) {
    throw new Error('Business owners and representatives cannot recommend their own business.');
  }
  const normalizedRating = normalizeBusinessStarRating(rating);

  try {
    return await callCommunityWorker<{
      recommendation: BusinessRecommendation;
      recommendationCount: number;
      ratingAverage: number | null;
      ratingCount: number;
    }>(`/v1/community/businesses/${business.id}/recommend`, {
      note: note.trim(),
      rating: normalizedRating,
      localityId: locality.id,
      localityName: locality.name,
      userName: user.displayName,
      userAvatarUrl: user.avatarUrl,
    });
  } catch {
    const db = getFirebaseDb();
    const now = Date.now();
    const recRef = appDoc(db, 'businesses', business.id, 'recommendations', user.id);
    const [existing, allRecsSnap] = await Promise.all([
      getDoc(recRef),
      getDocs(query(appCollection(db, 'businesses', business.id, 'recommendations'), limit(300))),
    ]);
    const payload: BusinessRecommendation = {
      id: user.id,
      businessId: business.id,
      userId: user.id,
      userSnapshot: {
        displayName: user.displayName,
        avatarUrl: user.avatarUrl,
        badges: user.badges,
      },
      localityId: locality.id,
      localitySnapshot: {
        id: locality.id,
        name: locality.name,
        level: locality.level,
      },
      note: note.trim().slice(0, 500),
      rating: normalizedRating,
      status: 'active',
      moderationNote: null,
      createdAt: existing.exists()
        ? (existing.data() as BusinessRecommendation).createdAt
        : now,
      updatedAt: now,
    };
    const mergedRecs = allRecsSnap.docs
      .map((d) => d.data() as BusinessRecommendation)
      .filter((r) => r.userId !== user.id);
    mergedRecs.push(payload);
    const stats = computeBusinessRatingAggregate(mergedRecs);
    const nextCount = existing.exists()
      ? business.recommendationCount || mergedRecs.filter((r) => r.status === 'active').length
      : (business.recommendationCount || 0) + 1;

    const batch = writeBatch(db);
    if (existing.exists()) {
      batch.update(recRef, {
        note: payload.note,
        rating: payload.rating,
        updatedAt: now,
      });
    } else {
      batch.set(recRef, payload);
    }
    batch.update(appDoc(db, 'businesses', business.id), {
      recommendationCount: nextCount,
      ratingAverage: stats.ratingAverage,
      ratingCount: stats.ratingCount,
      updatedAt: now,
    });
    await batch.commit();
    return {
      recommendation: payload,
      recommendationCount: nextCount,
      ratingAverage: stats.ratingAverage,
      ratingCount: stats.ratingCount,
    };
  }
}

export async function removeBusinessRecommendationMobile(
  business: BusinessProfile,
  userId: string
): Promise<{
  recommendationCount: number;
  ratingAverage: number | null;
  ratingCount: number;
}> {
  try {
    const res = await callCommunityWorker<{
      recommendationCount: number;
      ratingAverage: number | null;
      ratingCount: number;
    }>(`/v1/community/businesses/${business.id}/recommend`, undefined, 'DELETE');
    return {
      recommendationCount: res.recommendationCount,
      ratingAverage: res.ratingAverage ?? null,
      ratingCount: res.ratingCount ?? 0,
    };
  } catch {
    const db = getFirebaseDb();
    const allRecsSnap = await getDocs(
      query(appCollection(db, 'businesses', business.id, 'recommendations'), limit(300))
    );
    const remaining = allRecsSnap.docs
      .map((d) => d.data() as BusinessRecommendation)
      .filter((r) => r.userId !== userId);
    const stats = computeBusinessRatingAggregate(remaining);
    const nextCount = Math.max(0, (business.recommendationCount || 1) - 1);
    const batch = writeBatch(db);
    batch.delete(appDoc(db, 'businesses', business.id, 'recommendations', userId));
    batch.update(appDoc(db, 'businesses', business.id), {
      recommendationCount: nextCount,
      ratingAverage: stats.ratingAverage,
      ratingCount: stats.ratingCount,
      updatedAt: Date.now(),
    });
    await batch.commit();
    return {
      recommendationCount: nextCount,
      ratingAverage: stats.ratingAverage,
      ratingCount: stats.ratingCount,
    };
  }
}

export async function submitBusinessClaimMobile(input: {
  business: BusinessProfile;
  user: UserPublic;
  localityName: string;
  relationship: BusinessClaimRelationship;
  businessPhone?: string;
  businessEmail?: string;
  notes: string;
  proofImageUri: string;
}): Promise<BusinessClaimRequest> {
  const uploaded = await uploadCompressedImageToR2({
    localUri: input.proofImageUri,
    scope: 'verification_proof',
    entityId: `claim_${Date.now()}`,
    ownerId: input.user.id,
    includeThumbnail: false,
  });

  const res = await callCommunityWorker<{ claim: BusinessClaimRequest }>(
    `/v1/community/businesses/${input.business.id}/claim`,
    {
      relationship: input.relationship,
      businessPhone: input.businessPhone?.trim() || null,
      businessEmail: input.businessEmail?.trim() || null,
      proofObjectKeys: [uploaded.objectKey],
      notes: input.notes.trim(),
      claimantName: input.user.displayName,
      claimantLocalityName: input.localityName,
    }
  );
  return res.claim;
}

export async function fetchBusinessUpdatesMobile(
  businessId: string
): Promise<BusinessUpdateItem[]> {
  const snap = await getDocs(
    query(
      appCollection(getFirebaseDb(), 'businesses', businessId, 'updates'),
      where('status', '==', 'active'),
      limit(20)
    )
  ).catch(() =>
    getDocs(query(appCollection(getFirebaseDb(), 'businesses', businessId, 'updates'), limit(20))).catch(
      () => null
    )
  );
  if (!snap) return [];
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<BusinessUpdateItem, 'id'>) }))
    .filter((u) => u.status === 'active')
    .sort((a, b) => b.createdAt - a.createdAt);
}

export async function postBusinessUpdateMobile(
  businessId: string,
  authorId: string,
  title: string,
  body: string
): Promise<BusinessUpdateItem> {
  const db = getFirebaseDb();
  const ref = doc(appCollection(db, 'businesses', businessId, 'updates'));
  const now = Date.now();
  const item: BusinessUpdateItem = {
    id: ref.id,
    businessId,
    authorId,
    title: title.trim(),
    body: body.trim(),
    media: [] as MediaAttachment[],
    status: 'active',
    createdAt: now,
    updatedAt: now,
  };
  await setDoc(ref, item);
  return item;
}

export async function reportBusinessOrRecommendationMobile(input: {
  reporterId: string;
  targetType: 'business' | 'businessRecommendation';
  targetId: string;
  targetPath: string;
  reason: ContentReportReason;
  details: string;
}): Promise<void> {
  const ref = doc(appCollection(getFirebaseDb(), 'contentReports'));
  await setDoc(ref, {
    id: ref.id,
    reporterId: input.reporterId,
    targetType: input.targetType,
    targetId: input.targetId,
    targetPath: input.targetPath,
    reason: input.reason,
    details: input.details.trim().slice(0, 1000),
    status: 'pending',
    reviewedBy: null,
    resolutionNote: null,
    createdAt: Date.now(),
    resolvedAt: null,
  });
}
