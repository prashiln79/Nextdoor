import { getFirebaseDb } from '../../../config/firebase';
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
import { appCollection, appDoc } from '../../../config/firestorePaths';
import {
  buildLocalitySnapshot,
  computeDefaultListingExpiry,
  GOA_LOCALITIES_SEED,
  type AuthorSnapshot,
  type ContentReportReason,
  type LocalitySnapshot,
  type MarketplaceCategory,
  type MarketplaceCondition,
  type MarketplaceContactPreference,
  type MarketplaceInquiry,
  type MarketplaceInquiryMessage,
  type MarketplaceListing,
  type MediaAttachment,
  type SavedMarketplaceSearch,
  type UserBadges,
  type UserPublic,
} from '../../../shared';
import { getFirebaseAuth } from '../../../config/firebase';
import { callCommunityWorker, uploadCompressedImageToR2 } from '../../../services/r2MediaClient';
import { triggerDomainEventPushNotification } from '../../notifications/services/notificationService';
import { resolveTokenSafeBadges } from '../../feed/services/feedHelpers';

const localityById = new Map(GOA_LOCALITIES_SEED.map((l) => [l.id, l]));

function buildSellerSnapshot(
  profile: UserPublic | null | undefined,
  tokenBadges?: UserBadges | null
): AuthorSnapshot {
  const authUser = getFirebaseAuth().currentUser;
  const rawName = (profile?.displayName || authUser?.displayName || authUser?.email?.split('@')[0] || 'Neighbour').trim();
  const displayName = (rawName.length >= 2 ? rawName : 'Neighbour').slice(0, 60);
  const avatarUrl = profile?.avatarUrl ?? authUser?.photoURL ?? null;
  return {
    displayName,
    avatarUrl,
    badges: resolveTokenSafeBadges(tokenBadges, profile?.badges),
  };
}

async function uploadMarketplacePhoto(
  localUri: string,
  entityId: string,
  ownerId: string
): Promise<MediaAttachment> {
  const uploaded = await uploadCompressedImageToR2({
    localUri,
    scope: 'marketplace_image',
    entityId,
    ownerId,
  }).catch((err) => {
    const status = typeof err === 'object' && err && 'status' in err ? Number((err as { status?: unknown }).status) : 0;
    if (status === 400 || status === 404) {
      return uploadCompressedImageToR2({
        localUri,
        scope: 'post_image',
        entityId,
        ownerId,
      });
    }
    throw err;
  });

  return {
    mediaId: uploaded.mediaId,
    objectKey: uploaded.objectKey,
    url: uploaded.url,
    ...(uploaded.thumbUrl ? { thumbUrl: uploaded.thumbUrl } : {}),
    ...(uploaded.thumbnailObjectKey
      ? { thumbnailObjectKey: uploaded.thumbnailObjectKey }
      : {}),
    type: 'image',
    mimeType: uploaded.mimeType,
    fileSize: uploaded.fileSize,
    width: Math.round(uploaded.width),
    height: Math.round(uploaded.height),
  };
}

function resolveLocalityFields(locality: LocalitySnapshot) {
  const seed = localityById.get(locality.id) ?? localityById.get('loc_in_ga')!;
  const ancestors = Array.from(new Set([...seed.ancestors, locality.id])).slice(0, 6);
  const snapshot = buildLocalitySnapshot(seed, localityById);
  return { ancestors, snapshot };
}

function normalizeListingDoc(id: string, raw: Partial<MarketplaceListing>): MarketplaceListing {
  return {
    ...(raw as MarketplaceListing),
    id,
    media: Array.isArray(raw.media) ? raw.media : [],
    localitySnapshot: raw.localitySnapshot ?? {
      id: raw.localityId ?? 'loc_in_ga',
      name: 'Goa',
      level: 'state',
    },
    sellerSnapshot: raw.sellerSnapshot ?? {
      displayName: 'Neighbour',
      avatarUrl: null,
      badges: {
        verifiedResident: false,
        verifiedLocalityId: null,
        verifiedPublisher: false,
        verifiedBusiness: false,
      },
    },
  };
}

export async function fetchAllMarketplaceListings(
  maxItems = 120,
  currentUserId?: string | null
): Promise<MarketplaceListing[]> {
  const db = getFirebaseDb();
  const ref = appCollection(db, 'marketplaceListings');

  // Query MUST include `where('status', ...)` so Firestore Security Rules
  // (`resource.data.status in ['active', 'reserved', 'sold']`) validate it cleanly.
  const publicSnap = await getDocs(
    query(ref, where('status', 'in', ['active', 'reserved', 'sold']), limit(maxItems))
  ).catch(() =>
    getDocs(query(ref, where('status', '==', 'active'), limit(maxItems)))
  );

  const byId = new Map<string, MarketplaceListing>();
  for (const d of publicSnap.docs) {
    byId.set(d.id, normalizeListingDoc(d.id, d.data() as Partial<MarketplaceListing>));
  }

  if (currentUserId) {
    const mineSnap = await getDocs(
      query(ref, where('sellerId', '==', currentUserId), limit(60))
    ).catch(() => null);
    if (mineSnap) {
      for (const d of mineSnap.docs) {
        const item = normalizeListingDoc(d.id, d.data() as Partial<MarketplaceListing>);
        if (item.status !== 'removed') {
          byId.set(d.id, item);
        }
      }
    }
  }

  return Array.from(byId.values()).sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
}

export async function fetchMarketplaceListingById(
  listingId: string
): Promise<MarketplaceListing | null> {
  const snap = await getDoc(appDoc(getFirebaseDb(), 'marketplaceListings', listingId));
  if (!snap.exists()) return null;
  return normalizeListingDoc(snap.id, snap.data() as Partial<MarketplaceListing>);
}

export async function createMarketplaceListingMobile(input: {
  seller?: UserPublic | null;
  tokenBadges?: UserBadges | null;
  title: string;
  description: string;
  category: MarketplaceCategory;
  priceInr: number;
  originalPriceInr?: number | null;
  isFree: boolean;
  condition?: MarketplaceCondition | null;
  contactPreference?: MarketplaceContactPreference;
  locality: LocalitySnapshot;
  imageUris?: string[];
}): Promise<string> {
  const authUser = getFirebaseAuth().currentUser;
  const sellerId = input.seller?.id || authUser?.uid;
  if (!sellerId || authUser?.isAnonymous) {
    throw new Error('Create or sign in to a registered account to publish a listing.');
  }

  const cleanTitle = input.title.trim();
  const cleanDesc = input.description.trim();
  if (cleanTitle.length < 3 || cleanTitle.length > 140) {
    throw new Error('Title must be between 3 and 140 characters.');
  }
  if (cleanDesc.length < 5 || cleanDesc.length > 2000) {
    throw new Error('Description must be between 5 and 2000 characters.');
  }

  const db = getFirebaseDb();
  const listingRef = doc(appCollection(db, 'marketplaceListings'));
  const media: MediaAttachment[] = [];
  for (const uri of (input.imageUris ?? []).slice(0, 6)) {
    media.push(await uploadMarketplacePhoto(uri, listingRef.id, sellerId));
  }

  const { ancestors, snapshot } = resolveLocalityFields(input.locality);
  const now = Date.now();
  const priceInr = input.isFree ? 0 : Math.max(0, Math.round(input.priceInr));
  const originalPriceInr =
    !input.isFree &&
    typeof input.originalPriceInr === 'number' &&
    input.originalPriceInr > priceInr
      ? Math.round(input.originalPriceInr)
      : null;

  const basePayload = {
    id: listingRef.id,
    sellerId,
    sellerSnapshot: buildSellerSnapshot(input.seller, input.tokenBadges),
    title: cleanTitle,
    description: cleanDesc,
    category: input.isFree ? 'free_items' : input.category,
    priceInr,
    isFree: input.isFree,
    media,
    localityId: snapshot.id,
    localityAncestors: ancestors,
    localitySnapshot: snapshot,
    status: 'active' as const,
    createdAt: now,
    updatedAt: now,
  };

  const extendedPayload = {
    ...basePayload,
    ...(originalPriceInr !== null ? { originalPriceInr } : {}),
    ...(input.condition ? { condition: input.condition } : {}),
    ...(input.contactPreference ? { contactPreference: input.contactPreference } : {}),
    expiresAt: computeDefaultListingExpiry(now),
  };

  try {
    await setDoc(listingRef, extendedPayload);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/permission|insufficient/i.test(msg)) {
      // Fallback for projects where updated Firestore rules allowing expiresAt/condition haven't deployed yet
      await setDoc(listingRef, basePayload).catch((fallbackErr) => {
        const fbMsg = fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr);
        if (/permission|insufficient/i.test(fbMsg)) {
          throw new Error(
            'Permission denied: ensure Marketplace is enabled in Admin Settings and updated Firestore rules are deployed.'
          );
        }
        throw fallbackErr;
      });
    } else {
      throw err;
    }
  }

  await callCommunityWorker('/v1/community/marketplace/sync', {
    listing: extendedPayload,
  }).catch((err) => {
    console.warn('[d1-sync] createMarketplaceListingMobile:', err);
  });

  return listingRef.id;
}

export async function updateMarketplaceListingMobile(
  listingId: string,
  seller: UserPublic | null | undefined,
  input: {
    tokenBadges?: UserBadges | null;
    title: string;
    description: string;
    category: MarketplaceCategory;
    priceInr: number;
    originalPriceInr?: number | null;
    isFree: boolean;
    condition?: MarketplaceCondition | null;
    contactPreference?: MarketplaceContactPreference;
    locality: LocalitySnapshot;
    existingMedia: MediaAttachment[];
    newImageUris?: string[];
  }
): Promise<void> {
  const authUser = getFirebaseAuth().currentUser;
  const sellerId = seller?.id || authUser?.uid;
  if (!sellerId) throw new Error('Sign in required.');

  const media = [...input.existingMedia];
  for (const uri of (input.newImageUris ?? []).slice(0, Math.max(0, 6 - media.length))) {
    media.push(await uploadMarketplacePhoto(uri, listingId, sellerId));
  }

  const { ancestors, snapshot } = resolveLocalityFields(input.locality);
  const priceInr = input.isFree ? 0 : Math.max(0, Math.round(input.priceInr));
  const originalPriceInr =
    !input.isFree &&
    typeof input.originalPriceInr === 'number' &&
    input.originalPriceInr > priceInr
      ? Math.round(input.originalPriceInr)
      : null;

  const baseUpdate = {
    sellerSnapshot: buildSellerSnapshot(seller, input.tokenBadges),
    title: input.title.trim(),
    description: input.description.trim(),
    category: input.isFree ? 'free_items' : input.category,
    priceInr,
    isFree: input.isFree,
    media,
    localityId: snapshot.id,
    localityAncestors: ancestors,
    localitySnapshot: snapshot,
    updatedAt: Date.now(),
  };

  const extendedUpdate = {
    ...baseUpdate,
    originalPriceInr,
    condition: input.condition ?? null,
    contactPreference: input.contactPreference ?? 'in_app_inquiry',
  };
  try {
    await updateDoc(appDoc(getFirebaseDb(), 'marketplaceListings', listingId), extendedUpdate);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/permission|insufficient/i.test(msg)) {
      await updateDoc(appDoc(getFirebaseDb(), 'marketplaceListings', listingId), baseUpdate);
    } else {
      throw err;
    }
  }
  await callCommunityWorker('/v1/community/marketplace/sync', {
    listing: { id: listingId, ...extendedUpdate },
  }).catch((err) => {
    console.warn('[d1-sync] updateMarketplaceListingMobile:', err);
  });
}

export async function updateMarketplaceListingStatusMobile(
  listingId: string,
  status: 'active' | 'reserved' | 'sold' | 'removed'
): Promise<void> {
  await updateDoc(appDoc(getFirebaseDb(), 'marketplaceListings', listingId), {
    status,
    updatedAt: Date.now(),
  });
  const snap = await getDoc(appDoc(getFirebaseDb(), 'marketplaceListings', listingId)).catch(() => null);
  if (snap?.exists()) {
    await callCommunityWorker('/v1/community/marketplace/sync', {
      listing: { id: listingId, ...snap.data() },
    }).catch((err) => {
      console.warn('[d1-sync] updateMarketplaceListingStatusMobile:', err);
    });
  }
}

export async function renewMarketplaceListingMobile(listingId: string): Promise<number> {
  const now = Date.now();
  const expiresAt = computeDefaultListingExpiry(now);
  await updateDoc(appDoc(getFirebaseDb(), 'marketplaceListings', listingId), {
    status: 'active',
    expiresAt,
    updatedAt: now,
  });
  const snap = await getDoc(appDoc(getFirebaseDb(), 'marketplaceListings', listingId)).catch(() => null);
  if (snap?.exists()) {
    await callCommunityWorker('/v1/community/marketplace/sync', {
      listing: { id: listingId, ...snap.data() },
    }).catch((err) => {
      console.warn('[d1-sync] renewMarketplaceListingMobile:', err);
    });
  }
  return expiresAt;
}

export async function deleteMarketplaceListingMobile(listingId: string): Promise<void> {
  await deleteDoc(appDoc(getFirebaseDb(), 'marketplaceListings', listingId));
  await callCommunityWorker(
    `/v1/community/marketplace/${encodeURIComponent(listingId)}`,
    undefined,
    'DELETE'
  ).catch((err) => {
    console.warn('[d1-sync] deleteMarketplaceListingMobile:', err);
  });
}

export async function fetchSavedListingIdsMobile(userId: string): Promise<string[]> {
  const snap = await getDocs(
    query(appCollection(getFirebaseDb(), 'users', userId, 'savedListings'), limit(200))
  ).catch(() => null);
  return snap ? snap.docs.map((d) => d.id) : [];
}

export async function toggleSavedListingMobile(
  userId: string,
  listingId: string,
  currentlySaved: boolean
): Promise<boolean> {
  const ref = appDoc(getFirebaseDb(), 'users', userId, 'savedListings', listingId);
  if (currentlySaved) {
    await deleteDoc(ref);
    return false;
  }
  await setDoc(ref, { listingId, createdAt: Date.now() });
  return true;
}

export async function fetchSavedSearchesMobile(
  userId: string
): Promise<SavedMarketplaceSearch[]> {
  const snap = await getDocs(
    query(appCollection(getFirebaseDb(), 'users', userId, 'savedSearches'), limit(50))
  ).catch(() => null);
  if (!snap) return [];
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<SavedMarketplaceSearch, 'id'>) }))
    .sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveMarketplaceSearchMobile(
  userId: string,
  entry: SavedMarketplaceSearch
): Promise<void> {
  await setDoc(appDoc(getFirebaseDb(), 'users', userId, 'savedSearches', entry.id), entry);
}

export async function deleteSavedSearchMobile(userId: string, searchId: string): Promise<void> {
  await deleteDoc(appDoc(getFirebaseDb(), 'users', userId, 'savedSearches', searchId));
}

function normalizeNullableHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (
    trimmed.length >= 10 &&
    trimmed.length <= 600 &&
    (trimmed.startsWith('https://') || trimmed.startsWith('http://'))
  ) {
    return trimmed;
  }
  return null;
}

function normalizeInquirySnapshot(raw: Partial<AuthorSnapshot> | null | undefined, fallbackName = 'Neighbour'): AuthorSnapshot {
  const rawName = typeof raw?.displayName === 'string' ? raw.displayName.trim() : '';
  const displayName = (rawName.length >= 2 ? rawName : fallbackName).slice(0, 60);
  const locId =
    typeof raw?.badges?.verifiedLocalityId === 'string' &&
    raw.badges.verifiedLocalityId.trim().length >= 2 &&
    raw.badges.verifiedLocalityId.trim().length <= 120
      ? raw.badges.verifiedLocalityId.trim()
      : null;
  return {
    displayName,
    avatarUrl: normalizeNullableHttpUrl(raw?.avatarUrl),
    badges: {
      verifiedResident: Boolean(raw?.badges?.verifiedResident),
      verifiedLocalityId: locId,
      verifiedPublisher: Boolean(raw?.badges?.verifiedPublisher),
      verifiedBusiness: Boolean(raw?.badges?.verifiedBusiness),
    },
  };
}

export async function fetchMarketplaceInquiriesMobile(
  userId: string
): Promise<MarketplaceInquiry[]> {
  const snap = await getDocs(
    query(
      appCollection(getFirebaseDb(), 'marketplaceInquiries'),
      where('participants', 'array-contains', userId),
      limit(40)
    )
  ).catch(() => null);
  if (!snap) return [];
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<MarketplaceInquiry, 'id'>) }))
    .sort((a, b) => b.lastMessageAt - a.lastMessageAt);
}

export async function fetchListingInquiriesForUserMobile(
  userId: string,
  listingId: string
): Promise<MarketplaceInquiry[]> {
  const all = await fetchMarketplaceInquiriesMobile(userId);
  return all.filter((inq) => inq.listingId === listingId);
}

export async function fetchInquiryMessagesMobile(
  inquiryId: string
): Promise<MarketplaceInquiryMessage[]> {
  const db = getFirebaseDb();
  const inqSnap = await getDoc(appDoc(db, 'marketplaceInquiries', inquiryId)).catch(() => null);
  if (!inqSnap || !inqSnap.exists()) return [];
  const snap = await getDocs(
    query(
      appCollection(db, 'marketplaceInquiries', inquiryId, 'messages'),
      orderBy('createdAt', 'asc'),
      limit(60)
    )
  ).catch(() => null);
  if (!snap) return [];
  return snap.docs.map((d) => ({
    id: d.id,
    ...(d.data() as Omit<MarketplaceInquiryMessage, 'id'>),
  }));
}

export async function sendMarketplaceInquiryMobile(
  listing: MarketplaceListing,
  buyer: UserPublic,
  bodyText: string
): Promise<MarketplaceInquiry> {
  if (buyer.id === listing.sellerId) {
    throw new Error('You cannot contact yourself on your own listing.');
  }
  const cleanBody = bodyText.trim();
  if (!cleanBody || cleanBody.length > 1000) {
    throw new Error('Message must be between 1 and 1000 characters.');
  }
  const db = getFirebaseDb();
  const inquiryId = `inq_${listing.id}_${buyer.id}`.slice(0, 128);
  const inquiryRef = appDoc(db, 'marketplaceInquiries', inquiryId);
  const msgRef = doc(appCollection(db, 'marketplaceInquiries', inquiryId, 'messages'));
  const now = Date.now();
  const existing = await getDoc(inquiryRef).catch(() => null);
  const buyerSnapshot = normalizeInquirySnapshot(buildSellerSnapshot(buyer), 'Neighbour');
  const sellerSnapshot = normalizeInquirySnapshot(listing.sellerSnapshot, 'Seller');

  if (!existing || !existing.exists()) {
    await setDoc(inquiryRef, {
      id: inquiryId,
      listingId: listing.id,
      listingTitle: (listing.title || 'Marketplace Listing').trim().slice(0, 140) || 'Marketplace Listing',
      listingPriceInr: Math.max(0, Number(listing.priceInr ?? 0)),
      listingIsFree: Boolean(listing.isFree),
      listingThumbnailUrl: normalizeNullableHttpUrl(listing.media?.[0]?.url),
      sellerId: listing.sellerId,
      buyerId: buyer.id,
      participants: [buyer.id, listing.sellerId],
      buyerSnapshot,
      sellerSnapshot,
      lastMessage: cleanBody,
      lastMessageAt: now,
      status: 'open',
      createdAt: now,
      updatedAt: now,
    } satisfies MarketplaceInquiry);
  } else {
    await updateDoc(inquiryRef, {
      lastMessage: cleanBody,
      lastMessageAt: now,
      status: 'open',
      updatedAt: now,
    });
  }

  await setDoc(msgRef, {
    id: msgRef.id,
    inquiryId,
    senderId: buyer.id,
    senderName: buyerSnapshot.displayName,
    body: cleanBody,
    createdAt: now,
  } satisfies MarketplaceInquiryMessage);

  const snap = await getDoc(inquiryRef);
  void triggerDomainEventPushNotification({
    eventKind: 'marketplace_inquiry',
    targetId: listing.id,
    inquiryId,
  });
  return { id: snap.id, ...(snap.data() as Omit<MarketplaceInquiry, 'id'>) };
}

export async function replyToMarketplaceInquiryMobile(
  inquiryId: string,
  sender: UserPublic,
  bodyText: string
): Promise<MarketplaceInquiryMessage> {
  const cleanBody = bodyText.trim();
  if (!cleanBody || cleanBody.length > 1000) {
    throw new Error('Reply must be between 1 and 1000 characters.');
  }
  const db = getFirebaseDb();
  const inquiryRef = appDoc(db, 'marketplaceInquiries', inquiryId);
  const inqSnap = await getDoc(inquiryRef);
  if (!inqSnap.exists()) {
    throw new Error('Conversation thread not found.');
  }
  const inq = inqSnap.data() as MarketplaceInquiry;
  if (!Array.isArray(inq.participants) || !inq.participants.includes(sender.id)) {
    throw new Error('You are not a participant in this conversation.');
  }
  const senderName = (sender.displayName || 'Neighbour').trim().slice(0, 100) || 'Neighbour';
  const now = Date.now();
  const msgRef = doc(appCollection(db, 'marketplaceInquiries', inquiryId, 'messages'));
  const message: MarketplaceInquiryMessage = {
    id: msgRef.id,
    inquiryId,
    senderId: sender.id,
    senderName,
    body: cleanBody,
    createdAt: now,
  };
  await updateDoc(inquiryRef, {
    lastMessage: cleanBody,
    lastMessageAt: now,
    status: 'open',
    updatedAt: now,
  });
  await setDoc(msgRef, message);
  void triggerDomainEventPushNotification({
    eventKind: 'marketplace_inquiry',
    targetId: inq.listingId,
    inquiryId,
  });
  return message;
}

export async function reportMarketplaceListingMobile(input: {
  reporterId: string;
  listingId: string;
  reason: ContentReportReason;
  details: string;
}): Promise<void> {
  const ref = doc(appCollection(getFirebaseDb(), 'contentReports'));
  await setDoc(ref, {
    id: ref.id,
    reporterId: input.reporterId,
    targetType: 'marketplaceListing',
    targetId: input.listingId,
    targetPath: `nextdoor/data/marketplaceListings/${input.listingId}`,
    reason: input.reason,
    details: input.details.trim().slice(0, 1000),
    status: 'pending',
    reviewedBy: null,
    resolutionNote: null,
    createdAt: Date.now(),
    resolvedAt: null,
  });
}
