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
  type UserPublic,
} from '../../../shared';
import { uploadCompressedImageToR2 } from '../../../services/r2MediaClient';

const localityById = new Map(GOA_LOCALITIES_SEED.map((l) => [l.id, l]));

function buildSellerSnapshot(profile: UserPublic): AuthorSnapshot {
  return {
    displayName: profile.displayName,
    avatarUrl: profile.avatarUrl,
    badges: profile.badges,
  };
}

function resolveLocalityFields(locality: LocalitySnapshot) {
  const seed = localityById.get(locality.id) ?? localityById.get('loc_in_ga')!;
  const ancestors = Array.from(new Set([...seed.ancestors, locality.id])).slice(0, 6);
  const snapshot = buildLocalitySnapshot(seed, localityById);
  return { ancestors, snapshot };
}

export async function fetchAllMarketplaceListings(maxItems = 120): Promise<MarketplaceListing[]> {
  const db = getFirebaseDb();
  const ref = appCollection(db, 'marketplaceListings');
  const snap = await getDocs(query(ref, orderBy('createdAt', 'desc'), limit(maxItems))).catch(() =>
    getDocs(query(ref, limit(maxItems)))
  );
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<MarketplaceListing, 'id'>) }))
    .filter((item) => item.status !== 'removed');
}

export async function fetchMarketplaceListingById(
  listingId: string
): Promise<MarketplaceListing | null> {
  const snap = await getDoc(appDoc(getFirebaseDb(), 'marketplaceListings', listingId));
  if (!snap.exists()) return null;
  return { id: snap.id, ...(snap.data() as Omit<MarketplaceListing, 'id'>) };
}

export async function createMarketplaceListingMobile(input: {
  seller: UserPublic;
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
    const uploaded = await uploadCompressedImageToR2({
      localUri: uri,
      scope: 'marketplace_image',
      entityId: listingRef.id,
      ownerId: input.seller.id,
    });
    media.push({
      mediaId: uploaded.mediaId,
      objectKey: uploaded.objectKey,
      url: uploaded.url,
      thumbUrl: uploaded.thumbUrl ?? undefined,
      type: 'image',
      mimeType: uploaded.mimeType,
      fileSize: uploaded.fileSize,
      width: uploaded.width,
      height: uploaded.height,
    });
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

  await setDoc(listingRef, {
    id: listingRef.id,
    sellerId: input.seller.id,
    sellerSnapshot: buildSellerSnapshot(input.seller),
    title: cleanTitle,
    description: cleanDesc,
    category: input.isFree ? 'free_items' : input.category,
    priceInr,
    originalPriceInr,
    isFree: input.isFree,
    condition: input.condition ?? null,
    contactPreference: input.contactPreference ?? 'in_app_inquiry',
    media,
    localityId: snapshot.id,
    localityAncestors: ancestors,
    localitySnapshot: snapshot,
    status: 'active',
    expiresAt: computeDefaultListingExpiry(now),
    createdAt: now,
    updatedAt: now,
  });

  return listingRef.id;
}

export async function updateMarketplaceListingMobile(
  listingId: string,
  seller: UserPublic,
  input: {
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
  const media = [...input.existingMedia];
  for (const uri of (input.newImageUris ?? []).slice(0, Math.max(0, 6 - media.length))) {
    const uploaded = await uploadCompressedImageToR2({
      localUri: uri,
      scope: 'marketplace_image',
      entityId: listingId,
      ownerId: seller.id,
    });
    media.push({
      mediaId: uploaded.mediaId,
      objectKey: uploaded.objectKey,
      url: uploaded.url,
      thumbUrl: uploaded.thumbUrl ?? undefined,
      type: 'image',
      mimeType: uploaded.mimeType,
      fileSize: uploaded.fileSize,
      width: uploaded.width,
      height: uploaded.height,
    });
  }

  const { ancestors, snapshot } = resolveLocalityFields(input.locality);
  const priceInr = input.isFree ? 0 : Math.max(0, Math.round(input.priceInr));
  const originalPriceInr =
    !input.isFree &&
    typeof input.originalPriceInr === 'number' &&
    input.originalPriceInr > priceInr
      ? Math.round(input.originalPriceInr)
      : null;

  await updateDoc(appDoc(getFirebaseDb(), 'marketplaceListings', listingId), {
    sellerSnapshot: buildSellerSnapshot(seller),
    title: input.title.trim(),
    description: input.description.trim(),
    category: input.isFree ? 'free_items' : input.category,
    priceInr,
    originalPriceInr,
    isFree: input.isFree,
    condition: input.condition ?? null,
    contactPreference: input.contactPreference ?? 'in_app_inquiry',
    media,
    localityId: snapshot.id,
    localityAncestors: ancestors,
    localitySnapshot: snapshot,
    updatedAt: Date.now(),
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
}

export async function renewMarketplaceListingMobile(listingId: string): Promise<number> {
  const now = Date.now();
  const expiresAt = computeDefaultListingExpiry(now);
  await updateDoc(appDoc(getFirebaseDb(), 'marketplaceListings', listingId), {
    status: 'active',
    expiresAt,
    updatedAt: now,
  });
  return expiresAt;
}

export async function deleteMarketplaceListingMobile(listingId: string): Promise<void> {
  await deleteDoc(appDoc(getFirebaseDb(), 'marketplaceListings', listingId));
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

export async function fetchInquiryMessagesMobile(
  inquiryId: string
): Promise<MarketplaceInquiryMessage[]> {
  const snap = await getDocs(
    query(
      appCollection(getFirebaseDb(), 'marketplaceInquiries', inquiryId, 'messages'),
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
  const existing = await getDoc(inquiryRef);

  if (!existing.exists()) {
    await setDoc(inquiryRef, {
      id: inquiryId,
      listingId: listing.id,
      listingTitle: listing.title.slice(0, 140),
      listingPriceInr: listing.priceInr,
      listingIsFree: listing.isFree,
      listingThumbnailUrl: listing.media?.[0]?.url ?? null,
      sellerId: listing.sellerId,
      buyerId: buyer.id,
      participants: [buyer.id, listing.sellerId],
      buyerSnapshot: buildSellerSnapshot(buyer),
      sellerSnapshot: listing.sellerSnapshot,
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
      updatedAt: now,
    });
  }

  await setDoc(msgRef, {
    id: msgRef.id,
    inquiryId,
    senderId: buyer.id,
    senderName: buyer.displayName,
    body: cleanBody,
    createdAt: now,
  } satisfies MarketplaceInquiryMessage);

  const snap = await getDoc(inquiryRef);
  return { id: snap.id, ...(snap.data() as Omit<MarketplaceInquiry, 'id'>) };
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
