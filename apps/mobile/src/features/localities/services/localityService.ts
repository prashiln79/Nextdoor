import {
  deleteDoc,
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
