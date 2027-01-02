import assert from 'node:assert/strict';
import {
  handleGroupRoutes,
  toPublicGroupPreview,
  type GroupDoc,
} from '../src/lib/groupRoutes';
import type { VerifiedFirebaseUser } from '../src/lib/firebaseAuth';

const privateGroup: GroupDoc = {
  id: 'grp_priv_1',
  name: 'Panjim Neighbours Watch',
  description: 'Verified neighbourhood safety updates.',
  localityId: 'loc_in_ga_ng_panaji',
  localityAncestors: ['loc_in_ga', 'loc_in_ga_ng', 'loc_in_ga_ng_panaji'],
  localitySnapshot: { id: 'loc_in_ga_ng_panaji', name: 'Panaji', level: 'city_village' },
  visibility: 'private',
  category: 'safety',
  memberCount: 12,
  status: 'active',
  createdBy: 'uid_creator_secret',
  createdAt: 1700000000000,
};

// 1. Private group preview MUST NOT leak createdBy to non-members
const nonMemberPreview = toPublicGroupPreview(privateGroup, 'uid_stranger', null);
assert.equal(nonMemberPreview.membershipStatus, 'none');
assert.equal(nonMemberPreview.createdBy, undefined, 'Non-member must not see private group creator UID');
assert.equal(nonMemberPreview.name, 'Panjim Neighbours Watch');
assert.equal(nonMemberPreview.memberCount, 12);

// 2. Creator sees membershipStatus: 'creator' and createdBy
const creatorPreview = toPublicGroupPreview(privateGroup, 'uid_creator_secret', null);
assert.equal(creatorPreview.membershipStatus, 'creator');
assert.equal(creatorPreview.createdBy, 'uid_creator_secret');

// 3. Pending member sees membershipStatus: 'pending' and still no createdBy
const pendingPreview = toPublicGroupPreview(privateGroup, 'uid_pending', {
  userId: 'uid_pending',
  role: 'member',
  status: 'pending',
  joinedAt: 1700000000000,
});
assert.equal(pendingPreview.membershipStatus, 'pending');
assert.equal(pendingPreview.createdBy, undefined);

// 4. Guest user blocked from join / leave / decision (403)
const guestUser = {
  uid: 'anon_1',
  isAnonymous: true,
  role: 'user',
} as unknown as VerifiedFirebaseUser;

async function run() {
  for (const path of [
    '/v1/community/groups/grp_priv_1/join',
    '/v1/community/groups/grp_priv_1/leave',
    '/v1/community/groups/grp_priv_1/members/u2/decision',
  ]) {
    let threw403 = false;
    try {
      await handleGroupRoutes({
        request: new Request(`https://worker.test${path}`, { method: 'POST' }),
        saJson: '{}',
        user: guestUser,
        pathname: path,
        respond: (status, body) => new Response(JSON.stringify(body), { status }),
      });
    } catch (err: unknown) {
      threw403 = (err as { status?: number })?.status === 403;
    }
    assert.equal(threw403, true, `Expected 403 for guest on ${path}`);
  }
  console.log('groups.test.ts: ALL CHECKS PASSED');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
