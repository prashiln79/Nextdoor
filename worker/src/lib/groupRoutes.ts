import type { VerifiedFirebaseUser } from './firebaseAuth';
import {
  firestoreBatchGetPaths,
  firestoreDeleteDoc,
  firestoreGetDoc,
  firestoreListCollection,
  firestorePatchDoc,
  firestoreSetDoc,
} from './firebaseRestAdmin';
import { PolicyError } from './mediaPolicy';

export interface GroupDoc {
  id: string;
  name: string;
  description?: string;
  coverUrl?: string | null;
  localityId: string;
  localityAncestors?: string[];
  localitySnapshot?: {
    id?: string;
    name?: string;
    level?: string;
  };
  visibility: 'public' | 'private';
  category: string;
  memberCount?: number;
  status: 'active' | 'archived' | 'removed' | 'suspended';
  createdBy: string;
  createdAt?: number;
  updatedAt?: number;
}

export interface GroupMemberDoc {
  userId: string;
  role: 'member' | 'group_admin';
  status: 'active' | 'pending' | 'rejected';
  joinedAt: number;
}

export interface PublicGroupPreview {
  id: string;
  name: string;
  description: string;
  coverUrl: string | null;
  localityId: string;
  localityAncestors: string[];
  localitySnapshot: { id?: string; name?: string; level?: string } | null;
  visibility: 'public' | 'private';
  category: string;
  memberCount: number;
  status: 'active';
  createdAt: number;
  /** Only exposed when the caller IS the creator (never leaked to non-members on private groups). */
  createdBy?: string;
  membershipStatus: 'creator' | 'active' | 'pending' | 'none';
}

export function toPublicGroupPreview(
  group: GroupDoc,
  callerUid: string,
  memberDoc: GroupMemberDoc | null
): PublicGroupPreview {
  const isCreator = Boolean(callerUid && group.createdBy === callerUid);
  const membershipStatus: PublicGroupPreview['membershipStatus'] = isCreator
    ? 'creator'
    : memberDoc?.status === 'active'
      ? 'active'
      : memberDoc?.status === 'pending'
        ? 'pending'
        : 'none';

  return {
    id: group.id,
    name: group.name,
    description: (group.description ?? '').trim().slice(0, 400),
    coverUrl: group.coverUrl ?? null,
    localityId: group.localityId,
    localityAncestors: Array.isArray(group.localityAncestors) ? group.localityAncestors : [group.localityId],
    localitySnapshot: group.localitySnapshot ?? null,
    visibility: group.visibility === 'private' ? 'private' : 'public',
    category: group.category || 'community',
    memberCount: Math.max(Number(group.memberCount ?? 1), 1),
    status: 'active',
    createdAt: Number(group.createdAt ?? 0),
    ...(isCreator || group.visibility === 'public' ? { createdBy: group.createdBy } : {}),
    membershipStatus,
  };
}

function assertRegisteredUser(user: VerifiedFirebaseUser): void {
  if (user.isAnonymous) {
    throw new PolicyError(403, 'Sign in with a registered account to manage group membership.');
  }
}

async function recountAndSyncMemberCount(saJson: string, groupId: string): Promise<number> {
  const members = await firestoreListCollection<GroupMemberDoc>(
    saJson,
    `groups/${groupId}/members`,
    500
  );
  const activeCount = Math.max(
    1,
    members.filter((m) => m.status === 'active').length
  );
  await firestorePatchDoc(saJson, 'groups', groupId, {
    memberCount: activeCount,
    updatedAt: Date.now(),
  });
  return activeCount;
}

export async function handleGroupRoutes(params: {
  request: Request;
  saJson: string;
  user: VerifiedFirebaseUser;
  pathname: string;
  respond: (status: number, body: unknown) => Response;
}): Promise<Response | null> {
  const { request, saJson, user, pathname, respond } = params;

  // 1. GET /v1/community/groups/discover — safe public + discoverable private previews (no private data/members/posts)
  if (request.method === 'GET' && pathname === '/v1/community/groups/discover') {
    const url = new URL(request.url);
    const localityFilter = (url.searchParams.get('localityId') ?? '').trim();
    const groups = await firestoreListCollection<GroupDoc>(saJson, 'groups', 100);
    const activeGroups = groups.filter((g) => g.status === 'active');

    const matching =
      localityFilter && localityFilter !== 'loc_in_ga'
        ? activeGroups.filter(
            (g) =>
              g.localityId === localityFilter ||
              (g.localityAncestors ?? []).includes(localityFilter) ||
              g.createdBy === user.uid
          )
        : activeGroups;

    const sliced = matching.slice(0, 60);
    // Batch-fetch caller's membership docs in ONE :batchGet HTTP call (avoids N+1 subrequest limit)
    const needLookup = !user.isAnonymous
      ? sliced.filter((g) => g.createdBy !== user.uid)
      : [];
    const memberByGroupId = new Map<string, GroupMemberDoc | null>();
    if (needLookup.length > 0) {
      const relPaths = needLookup.map((g) => `groups/${g.id}/members/${user.uid}`);
      const batchDocs = await firestoreBatchGetPaths<GroupMemberDoc>(saJson, relPaths).catch(
        () => needLookup.map(() => null)
      );
      for (let i = 0; i < needLookup.length; i += 1) {
        memberByGroupId.set(needLookup[i]!.id, batchDocs[i] ?? null);
      }
    }

    const previews = sliced.map((g) =>
      toPublicGroupPreview(g, user.uid, memberByGroupId.get(g.id) ?? null)
    );

    return respond(200, {
      items: previews.sort((a, b) => b.memberCount - a.memberCount),
    });
  }

  // 2. POST /v1/community/groups/:groupId/join — public joins immediately (+atomic count); private creates pending request
  const joinMatch = /^\/v1\/community\/groups\/([^/]+)\/join$/.exec(pathname);
  if (joinMatch && request.method === 'POST') {
    assertRegisteredUser(user);
    const groupId = decodeURIComponent(joinMatch[1]!);
    const group = await firestoreGetDoc<GroupDoc>(saJson, 'groups', groupId);
    if (!group || group.status !== 'active') {
      throw new PolicyError(404, 'Group not found.');
    }

    const existing = await firestoreGetDoc<GroupMemberDoc>(
      saJson,
      `groups/${groupId}/members`,
      user.uid
    ).catch(() => null);

    if (group.createdBy === user.uid || existing?.status === 'active') {
      return respond(200, {
        ok: true,
        status: 'active',
        changed: false,
        memberCount: Math.max(Number(group.memberCount ?? 1), 1),
      });
    }

    if (group.visibility === 'private') {
      if (existing?.status === 'pending') {
        return respond(200, {
          ok: true,
          status: 'pending',
          changed: false,
          memberCount: Math.max(Number(group.memberCount ?? 1), 1),
        });
      }
      await firestoreSetDoc(saJson, `groups/${groupId}/members`, user.uid, {
        userId: user.uid,
        role: 'member',
        status: 'pending',
        joinedAt: Date.now(),
      });
      return respond(200, {
        ok: true,
        status: 'pending',
        changed: true,
        memberCount: Math.max(Number(group.memberCount ?? 1), 1),
      });
    }

    // Public group: activate immediately and recount atomically
    await firestoreSetDoc(saJson, `groups/${groupId}/members`, user.uid, {
      userId: user.uid,
      role: 'member',
      status: 'active',
      joinedAt: Date.now(),
    });
    const memberCount = await recountAndSyncMemberCount(saJson, groupId);
    return respond(200, { ok: true, status: 'active', changed: true, memberCount });
  }

  // 3. POST /v1/community/groups/:groupId/leave — leaves or cancels pending request + recalculates memberCount
  const leaveMatch = /^\/v1\/community\/groups\/([^/]+)\/leave$/.exec(pathname);
  if (leaveMatch && request.method === 'POST') {
    assertRegisteredUser(user);
    const groupId = decodeURIComponent(leaveMatch[1]!);
    const group = await firestoreGetDoc<GroupDoc>(saJson, 'groups', groupId);
    if (!group) {
      throw new PolicyError(404, 'Group not found.');
    }
    if (group.createdBy === user.uid) {
      throw new PolicyError(400, 'Group creator cannot leave. Delete the group instead.');
    }
    const existing = await firestoreGetDoc<GroupMemberDoc>(
      saJson,
      `groups/${groupId}/members`,
      user.uid
    ).catch(() => null);
    if (!existing) {
      return respond(200, {
        ok: true,
        changed: false,
        memberCount: Math.max(Number(group.memberCount ?? 1), 1),
      });
    }
    await firestoreDeleteDoc(saJson, `groups/${groupId}/members`, user.uid);
    const memberCount = await recountAndSyncMemberCount(saJson, groupId);
    return respond(200, { ok: true, changed: true, memberCount });
  }

  // 4. POST /v1/community/groups/:groupId/members/:memberUid/decision — creator / group_admin / staff admin only
  const decisionMatch = /^\/v1\/community\/groups\/([^/]+)\/members\/([^/]+)\/decision$/.exec(pathname);
  if (decisionMatch && request.method === 'POST') {
    assertRegisteredUser(user);
    const groupId = decodeURIComponent(decisionMatch[1]!);
    const memberUid = decodeURIComponent(decisionMatch[2]!);
    const body = (await request.json().catch(() => ({}))) as { action?: string };
    const action = body.action;
    if (action !== 'approve' && action !== 'reject' && action !== 'remove') {
      throw new PolicyError(400, 'Invalid action. Expected approve, reject, or remove.');
    }

    const group = await firestoreGetDoc<GroupDoc>(saJson, 'groups', groupId);
    if (!group) throw new PolicyError(404, 'Group not found.');

    const actorMember = await firestoreGetDoc<GroupMemberDoc>(
      saJson,
      `groups/${groupId}/members`,
      user.uid
    ).catch(() => null);
    const isAuthorized =
      user.role === 'admin' ||
      user.role === 'moderator' ||
      group.createdBy === user.uid ||
      (actorMember?.status === 'active' && actorMember.role === 'group_admin');
    if (!isAuthorized) {
      throw new PolicyError(403, 'Only group creators or admins can manage members.');
    }
    if (memberUid === group.createdBy && action === 'remove') {
      throw new PolicyError(400, 'Cannot remove the group creator.');
    }

    if (action === 'approve') {
      await firestorePatchDoc(saJson, `groups/${groupId}/members`, memberUid, {
        status: 'active',
      });
    } else {
      await firestoreDeleteDoc(saJson, `groups/${groupId}/members`, memberUid);
    }

    const memberCount = await recountAndSyncMemberCount(saJson, groupId);
    return respond(200, { ok: true, action, memberCount });
  }

  return null;
}
