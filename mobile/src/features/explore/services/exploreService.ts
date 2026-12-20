import { getDocs, limit, orderBy, query, where } from '../../../config/firestoreClient';
import { getFirebaseDb } from '../../../config/firebase';
import { appCollection } from '../../../config/firestorePaths';
import {
  GOA_LOCALITIES_SEED,
  buildLocalitySnapshot,
  resolveCanonicalLocalityId,
  type BusinessProfile,
  type EventItem,
  type Group,
  type MarketplaceListing,
  type UserPublic,
} from '../../../shared';

function isMissingIndexError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = 'code' in err ? String((err as { code?: unknown }).code) : '';
  const msg = 'message' in err ? String((err as { message?: unknown }).message) : '';
  return code.includes('failed-precondition') || msg.toLowerCase().includes('requires an index');
}

const seedById = new Map(GOA_LOCALITIES_SEED.map((loc) => [loc.id, loc]));

function matchesLocalityScope(
  docLocalityId: string,
  docAncestors: readonly string[] | undefined,
  activeLocalityId: string,
  activeAncestors: readonly string[]
): boolean {
  const canonicalActive = resolveCanonicalLocalityId(activeLocalityId);
  if (canonicalActive === 'loc_in_ga') return true;
  const canonicalDoc = resolveCanonicalLocalityId(docLocalityId);
  if (canonicalDoc === canonicalActive || docLocalityId === activeLocalityId) return true;
  if (docAncestors?.includes(canonicalActive) || docAncestors?.includes(activeLocalityId)) {
    return true;
  }
  if (activeAncestors.includes(canonicalDoc) || activeAncestors.includes(docLocalityId)) {
    return true;
  }
  return false;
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
    query(appCollection(db, 'groups'), where('status', '==', 'active'), limit(50))
  ).catch(() => getDocs(query(appCollection(db, 'groups'), limit(50))));
  const all = snap.docs
    .map((d) => d.data() as Group)
    .filter((g) => g.status === 'active' && g.visibility === 'public');
  const local = all.filter((g) =>
    matchesLocalityScope(g.localityId, g.localityAncestors, localityId, ancestors)
  );
  return (local.length > 0 ? local : all).sort(
    (a, b) => (b.memberCount ?? 0) - (a.memberCount ?? 0)
  );
}

export function mapCmsOccurrenceToEventItem(
  occId: string,
  occ: Record<string, unknown>,
  series: Record<string, unknown>,
  fallbackNowMs = Date.now()
): EventItem {
  const locIds = Array.isArray(occ['localityIds'])
    ? (occ['localityIds'] as string[])
    : Array.isArray(series['localityIds'])
      ? (series['localityIds'] as string[])
      : ['loc_in_ga'];
  const primaryLocId = resolveCanonicalLocalityId(locIds[0] ?? 'loc_in_ga');
  const seedLoc = seedById.get(primaryLocId) ?? seedById.get('loc_in_ga')!;
  const iso = typeof occ['startDateIso'] === 'string' ? occ['startDateIso'] : '';
  const parsedStart = iso ? Date.parse(iso) : NaN;
  const startAt = Number.isFinite(parsedStart)
    ? parsedStart
    : Number(occ['updatedAt'] ?? fallbackNowMs);
  const coverUrl =
    (typeof occ['coverUrl'] === 'string' && occ['coverUrl'].trim()) ||
    (typeof series['coverUrl'] === 'string' && series['coverUrl'].trim()) ||
    null;

  return {
    id: occId,
    title: String(occ['eventName'] ?? series['name'] ?? 'Goa Local Event'),
    description: String(series['description'] ?? 'Community event in Goa.'),
    category: (series['category'] as EventItem['category'] | undefined) ?? 'festivals',
    startAt,
    endAt: null,
    venue: seedLoc.name,
    localityId: seedLoc.id,
    localityAncestors: [...seedLoc.ancestors],
    localitySnapshot: buildLocalitySnapshot(seedLoc, seedById),
    coverUrl,
    organizerId: 'goa_connect',
    organizerName: 'Goa Connect Events',
    groupId: null,
    status: 'upcoming',
    rsvpCount: 0,
    createdAt: Number(occ['updatedAt'] ?? startAt),
    updatedAt: Number(occ['updatedAt'] ?? startAt),
  };
}

export async function fetchEventsForLocality(
  localityId: string,
  ancestors: readonly string[]
): Promise<EventItem[]> {
  const db = getFirebaseDb();
  const [eventsSnap, cmsEventsSnap, cmsOccSnap] = await Promise.all([
    getDocs(query(appCollection(db, 'events'), limit(60))).catch(() => null),
    getDocs(query(appCollection(db, 'cmsEvents'), limit(60))).catch(() => null),
    getDocs(query(appCollection(db, 'cmsEventOccurrences'), limit(80))).catch(() => null),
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
  return (local.length > 0 ? local : items).sort((a, b) => a.startAt - b.startAt);
}

export async function fetchBusinessesForLocality(
  localityId: string,
  ancestors: readonly string[]
): Promise<BusinessProfile[]> {
  const db = getFirebaseDb();
  const snap = await getDocs(
    query(appCollection(db, 'businesses'), where('status', '==', 'active'), limit(60))
  ).catch(() => getDocs(query(appCollection(db, 'businesses'), limit(60))));
  const all = snap.docs
    .map((d) => d.data() as BusinessProfile)
    .filter((b) => b.status === 'active');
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
    query(appCollection(db, 'marketplaceListings'), where('status', '==', 'active'), limit(60))
  ).catch(() => getDocs(query(appCollection(db, 'marketplaceListings'), limit(60))));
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
