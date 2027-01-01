import {
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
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
  type UserPublic,
} from '../../../shared';
import { mapCmsOccurrenceToEventItem, matchesLocalityScope } from './exploreHelpers';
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

export async function fetchGroupsForLocality(
  localityId: string,
  ancestors: readonly string[]
): Promise<Group[]> {
  const db = getFirebaseDb();
  const snap = await getDocs(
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
  const all = snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<Group, 'id'>) }))
    .filter((g) => g.status === 'active' && g.visibility === 'public');
  const local = all.filter((g) =>
    matchesLocalityScope(g.localityId, g.localityAncestors, localityId, ancestors)
  );
  return (local.length > 0 ? local : all).sort(
    (a, b) => (b.memberCount ?? 0) - (a.memberCount ?? 0)
  );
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

export async function joinGroupMobile(groupId: string, userId: string): Promise<void> {
  const db = getFirebaseDb();
  await setDoc(appDoc(db, 'groups', groupId, 'members', userId), {
    userId,
    role: 'member',
    status: 'active',
    joinedAt: Date.now(),
  });
}

export async function leaveGroupMobile(groupId: string, userId: string): Promise<void> {
  const db = getFirebaseDb();
  await deleteDoc(appDoc(db, 'groups', groupId, 'members', userId));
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
