import { getDocs, limit, orderBy, query, where } from '../../../config/firestoreClient';
import { getFirebaseDb } from '../../../config/firebase';
import { appCollection } from '../../../config/firestorePaths';
import type { UserPublic } from '../../../shared';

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
