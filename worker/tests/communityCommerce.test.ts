import assert from 'node:assert/strict';
import {
  decideBusinessClaimAction,
  moderateBusinessRecommendationAction,
  recommendBusinessAction,
  removeRecommendationAction,
  submitBusinessClaimAction,
  verifyOrModerateBusinessAction,
  type AppSettingsFlagsDoc,
  type CommunityBusinessClaimDoc,
  type CommunityBusinessDoc,
  type CommunityCommerceStore,
  type CommunityRecommendationDoc,
} from '../src/lib/communityCommerceRoutes';
import type { VerifiedFirebaseUser } from '../src/lib/firebaseAuth';
import { validateAndPlanUpload, PolicyError } from '../src/lib/mediaPolicy';

console.log('--- RUNNING CLOUDFLARE WORKER MARKETPLACE & LOCAL FAVES ACCEPTANCE TESTS ---');

function createInMemoryStore(initialFlags: AppSettingsFlagsDoc): {
  store: CommunityCommerceStore;
  businesses: Map<string, CommunityBusinessDoc>;
  recs: Map<string, Map<string, CommunityRecommendationDoc>>;
  claims: Map<string, CommunityBusinessClaimDoc>;
  logs: Array<Record<string, unknown>>;
} {
  let flags = initialFlags;
  const businesses = new Map<string, CommunityBusinessDoc>();
  const recs = new Map<string, Map<string, CommunityRecommendationDoc>>();
  const claims = new Map<string, CommunityBusinessClaimDoc>();
  const logs: Array<Record<string, unknown>> = [];

  const store: CommunityCommerceStore = {
    async getAppSettings() {
      return flags;
    },
    async getBusiness(id) {
      return businesses.get(id) ?? null;
    },
    async patchBusiness(id, partial) {
      const prev = businesses.get(id);
      if (prev) businesses.set(id, { ...prev, ...partial } as CommunityBusinessDoc);
    },
    async getRecommendation(businessId, userId) {
      return recs.get(businessId)?.get(userId) ?? null;
    },
    async listRecommendations(businessId) {
      return Array.from(recs.get(businessId)?.values() ?? []);
    },
    async setRecommendation(businessId, userId, doc) {
      if (!recs.has(businessId)) recs.set(businessId, new Map());
      recs.get(businessId)!.set(userId, doc);
    },
    async patchRecommendation(businessId, userId, partial) {
      const prev = recs.get(businessId)?.get(userId);
      if (prev) {
        recs.get(businessId)!.set(userId, { ...prev, ...partial } as CommunityRecommendationDoc);
      }
    },
    async deleteRecommendation(businessId, userId) {
      recs.get(businessId)?.delete(userId);
    },
    async getClaim(claimId) {
      return claims.get(claimId) ?? null;
    },
    async setClaim(claimId, doc) {
      claims.set(claimId, doc);
    },
    async patchClaim(claimId, partial) {
      const prev = claims.get(claimId);
      if (prev) claims.set(claimId, { ...prev, ...partial } as CommunityBusinessClaimDoc);
    },
    async writeModerationLog(_logId, doc) {
      logs.push(doc);
    },
  };

  return { store, businesses, recs, claims, logs };
}

const NEIGHBOUR_1: VerifiedFirebaseUser = {
  uid: 'user_neighbour_1',
  email: 'n1@example.com',
  phoneNumber: null,
  role: 'user',
  accountStatus: 'active',
  verifiedResident: true,
  verifiedLocalityId: 'loc_in_ga_ng_tiswadi_panaji',
  verifiedPublisher: false,
  verifiedBusiness: false,
};

const OWNER_USER: VerifiedFirebaseUser = {
  ...NEIGHBOUR_1,
  uid: 'owner_user',
  email: 'owner@example.com',
};

const REP_USER: VerifiedFirebaseUser = {
  ...NEIGHBOUR_1,
  uid: 'rep_user',
  email: 'rep@example.com',
};

const ADMIN_USER: VerifiedFirebaseUser = {
  ...NEIGHBOUR_1,
  uid: 'admin_1',
  role: 'admin',
};

// 1. Marketplace image upload scope isolation vs Businesses flag
const mkUploadPlan = validateAndPlanUpload(
  NEIGHBOUR_1,
  {
    scope: 'marketplace_image',
    entityId: 'lst_101',
    mimeType: 'image/jpeg',
    fileSize: 250_000,
  },
  () => 'file_abc'
);
assert.equal(mkUploadPlan.objectKey, 'marketplace/lst_101/images/file_abc.jpg');
console.log('PASS 1: Marketplace image R2 presign key policy verified');

// 2. Disabled businessesEnabled flag rejects recommendations & claims
const disabledCtx = createInMemoryStore({
  featureFlags: { marketplaceEnabled: true, businessesEnabled: false },
});
disabledCtx.businesses.set('biz_1', {
  id: 'biz_1',
  ownerId: 'owner_user',
  name: 'Mandovi Motors',
  localityId: 'loc_in_ga_ng_tiswadi_panaji',
  isVerified: false,
  recommendationCount: 0,
  status: 'active',
  createdAt: 1000,
  updatedAt: 1000,
});
await assert.rejects(
  recommendBusinessAction(disabledCtx.store, NEIGHBOUR_1, 'biz_1', { note: 'Great' }),
  (err: unknown) => err instanceof PolicyError && err.status === 403
);
console.log('PASS 2: Disabling businessesEnabled blocks business actions independently of Marketplace');

// 3. Self-recommendation blocked + Duplicate recommendation merges instead of inflating count
const ctx = createInMemoryStore({
  featureFlags: { marketplaceEnabled: true, businessesEnabled: true },
});
ctx.businesses.set('biz_1', {
  id: 'biz_1',
  ownerId: 'owner_user',
  authorizedRepresentatives: ['rep_user'],
  claimedStatus: 'unclaimed',
  verificationStatus: 'unverified',
  name: 'Mandovi Motors',
  localityId: 'loc_in_ga_ng_tiswadi_panaji',
  isVerified: false,
  recommendationCount: 0,
  status: 'active',
  createdAt: 1000,
  updatedAt: 1000,
});

await assert.rejects(
  recommendBusinessAction(ctx.store, OWNER_USER, 'biz_1', { note: 'My own shop!' }),
  (err: unknown) => err instanceof PolicyError && err.status === 403
);
await assert.rejects(
  recommendBusinessAction(ctx.store, REP_USER, 'biz_1', { note: 'I manage this!' }),
  (err: unknown) => err instanceof PolicyError && err.status === 403
);

const firstRec = await recommendBusinessAction(ctx.store, NEIGHBOUR_1, 'biz_1', {
  note: 'Honest servicing',
  userName: 'Aditi',
});
assert.equal(firstRec.recommendationCount, 1);

const updatedRec = await recommendBusinessAction(ctx.store, NEIGHBOUR_1, 'biz_1', {
  note: 'Honest servicing & quick turnaround',
  userName: 'Aditi',
});
assert.equal(updatedRec.recommendationCount, 1, 'Duplicate recommendation from same user must not inflate count');
console.log('PASS 3: Self-recommendation blocked & duplicate recommendation prevented with accurate Fave count');

// 4. Claiming, Admin Claim Approval + Verification + Audit Log, and Recommendation Moderation
const claim = await submitBusinessClaimAction(ctx.store, NEIGHBOUR_1, 'biz_1', {
  relationship: 'owner',
  businessPhone: '+918322000111',
  proofObjectKeys: ['private/verifications/user_neighbour_1/claim_1/license.pdf'],
  notes: 'Shop trade license attached',
});
assert.equal(claim.status, 'pending');
assert.equal(ctx.businesses.get('biz_1')!.isVerified, false, 'Submitting claim must NEVER auto-verify');

await assert.rejects(
  decideBusinessClaimAction(ctx.store, NEIGHBOUR_1, claim.id, {
    decision: 'approved',
    verifyBusiness: true,
  }),
  (err: unknown) => err instanceof PolicyError && err.status === 403
);

await decideBusinessClaimAction(ctx.store, ADMIN_USER, claim.id, {
  decision: 'approved',
  verifyBusiness: true,
  note: 'Trade license verified',
});
const approvedBiz = ctx.businesses.get('biz_1')!;
assert.equal(approvedBiz.claimedStatus, 'claimed');
assert.equal(approvedBiz.claimedBy, NEIGHBOUR_1.uid);
assert.equal(approvedBiz.isVerified, true);
assert.equal(approvedBiz.verificationStatus, 'verified');
assert.equal(ctx.logs.length, 1);

// Newly claimed user is now blocked from recommending own business
await assert.rejects(
  recommendBusinessAction(ctx.store, NEIGHBOUR_1, 'biz_1', { note: 'Self boost' }),
  (err: unknown) => err instanceof PolicyError && err.status === 403
);

// Moderate recommendation & verify accurate Fave recount
const modRes = await moderateBusinessRecommendationAction(
  ctx.store,
  ADMIN_USER,
  'biz_1',
  NEIGHBOUR_1.uid,
  { status: 'removed', note: 'Conflict of interest after ownership claim' }
);
assert.equal(modRes.recommendationCount, 0);
assert.equal(ctx.businesses.get('biz_1')!.recommendationCount, 0);

// Explicit governance action writes audit history
const verifiedRes = await verifyOrModerateBusinessAction(ctx.store, ADMIN_USER, 'biz_1', {
  verificationStatus: 'unverified',
  status: 'suspended',
  note: 'Temporarily suspended for review',
});
assert.equal(verifiedRes.isVerified, false);
assert.equal(verifiedRes.status, 'suspended');
assert.equal(ctx.logs.length, 3);

// Clean removal helper check
ctx.businesses.get('biz_1')!.status = 'active';
const NEIGHBOUR_2: VerifiedFirebaseUser = { ...NEIGHBOUR_1, uid: 'user_neighbour_2' };
await recommendBusinessAction(ctx.store, NEIGHBOUR_2, 'biz_1', { note: 'Reliable' });
assert.equal(ctx.businesses.get('biz_1')!.recommendationCount, 1);
const removed = await removeRecommendationAction(ctx.store, NEIGHBOUR_2, 'biz_1');
assert.equal(removed.recommendationCount, 0);
console.log('PASS 4: Business claims, verification audit history, and recommendation moderation verified');
