import {
  buildUserTokenFirestoreAuth,
  firestoreDeleteDoc,
  firestoreGetDoc,
  firestoreListCollection,
  firestorePatchDoc,
  firestoreSetDoc,
} from './firebaseRestAdmin';
import { extractBearerToken, type VerifiedFirebaseUser } from './firebaseAuth';
import { PolicyError } from './mediaPolicy';
import type { WorkerEnv } from '../types/env';

export interface CommunityBusinessDoc {
  id: string;
  ownerId: string;
  name: string;
  localityId: string;
  localityAncestors?: string[];
  localitySnapshot?: {
    id: string;
    name: string;
    level: string;
  };
  authorizedRepresentatives?: string[];
  claimedStatus?: 'unclaimed' | 'claim_pending' | 'claimed';
  claimedBy?: string | null;
  claimedAt?: number | null;
  verificationStatus?: 'unverified' | 'pending' | 'verified' | 'rejected';
  verifiedBy?: string | null;
  verifiedAt?: number | null;
  isVerified: boolean;
  recommendationCount: number;
  ratingAverage?: number | null;
  ratingCount?: number;
  status: 'pending' | 'active' | 'suspended';
  createdAt: number;
  updatedAt: number;
}

export interface CommunityRecommendationDoc {
  id: string;
  businessId: string;
  userId: string;
  userSnapshot: {
    displayName: string;
    avatarUrl: string | null;
    badges: {
      verifiedResident: boolean;
      verifiedLocalityId: string | null;
      verifiedPublisher: boolean;
      verifiedBusiness: boolean;
    };
  };
  localityId: string;
  localitySnapshot: {
    id: string;
    name: string;
    level: string;
  };
  note: string;
  rating?: number | null;
  status: 'active' | 'hidden' | 'removed';
  moderationNote?: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface CommunityBusinessClaimDoc {
  id: string;
  businessId: string;
  businessName: string;
  claimantUserId: string;
  claimantSnapshot: {
    displayName: string;
    avatarUrl: string | null;
    badges: {
      verifiedResident: boolean;
      verifiedLocalityId: string | null;
      verifiedPublisher: boolean;
      verifiedBusiness: boolean;
    };
  };
  relationship: 'owner' | 'manager' | 'authorized_representative';
  businessPhone: string | null;
  businessEmail: string | null;
  proofObjectKeys: string[];
  notes: string;
  status: 'pending' | 'under_review' | 'approved' | 'rejected' | 'withdrawn';
  reviewedBy: string | null;
  rejectionReason: string | null;
  createdAt: number;
  reviewedAt: number | null;
  updatedAt: number;
}

export interface AppSettingsFlagsDoc {
  featureFlags?: {
    marketplaceEnabled?: boolean;
    businessesEnabled?: boolean;
  };
}

export interface CommunityCommerceStore {
  getAppSettings(): Promise<AppSettingsFlagsDoc | null>;
  getBusiness(businessId: string): Promise<CommunityBusinessDoc | null>;
  patchBusiness(businessId: string, partial: Record<string, unknown>): Promise<void>;
  getRecommendation(businessId: string, userId: string): Promise<CommunityRecommendationDoc | null>;
  listRecommendations(businessId: string): Promise<CommunityRecommendationDoc[]>;
  setRecommendation(
    businessId: string,
    userId: string,
    doc: CommunityRecommendationDoc
  ): Promise<void>;
  patchRecommendation(
    businessId: string,
    userId: string,
    partial: Record<string, unknown>
  ): Promise<void>;
  deleteRecommendation(businessId: string, userId: string): Promise<void>;
  getClaim(claimId: string): Promise<CommunityBusinessClaimDoc | null>;
  setClaim(claimId: string, doc: CommunityBusinessClaimDoc): Promise<void>;
  patchClaim(claimId: string, partial: Record<string, unknown>): Promise<void>;
  writeModerationLog(logId: string, doc: Record<string, unknown>): Promise<void>;
}

export function createFirestoreCommunityCommerceStore(saJson: string): CommunityCommerceStore {
  return {
    getAppSettings: () => firestoreGetDoc<AppSettingsFlagsDoc>(saJson, 'appSettings', 'global'),
    getBusiness: (businessId) =>
      firestoreGetDoc<CommunityBusinessDoc>(saJson, 'businesses', businessId),
    patchBusiness: (businessId, partial) =>
      firestorePatchDoc(saJson, 'businesses', businessId, partial),
    getRecommendation: (businessId, userId) =>
      firestoreGetDoc<CommunityRecommendationDoc>(
        saJson,
        `businesses/${businessId}/recommendations`,
        userId
      ),
    listRecommendations: (businessId) =>
      firestoreListCollection<CommunityRecommendationDoc>(
        saJson,
        `businesses/${businessId}/recommendations`,
        300
      ),
    setRecommendation: (businessId, userId, doc) =>
      firestoreSetDoc(saJson, `businesses/${businessId}/recommendations`, userId, doc),
    patchRecommendation: (businessId, userId, partial) =>
      firestorePatchDoc(saJson, `businesses/${businessId}/recommendations`, userId, partial),
    deleteRecommendation: (businessId, userId) =>
      firestoreDeleteDoc(saJson, `businesses/${businessId}/recommendations`, userId),
    getClaim: (claimId) =>
      firestoreGetDoc<CommunityBusinessClaimDoc>(saJson, 'businessClaims', claimId),
    setClaim: (claimId, doc) => firestoreSetDoc(saJson, 'businessClaims', claimId, doc),
    patchClaim: (claimId, partial) => firestorePatchDoc(saJson, 'businessClaims', claimId, partial),
    writeModerationLog: (logId, doc) => firestoreSetDoc(saJson, 'moderationLogs', logId, doc),
  };
}

function assertRegisteredActiveUser(user: VerifiedFirebaseUser): void {
  if (user.accountStatus !== 'active') {
    throw new PolicyError(403, 'Account is suspended or inactive.');
  }
  if (user.isAnonymous) {
    throw new PolicyError(403, 'Registered account required for this action.');
  }
}

function assertModeratorOrAdmin(user: VerifiedFirebaseUser): void {
  assertRegisteredActiveUser(user);
  if (user.role !== 'admin' && user.role !== 'moderator') {
    throw new PolicyError(403, 'Moderator or Admin permissions required.');
  }
}

export function isBusinessRepresentative(
  business: Pick<CommunityBusinessDoc, 'ownerId' | 'claimedBy' | 'authorizedRepresentatives'>,
  userId: string
): boolean {
  return (
    business.ownerId === userId ||
    business.claimedBy === userId ||
    (business.authorizedRepresentatives ?? []).includes(userId)
  );
}

async function recountActiveRecommendations(
  store: CommunityCommerceStore,
  businessId: string,
  nowMs: number
): Promise<{
  recommendationCount: number;
  ratingAverage: number | null;
  ratingCount: number;
}> {
  const recs = await store.listRecommendations(businessId);
  const active = recs.filter((r) => r.status === 'active');
  const activeCount = active.length;
  const ratings = active
    .map((r) => r.rating)
    .filter((r): r is number => typeof r === 'number' && Number.isFinite(r) && r >= 1 && r <= 5);
  const ratingCount = ratings.length;
  const ratingAverage =
    ratingCount > 0
      ? Math.round((ratings.reduce((sum, r) => sum + r, 0) / ratingCount) * 10) / 10
      : null;
  await store.patchBusiness(businessId, {
    recommendationCount: activeCount,
    ratingAverage,
    ratingCount,
    updatedAt: nowMs,
  });
  return { recommendationCount: activeCount, ratingAverage, ratingCount };
}

function normalizeRecommendationRating(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) {
    throw new PolicyError(400, 'Rating must be a whole number from 1 to 5.');
  }
  const rounded = Math.round(n);
  if (rounded < 1 || rounded > 5) {
    throw new PolicyError(400, 'Rating must be between 1 and 5 stars.');
  }
  return rounded;
}

export async function recommendBusinessAction(
  store: CommunityCommerceStore,
  user: VerifiedFirebaseUser,
  businessId: string,
  input: {
    note?: string;
    rating?: number | null;
    localityId?: string;
    localityName?: string;
    userName?: string;
    userAvatarUrl?: string | null;
  },
  nowMs: number = Date.now()
): Promise<{
  recommendation: CommunityRecommendationDoc;
  recommendationCount: number;
  ratingAverage: number | null;
  ratingCount: number;
}> {
  assertRegisteredActiveUser(user);

  const settings = await store.getAppSettings();
  if (settings?.featureFlags && settings.featureFlags.businessesEnabled === false) {
    throw new PolicyError(403, 'Local Faves & Businesses feature is currently disabled.');
  }

  const business = await store.getBusiness(businessId);
  if (!business) {
    throw new PolicyError(404, 'Business not found.');
  }
  if (business.status !== 'active') {
    throw new PolicyError(400, 'Only active businesses can receive recommendations.');
  }
  if (isBusinessRepresentative(business, user.uid)) {
    throw new PolicyError(
      403,
      'Business owners and representatives cannot recommend their own business.'
    );
  }

  const existing = await store.getRecommendation(businessId, user.uid);
  if (existing && existing.status !== 'active') {
    throw new PolicyError(403, 'Your recommendation for this business was removed by moderation.');
  }

  const note = String(input.note ?? '').trim().slice(0, 500);
  const rating = normalizeRecommendationRating(input.rating);
  const localityId = String(input.localityId ?? business.localityId).trim() || business.localityId;
  const localityName =
    String(input.localityName ?? business.localitySnapshot?.name ?? 'Goa').trim() || 'Goa';

  const rec: CommunityRecommendationDoc = {
    id: user.uid,
    businessId,
    userId: user.uid,
    userSnapshot: {
      displayName: String(input.userName ?? user.email ?? 'Neighbour').trim().slice(0, 60),
      avatarUrl: input.userAvatarUrl ?? null,
      badges: {
        verifiedResident: Boolean(user.verifiedResident),
        verifiedLocalityId: user.verifiedLocalityId ?? null,
        verifiedPublisher: Boolean(user.verifiedPublisher),
        verifiedBusiness: Boolean(user.verifiedBusiness),
      },
    },
    localityId,
    localitySnapshot: {
      id: localityId,
      name: localityName,
      level: business.localitySnapshot?.level ?? 'city_village',
    },
    note,
    rating,
    status: 'active',
    moderationNote: existing?.moderationNote ?? null,
    createdAt: existing?.createdAt ?? nowMs,
    updatedAt: nowMs,
  };

  await store.setRecommendation(businessId, user.uid, rec);
  const stats = await recountActiveRecommendations(store, businessId, nowMs);
  return {
    recommendation: rec,
    recommendationCount: stats.recommendationCount,
    ratingAverage: stats.ratingAverage,
    ratingCount: stats.ratingCount,
  };
}

export async function removeRecommendationAction(
  store: CommunityCommerceStore,
  user: VerifiedFirebaseUser,
  businessId: string,
  nowMs: number = Date.now()
): Promise<{
  removed: boolean;
  recommendationCount: number;
  ratingAverage: number | null;
  ratingCount: number;
}> {
  assertRegisteredActiveUser(user);
  const business = await store.getBusiness(businessId);
  if (!business) {
    throw new PolicyError(404, 'Business not found.');
  }
  await store.deleteRecommendation(businessId, user.uid);
  const stats = await recountActiveRecommendations(store, businessId, nowMs);
  return {
    removed: true,
    recommendationCount: stats.recommendationCount,
    ratingAverage: stats.ratingAverage,
    ratingCount: stats.ratingCount,
  };
}

export async function submitBusinessClaimAction(
  store: CommunityCommerceStore,
  user: VerifiedFirebaseUser,
  businessId: string,
  input: {
    relationship: 'owner' | 'manager' | 'authorized_representative';
    businessPhone?: string | null;
    businessEmail?: string | null;
    proofObjectKeys: string[];
    notes?: string;
    claimantName?: string;
    claimantLocalityName?: string;
  },
  nowMs: number = Date.now()
): Promise<CommunityBusinessClaimDoc> {
  assertRegisteredActiveUser(user);

  const settings = await store.getAppSettings();
  if (settings?.featureFlags && settings.featureFlags.businessesEnabled === false) {
    throw new PolicyError(403, 'Local Faves & Businesses feature is currently disabled.');
  }

  const business = await store.getBusiness(businessId);
  if (!business) {
    throw new PolicyError(404, 'Business not found.');
  }
  if (!Array.isArray(input.proofObjectKeys) || input.proofObjectKeys.length === 0) {
    throw new PolicyError(400, 'At least one private ownership verification document is required.');
  }

  const claimId = `claim_${businessId}_${user.uid}_${nowMs}`.slice(0, 118);
  const claim: CommunityBusinessClaimDoc = {
    id: claimId,
    businessId,
    businessName: business.name,
    claimantUserId: user.uid,
    claimantSnapshot: {
      displayName: String(input.claimantName ?? user.email ?? 'Business Owner').slice(0, 60),
      avatarUrl: null,
      badges: {
        verifiedResident: Boolean(user.verifiedResident),
        verifiedLocalityId: user.verifiedLocalityId ?? null,
        verifiedPublisher: Boolean(user.verifiedPublisher),
        verifiedBusiness: Boolean(user.verifiedBusiness),
      },
    },
    relationship: input.relationship,
    businessPhone: input.businessPhone?.trim() || null,
    businessEmail: input.businessEmail?.trim() || null,
    proofObjectKeys: input.proofObjectKeys.slice(0, 4),
    notes: String(input.notes ?? '').trim().slice(0, 500),
    status: 'pending',
    reviewedBy: null,
    rejectionReason: null,
    createdAt: nowMs,
    reviewedAt: null,
    updatedAt: nowMs,
  };

  await store.setClaim(claimId, claim);
  if (business.claimedStatus !== 'claimed') {
    await store.patchBusiness(businessId, {
      claimedStatus: 'claim_pending',
      updatedAt: nowMs,
    });
  }
  return claim;
}

export async function decideBusinessClaimAction(
  store: CommunityCommerceStore,
  staff: VerifiedFirebaseUser,
  claimId: string,
  input: {
    decision: 'approved' | 'rejected';
    verifyBusiness?: boolean;
    note?: string;
  },
  nowMs: number = Date.now()
): Promise<CommunityBusinessClaimDoc> {
  assertModeratorOrAdmin(staff);

  const claim = await store.getClaim(claimId);
  if (!claim) {
    throw new PolicyError(404, 'Business claim not found.');
  }
  const business = await store.getBusiness(claim.businessId);
  if (!business) {
    throw new PolicyError(404, 'Associated business not found.');
  }

  const note = String(input.note ?? '').trim().slice(0, 500);
  await store.patchClaim(claimId, {
    status: input.decision,
    reviewedBy: staff.uid,
    rejectionReason: input.decision === 'rejected' ? note || 'Claim could not be verified' : null,
    reviewedAt: nowMs,
    updatedAt: nowMs,
  });

  if (input.decision === 'approved') {
    const reps = Array.from(
      new Set([...(business.authorizedRepresentatives ?? []), claim.claimantUserId])
    );
    const shouldVerify = Boolean(input.verifyBusiness);
    await store.patchBusiness(claim.businessId, {
      ownerId: claim.claimantUserId,
      claimedStatus: 'claimed',
      claimedBy: claim.claimantUserId,
      claimedAt: nowMs,
      authorizedRepresentatives: reps,
      status: business.status === 'pending' ? 'active' : business.status,
      ...(shouldVerify
        ? {
            isVerified: true,
            verificationStatus: 'verified',
            verifiedBy: staff.uid,
            verifiedAt: nowMs,
          }
        : {}),
      updatedAt: nowMs,
    });
  } else if (business.claimedStatus === 'claim_pending') {
    await store.patchBusiness(claim.businessId, {
      claimedStatus: 'unclaimed',
      updatedAt: nowMs,
    });
  }

  const logId = `mod_claim_${claimId}_${nowMs}`.slice(0, 118);
  await store.writeModerationLog(logId, {
    id: logId,
    actorId: staff.uid,
    actorRole: staff.role === 'admin' ? 'admin' : 'moderator',
    action: input.decision === 'approved' ? 'approve_business_claim' : 'reject_business_claim',
    targetType: 'business',
    targetId: claim.businessId,
    note: note || `Claim ${claimId} ${input.decision}`,
    createdAt: nowMs,
  });

  return {
    ...claim,
    status: input.decision,
    reviewedBy: staff.uid,
    rejectionReason: input.decision === 'rejected' ? note || 'Claim could not be verified' : null,
    reviewedAt: nowMs,
    updatedAt: nowMs,
  };
}

export async function verifyOrModerateBusinessAction(
  store: CommunityCommerceStore,
  staff: VerifiedFirebaseUser,
  businessId: string,
  input: {
    verificationStatus?: 'verified' | 'unverified' | 'rejected';
    status?: 'pending' | 'active' | 'suspended';
    note?: string;
  },
  nowMs: number = Date.now()
): Promise<CommunityBusinessDoc> {
  assertModeratorOrAdmin(staff);

  const business = await store.getBusiness(businessId);
  if (!business) {
    throw new PolicyError(404, 'Business not found.');
  }

  const nextVerification =
    input.verificationStatus ?? business.verificationStatus ?? (business.isVerified ? 'verified' : 'unverified');
  const nextIsVerified = nextVerification === 'verified';
  const nextStatus = input.status ?? business.status;

  const patch: Record<string, unknown> = {
    verificationStatus: nextVerification,
    isVerified: nextIsVerified,
    status: nextStatus,
    verifiedBy: nextIsVerified ? staff.uid : null,
    verifiedAt: nextIsVerified ? nowMs : null,
    updatedAt: nowMs,
  };
  await store.patchBusiness(businessId, patch);

  const logId = `mod_biz_${businessId}_${nowMs}`.slice(0, 118);
  await store.writeModerationLog(logId, {
    id: logId,
    actorId: staff.uid,
    actorRole: staff.role === 'admin' ? 'admin' : 'moderator',
    action: `business_${nextStatus}_${nextVerification}`,
    targetType: 'business',
    targetId: businessId,
    note: String(input.note ?? '').trim().slice(0, 500) || `Status ${nextStatus}, verification ${nextVerification}`,
    createdAt: nowMs,
  });

  return {
    ...business,
    ...patch,
  } as CommunityBusinessDoc;
}

export async function moderateBusinessRecommendationAction(
  store: CommunityCommerceStore,
  staff: VerifiedFirebaseUser,
  businessId: string,
  recUserId: string,
  input: {
    status: 'active' | 'hidden' | 'removed';
    note?: string;
  },
  nowMs: number = Date.now()
): Promise<{
  recommendationCount: number;
  ratingAverage: number | null;
  ratingCount: number;
  status: 'active' | 'hidden' | 'removed';
}> {
  assertModeratorOrAdmin(staff);

  const rec = await store.getRecommendation(businessId, recUserId);
  if (!rec) {
    throw new PolicyError(404, 'Recommendation not found.');
  }

  const moderationNote = String(input.note ?? '').trim().slice(0, 500);
  await store.patchRecommendation(businessId, recUserId, {
    status: input.status,
    moderationNote: moderationNote || null,
    updatedAt: nowMs,
  });

  const stats = await recountActiveRecommendations(store, businessId, nowMs);
  const logId = `mod_rec_${businessId}_${recUserId}_${nowMs}`.slice(0, 118);
  await store.writeModerationLog(logId, {
    id: logId,
    actorId: staff.uid,
    actorRole: staff.role === 'admin' ? 'admin' : 'moderator',
    action: `recommendation_${input.status}`,
    targetType: 'businessRecommendation',
    targetId: `${businessId}/${recUserId}`,
    note: moderationNote || `Recommendation marked ${input.status}`,
    createdAt: nowMs,
  });

  return {
    recommendationCount: stats.recommendationCount,
    ratingAverage: stats.ratingAverage,
    ratingCount: stats.ratingCount,
    status: input.status,
  };
}

function getFirestoreAuth(request: Request, env: WorkerEnv): string {
  if (env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim()) {
    return env.FIREBASE_SERVICE_ACCOUNT_JSON;
  }
  return buildUserTokenFirestoreAuth(env.FIREBASE_PROJECT_ID, extractBearerToken(request));
}

export async function handleCommunityCommerceRoutes(params: {
  request: Request;
  env: WorkerEnv;
  user: VerifiedFirebaseUser;
  pathname: string;
  respond: (status: number, body: unknown, extraHeaders?: Record<string, string>) => Response;
}): Promise<Response | null> {
  const { request, env, user, pathname, respond } = params;
  if (!pathname.startsWith('/v1/community/')) {
    return null;
  }

  const store = createFirestoreCommunityCommerceStore(getFirestoreAuth(request, env));

  const recMatch = pathname.match(/^\/v1\/community\/businesses\/([a-zA-Z0-9_-]{3,120})\/recommend$/);
  if (recMatch) {
    const businessId = recMatch[1]!;
    if (request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as {
        note?: string;
        rating?: number | null;
        localityId?: string;
        localityName?: string;
        userName?: string;
        userAvatarUrl?: string | null;
      };
      const result = await recommendBusinessAction(store, user, businessId, body);
      return respond(200, result);
    }
    if (request.method === 'DELETE') {
      const result = await removeRecommendationAction(store, user, businessId);
      return respond(200, result);
    }
    return respond(405, { error: 'Method not allowed.' });
  }

  const claimMatch = pathname.match(/^\/v1\/community\/businesses\/([a-zA-Z0-9_-]{3,120})\/claim$/);
  if (claimMatch && request.method === 'POST') {
    const businessId = claimMatch[1]!;
    const body = (await request.json().catch(() => ({}))) as {
      relationship: 'owner' | 'manager' | 'authorized_representative';
      businessPhone?: string | null;
      businessEmail?: string | null;
      proofObjectKeys: string[];
      notes?: string;
      claimantName?: string;
      claimantLocalityName?: string;
    };
    const claim = await submitBusinessClaimAction(store, user, businessId, body);
    return respond(201, { claim });
  }

  const claimDecisionMatch = pathname.match(
    /^\/v1\/community\/admin\/claims\/([a-zA-Z0-9_-]{3,120})\/decision$/
  );
  if (claimDecisionMatch && request.method === 'POST') {
    const claimId = claimDecisionMatch[1]!;
    const body = (await request.json().catch(() => ({}))) as {
      decision: 'approved' | 'rejected';
      verifyBusiness?: boolean;
      note?: string;
    };
    const claim = await decideBusinessClaimAction(store, user, claimId, body);
    return respond(200, { claim });
  }

  const verifyMatch = pathname.match(
    /^\/v1\/community\/admin\/businesses\/([a-zA-Z0-9_-]{3,120})\/verify$/
  );
  if (verifyMatch && request.method === 'POST') {
    const businessId = verifyMatch[1]!;
    const body = (await request.json().catch(() => ({}))) as {
      verificationStatus?: 'verified' | 'unverified' | 'rejected';
      status?: 'pending' | 'active' | 'suspended';
      note?: string;
    };
    const business = await verifyOrModerateBusinessAction(store, user, businessId, body);
    return respond(200, { business });
  }

  if (pathname === '/v1/community/admin/recommendations/moderate' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      businessId: string;
      userId: string;
      status: 'active' | 'hidden' | 'removed';
      note?: string;
    };
    if (!body.businessId || !body.userId) {
      throw new PolicyError(400, 'businessId and userId are required.');
    }
    const result = await moderateBusinessRecommendationAction(
      store,
      user,
      body.businessId,
      body.userId,
      { status: body.status, note: body.note }
    );
    return respond(200, result);
  }

  return respond(404, { error: 'Community route not found.' });
}
