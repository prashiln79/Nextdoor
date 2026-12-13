import {
  deleteDoc,
  getDoc,
  getDocs,
  orderBy,
  query,
  setDoc,
  where,
} from '../../../config/firestoreClient';
import { appCollection, appDoc } from '../../../config/firestorePaths';
import {
  GOA_LOCALITIES_SEED,
  buildLocalitySnapshot,
  resolveCanonicalLocalityId,
  type FollowedLocality,
  type Locality,
  type LocalityLevel,
  type LocalitySnapshot,
} from "../../../shared";
import { CACHE_POLICIES } from '../../../cache/cachePolicies';
import { getFirebaseDb } from '../../../config/firebase';

const childLocalityCache = new Map<string, { items: Locality[]; fetchedAt: number }>();
const ancestorCache = new Map<string, { ancestors: string[]; fetchedAt: number }>();

const seedById = new Map(GOA_LOCALITIES_SEED.map((loc) => [loc.id, loc]));

function mapSeedToLocality(node: (typeof GOA_LOCALITIES_SEED)[number]): Locality {
  const now = Date.now();
  return {
    ...node,
    createdAt: now,
    updatedAt: now,
  };
}

function sortLocalitiesByName(items: Locality[]): Locality[] {
  return [...items].sort((a, b) => a.name.localeCompare(b.name));
}

export function getSeedLocalityById(localityId: string): Locality | null {
  const canonicalId = resolveCanonicalLocalityId(localityId);
  const node = seedById.get(canonicalId) ?? seedById.get(localityId);
  return node ? mapSeedToLocality(node) : null;
}

/**
 * Resolves ancestor IDs synchronously from the bundled Goa seed hierarchy.
 */
export function getSeedLocalityAncestors(localityId: string): string[] {
  const canonicalId = resolveCanonicalLocalityId(localityId);
  const seeded = seedById.get(canonicalId) ?? seedById.get(localityId);
  if (seeded?.ancestors?.length) {
    return [...seeded.ancestors];
  }
  return ['loc_in', 'loc_in_ga', canonicalId];
}

/**
 * Resolves full ancestor IDs for a locality ID using the bundled Goa seed first,
 * falling back to Firestore `localities/{localityId}` for admin-added localities.
 */
export async function resolveLocalityAncestors(localityId: string): Promise<string[]> {
  const seeded = seedById.get(localityId);
  if (seeded?.ancestors?.length) {
    return [...seeded.ancestors];
  }

  const cached = ancestorCache.get(localityId);
  if (cached && Date.now() - cached.fetchedAt < CACHE_POLICIES.locality.staleTime) {
    return [...cached.ancestors];
  }

  try {
    const db = getFirebaseDb();
    const snap = await getDoc(appDoc(db, 'localities', localityId));
    if (snap.exists()) {
      const data = snap.data() as Locality;
      if (Array.isArray(data.ancestors) && data.ancestors.length > 0) {
        ancestorCache.set(localityId, {
          ancestors: [...data.ancestors],
          fetchedAt: Date.now(),
        });
        return data.ancestors;
      }
    }
  } catch {
    // Offline fallback below
  }

  return getSeedLocalityAncestors(localityId);
}

function scoreSearchMatch(node: (typeof GOA_LOCALITIES_SEED)[number], normalized: string): number {
  const nameLower = node.name.toLowerCase();
  const slugLower = node.slug.toLowerCase();
  if (nameLower.startsWith(normalized) || slugLower.startsWith(normalized)) {
    return node.level === 'city_village' ? 0 : node.level === 'ward' ? 1 : 2;
  }
  if (
    nameLower.includes(`(${normalized}`) ||
    nameLower.includes(` ${normalized}`) ||
    slugLower.includes(`-${normalized}`)
  ) {
    return node.level === 'city_village' ? 3 : 4;
  }
  if (nameLower.includes(normalized) || slugLower.includes(normalized)) {
    return node.level === 'city_village' ? 5 : 6;
  }
  return -1;
}

export function searchSeedLocalities(queryText: string, limitCount = 20): Locality[] {
  const normalized = queryText.trim().toLowerCase();
  if (!normalized) {
    return GOA_LOCALITIES_SEED.filter(
      (loc) => loc.isActive && (loc.level === 'city_village' || loc.level === 'taluka')
    )
      .slice(0, limitCount)
      .map(mapSeedToLocality);
  }

  const scored: { node: (typeof GOA_LOCALITIES_SEED)[number]; score: number }[] = [];
  for (const loc of GOA_LOCALITIES_SEED) {
    if (!loc.isActive || loc.level === 'country' || loc.level === 'state') continue;
    const score = scoreSearchMatch(loc, normalized);
    if (score >= 0) {
      scored.push({ node: loc, score });
    }
  }

  scored.sort((a, b) => a.score - b.score || a.node.name.localeCompare(b.node.name));
  return scored.slice(0, limitCount).map((entry) => mapSeedToLocality(entry.node));
}

export function getSeedLocalitiesByLevelAndParent(
  level: LocalityLevel,
  parentId: string | null
): Locality[] {
  const matches = GOA_LOCALITIES_SEED.filter(
    (loc) => loc.isActive && loc.level === level && loc.parentId === parentId
  ).map(mapSeedToLocality);
  return sortLocalitiesByName(matches);
}

/**
 * Resolves the state, district, taluka, village, and ward chain for a locality.
 */
export function resolveLocalityHierarchySelection(locality: Locality): {
  state: Locality | null;
  district: Locality | null;
  taluka: Locality | null;
  village: Locality | null;
  ward: Locality | null;
} {
  let state: Locality | null = null;
  let district: Locality | null = null;
  let taluka: Locality | null = null;
  let village: Locality | null = null;
  let ward: Locality | null = null;

  for (const id of locality.ancestors) {
    const resolved = id === locality.id ? locality : getSeedLocalityById(id);
    if (!resolved) continue;
    if (resolved.level === 'state') state = resolved;
    else if (resolved.level === 'district') district = resolved;
    else if (resolved.level === 'taluka') taluka = resolved;
    else if (resolved.level === 'city_village') village = resolved;
    else if (resolved.level === 'ward') ward = resolved;
  }

  return { state, district, taluka, village, ward };
}

/**
 * Returns the complete bundled Goa seed merged with any additional active Firestore localities
 * under `(parentId, level)` so partial DB seeds never hide newly bundled official Goa villages.
 */
export async function fetchChildLocalities(
  parentId: string | null,
  level: LocalityLevel
): Promise<Locality[]> {
  const cacheKey = `${parentId ?? 'root'}:${level}`;
  const cached = childLocalityCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < CACHE_POLICIES.locality.staleTime) {
    return cached.items;
  }

  const seeded = getSeedLocalitiesByLevelAndParent(level, parentId);
  const merged = new Map<string, Locality>(seeded.map((item) => [item.id, item]));

  try {
    const db = getFirebaseDb();
    const q = query(
      appCollection(db, 'localities'),
      where('parentId', '==', parentId),
      where('isActive', '==', true),
      orderBy('name', 'asc')
    );
    const snap = await getDocs(q);
    for (const d of snap.docs) {
      const data = d.data() as Locality;
      if (data.level === level) {
        merged.set(data.id, data);
      }
    }
    const result = sortLocalitiesByName(Array.from(merged.values()));
    childLocalityCache.set(cacheKey, { items: result, fetchedAt: Date.now() });
    return result;
  } catch {
    // Offline or unseeded Firestore cleanly uses bundled official Goa list
  }

  return sortLocalitiesByName(Array.from(merged.values()));
}

export function buildSnapshotFromHierarchy(
  selected: Locality,
  knownNodes: readonly Pick<Locality, 'id' | 'name' | 'level' | 'ancestors'>[]
): LocalitySnapshot {
  const map = new Map<string, Pick<Locality, 'id' | 'name' | 'level'>>(
    seedById.entries()
  );
  for (const node of knownNodes) {
    map.set(node.id, node);
  }
  return buildLocalitySnapshot(selected, map);
}

export async function fetchFollowedLocalities(userId: string): Promise<FollowedLocality[]> {
  const db = getFirebaseDb();
  const snap = await getDocs(appCollection(db, 'users', userId, 'followedLocalities'));
  return snap.docs.map((d) => d.data() as FollowedLocality);
}

export async function followLocalityForUser(
  userId: string,
  locality: Locality,
  snapshot: LocalitySnapshot
): Promise<FollowedLocality> {
  const db = getFirebaseDb();
  const entry: FollowedLocality = {
    localityId: locality.id,
    localitySnapshot: snapshot,
    ancestors: locality.ancestors,
    notificationsEnabled: true,
    createdAt: Date.now(),
  };
  await setDoc(appDoc(db, 'users', userId, 'followedLocalities', locality.id), entry);
  return entry;
}

export async function unfollowLocalityForUser(
  userId: string,
  localityId: string
): Promise<void> {
  const db = getFirebaseDb();
  await deleteDoc(appDoc(db, 'users', userId, 'followedLocalities', localityId));
}
