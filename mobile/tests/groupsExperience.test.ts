import assert from 'node:assert/strict';
import {
  computeDisplayMemberCount,
  filterGroupsForView,
  getMembershipBadgeState,
  isGroupVisibleToUser,
} from '../src/features/explore/services/groupsHelpers';
import type { Group } from '../src/shared';

function makeGroup(overrides: Partial<Group> & { id: string }): Group {
  return {
    name: `Group ${overrides.id}`,
    description: 'Local neighbourhood discussion',
    coverUrl: null,
    localityId: 'loc_in_ga_ng_panaji',
    localityAncestors: ['loc_in_ga', 'loc_in_ga_ng', 'loc_in_ga_ng_panaji'],
    localitySnapshot: { id: 'loc_in_ga_ng_panaji', name: 'Panaji', level: 'city_village' },
    visibility: 'public',
    category: 'community',
    memberCount: 5,
    status: 'active',
    createdBy: 'owner_other',
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

const gPublic = makeGroup({ id: 'g_pub', name: 'Panaji Runners', category: 'sports' });
const gPublicJoined = makeGroup({ id: 'g_pub_joined', name: 'Fontainhas Walkers', category: 'culture' });
const gOwnPrivate = makeGroup({ id: 'g_own_priv', name: 'Family Watch', visibility: 'private', createdBy: 'me' });
const gOtherPrivate = makeGroup({ id: 'g_other_priv', name: 'Secret Club', visibility: 'private', createdBy: 'someone_else' });
const gSuspended = makeGroup({ id: 'g_susp', name: 'Old Group', status: 'archived' });
const all = [gPublic, gPublicJoined, gOwnPrivate, gOtherPrivate, gSuspended];

// 1. Visibility enforcement
assert.equal(isGroupVisibleToUser(gPublic, 'me', new Set()), true);
assert.equal(isGroupVisibleToUser(gOwnPrivate, 'me', new Set()), true);
assert.equal(isGroupVisibleToUser(gOtherPrivate, 'me', new Set()), false);
assert.equal(isGroupVisibleToUser(gSuspended, 'me', new Set()), false);
assert.equal(isGroupVisibleToUser(gOwnPrivate, null, new Set()), false);

// 2. Discover tab excludes already joined & own groups & other users' private groups
const discover = filterGroupsForView(all, {
  tab: 'discover',
  query: '',
  currentUserId: 'me',
  joinedIds: new Set(['g_pub_joined']),
});
assert.deepEqual(discover.map((g) => g.id), ['g_pub']);

// 3. My Groups tab includes created (even private), joined, and pending
const myGroups = filterGroupsForView(all, {
  tab: 'my_groups',
  query: '',
  currentUserId: 'me',
  joinedIds: new Set(['g_pub_joined']),
  pendingIds: new Set(),
});
assert.deepEqual(myGroups.map((g) => g.id).sort(), ['g_own_priv', 'g_pub_joined']);

// 4. All Groups tab includes all visible active groups, never other users' private groups
const allVisible = filterGroupsForView(all, {
  tab: 'all',
  query: '',
  currentUserId: 'me',
  joinedIds: new Set(['g_pub_joined']),
});
assert.deepEqual(allVisible.map((g) => g.id).sort(), ['g_own_priv', 'g_pub', 'g_pub_joined']);

// 5. Search filters by name, description, category, locality
const searched = filterGroupsForView(all, {
  tab: 'all',
  query: 'runners',
  currentUserId: 'me',
  joinedIds: new Set(),
});
assert.deepEqual(searched.map((g) => g.id), ['g_pub']);

// 6. Membership badge states
assert.equal(getMembershipBadgeState(gOwnPrivate, 'me', new Set()), 'creator');
assert.equal(getMembershipBadgeState(gPublicJoined, 'me', new Set(['g_pub_joined'])), 'joined');
assert.equal(getMembershipBadgeState(gOtherPrivate, 'me', new Set(), new Set(['g_other_priv'])), 'pending');
assert.equal(getMembershipBadgeState(gOtherPrivate, 'me', new Set()), 'request');
assert.equal(getMembershipBadgeState(gPublic, 'me', new Set()), 'join');

// 7. Member count derivation prefers live readable count over stale stored count
assert.equal(computeDisplayMemberCount({ storedCount: 1, readableMembersCount: 4, isCreator: true }), 4);
assert.equal(computeDisplayMemberCount({ storedCount: 7, readableMembersCount: null, isCreator: false }), 7);
assert.equal(computeDisplayMemberCount({ storedCount: 0, readableMembersCount: 0, isCreator: true }), 1);

// 8. Private group previews from Worker appear in Discover/All when allowPrivatePreviews=true
const discoverWithPreviews = filterGroupsForView(all, {
  tab: 'discover',
  query: '',
  currentUserId: 'me',
  joinedIds: new Set(['g_pub_joined']),
  allowPrivatePreviews: true,
});
assert.deepEqual(discoverWithPreviews.map((g) => g.id).sort(), ['g_other_priv', 'g_pub']);

// 9. Pending private request appears in My Groups
const myWithPending = filterGroupsForView(all, {
  tab: 'my_groups',
  query: '',
  currentUserId: 'me',
  joinedIds: new Set(['g_pub_joined']),
  pendingIds: new Set(['g_other_priv']),
  allowPrivatePreviews: true,
});
assert.deepEqual(myWithPending.map((g) => g.id).sort(), ['g_other_priv', 'g_own_priv', 'g_pub_joined']);

console.log('groupsExperience.test.ts: ALL CHECKS PASSED');
