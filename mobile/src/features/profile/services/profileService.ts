import {
  getDoc,
  getDocs,
  orderBy,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
} from '../../../config/firestoreClient';
import {
  type Bookmark,
  type LocalitySnapshot,
  type NotificationPreferences,
  type SupportedLanguage,
  type UserPrivate,
  type UserPublic,
  type VerificationRequest,
  type VerificationType,
} from "../../../shared";
import { getFirebaseDb } from '../../../config/firebase';
import { appCollection, appDoc } from '../../../config/firestorePaths';
import { uploadCompressedImageToR2 } from '../../../services/mediaService';

export async function fetchUserPublicProfile(userId: string): Promise<UserPublic | null> {
  const db = getFirebaseDb();
  const snap = await getDoc(appDoc(db, 'users', userId));
  return snap.exists() ? (snap.data() as UserPublic) : null;
}

export async function updateOwnPublicProfile(
  userId: string,
  updates: {
    displayName: string;
    bio: string;
    avatarUrl: string | null;
    homeLocalityId: string | null;
    homeLocalitySnapshot: LocalitySnapshot | null;
  }
): Promise<void> {
  const db = getFirebaseDb();
  await updateDoc(appDoc(db, 'users', userId), {
    displayName: updates.displayName.trim(),
    bio: updates.bio.trim(),
    avatarUrl: updates.avatarUrl,
    homeLocalityId: updates.homeLocalityId,
    homeLocalitySnapshot: updates.homeLocalitySnapshot,
    updatedAt: Date.now(),
  });
}

export async function updateOwnPrivateSettings(
  userId: string,
  currentPrivate: UserPrivate,
  updates: {
    preferredLanguage?: SupportedLanguage;
    notificationPrefs?: NotificationPreferences;
  }
): Promise<UserPrivate> {
  const db = getFirebaseDb();
  const next: UserPrivate = {
    ...currentPrivate,
    ...(updates.preferredLanguage ? { preferredLanguage: updates.preferredLanguage } : {}),
    ...(updates.notificationPrefs ? { notificationPrefs: updates.notificationPrefs } : {}),
    updatedAt: Date.now(),
  };
  await updateDoc(appDoc(db, 'users', userId, 'private', 'profile'), {
    preferredLanguage: next.preferredLanguage,
    notificationPrefs: next.notificationPrefs,
    updatedAt: next.updatedAt,
  });
  return next;
}

export async function fetchFollowingUserIds(userId: string): Promise<string[]> {
  if (!userId) return [];
  const db = getFirebaseDb();
  const snap = await getDocs(appCollection(db, 'users', userId, 'following'));
  return snap.docs.map((d) => d.id);
}

export async function isFollowingUser(myUid: string, targetUid: string): Promise<boolean> {
  if (!myUid || !targetUid || myUid === targetUid) return false;
  const db = getFirebaseDb();
  const snap = await getDoc(appDoc(db, 'users', myUid, 'following', targetUid));
  return snap.exists();
}

/**
 * Spark-plan atomic Follow/Unfollow transaction ensuring idempotent follower counters.
 */
export async function toggleFollowUser(params: {
  me: Pick<UserPublic, 'id' | 'displayName' | 'avatarUrl'>;
  target: Pick<UserPublic, 'id' | 'displayName' | 'avatarUrl' | 'followerCount'>;
  currentlyFollowing?: boolean;
  desiredFollowing?: boolean;
}): Promise<boolean> {
  const { me, target, currentlyFollowing, desiredFollowing } = params;
  if (me.id === target.id) return false;

  const db = getFirebaseDb();
  const myFollowingRef = appDoc(db, 'users', me.id, 'following', target.id);
  const targetFollowerRef = appDoc(db, 'users', target.id, 'followers', me.id);
  const targetUserRef = appDoc(db, 'users', target.id);
  const now = Date.now();

  return runTransaction(db, async (tx) => {
    const [followingSnap, targetUserSnap] = await Promise.all([
      tx.get(myFollowingRef),
      tx.get(targetUserRef),
    ]);
    const isFollowingNow = followingSnap.exists();
    const nextFollowing =
      typeof desiredFollowing === 'boolean'
        ? desiredFollowing
        : typeof currentlyFollowing === 'boolean'
          ? !currentlyFollowing
          : !isFollowingNow;

    if (isFollowingNow === nextFollowing) {
      return nextFollowing;
    }

    const currentFollowerCount = targetUserSnap.exists()
      ? Math.max(0, (targetUserSnap.data() as UserPublic).followerCount ?? 0)
      : Math.max(0, target.followerCount ?? 0);

    if (!nextFollowing) {
      tx.delete(myFollowingRef);
      tx.delete(targetFollowerRef);
      tx.update(targetUserRef, {
        followerCount: Math.max(0, currentFollowerCount - 1),
      });
      return false;
    }

    tx.set(myFollowingRef, {
      userId: target.id,
      displayName: target.displayName,
      avatarUrl: target.avatarUrl,
      createdAt: now,
    });
    tx.set(targetFollowerRef, {
      userId: me.id,
      displayName: me.displayName,
      avatarUrl: me.avatarUrl,
      createdAt: now,
    });
    tx.update(targetUserRef, {
      followerCount: currentFollowerCount + 1,
    });
    return true;
  });
}

export async function fetchUserBookmarks(userId: string): Promise<Bookmark[]> {
  const db = getFirebaseDb();
  const q = query(
    appCollection(db, 'users', userId, 'bookmarks'),
    orderBy('createdAt', 'desc')
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data() as Bookmark);
}

export async function fetchMyVerificationRequests(
  userId: string
): Promise<VerificationRequest[]> {
  const db = getFirebaseDb();
  const q = query(
    appCollection(db, 'verificationRequests'),
    where('userId', '==', userId),
    orderBy('createdAt', 'desc')
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data() as VerificationRequest);
}

export async function submitVerificationRequest(params: {
  userId: string;
  type: VerificationType;
  localityId: string;
  localImageUri: string;
  notes: string;
}): Promise<VerificationRequest> {
  const db = getFirebaseDb();
  const requestId = `ver_${params.userId.slice(0, 8)}_${Date.now()}`;

  const uploaded = await uploadCompressedImageToR2({
    localUri: params.localImageUri,
    scope: 'verification_proof',
    entityId: requestId,
    ownerId: params.userId,
    maxWidth: 1440,
    includeThumbnail: false,
  });

  const payload: VerificationRequest = {
    id: requestId,
    userId: params.userId,
    type: params.type,
    localityId: params.localityId,
    proofObjectKeys: [uploaded.objectKey],
    proofMediaIds: [uploaded.mediaId],
    notes: params.notes.trim().slice(0, 500),
    status: 'pending',
    reviewedBy: null,
    rejectionReason: null,
    createdAt: Date.now(),
    reviewedAt: null,
  };

  await setDoc(appDoc(db, 'verificationRequests', requestId), payload);
  return payload;
}
