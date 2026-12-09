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
  type FollowedLocality,
  type Locality,
  type LocalityLevel,
  type LocalitySnapshot,
} from '@goa-connect/shared';
import { getFirebaseDb } from '../../../config/firebase';

const seedById = new Map(GOA_LOCALITIES_SEED.map((loc) => [loc.id, loc]));

function mapSeedToLocality(node: (typeof GOA_LOCALITIES_SEED)[number]): Locality {
  const now = Date.now();
  return {
    ...node,
    createdAt: now,
    updatedAt: now,
  };
}

export function getSeedLocalityById(localityId: string): Locality | null {
  const node = seedById.get(localityId);
  return node ? mapSeedToLocality(node) : null;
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

  try {
    const db = getFirebaseDb();
    const snap = await getDoc(appDoc(db, 'localities', localityId));
    if (snap.exists()) {
      const data = snap.data() as Locality;
      if (Array.isArray(data.ancestors) && data.ancestors.length > 0) {
        return data.ancestors;
      }
    }
  } catch {
    // Offline fallback below
  }

  return ['loc_in', 'loc_in_ga', localityId];
}

export function searchSeedLocalities(queryText: string, limitCount = 12): Locality[] {
  const normalized = queryText.trim().toLowerCase();
  const matches = GOA_LOCALITIES_SEED.filter((loc) => {
    if (!loc.isActive || loc.level === 'country') return false;
    if (!normalized) return loc.level === 'city_village' || loc.level === 'taluka';
    return (
      loc.name.toLowerCase().includes(normalized) ||
      loc.slug.toLowerCase().includes(normalized)
    );
  });
  return matches.slice(0, limitCount).map(mapSeedToLocality);
}

export function getSeedLocalitiesByLevelAndParent(
  level: LocalityLevel,
  parentId: string | null
): Locality[] {
  return GOA_LOCALITIES_SEED.filter(
    (loc) => loc.isActive && loc.level === level && loc.parentId === parentId
  ).map(mapSeedToLocality);
}

/**
 * Fetches child localities from Firestore, falling back cleanly to the bundled Goa seed
 * if offline or before an environment has been seeded.
 */
export async function fetchChildLocalities(
  parentId: string | null,
  level: LocalityLevel
): Promise<Locality[]> {
  try {
    const db = getFirebaseDb();
    const q = query(
      appCollection(db, 'localities'),
      where('parentId', '==', parentId),
      where('isActive', '==', true),
      orderBy('name', 'asc')
    );
    const snap = await getDocs(q);
    if (!snap.empty) {
      return snap.docs.map((d) => d.data() as Locality).filter((l) => l.level === level);
    }
  } catch {
    // Fall back to deterministic seed list when offline or unseeded
  }
  return getSeedLocalitiesByLevelAndParent(level, parentId);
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
