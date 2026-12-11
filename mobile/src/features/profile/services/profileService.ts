import {
  getDoc,
  getDocs,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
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

export async function isFollowingUser(myUid: string, targetUid: string): Promise<boolean> {
  if (!myUid || !targetUid || myUid === targetUid) return false;
  const db = getFirebaseDb();
  const snap = await getDoc(appDoc(db, 'users', myUid, 'following', targetUid));
  return snap.exists();
}

/**
 * Spark-plan atomic Follow/Unfollow batch enforced by Firestore `getAfter()` rules.
 */
export async function toggleFollowUser(params: {
  me: Pick<UserPublic, 'id' | 'displayName' | 'avatarUrl'>;
  target: Pick<UserPublic, 'id' | 'displayName' | 'avatarUrl' | 'followerCount'>;
  currentlyFollowing: boolean;
}): Promise<boolean> {
  const { me, target, currentlyFollowing } = params;
  if (me.id === target.id) return false;

  const db = getFirebaseDb();
  const batch = writeBatch(db);
  const myFollowingRef = appDoc(db, 'users', me.id, 'following', target.id);
  const targetFollowerRef = appDoc(db, 'users', target.id, 'followers', me.id);
  const targetUserRef = appDoc(db, 'users', target.id);
  const now = Date.now();

  if (currentlyFollowing) {
    batch.delete(myFollowingRef);
    batch.delete(targetFollowerRef);
    batch.update(targetUserRef, {
      followerCount: Math.max(0, target.followerCount - 1),
    });
    await batch.commit();
    return false;
  }

  batch.set(myFollowingRef, {
    userId: target.id,
    displayName: target.displayName,
    avatarUrl: target.avatarUrl,
    createdAt: now,
  });
  batch.set(targetFollowerRef, {
    userId: me.id,
    displayName: me.displayName,
    avatarUrl: me.avatarUrl,
    createdAt: now,
  });
  batch.update(targetUserRef, {
    followerCount: target.followerCount + 1,
  });
  await batch.commit();
  return true;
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
