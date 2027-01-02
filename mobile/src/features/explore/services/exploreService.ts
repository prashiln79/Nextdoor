import {
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
} from '../../../config/firestoreClient';
import { getFirebaseDb } from '../../../config/firebase';
import { appCollection, appDoc } from '../../../config/firestorePaths';
import {
  sortEventsByClosestUpcoming,
  type BusinessProfile,
  type EventItem,
  type Group,
  type LocalitySnapshot,
  type MarketplaceListing,
  type MediaAttachment,
  type Post,
  type UserBadges,
  type UserPublic,
} from '../../../shared';
import type { PickedImageAsset } from '../../../services/mediaService';
import { uploadPostImages } from '../../feed/services/postService';
import { mapCmsOccurrenceToEventItem, matchesLocalityScope } from './exploreHelpers';
import { callCommunityWorker } from '../../../services/r2MediaClient';
import { fetchAllActiveBusinesses } from './businessesService';
export { mapCmsOccurrenceToEventItem, matchesLocalityScope };

function isMissingIndexError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = 'code' in err ? String((err as { code?: unknown }).code) : '';
  const msg = 'message' in err ? String((err as { message?: unknown }).message) : '';
  return code.includes('failed-precondition') || msg.toLowerCase().includes('requires an index');
}

export async function fetchNeighboursInLocality(
  localityId: string,
  excludeUserId?: string | null
): Promise<UserPublic[]> {
  const db = getFirebaseDb();
  const usersRef = appCollection(db, 'users');

  try {
    const snap = await getDocs(
      query(
        usersRef,
        where('homeLocalityId', '==', localityId),
        where('accountStatus', '==', 'active'),
        limit(12)
      )
    );
    return snap.docs
      .map((d) => d.data() as UserPublic)
      .filter((u) => u.id !== excludeUserId);
  } catch (err) {
    if (!isMissingIndexError(err)) {
      throw err;
    }
    const fallbackSnap = await getDocs(query(usersRef, orderBy('createdAt', 'desc'), limit(25)));
    return fallbackSnap.docs
      .map((d) => d.data() as UserPublic)
      .filter((u) => u.accountStatus === 'active' && u.id !== excludeUserId)
      .slice(0, 10);
  }
}

export type GroupMembershipStatus = 'creator' | 'active' | 'pending' | 'none';

export interface GroupDiscoveryItem extends Group {
  membershipStatus: GroupMembershipStatus;
}

export interface GroupMemberRecord {
  userId: string;
  role: 'member' | 'group_admin' | string;
  status: string;
  joinedAt: number;
}

export async function discoverGroupsViaWorker(
  localityId: string,
  ancestors: readonly string[],
  currentUserId?: string | null
): Promise<GroupDiscoveryItem[]> {
  try {
    const queryLoc = encodeURIComponent(localityId || 'loc_in_ga');
    const res = await callCommunityWorker<{ items?: Array<Record<string, unknown>> }>(
      `/v1/community/groups/discover?localityId=${queryLoc}`,
      undefined,
      'GET'
    );
    if (Array.isArray(res?.items)) {
      return res.items.map((raw) => ({
        id: String(raw.id ?? ''),
        name: String(raw.name ?? ''),
        description: String(raw.description ?? ''),
        coverUrl: (raw.coverUrl as string | null | undefined) ?? null,
        localityId: String(raw.localityId ?? 'loc_in_ga'),
        localityAncestors: Array.isArray(raw.localityAncestors)
          ? (raw.localityAncestors as string[])
          : [String(raw.localityId ?? 'loc_in_ga')],
        localitySnapshot: (raw.localitySnapshot as LocalitySnapshot) ?? {
          id: String(raw.localityId ?? 'loc_in_ga'),
          name: 'Goa',
          level: 'state',
        },
        visibility: raw.visibility === 'private' ? 'private' : 'public',
        category: String(raw.category ?? 'community'),
        memberCount: Math.max(Number(raw.memberCount ?? 1), 1),
        status: 'active',
        createdBy: raw.createdBy ? String(raw.createdBy) : '',
        createdAt: Number(raw.createdAt ?? 0),
        updatedAt: Number(raw.updatedAt ?? raw.createdAt ?? 0),
        membershipStatus: (raw.membershipStatus as GroupMembershipStatus) ?? 'none',
      }));
    }
  } catch {
    // Graceful fallback while Worker endpoint rolls out or device is offline
  }
  const fallback = await fetchGroupsForLocality(localityId, ancestors, currentUserId);
  return fallback.map((g) => ({
    ...g,
    membershipStatus:
      currentUserId && g.createdBy === currentUserId ? 'creator' : 'none',
  }));
}

export async function fetchGroupsForLocality(
  localityId: string,
  ancestors: readonly string[],
  currentUserId?: string | null
): Promise<Group[]> {
  const db = getFirebaseDb();
  const publicPromise = getDocs(
    query(
      appCollection(db, 'groups'),
      where('status', '==', 'active'),
      where('visibility', '==', 'public'),
      limit(40)
    )
  ).catch(() =>
    getDocs(
      query(appCollection(db, 'groups'), where('visibility', '==', 'public'), limit(40))
    )
  );

  // Also load the signed-in user's own created groups (including private ones).
  // Security rules strictly allow createdBy == request.auth.uid; other users' private groups are never queried or exposed.
  const ownPromise = currentUserId
    ? getDocs(
        query(
          appCollection(db, 'groups'),
          where('createdBy', '==', currentUserId),
          limit(40)
        )
      ).catch(() => null)
    : Promise.resolve(null);

  const [publicSnap, ownSnap] = await Promise.all([publicPromise, ownPromise]);

  const byId = new Map<string, Group>();
  for (const d of publicSnap.docs) {
    const g = { id: d.id, ...(d.data() as Omit<Group, 'id'>) };
    if (g.status === 'active' && g.visibility === 'public') {
      byId.set(g.id, g);
    }
  }
  if (ownSnap) {
    for (const d of ownSnap.docs) {
      const g = { id: d.id, ...(d.data() as Omit<Group, 'id'>) };
      if (g.status === 'active' && g.createdBy === currentUserId) {
        byId.set(g.id, g);
      }
    }
  }

  const all = Array.from(byId.values());
  const local = all.filter((g) =>
    matchesLocalityScope(g.localityId, g.localityAncestors, localityId, ancestors)
  );
  // Always include the user's own private groups even if they switch locality filter
  const merged =
    local.length > 0
      ? [
          ...local,
          ...all.filter(
            (g) =>
              g.createdBy === currentUserId &&
              g.visibility === 'private' &&
              !local.some((l) => l.id === g.id)
          ),
        ]
      : all;

  return merged.sort((a, b) => (b.memberCount ?? 0) - (a.memberCount ?? 0));
}

export async function fetchGroupByIdMobile(groupId: string): Promise<Group | null> {
  const db = getFirebaseDb();
  const snap = await getDoc(appDoc(db, 'groups', groupId));
  if (!snap.exists()) return null;
  return { id: snap.id, ...(snap.data() as Omit<Group, 'id'>) };
}

export async function fetchGroupMembersMobile(
  groupId: string
): Promise<GroupMemberRecord[]> {
  const db = getFirebaseDb();
  const snap = await getDocs(
    query(appCollection(db, 'groups', groupId, 'members'), limit(100))
  ).catch(() => null);
  if (!snap) return [];
  return snap.docs
    .map((d) => {
      const raw = d.data() as Partial<GroupMemberRecord>;
      return {
        userId: String(raw.userId ?? d.id),
        role: String(raw.role ?? 'member'),
        status: String(raw.status ?? 'active'),
        joinedAt: Number(raw.joinedAt ?? 0),
      };
    })
    .filter((m) => m.status === 'active')
    .sort((a, b) => {
      if (a.role === 'group_admin' && b.role !== 'group_admin') return -1;
      if (b.role === 'group_admin' && a.role !== 'group_admin') return 1;
      return a.joinedAt - b.joinedAt;
    });
}

export async function isGroupMemberMobile(
  groupId: string,
  userId: string
): Promise<boolean> {
  if (!userId) return false;
  const db = getFirebaseDb();
  const snap = await getDoc(appDoc(db, 'groups', groupId, 'members', userId)).catch(() => null);
  return Boolean(snap?.exists());
}

/**
 * Join or request access to a group via the trusted Worker API.
 * - Public group: activates membership immediately and returns authoritative `memberCount`.
 * - Private group: creates a `pending` request without incrementing `memberCount`.
 * Never trusts a client-supplied UID (Worker uses verified Firebase ID token).
 */
export async function joinGroupMobile(
  groupId: string,
  _userId: string
): Promise<{ changed: boolean; status: 'active' | 'pending'; memberCount: number }> {
  const res = await callCommunityWorker<{
    ok: boolean;
    status: 'active' | 'pending';
    changed: boolean;
    memberCount: number;
  }>(`/v1/community/groups/${encodeURIComponent(groupId)}/join`, {}, 'POST');
  return {
    changed: Boolean(res.changed),
    status: res.status === 'pending' ? 'pending' : 'active',
    memberCount: Math.max(Number(res.memberCount ?? 1), 1),
  };
}

/**
 * Leave a group or cancel a pending private membership request via the trusted Worker API.
 * Returns authoritative `memberCount`.
 */
export async function leaveGroupMobile(
  groupId: string,
  _userId: string
): Promise<{ changed: boolean; memberCount: number }> {
  const res = await callCommunityWorker<{
    ok: boolean;
    changed: boolean;
    memberCount: number;
  }>(`/v1/community/groups/${encodeURIComponent(groupId)}/leave`, {}, 'POST');
  return {
    changed: Boolean(res.changed),
    memberCount: Math.max(Number(res.memberCount ?? 1), 1),
  };
}

export async function decideGroupMemberMobile(
  groupId: string,
  memberUserId: string,
  action: 'approve' | 'reject' | 'remove'
): Promise<{ memberCount: number }> {
  const res = await callCommunityWorker<{
    ok: boolean;
    action: string;
    memberCount: number;
  }>(
    `/v1/community/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(memberUserId)}/decision`,
    { action },
    'POST'
  );
  return {
    memberCount: Math.max(Number(res.memberCount ?? 1), 1),
  };
}

/**
 * Updates only fields permitted for the group creator under Firestore rules
 * (`name`, `description`, `category`, `visibility`, `updatedAt`).
 * Keeps `id`, `createdBy`, `createdAt`, `status`, and `memberCount` immutable.
 */
export async function updateGroupMobile(
  groupId: string,
  patch: {
    name: string;
    description: string;
    category: string;
    visibility: 'public' | 'private';
  }
): Promise<{ updatedAt: number }> {
  const db = getFirebaseDb();
  const updatedAt = Date.now();
  await updateDoc(appDoc(db, 'groups', groupId), {
    name: patch.name.trim(),
    description: patch.description.trim(),
    category: patch.category.trim() || 'community',
    visibility: patch.visibility,
    updatedAt,
  });
  return { updatedAt };
}

/**
 * Fetches pending membership requests for a group (readable by group admin / moderator).
 */
export async function fetchPendingGroupMembersMobile(
  groupId: string
): Promise<GroupMemberRecord[]> {
  const db = getFirebaseDb();
  const snap = await getDocs(
    query(appCollection(db, 'groups', groupId, 'members'), limit(100))
  ).catch(() => null);
  if (!snap) return [];
  return snap.docs
    .map((d) => {
      const raw = d.data() as Partial<GroupMemberRecord>;
      return {
        userId: String(raw.userId ?? d.id),
        role: String(raw.role ?? 'member'),
        status: String(raw.status ?? 'active'),
        joinedAt: Number(raw.joinedAt ?? 0),
      };
    })
    .filter((m) => m.status === 'pending')
    .sort((a, b) => a.joinedAt - b.joinedAt);
}

export async function updateGroupMemberStatusMobile(
  groupId: string,
  memberUserId: string,
  status: 'active' | 'rejected'
): Promise<{ memberCount: number }> {
  return decideGroupMemberMobile(
    groupId,
    memberUserId,
    status === 'active' ? 'approve' : 'reject'
  );
}

export async function removeGroupMemberMobile(
  groupId: string,
  memberUserId: string
): Promise<{ memberCount: number }> {
  return decideGroupMemberMobile(groupId, memberUserId, 'remove');
}

export async function updateGroupMemberRoleMobile(
  groupId: string,
  memberUserId: string,
  role: 'member' | 'group_admin'
): Promise<void> {
  const db = getFirebaseDb();
  await updateDoc(appDoc(db, 'groups', groupId, 'members', memberUserId), {
    role,
  });
}

export async function fetchGroupPostsMobile(
  groupId: string,
  maxCount = 20
): Promise<Post[]> {
  const db = getFirebaseDb();
  const snap = await getDocs(
    query(
      appCollection(db, 'posts'),
      where('groupId', '==', groupId),
      where('moderationStatus', '==', 'active'),
      orderBy('createdAt', 'desc'),
      limit(maxCount)
    )
  ).catch(() =>
    getDocs(
      query(appCollection(db, 'posts'), where('groupId', '==', groupId), limit(maxCount))
    )
  );
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<Post, 'id'>) }))
    .filter((p) => p.moderationStatus === 'active')
    .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
}

export async function createGroupTextPostMobile(params: {
  group: Group;
  author: UserPublic;
  tokenBadges?: UserBadges | null;
  body: string;
  localImages?: readonly PickedImageAsset[];
}): Promise<Post> {
  const db = getFirebaseDb();
  const postRef = doc(appCollection(db, 'posts'));
  const now = Date.now();
  const trimmed = params.body.trim();
  const uploadedMedia: MediaAttachment[] =
    params.localImages && params.localImages.length > 0
      ? await uploadPostImages(params.author.id, postRef.id, params.localImages)
      : [];
  const post: Post = {
    id: postRef.id,
    authorId: params.author.id,
    authorSnapshot: {
      displayName: params.author.displayName || 'Neighbour',
      avatarUrl: params.author.avatarUrl ?? null,
      badges: {
        verifiedResident: Boolean(params.tokenBadges?.verifiedResident),
        verifiedLocalityId: params.tokenBadges?.verifiedLocalityId ?? null,
        verifiedPublisher: Boolean(params.tokenBadges?.verifiedPublisher),
        verifiedBusiness: Boolean(params.tokenBadges?.verifiedBusiness),
      },
    },
    type: uploadedMedia.length > 0 ? 'photo' : 'text',
    body: trimmed,
    media: uploadedMedia,
    localityId: params.group.localityId,
    localityAncestors: params.group.localityAncestors ?? [params.group.localityId],
    localitySnapshot: params.group.localitySnapshot,
    visibility: 'group',
    groupId: params.group.id,
    groupVisibility: params.group.visibility,
    categoryTag: params.group.category || 'community',
    engagement: {
      likeCount: 0,
      commentCount: 0,
      bookmarkCount: 0,
      shareCount: 0,
    },
    moderationStatus: 'active',
    isEdited: false,
    editedAt: null,
    createdAt: now,
    updatedAt: now,
  };
  // Include optional/nullable CMS keys required by isValidPost() `hasAll` in firestore-security.rules
  await setDoc(postRef, {
    ...post,
    externalLinks: [],
    workflowState: null,
    scheduledAt: null,
    publisherIdentity: null,
  });
  return post;
}

export type GroupReportReason =
  | 'spam'
  | 'harassment'
  | 'misinformation'
  | 'hate_speech'
  | 'privacy_violation'
  | 'inappropriate_media'
  | 'scam_or_fraud'
  | 'other';

export async function reportGroupMobile(params: {
  groupId: string;
  reporterId: string;
  reason: GroupReportReason;
  details?: string;
}): Promise<void> {
  const db = getFirebaseDb();
  const reportRef = doc(appCollection(db, 'contentReports'));
  const now = Date.now();
  // Exact schema required by isValidContentReport() in firestore-security.rules
  await setDoc(reportRef, {
    id: reportRef.id,
    reporterId: params.reporterId,
    targetType: 'group',
    targetId: params.groupId,
    targetPath: `nextdoor/data/groups/${params.groupId}`,
    reason: params.reason,
    details: (params.details ?? '').trim().slice(0, 1000),
    status: 'pending',
    reviewedBy: null,
    resolutionNote: null,
    createdAt: now,
    resolvedAt: null,
  });
}

export async function deleteGroupMobile(groupId: string): Promise<void> {
  const db = getFirebaseDb();
  await deleteDoc(appDoc(db, 'groups', groupId));
}

export async function createGroupMobile(input: {
  clientGroupId?: string;
  name: string;
  description: string;
  category: string;
  visibility: 'public' | 'private';
  locality: LocalitySnapshot;
  ancestors: readonly string[];
  createdBy: string;
}): Promise<Group> {
  const db = getFirebaseDb();
  const groupRef = input.clientGroupId?.trim()
    ? appDoc(db, 'groups', input.clientGroupId.trim())
    : doc(appCollection(db, 'groups'));
  const now = Date.now();
  const cleanAncestors = Array.from(
    new Set([...input.ancestors.filter(Boolean), input.locality.id])
  ).slice(0, 6);

  const localitySnapshot: LocalitySnapshot = {
    id: input.locality.id,
    name: input.locality.name,
    level: input.locality.level,
    ...(input.locality.talukaName ? { talukaName: input.locality.talukaName } : {}),
    ...(input.locality.districtName ? { districtName: input.locality.districtName } : {}),
    ...(input.locality.stateName ? { stateName: input.locality.stateName } : {}),
  };

  const payload: Group = {
    id: groupRef.id,
    name: input.name.trim(),
    description: input.description.trim(),
    coverUrl: null,
    localityId: localitySnapshot.id,
    localityAncestors: cleanAncestors,
    localitySnapshot,
    visibility: input.visibility,
    category: input.category.trim() || 'community',
    memberCount: 1,
    status: 'active',
    createdBy: input.createdBy,
    createdAt: now,
    updatedAt: now,
  };

  await setDoc(groupRef, payload);
  await setDoc(appDoc(db, 'groups', groupRef.id, 'members', input.createdBy), {
    userId: input.createdBy,
    role: 'group_admin',
    status: 'active',
    joinedAt: now,
  });

  return payload;
}

export async function fetchEventsForLocality(
  localityId: string,
  ancestors: readonly string[]
): Promise<EventItem[]> {
  const db = getFirebaseDb();
  const [eventsSnap, cmsEventsSnap, cmsOccSnap] = await Promise.all([
    getDocs(query(appCollection(db, 'events'), orderBy('startAt', 'desc'), limit(40)))
      .catch(() => getDocs(query(appCollection(db, 'events'), limit(40))))
      .catch(() => null),
    getDocs(query(appCollection(db, 'cmsEvents'), limit(40))).catch(() => null),
    getDocs(query(appCollection(db, 'cmsEventOccurrences'), limit(50))).catch(() => null),
  ]);

  const items: EventItem[] = [];
  if (eventsSnap) {
    for (const d of eventsSnap.docs) {
      const evt = d.data() as EventItem;
      if (evt.status !== 'cancelled') items.push(evt);
    }
  }

  // Also include Goa festivals/events seeded via Admin CMS when available
  if (cmsEventsSnap && cmsOccSnap) {
    const seriesById = new Map<string, Record<string, unknown>>();
    for (const d of cmsEventsSnap.docs) {
      seriesById.set(d.id, d.data() as Record<string, unknown>);
    }
    const existingIds = new Set(items.map((i) => i.id));
    for (const d of cmsOccSnap.docs) {
      const occ = d.data() as Record<string, unknown>;
      const occId = String(occ['id'] ?? d.id);
      if (existingIds.has(occId)) continue;
      const series = seriesById.get(String(occ['eventId'] ?? '')) ?? {};
      items.push(mapCmsOccurrenceToEventItem(occId, occ, series));
    }
  }

  const local = items.filter((e) =>
    matchesLocalityScope(e.localityId, e.localityAncestors, localityId, ancestors)
  );
  return sortEventsByClosestUpcoming(local.length > 0 ? local : items);
}

export async function fetchBusinessesForLocality(
  localityId: string,
  ancestors: readonly string[]
): Promise<BusinessProfile[]> {
  const all = await fetchAllActiveBusinesses(500);
  const local = all.filter((b) =>
    matchesLocalityScope(b.localityId, b.localityAncestors, localityId, ancestors)
  );
  return (local.length > 0 ? local : all).sort(
    (a, b) => (b.recommendationCount ?? 0) - (a.recommendationCount ?? 0)
  );
}

export async function fetchMarketplaceListingsForLocality(
  localityId: string,
  ancestors: readonly string[]
): Promise<MarketplaceListing[]> {
  const db = getFirebaseDb();
  const snap = await getDocs(
    query(
      appCollection(db, 'marketplaceListings'),
      where('status', 'in', ['active', 'reserved', 'sold']),
      limit(60)
    )
  ).catch(() =>
    getDocs(
      query(appCollection(db, 'marketplaceListings'), where('status', '==', 'active'), limit(60))
    )
  );
  const all = snap.docs
    .map((d) => d.data() as MarketplaceListing)
    .filter((item) => item.status === 'active' || item.status === 'reserved');
  const local = all.filter((item) =>
    matchesLocalityScope(item.localityId, item.localityAncestors, localityId, ancestors)
  );
  return (local.length > 0 ? local : all).sort(
    (a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)
  );
}
