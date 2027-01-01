import { Injectable, inject } from '@angular/core';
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
  writeBatch,
} from 'firebase/firestore';
import {
  BUSINESS_CATEGORIES,
  EVENT_CATEGORIES,
  GOA_LOCALITIES_SEED,
  MARKETPLACE_CATEGORIES,
  MARKETPLACE_CONDITIONS,
  MARKETPLACE_CONTACT_PREFERENCES,
  VERIFIED_GOA_SOURCE_DIRECTORY,
  getPublicAgencyLocationAndDirections,
  buildLocalitySnapshot,
  canUserRecommendBusiness,
  computeBusinessRatingAggregate,
  computeDefaultListingExpiry,
  estimateLocalityDistanceKm,
  isExpiredTimestamp,
  normalizeBusinessStarRating,
  resolveCanonicalLocalityId,
  sortEventsByClosestUpcoming,
  type BusinessCategory,
  type BusinessClaimRelationship,
  type BusinessClaimRequest,
  type BusinessPrivateContact,
  type BusinessProfile,
  type BusinessRecommendation,
  type BusinessUpdateItem,
  type ContentReportReason,
  type ContentReportTargetType,
  type EventCategory,
  type LocalityAlert,
  type MarketplaceCategory,
  type MarketplaceCondition,
  type MarketplaceContactPreference,
  type MarketplaceInquiry,
  type MarketplaceInquiryMessage,
  type MarketplaceListing,
  type MediaAttachment,
} from '../../shared';
import { FirebaseService } from '../../core/firebase/firebase.service';
import { adminCollection, adminDoc } from '../../core/firebase/firestore-paths';
import { WebAppSettingsService } from './web-app-settings.service';
import { WebAuthService } from './web-auth.service';
import { WebDataService, type WebEventItem, type WebPost } from './web-data.service';

export {
  BUSINESS_CATEGORIES,
  EVENT_CATEGORIES,
  MARKETPLACE_CATEGORIES,
  MARKETPLACE_CONDITIONS,
  MARKETPLACE_CONTACT_PREFERENCES,
};

export type WebMarketplaceListing = MarketplaceListing;
export type WebBusinessProfile = BusinessProfile;

export interface WebGroup {
  id: string;
  name: string;
  description: string;
  coverUrl: string | null;
  localityId: string;
  localityAncestors: string[];
  localitySnapshot?: { id: string; name: string; level: string };
  visibility: 'public' | 'private';
  category: string;
  memberCount: number;
  status: 'active' | 'archived' | 'removed';
  createdBy: string;
  createdAt: number;
  updatedAt: number;
}

export interface WebAgencyDirectoryItem {
  id: string;
  name: string;
  sourceType: string;
  websiteUrl: string;
  officeAddress: string;
  directionsUrl: string;
  description: string;
  localityIds: string[];
  categories: string[];
  verified: boolean;
}

export interface WebCitizenReportSummary {
  id: string;
  title: string;
  description: string;
  category: string;
  status: string;
  localityName: string;
  createdAt: number;
}

export interface WebFeatureFlags {
  marketplaceEnabled: boolean;
  groupsEnabled: boolean;
  eventsEnabled: boolean;
  businessesEnabled: boolean;
}

// Approximate Goa taluka/town coordinates for client-side distance filtering without GPS tracking
const LOCALITY_COORDS: Record<string, [number, number]> = {
  loc_in_ga: [15.4909, 73.8278],
  loc_in_ga_ng: [15.55, 73.81],
  loc_in_ga_sg: [15.27, 74.05],
  loc_in_ga_kv: [15.24, 74.12],
  loc_in_ga_sg_ponda: [15.4034, 74.0152],
  loc_in_ga_sg_ponda_ponda_town: [15.4034, 74.0152],
  loc_in_ga_ng_tiswadi: [15.4909, 73.8278],
  loc_in_ga_ng_tiswadi_panaji: [15.4909, 73.8278],
  loc_in_ga_ng_bardez: [15.5553, 73.8112],
  loc_in_ga_ng_bardez_mapusa: [15.5916, 73.809],
  loc_in_ga_sg_salcete: [15.2736, 73.9581],
  loc_in_ga_sg_salcete_margao: [15.2736, 73.9581],
  loc_in_ga_sg_mormugao: [15.3982, 73.8113],
  loc_in_ga_sg_mormugao_vasco: [15.3982, 73.8113],
  loc_in_ga_ng_pernem: [15.722, 73.797],
  loc_in_ga_ng_bicholim: [15.599, 73.946],
  loc_in_ga_ng_sattari: [15.533, 74.133],
  loc_in_ga_sg_quepem: [15.212, 74.072],
  loc_in_ga_sg_sanguem: [15.228, 74.152],
  loc_in_ga_sg_canacona: [15.018, 74.045],
  loc_in_ga_sg_dharbandora: [15.41, 74.16],
};

const seedById = new Map(GOA_LOCALITIES_SEED.map((l) => [l.id, l]));

@Injectable({ providedIn: 'root' })
export class WebCommunityService {
  private readonly firebase = inject(FirebaseService);
  private readonly auth = inject(WebAuthService);
  private readonly appSettings = inject(WebAppSettingsService);
  private readonly data = inject(WebDataService);

  formatInr(priceInr: number, isFree = false): string {
    if (isFree || priceInr === 0) return 'Free';
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0,
    }).format(priceInr);
  }

  estimateDistanceKm(fromLocalityId: string, toLocalityId: string): number | null {
    return estimateLocalityDistanceKm(fromLocalityId, toLocalityId);
  }

  private resolveCoords(locId: string): [number, number] | null {
    if (LOCALITY_COORDS[locId]) return LOCALITY_COORDS[locId];
    const node = seedById.get(locId);
    if (!node) return null;
    for (let i = node.ancestors.length - 1; i >= 0; i--) {
      const anc = node.ancestors[i];
      if (LOCALITY_COORDS[anc]) return LOCALITY_COORDS[anc];
    }
    return null;
  }

  private resolveAncestors6(localityId: string): {
    ancestors: string[];
    snapshot: ReturnType<typeof buildLocalitySnapshot>;
  } {
    const node = seedById.get(localityId) ?? seedById.get('loc_in_ga')!;
    const raw = Array.from(new Set([...(node.ancestors ?? []), node.id]));
    const ancestors = raw.slice(0, 6);
    const snapshot = buildLocalitySnapshot(node, seedById);
    return { ancestors, snapshot };
  }

  private normalizeOptionalEventCoverUrl(rawUrl?: string | null): string | null {
    const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
    if (!trimmed) return null;
    if (trimmed.length < 10 || trimmed.length > 600) {
      throw new Error('Cover image URL must be between 10 and 600 characters.');
    }
    if (!/^https?:\/\//i.test(trimmed)) {
      throw new Error('Cover image URL must start with https:// or http://.');
    }
    return trimmed;
  }

  async uploadImageToR2(
    file: File,
    scope: 'post_image' | 'business_image' | 'marketplace_image' | 'event_image' | 'avatar',
    entityId: string
  ): Promise<MediaAttachment> {
    this.appSettings.assertPermission('upload_media');
    const user = this.auth.user();
    if (!user || user.isAnonymous) {
      throw new Error('Create or sign in to a registered account to upload photos.');
    }
    const allowedMime = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (!allowedMime.includes(file.type.toLowerCase())) {
      throw new Error('Only JPG, PNG, and WEBP images are supported.');
    }
    if (file.size > 10 * 1024 * 1024) {
      throw new Error('Image size must be 10 MB or smaller.');
    }

    const presign = await this.firebase.callWorker<{
      mediaId: string;
      objectKey: string;
      uploadUrl: string;
      publicUrl: string | null;
      requiredHeaders: Record<string, string>;
    }>('/v1/media/presign-upload', {
      scope,
      entityId,
      mimeType: file.type.toLowerCase(),
      fileSize: file.size,
    });

    const putRes = await fetch(presign.uploadUrl, {
      method: 'PUT',
      headers: presign.requiredHeaders,
      body: file,
    });
    if (!putRes.ok) {
      throw new Error(`Image upload failed (${putRes.status}).`);
    }
    if (!presign.publicUrl) {
      throw new Error('Uploaded image did not return a public CDN URL.');
    }

    return {
      mediaId: presign.mediaId,
      objectKey: presign.objectKey,
      url: presign.publicUrl,
      type: 'image',
      mimeType: file.type.toLowerCase(),
      fileSize: file.size,
    };
  }

  async fetchFeatureFlags(): Promise<WebFeatureFlags> {
    await this.appSettings.refresh();
    return this.appSettings.featureFlags();
  }

  // ===================== MARKETPLACE =====================

  async fetchMarketplaceListings(maxItems = 80): Promise<WebMarketplaceListing[]> {
    await this.auth.ensureSignedInOrGuest();
    const ref = adminCollection(this.firebase.db, 'marketplaceListings');
    try {
      const snap = await getDocs(
        query(
          ref,
          where('status', 'in', ['active', 'reserved', 'sold']),
          orderBy('createdAt', 'desc'),
          limit(maxItems)
        )
      );
      return snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<WebMarketplaceListing, 'id'>),
      }));
    } catch {
      const fallback = await getDocs(
        query(ref, where('status', 'in', ['active', 'reserved', 'sold']), limit(maxItems))
      );
      return fallback.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<WebMarketplaceListing, 'id'>) }))
        .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
    }
  }

  async fetchListingById(listingId: string): Promise<WebMarketplaceListing | null> {
    await this.auth.ensureSignedInOrGuest();
    const snap = await getDoc(adminDoc(this.firebase.db, 'marketplaceListings', listingId));
    if (!snap.exists()) return null;
    return { id: snap.id, ...(snap.data() as Omit<WebMarketplaceListing, 'id'>) };
  }

  async createMarketplaceListing(input: {
    title: string;
    description: string;
    category: MarketplaceCategory;
    priceInr: number;
    originalPriceInr?: number | null;
    isFree: boolean;
    condition?: MarketplaceCondition | null;
    contactPreference?: MarketplaceContactPreference;
    localityId: string;
    files?: File[];
    expiresInDays?: number;
  }): Promise<string> {
    if (!this.appSettings.featureFlags().marketplaceEnabled) {
      throw new Error('Marketplace is currently disabled in Application Settings.');
    }
    this.appSettings.assertPermission('marketplace');
    const user = this.auth.user();
    if (!user || user.isAnonymous) {
      throw new Error('Create or sign in to a registered account to post a listing.');
    }
    const cleanTitle = input.title.trim();
    const cleanDesc = input.description.trim();
    if (cleanTitle.length < 3 || cleanTitle.length > 140) {
      throw new Error('Listing title must be between 3 and 140 characters.');
    }
    if (cleanDesc.length < 5 || cleanDesc.length > 2000) {
      throw new Error('Description must be between 5 and 2000 characters.');
    }

    const listingRef = doc(adminCollection(this.firebase.db, 'marketplaceListings'));
    const uploadedMedia: MediaAttachment[] = [];
    for (const file of (input.files ?? []).slice(0, 6)) {
      const uploaded = await this.uploadImageToR2(file, 'marketplace_image', listingRef.id).catch(
        (err) => {
          const msg = err instanceof Error ? err.message : '';
          if (/unsupported|scope|400/i.test(msg)) {
            return this.uploadImageToR2(file, 'post_image', listingRef.id);
          }
          throw err;
        }
      );
      uploadedMedia.push(uploaded);
    }

    const { ancestors, snapshot } = this.resolveAncestors6(input.localityId);
    const now = Date.now();
    const finalPrice = input.isFree ? 0 : Math.max(0, Math.round(input.priceInr));
    const originalPrice =
      !input.isFree &&
      typeof input.originalPriceInr === 'number' &&
      input.originalPriceInr > finalPrice
        ? Math.round(input.originalPriceInr)
        : null;

    const basePayload = {
      id: listingRef.id,
      sellerId: user.uid,
      sellerSnapshot: {
        displayName: user.displayName || user.email?.split('@')[0] || 'Neighbour',
        avatarUrl: user.photoURL ?? null,
        badges: {
          verifiedResident: false,
          verifiedLocalityId: null,
          verifiedPublisher: false,
          verifiedBusiness: false,
        },
      },
      title: cleanTitle,
      description: cleanDesc,
      category: input.isFree ? 'free_items' : input.category,
      priceInr: finalPrice,
      isFree: input.isFree,
      media: uploadedMedia,
      localityId: snapshot.id,
      localityAncestors: ancestors,
      localitySnapshot: snapshot,
      status: 'active' as const,
      createdAt: now,
      updatedAt: now,
    };

    const fullPayload = {
      ...basePayload,
      ...(originalPrice !== null ? { originalPriceInr: originalPrice } : {}),
      ...(input.condition ? { condition: input.condition } : {}),
      ...(input.contactPreference ? { contactPreference: input.contactPreference } : {}),
      expiresAt: computeDefaultListingExpiry(now, input.expiresInDays),
    };

    try {
      await setDoc(listingRef, fullPayload);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/permission|insufficient/i.test(msg)) {
        await setDoc(listingRef, basePayload);
      } else {
        throw err;
      }
    }
    await this.syncOwnerWorker(
      '/v1/community/marketplace/sync',
      { listing: fullPayload },
      'POST',
      'createMarketplaceListing'
    );
    return listingRef.id;
  }

  async updateMarketplaceListing(
    listingId: string,
    input: {
      title: string;
      description: string;
      category: MarketplaceCategory;
      priceInr: number;
      originalPriceInr?: number | null;
      isFree: boolean;
      condition?: MarketplaceCondition | null;
      contactPreference?: MarketplaceContactPreference;
      localityId: string;
      existingMedia: MediaAttachment[];
      newFiles?: File[];
    }
  ): Promise<void> {
    if (!this.appSettings.featureFlags().marketplaceEnabled) {
      throw new Error('Marketplace is currently disabled in Application Settings.');
    }
    const user = this.auth.user();
    if (!user || user.isAnonymous) throw new Error('Sign in required.');
    const cleanTitle = input.title.trim();
    const cleanDesc = input.description.trim();
    if (cleanTitle.length < 3 || cleanTitle.length > 140) {
      throw new Error('Listing title must be between 3 and 140 characters.');
    }
    if (cleanDesc.length < 5 || cleanDesc.length > 2000) {
      throw new Error('Description must be between 5 and 2000 characters.');
    }

    const uploadedMedia = [...input.existingMedia];
    for (const file of (input.newFiles ?? []).slice(0, Math.max(0, 6 - uploadedMedia.length))) {
      uploadedMedia.push(await this.uploadImageToR2(file, 'marketplace_image', listingId));
    }

    const { ancestors, snapshot } = this.resolveAncestors6(input.localityId);
    const finalPrice = input.isFree ? 0 : Math.max(0, Math.round(input.priceInr));
    const originalPrice =
      !input.isFree &&
      typeof input.originalPriceInr === 'number' &&
      input.originalPriceInr > finalPrice
        ? Math.round(input.originalPriceInr)
        : null;

    const patch = {
      title: cleanTitle,
      description: cleanDesc,
      category: input.isFree ? 'free_items' : input.category,
      priceInr: finalPrice,
      originalPriceInr: originalPrice,
      isFree: input.isFree,
      condition: input.condition ?? null,
      contactPreference: input.contactPreference ?? 'in_app_inquiry',
      media: uploadedMedia,
      localityId: snapshot.id,
      localityAncestors: ancestors,
      localitySnapshot: snapshot,
      updatedAt: Date.now(),
    };
    await updateDoc(adminDoc(this.firebase.db, 'marketplaceListings', listingId), patch);
    await this.syncOwnerWorker(
      '/v1/community/marketplace/sync',
      { listing: { id: listingId, ...patch } },
      'POST',
      'updateMarketplaceListing'
    );
  }

  async renewMarketplaceListing(listingId: string): Promise<number> {
    const user = this.auth.user();
    if (!user || user.isAnonymous) throw new Error('Sign in required.');
    const now = Date.now();
    const nextExpiry = computeDefaultListingExpiry(now);
    const ref = adminDoc(this.firebase.db, 'marketplaceListings', listingId);
    await updateDoc(ref, {
      status: 'active',
      expiresAt: nextExpiry,
      updatedAt: now,
    });
    const fresh = await getDoc(ref).catch(() => null);
    if (fresh?.exists()) {
      await this.syncOwnerWorker(
        '/v1/community/marketplace/sync',
        { listing: { id: listingId, ...fresh.data() } },
        'POST',
        'renewMarketplaceListing'
      );
    }
    return nextExpiry;
  }

  async deleteMarketplaceListing(listingId: string): Promise<void> {
    const user = this.auth.user();
    if (!user || user.isAnonymous) throw new Error('Sign in required.');
    await deleteDoc(adminDoc(this.firebase.db, 'marketplaceListings', listingId));
    await this.syncOwnerWorker(
      `/v1/community/marketplace/${encodeURIComponent(listingId)}`,
      undefined,
      'DELETE',
      'deleteMarketplaceListing'
    );
  }

  async updateListingStatus(
    listingId: string,
    status: 'active' | 'reserved' | 'sold' | 'removed'
  ): Promise<void> {
    const user = this.auth.user();
    if (!user || user.isAnonymous) throw new Error('Sign in required.');
    const ref = adminDoc(this.firebase.db, 'marketplaceListings', listingId);
    await updateDoc(ref, {
      status,
      updatedAt: Date.now(),
    });
    const fresh = await getDoc(ref).catch(() => null);
    if (fresh?.exists()) {
      await this.syncOwnerWorker(
        '/v1/community/marketplace/sync',
        { listing: { id: listingId, ...fresh.data() } },
        'POST',
        'updateListingStatus'
      );
    }
  }

  private async syncOwnerWorker(
    path: string,
    body: unknown,
    method: 'POST' | 'DELETE',
    label: string
  ): Promise<void> {
    try {
      const res = await this.firebase.callWorker<{ snapshotRebuilt?: boolean }>(
        path,
        body,
        method
      );
      if (res?.snapshotRebuilt === false) {
        console.warn(`[d1-sync] ${label}: D1 updated; R2 snapshot queued for cron reconciliation.`);
      }
    } catch (err) {
      console.warn(`[d1-sync] ${label} failed:`, err);
    }
  }

  private normalizeNullableHttpUrl(raw: unknown): string | null {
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

  private normalizeInquiryAuthorSnapshot(raw: {
    displayName?: unknown;
    avatarUrl?: unknown;
    badges?: Record<string, unknown> | null;
  } | null | undefined): {
    displayName: string;
    avatarUrl: string | null;
    badges: {
      verifiedResident: boolean;
      verifiedLocalityId: string | null;
      verifiedPublisher: boolean;
      verifiedBusiness: boolean;
    };
  } {
    const rawName = typeof raw?.displayName === 'string' ? raw.displayName.trim() : '';
    const displayName = (rawName.length >= 2 ? rawName : 'Neighbour').slice(0, 60);
    const rawBadges = raw?.badges ?? {};
    const verifiedLocalityId =
      typeof rawBadges['verifiedLocalityId'] === 'string' &&
      rawBadges['verifiedLocalityId'].trim().length >= 2 &&
      rawBadges['verifiedLocalityId'].trim().length <= 120
        ? rawBadges['verifiedLocalityId'].trim()
        : null;
    return {
      displayName,
      avatarUrl: this.normalizeNullableHttpUrl(raw?.avatarUrl),
      badges: {
        verifiedResident: Boolean(rawBadges['verifiedResident']),
        verifiedLocalityId,
        verifiedPublisher: Boolean(rawBadges['verifiedPublisher']),
        verifiedBusiness: Boolean(rawBadges['verifiedBusiness']),
      },
    };
  }

  async sendMarketplaceInquiry(
    listing: WebMarketplaceListing,
    messageBody: string
  ): Promise<MarketplaceInquiry> {
    if (!this.appSettings.featureFlags().marketplaceEnabled) {
      throw new Error('Marketplace is disabled.');
    }
    const user = this.auth.user();
    if (!user || user.isAnonymous) {
      throw new Error('Create or sign in to a registered account to message the seller.');
    }
    if (user.uid === listing.sellerId) {
      throw new Error('You cannot send a buyer inquiry to your own listing.');
    }
    const cleanBody = messageBody.trim();
    if (!cleanBody || cleanBody.length > 1000) {
      throw new Error('Message must be between 1 and 1000 characters.');
    }

    const inquiryId = `inq_${listing.id}_${user.uid}`.slice(0, 128);
    const inquiryRef = adminDoc(this.firebase.db, 'marketplaceInquiries', inquiryId);
    const msgRef = doc(adminCollection(this.firebase.db, 'marketplaceInquiries', inquiryId, 'messages'));
    const now = Date.now();
    const buyerSnapshot = this.normalizeInquiryAuthorSnapshot({
      displayName: user.displayName || user.email?.split('@')[0] || 'Neighbour',
      avatarUrl: user.photoURL ?? null,
    });
    const sellerSnapshot = this.normalizeInquiryAuthorSnapshot(
      listing.sellerSnapshot
        ? {
            displayName: listing.sellerSnapshot.displayName || 'Seller',
            avatarUrl: listing.sellerSnapshot.avatarUrl ?? null,
            badges: listing.sellerSnapshot.badges as unknown as Record<string, unknown>,
          }
        : { displayName: 'Seller' }
    );
    const existing = await getDoc(inquiryRef).catch(() => null);

    if (!existing || !existing.exists()) {
      const payload: MarketplaceInquiry = {
        id: inquiryId,
        listingId: listing.id,
        listingTitle: (listing.title || 'Marketplace Listing').trim().slice(0, 140) || 'Marketplace Listing',
        listingPriceInr: Math.max(0, Number(listing.priceInr ?? 0)),
        listingIsFree: Boolean(listing.isFree),
        listingThumbnailUrl: this.normalizeNullableHttpUrl(listing.media?.[0]?.url),
        sellerId: listing.sellerId,
        buyerId: user.uid,
        participants: [user.uid, listing.sellerId],
        buyerSnapshot,
        sellerSnapshot,
        lastMessage: cleanBody,
        lastMessageAt: now,
        status: 'open',
        createdAt: now,
        updatedAt: now,
      };
      await setDoc(inquiryRef, payload);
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
      senderId: user.uid,
      senderName: buyerSnapshot.displayName,
      body: cleanBody,
      createdAt: now,
    } satisfies MarketplaceInquiryMessage);

    const savedSnap = await getDoc(inquiryRef);
    return { id: savedSnap.id, ...(savedSnap.data() as Omit<MarketplaceInquiry, 'id'>) };
  }

  async replyToMarketplaceInquiry(
    inquiryId: string,
    messageBody: string
  ): Promise<MarketplaceInquiryMessage> {
    if (!this.appSettings.featureFlags().marketplaceEnabled) {
      throw new Error('Marketplace is disabled.');
    }
    const user = this.auth.user();
    if (!user || user.isAnonymous) {
      throw new Error('Create or sign in to reply to buyer messages.');
    }
    const cleanBody = messageBody.trim();
    if (!cleanBody || cleanBody.length > 1000) {
      throw new Error('Reply must be between 1 and 1000 characters.');
    }
    const inquiryRef = adminDoc(this.firebase.db, 'marketplaceInquiries', inquiryId);
    const inqSnap = await getDoc(inquiryRef);
    if (!inqSnap.exists()) {
      throw new Error('Conversation thread not found.');
    }
    const inq = inqSnap.data() as MarketplaceInquiry;
    if (!Array.isArray(inq.participants) || !inq.participants.includes(user.uid)) {
      throw new Error('You are not a participant in this conversation.');
    }
    const senderName = (
      user.displayName ||
      user.email?.split('@')[0] ||
      (user.uid === inq.sellerId ? inq.sellerSnapshot?.displayName : inq.buyerSnapshot?.displayName) ||
      'Neighbour'
    )
      .trim()
      .slice(0, 100);
    const now = Date.now();
    const msgRef = doc(adminCollection(this.firebase.db, 'marketplaceInquiries', inquiryId, 'messages'));
    const msg: MarketplaceInquiryMessage = {
      id: msgRef.id,
      inquiryId,
      senderId: user.uid,
      senderName: senderName || 'Neighbour',
      body: cleanBody,
      createdAt: now,
    };
    await updateDoc(inquiryRef, {
      lastMessage: cleanBody,
      lastMessageAt: now,
      status: 'open',
      updatedAt: now,
    });
    await setDoc(msgRef, msg);
    return msg;
  }

  async fetchMarketplaceInquiriesForUser(): Promise<MarketplaceInquiry[]> {
    const user = this.auth.user();
    if (!user || user.isAnonymous) return [];
    const snap = await getDocs(
      query(
        adminCollection(this.firebase.db, 'marketplaceInquiries'),
        where('participants', 'array-contains', user.uid),
        limit(40)
      )
    ).catch(() => null);
    if (!snap) return [];
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<MarketplaceInquiry, 'id'>) }))
      .sort((a, b) => b.lastMessageAt - a.lastMessageAt);
  }

  async fetchMarketplaceInquiriesForListing(listingId: string): Promise<MarketplaceInquiry[]> {
    const all = await this.fetchMarketplaceInquiriesForUser();
    return all.filter((inq) => inq.listingId === listingId);
  }

  async fetchMarketplaceInquiryMessages(inquiryId: string): Promise<MarketplaceInquiryMessage[]> {
    const inquiryRef = adminDoc(this.firebase.db, 'marketplaceInquiries', inquiryId);
    const inqSnap = await getDoc(inquiryRef).catch(() => null);
    if (!inqSnap || !inqSnap.exists()) return [];
    const snap = await getDocs(
      query(
        adminCollection(this.firebase.db, 'marketplaceInquiries', inquiryId, 'messages'),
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

  async syncSavedListingCloud(listingId: string, saved: boolean): Promise<void> {
    const user = this.auth.user();
    if (!user || user.isAnonymous) return;
    const ref = adminDoc(this.firebase.db, 'users', user.uid, 'savedListings', listingId);
    if (saved) {
      await setDoc(ref, { listingId, createdAt: Date.now() });
    } else {
      await deleteDoc(ref);
    }
  }

  async fetchSavedListingIdsCloud(): Promise<string[]> {
    const user = this.auth.user();
    if (!user || user.isAnonymous) return [];
    const snap = await getDocs(
      query(adminCollection(this.firebase.db, 'users', user.uid, 'savedListings'), limit(200))
    ).catch(() => null);
    return snap ? snap.docs.map((d) => d.id) : [];
  }

  // ===================== LOCAL FAVES (BUSINESSES) =====================

  async fetchBusinesses(maxItems = 120): Promise<WebBusinessProfile[]> {
    // Fast path: R2/D1 public snapshot (0 Firestore reads)
    try {
      const workerBase = (
        (this.firebase as unknown as { workerBaseUrl?: string }).workerBaseUrl ||
        'https://goa-connect-media-worker.prashiln79.workers.dev'
      ).replace(/\/+$/, '');
      const res = await fetch(`${workerBase}/v1/public/businesses`, {
        headers: { Accept: 'application/json' },
      });
      if (res.ok) {
        const payload = (await res.json()) as { items?: WebBusinessProfile[] };
        if (Array.isArray(payload.items) && payload.items.length > 0) {
          return payload.items
            .filter((b) => b.status === 'active')
            .slice(0, maxItems);
        }
      }
    } catch {
      // Fall through to Firestore if snapshot is empty or unreachable
    }

    await this.auth.ensureSignedInOrGuest();
    const ref = adminCollection(this.firebase.db, 'businesses');
    try {
      const snap = await getDocs(
        query(ref, where('status', '==', 'active'), orderBy('recommendationCount', 'desc'), limit(maxItems))
      );
      return snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<WebBusinessProfile, 'id'>),
      }));
    } catch {
      const fallback = await getDocs(
        query(ref, where('status', '==', 'active'), limit(maxItems))
      );
      return fallback.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<WebBusinessProfile, 'id'>) }))
        .sort((a, b) => (b.recommendationCount ?? 0) - (a.recommendationCount ?? 0));
    }
  }

  async fetchBusinessById(businessId: string): Promise<WebBusinessProfile | null> {
    await this.auth.ensureSignedInOrGuest();
    const snap = await getDoc(adminDoc(this.firebase.db, 'businesses', businessId));
    if (!snap.exists()) return null;
    return { id: snap.id, ...(snap.data() as Omit<WebBusinessProfile, 'id'>) };
  }

  async createBusinessSubmission(input: {
    name: string;
    category: BusinessCategory;
    description: string;
    serviceAreaText: string;
    address?: string;
    localityId: string;
    contactPhone?: string;
    websiteUrl?: string;
    openingHours?: string;
    services?: string[];
    ownerEmail?: string;
    ownerPhone?: string;
    logoFile?: File | null;
    coverFile?: File | null;
    galleryFiles?: File[];
  }): Promise<string> {
    if (!this.appSettings.featureFlags().businessesEnabled) {
      throw new Error('Local Business Directory is currently disabled in Application Settings.');
    }
    const user = this.auth.user();
    if (!user || user.isAnonymous) {
      throw new Error('Sign in with a registered account to submit a local business.');
    }
    const ref = doc(adminCollection(this.firebase.db, 'businesses'));
    const { ancestors, snapshot } = this.resolveAncestors6(input.localityId);
    const now = Date.now();

    let logoUrl: string | null = null;
    if (input.logoFile) {
      logoUrl = (await this.uploadImageToR2(input.logoFile, 'business_image', ref.id)).url;
    }
    let coverUrl: string | null = null;
    if (input.coverFile) {
      coverUrl = (await this.uploadImageToR2(input.coverFile, 'business_image', ref.id)).url;
    }
    const gallery: MediaAttachment[] = [];
    for (const file of (input.galleryFiles ?? []).slice(0, 6)) {
      gallery.push(await this.uploadImageToR2(file, 'business_image', ref.id));
    }

    const businessPayload = {
      id: ref.id,
      ownerId: user.uid,
      name: input.name.trim(),
      logoUrl,
      coverUrl,
      gallery,
      description: input.description.trim(),
      category: input.category,
      serviceAreaText: input.serviceAreaText.trim() || snapshot.name,
      address: input.address?.trim() || null,
      localityId: snapshot.id,
      localityAncestors: ancestors,
      localitySnapshot: snapshot,
      contactPhone: input.contactPhone?.trim() || null,
      websiteUrl: input.websiteUrl?.trim() || null,
      openingHours: input.openingHours?.trim() || null,
      services: (input.services ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 15),
      authorizedRepresentatives: [],
      claimedStatus: 'unclaimed',
      claimedBy: null,
      claimedAt: null,
      verificationStatus: 'unverified',
      verifiedBy: null,
      verifiedAt: null,
      isVerified: false,
      recommendationCount: 0,
      ratingAverage: null,
      ratingCount: 0,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };

    await setDoc(ref, businessPayload);

    if (input.ownerEmail?.trim() || input.ownerPhone?.trim()) {
      await setDoc(adminDoc(this.firebase.db, 'businesses', ref.id, 'private', 'contact'), {
        ownerEmail: input.ownerEmail?.trim() || null,
        ownerPhone: input.ownerPhone?.trim() || null,
        privateNotes: 'Submitted with initial business profile',
        updatedBy: user.uid,
        updatedAt: now,
      } satisfies BusinessPrivateContact).catch(() => undefined);
    }

    await this.syncOwnerWorker(
      '/v1/community/businesses/sync',
      { business: businessPayload },
      'POST',
      'createBusiness'
    );

    return ref.id;
  }

  async updateBusinessProfile(
    businessId: string,
    input: {
      name: string;
      description: string;
      serviceAreaText: string;
      address?: string | null;
      contactPhone?: string | null;
      websiteUrl?: string | null;
      openingHours?: string | null;
      services?: string[];
      logoFile?: File | null;
      coverFile?: File | null;
      galleryFiles?: File[];
      existingLogoUrl?: string | null;
      existingCoverUrl?: string | null;
      existingGallery?: MediaAttachment[];
    }
  ): Promise<{
    logoUrl: string | null;
    coverUrl: string | null;
    gallery: MediaAttachment[];
  }> {
    if (!this.appSettings.featureFlags().businessesEnabled) {
      throw new Error('Local Faves & Businesses feature is disabled.');
    }
    const user = this.auth.user();
    if (!user || user.isAnonymous) throw new Error('Sign in required.');

    let logoUrl = input.existingLogoUrl ?? null;
    if (input.logoFile) {
      logoUrl = (await this.uploadImageToR2(input.logoFile, 'business_image', businessId)).url;
    }

    let coverUrl = input.existingCoverUrl ?? null;
    if (input.coverFile) {
      coverUrl = (await this.uploadImageToR2(input.coverFile, 'business_image', businessId)).url;
    }

    const gallery = [...(input.existingGallery ?? [])];
    for (const file of (input.galleryFiles ?? []).slice(0, Math.max(0, 10 - gallery.length))) {
      gallery.push(await this.uploadImageToR2(file, 'business_image', businessId));
    }

    const patch = {
      name: input.name.trim(),
      description: input.description.trim(),
      serviceAreaText: input.serviceAreaText.trim(),
      address: input.address?.trim() || null,
      contactPhone: input.contactPhone?.trim() || null,
      websiteUrl: input.websiteUrl?.trim() || null,
      openingHours: input.openingHours?.trim() || null,
      services: (input.services ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 15),
      logoUrl,
      coverUrl,
      gallery,
      updatedAt: Date.now(),
    };

    await updateDoc(adminDoc(this.firebase.db, 'businesses', businessId), patch);

    await this.syncOwnerWorker(
      '/v1/community/businesses/sync',
      { business: { id: businessId, ...patch } },
      'POST',
      'updateBusinessProfile'
    );

    return { logoUrl, coverUrl, gallery };
  }

  async fetchBusinessPrivateContact(businessId: string): Promise<BusinessPrivateContact | null> {
    const snap = await getDoc(
      adminDoc(this.firebase.db, 'businesses', businessId, 'private', 'contact')
    ).catch(() => null);
    return snap && snap.exists() ? (snap.data() as BusinessPrivateContact) : null;
  }

  async fetchBusinessRecommendations(businessId: string): Promise<BusinessRecommendation[]> {
    await this.auth.ensureSignedInOrGuest();
    const ref = adminCollection(this.firebase.db, 'businesses', businessId, 'recommendations');
    const snap = await getDocs(
      query(ref, where('status', '==', 'active'), orderBy('updatedAt', 'desc'), limit(60))
    ).catch(() => getDocs(query(ref, limit(60))).catch(() => null));
    if (!snap) return [];
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<BusinessRecommendation, 'id'>) }))
      .filter((r) => r.status === 'active')
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async submitBusinessRecommendation(
    business: WebBusinessProfile,
    note: string,
    rating?: number | null
  ): Promise<{
    recommendation: BusinessRecommendation;
    recommendationCount: number;
    ratingAverage: number | null;
    ratingCount: number;
  }> {
    if (!this.appSettings.featureFlags().businessesEnabled) {
      throw new Error('Local Faves & Businesses feature is disabled.');
    }
    const user = this.auth.user();
    if (!user || user.isAnonymous) {
      throw new Error('Sign in with a registered account to recommend this business.');
    }
    if (!canUserRecommendBusiness(business, user.uid)) {
      throw new Error('Owners and representatives cannot recommend their own business.');
    }
    const normalizedRating = normalizeBusinessStarRating(rating);

    try {
      return await this.firebase.callWorker<{
        recommendation: BusinessRecommendation;
        recommendationCount: number;
        ratingAverage: number | null;
        ratingCount: number;
      }>(`/v1/community/businesses/${business.id}/recommend`, {
        note: note.trim(),
        rating: normalizedRating,
        localityId: this.data.activeLocalityId(),
        localityName: this.data.activeLocality().name,
        userName: user.displayName || user.email?.split('@')[0] || 'Neighbour',
        userAvatarUrl: user.photoURL ?? null,
      });
    } catch {
      const now = Date.now();
      const recRef = adminDoc(
        this.firebase.db,
        'businesses',
        business.id,
        'recommendations',
        user.uid
      );
      const [existing, allRecsSnap] = await Promise.all([
        getDoc(recRef),
        getDocs(query(adminCollection(this.firebase.db, 'businesses', business.id, 'recommendations'), limit(300))),
      ]);
      const payload: BusinessRecommendation = {
        id: user.uid,
        businessId: business.id,
        userId: user.uid,
        userSnapshot: {
          displayName: user.displayName || user.email?.split('@')[0] || 'Neighbour',
          avatarUrl: user.photoURL ?? null,
          badges: {
            verifiedResident: false,
            verifiedLocalityId: null,
            verifiedPublisher: false,
            verifiedBusiness: false,
          },
        },
        localityId: this.data.activeLocalityId(),
        localitySnapshot: {
          id: this.data.activeLocalityId(),
          name: this.data.activeLocality().name,
          level: this.data.activeLocality().level,
        },
        note: note.trim().slice(0, 500),
        rating: normalizedRating,
        status: 'active',
        moderationNote: null,
        createdAt: existing.exists()
          ? (existing.data() as BusinessRecommendation).createdAt
          : now,
        updatedAt: now,
      };
      const mergedRecs = allRecsSnap.docs
        .map((d) => d.data() as BusinessRecommendation)
        .filter((r) => r.userId !== user.uid);
      mergedRecs.push(payload);
      const stats = computeBusinessRatingAggregate(mergedRecs);
      const nextCount = existing.exists()
        ? business.recommendationCount || mergedRecs.filter((r) => r.status === 'active').length
        : (business.recommendationCount || 0) + 1;

      const batch = writeBatch(this.firebase.db);
      if (existing.exists()) {
        batch.update(recRef, {
          note: payload.note,
          rating: payload.rating,
          updatedAt: now,
        });
      } else {
        batch.set(recRef, payload);
      }
      batch.update(adminDoc(this.firebase.db, 'businesses', business.id), {
        recommendationCount: nextCount,
        ratingAverage: stats.ratingAverage,
        ratingCount: stats.ratingCount,
        updatedAt: now,
      });
      await batch.commit();
      return {
        recommendation: payload,
        recommendationCount: nextCount,
        ratingAverage: stats.ratingAverage,
        ratingCount: stats.ratingCount,
      };
    }
  }

  async removeBusinessRecommendation(
    business: WebBusinessProfile
  ): Promise<{
    recommendationCount: number;
    ratingAverage: number | null;
    ratingCount: number;
  }> {
    const user = this.auth.user();
    if (!user || user.isAnonymous) throw new Error('Sign in required.');
    try {
      const res = await this.firebase.callWorker<{
        recommendationCount: number;
        ratingAverage: number | null;
        ratingCount: number;
      }>(`/v1/community/businesses/${business.id}/recommend`, undefined, 'DELETE');
      return {
        recommendationCount: res.recommendationCount,
        ratingAverage: res.ratingAverage ?? null,
        ratingCount: res.ratingCount ?? 0,
      };
    } catch {
      const recRef = adminDoc(
        this.firebase.db,
        'businesses',
        business.id,
        'recommendations',
        user.uid
      );
      const allRecsSnap = await getDocs(
        query(adminCollection(this.firebase.db, 'businesses', business.id, 'recommendations'), limit(300))
      );
      const remaining = allRecsSnap.docs
        .map((d) => d.data() as BusinessRecommendation)
        .filter((r) => r.userId !== user.uid);
      const stats = computeBusinessRatingAggregate(remaining);
      const nextCount = Math.max(0, (business.recommendationCount || 1) - 1);
      const batch = writeBatch(this.firebase.db);
      batch.delete(recRef);
      batch.update(adminDoc(this.firebase.db, 'businesses', business.id), {
        recommendationCount: nextCount,
        ratingAverage: stats.ratingAverage,
        ratingCount: stats.ratingCount,
        updatedAt: Date.now(),
      });
      await batch.commit();
      return {
        recommendationCount: nextCount,
        ratingAverage: stats.ratingAverage,
        ratingCount: stats.ratingCount,
      };
    }
  }

  async submitBusinessClaim(input: {
    business: WebBusinessProfile;
    relationship: BusinessClaimRelationship;
    businessPhone?: string;
    businessEmail?: string;
    notes: string;
    proofFile: File;
  }): Promise<BusinessClaimRequest> {
    if (!this.appSettings.featureFlags().businessesEnabled) {
      throw new Error('Local Faves & Businesses feature is disabled.');
    }
    const user = this.auth.user();
    if (!user || user.isAnonymous) {
      throw new Error('Sign in with a registered account to claim a business.');
    }
    const requestId = `claim_${Date.now()}`;
    const presign = await this.firebase.callWorker<{
      objectKey: string;
      uploadUrl: string;
      requiredHeaders: Record<string, string>;
    }>('/v1/media/presign-upload', {
      scope: 'verification_proof',
      entityId: requestId,
      mimeType: input.proofFile.type.toLowerCase(),
      fileSize: input.proofFile.size,
    });

    const putRes = await fetch(presign.uploadUrl, {
      method: 'PUT',
      headers: presign.requiredHeaders,
      body: input.proofFile,
    });
    if (!putRes.ok) {
      throw new Error('Failed uploading private ownership verification proof.');
    }

    const res = await this.firebase.callWorker<{ claim: BusinessClaimRequest }>(
      `/v1/community/businesses/${input.business.id}/claim`,
      {
        relationship: input.relationship,
        businessPhone: input.businessPhone?.trim() || null,
        businessEmail: input.businessEmail?.trim() || null,
        proofObjectKeys: [presign.objectKey],
        notes: input.notes.trim(),
        claimantName: user.displayName || user.email?.split('@')[0] || 'Business Owner',
        claimantLocalityName: this.data.activeLocality().name,
      }
    );
    return res.claim;
  }

  async fetchBusinessUpdates(businessId: string): Promise<BusinessUpdateItem[]> {
    await this.auth.ensureSignedInOrGuest();
    const ref = adminCollection(this.firebase.db, 'businesses', businessId, 'updates');
    const snap = await getDocs(
      query(ref, where('status', '==', 'active'), orderBy('createdAt', 'desc'), limit(20))
    ).catch(() => getDocs(query(ref, limit(20))).catch(() => null));
    if (!snap) return [];
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<BusinessUpdateItem, 'id'>) }))
      .filter((u) => u.status === 'active')
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  async postBusinessUpdate(
    businessId: string,
    title: string,
    body: string
  ): Promise<BusinessUpdateItem> {
    if (!this.appSettings.featureFlags().businessesEnabled) {
      throw new Error('Local Faves & Businesses feature is disabled.');
    }
    const user = this.auth.user();
    if (!user || user.isAnonymous) throw new Error('Sign in required.');
    const ref = doc(adminCollection(this.firebase.db, 'businesses', businessId, 'updates'));
    const now = Date.now();
    const item: BusinessUpdateItem = {
      id: ref.id,
      businessId,
      authorId: user.uid,
      title: title.trim(),
      body: body.trim(),
      media: [],
      status: 'active',
      createdAt: now,
      updatedAt: now,
    };
    await setDoc(ref, item);
    return item;
  }

  // ===================== PUBLIC AGENCIES =====================

  getVerifiedPublicAgencies(): WebAgencyDirectoryItem[] {
    return VERIFIED_GOA_SOURCE_DIRECTORY.map((entry) => {
      const location = getPublicAgencyLocationAndDirections(entry.id, entry.name);
      return {
        id: entry.id,
        name: entry.name,
        sourceType: entry.sourceType,
        websiteUrl: entry.websiteUrl,
        officeAddress: location.officeAddress,
        directionsUrl: location.directionsUrl,
        description: entry.notes,
        localityIds: [...entry.localityIds],
        categories: [entry.sourceType],
        verified: entry.verifiedLive,
      };
    });
  }

  // ===================== ALERTS & CITIZEN REPORTS =====================

  async fetchActiveAlerts(maxItems = 40, localityId?: string): Promise<LocalityAlert[]> {
    await this.auth.ensureSignedInOrGuest();
    const now = Date.now();
    const alertsRef = adminCollection(this.firebase.db, 'localityAlerts');
    const fetchLimit = Math.max(maxItems * 2, 50);
    let docs: Array<{ id: string; data: () => unknown }> = [];
    try {
      const snap = await getDocs(
        query(alertsRef, where('active', '==', true), orderBy('createdAt', 'desc'), limit(fetchLimit))
      );
      docs = snap.docs;
    } catch {
      try {
        const fallbackSnap = await getDocs(
          query(alertsRef, where('active', '==', true), limit(fetchLimit))
        );
        docs = fallbackSnap.docs;
      } catch {
        return [];
      }
    }

    const activeItems = docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<LocalityAlert, 'id'>) }))
      .filter((a) => a.active && !isExpiredTimestamp(a.expiresAt, now));

    const canonicalLoc = localityId ? resolveCanonicalLocalityId(localityId) : null;
    const filtered =
      canonicalLoc && canonicalLoc !== 'loc_in_ga'
        ? (() => {
            const locNode = GOA_LOCALITIES_SEED.find((l) => l.id === canonicalLoc);
            const activeAncestors = new Set(locNode?.ancestors ?? ['loc_in', 'loc_in_ga', canonicalLoc]);
            return activeItems.filter(
              (a) =>
                a.localityId === 'loc_in_ga' ||
                a.localityId === canonicalLoc ||
                (a.localityAncestors ?? []).includes(canonicalLoc) ||
                activeAncestors.has(a.localityId)
            );
          })()
        : activeItems;

    return filtered
      .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
      .slice(0, maxItems);
  }

  async fetchRecentCitizenReports(maxItems = 30): Promise<WebCitizenReportSummary[]> {
    await this.auth.ensureSignedInOrGuest();
    try {
      const snap = await getDocs(
        query(adminCollection(this.firebase.db, 'citizenReports'), orderBy('createdAt', 'desc'), limit(maxItems))
      );
      return snap.docs.map((d) => {
        const raw = d.data() as Record<string, unknown>;
        const snapLoc = raw['localitySnapshot'] as { name?: string } | undefined;
        return {
          id: d.id,
          title: String(raw['title'] ?? 'Community Report'),
          description: String(raw['description'] ?? ''),
          category: String(raw['category'] ?? 'general'),
          status: String(raw['status'] ?? 'submitted'),
          localityName: snapLoc?.name ?? 'Goa',
          createdAt: Number(raw['createdAt'] ?? Date.now()),
        };
      });
    } catch {
      return [];
    }
  }

  // ===================== ASK (Q&A POSTS) =====================

  async fetchQuestions(localityId: string, maxItems = 40): Promise<WebPost[]> {
    const page = await this.data.fetchPostsPage({
      localityId,
      pageSize: maxItems,
      forceRefresh: false,
    });
    return page.items.filter(
      (p) =>
        p.type === 'question' ||
        p.body.trim().endsWith('?') ||
        (p.categoryTag ?? '').includes('question')
    );
  }

  async askQuestion(input: { body: string; categoryTag: string; localityId: string }): Promise<string> {
    this.appSettings.assertPermission('create_post');
    const user = this.auth.user();
    if (!user || user.isAnonymous) {
      throw new Error('Sign in with a registered account to ask a community question.');
    }
    const cleanBody = input.body.trim();
    if (cleanBody.length < 5) throw new Error('Please write at least 5 characters.');
    const { ancestors, snapshot } = this.resolveAncestors6(input.localityId);
    const now = Date.now();
    const ref = doc(adminCollection(this.firebase.db, 'posts'));
    await setDoc(ref, {
      id: ref.id,
      authorId: user.uid,
      authorSnapshot: {
        displayName: user.displayName || user.email?.split('@')[0] || 'Neighbour',
        avatarUrl: user.photoURL ?? null,
        badges: { verifiedResident: false, verifiedPublisher: false, verifiedBusiness: false },
      },
      type: 'question',
      body: cleanBody.slice(0, 3000),
      media: [],
      localityId: snapshot.id,
      localityAncestors: ancestors,
      localitySnapshot: snapshot,
      visibility: 'public',
      groupId: null,
      groupVisibility: null,
      categoryTag: input.categoryTag || 'general_community',
      moderationStatus: 'active',
      engagement: { likeCount: 0, commentCount: 0, shareCount: 0 },
      isEdited: false,
      editedAt: null,
      createdAt: now,
      updatedAt: now,
    });
    return ref.id;
  }

  // ===================== GROUPS =====================

  async fetchGroups(maxItems = 50): Promise<WebGroup[]> {
    await this.auth.ensureSignedInOrGuest();
    const ref = adminCollection(this.firebase.db, 'groups');
    try {
      const snap = await getDocs(
        query(ref, where('status', '==', 'active'), orderBy('memberCount', 'desc'), limit(maxItems))
      );
      return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WebGroup, 'id'>) }));
    } catch {
      const fallback = await getDocs(query(ref, limit(maxItems)));
      return fallback.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<WebGroup, 'id'>) }))
        .filter((g) => g.status === 'active');
    }
  }

  async isGroupMember(groupId: string, uid: string): Promise<boolean> {
    try {
      const snap = await getDoc(adminDoc(this.firebase.db, 'groups', groupId, 'members', uid));
      return snap.exists() && snap.data()?.['status'] === 'active';
    } catch {
      return false;
    }
  }

  async joinGroup(groupId: string): Promise<void> {
    if (!this.appSettings.featureFlags().groupsEnabled) {
      throw new Error('Neighbourhood Groups are currently disabled in Application Settings.');
    }
    this.appSettings.assertPermission('create_event_or_group');
    const user = this.auth.user();
    if (!user || user.isAnonymous) {
      throw new Error('Sign in with a registered account to join groups.');
    }
    await setDoc(adminDoc(this.firebase.db, 'groups', groupId, 'members', user.uid), {
      userId: user.uid,
      role: 'member',
      status: 'active',
      joinedAt: Date.now(),
    });
  }

  async leaveGroup(groupId: string): Promise<void> {
    const user = this.auth.user();
    if (!user) return;
    await deleteDoc(adminDoc(this.firebase.db, 'groups', groupId, 'members', user.uid));
  }

  async createGroup(input: {
    name: string;
    description: string;
    category: string;
    visibility: 'public' | 'private';
    localityId: string;
  }): Promise<string> {
    if (!this.appSettings.featureFlags().groupsEnabled) {
      throw new Error('Neighbourhood Groups are currently disabled in Application Settings.');
    }
    this.appSettings.assertPermission('create_event_or_group');
    const user = this.auth.user();
    if (!user || user.isAnonymous) {
      throw new Error('Sign in with a registered account to create a group.');
    }
    const { ancestors, snapshot } = this.resolveAncestors6(input.localityId);
    const ref = doc(adminCollection(this.firebase.db, 'groups'));
    const now = Date.now();
    await setDoc(ref, {
      id: ref.id,
      name: input.name.trim(),
      description: input.description.trim(),
      coverUrl: null,
      localityId: snapshot.id,
      localityAncestors: ancestors,
      localitySnapshot: snapshot,
      visibility: input.visibility,
      category: input.category || 'community',
      memberCount: 1,
      status: 'active',
      createdBy: user.uid,
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(adminDoc(this.firebase.db, 'groups', ref.id, 'members', user.uid), {
      userId: user.uid,
      role: 'group_admin',
      status: 'active',
      joinedAt: now,
    });
    return ref.id;
  }

  // ===================== EVENTS =====================

  async fetchAllEvents(maxItems = 40): Promise<WebEventItem[]> {
    await this.auth.ensureSignedInOrGuest();
    const fetchLimit = Math.max(maxItems, 80);
    const [cmsEvents, communityEventsSnap] = await Promise.all([
      this.data.fetchUpcomingEvents(fetchLimit),
      getDocs(
        query(
          adminCollection(this.firebase.db, 'events'),
          orderBy('startAt', 'desc'),
          limit(fetchLimit)
        )
      )
        .catch(() =>
          getDocs(query(adminCollection(this.firebase.db, 'events'), limit(fetchLimit)))
        )
        .catch(() => null),
    ]);
    const communityEvents: WebEventItem[] = (communityEventsSnap?.docs ?? [])
      .map((d) => {
        const raw = d.data() as Record<string, unknown>;
        const locSnap = raw['localitySnapshot'] as { name?: string } | undefined;
        return {
          id: d.id,
          title: String(raw['title'] ?? 'Community Event'),
          description: String(raw['description'] ?? ''),
          venue: String(raw['venue'] ?? locSnap?.name ?? 'Goa'),
          organizerName: String(raw['organizerName'] ?? 'Community'),
          category: String(raw['category'] ?? 'cultural'),
          localityIds: Array.isArray(raw['localityAncestors'])
            ? (raw['localityAncestors'] as string[])
            : [],
          startAt: typeof raw['startAt'] === 'number' ? raw['startAt'] : undefined,
          endAt: typeof raw['endAt'] === 'number' ? raw['endAt'] : undefined,
          status: typeof raw['status'] === 'string' ? raw['status'] : 'upcoming',
          confirmationStatus: String(raw['status'] ?? 'upcoming'),
          coverUrl:
            (typeof raw['coverUrl'] === 'string' && raw['coverUrl'].trim()) ||
            (typeof raw['imageUrl'] === 'string' && raw['imageUrl'].trim()) ||
            null,
        };
      })
      .filter((e) => e.status !== 'cancelled');
    const seen = new Set(communityEvents.map((e) => e.id));
    const combined = [...communityEvents, ...cmsEvents.filter((e) => !seen.has(e.id))];
    return sortEventsByClosestUpcoming(combined).slice(0, maxItems);
  }

  async createCommunityEvent(input: {
    title: string;
    description: string;
    category: EventCategory;
    venue: string;
    startAt: number;
    localityId: string;
    coverUrl?: string | null;
    files?: File[];
  }): Promise<string> {
    if (!this.appSettings.featureFlags().eventsEnabled) {
      throw new Error('Events are currently disabled in Application Settings.');
    }
    this.appSettings.assertPermission('create_event_or_group');
    const user = this.auth.user();
    if (!user || user.isAnonymous) {
      throw new Error('Sign in with a registered account to post an event.');
    }
    const { ancestors, snapshot } = this.resolveAncestors6(input.localityId);
    const ref = doc(adminCollection(this.firebase.db, 'events'));
    let resolvedCoverUrl = this.normalizeOptionalEventCoverUrl(input.coverUrl);
    if (input.files && input.files.length > 0) {
      const uploaded = await this.uploadImageToR2(input.files[0], 'event_image', ref.id);
      resolvedCoverUrl = uploaded.url;
    }
    const now = Date.now();
    await setDoc(ref, {
      id: ref.id,
      title: input.title.trim(),
      description: input.description.trim(),
      category: input.category,
      startAt: input.startAt,
      endAt: null,
      venue: input.venue.trim(),
      localityId: snapshot.id,
      localityAncestors: ancestors,
      localitySnapshot: snapshot,
      coverUrl: resolvedCoverUrl,
      organizerId: user.uid,
      organizerName: user.displayName || user.email?.split('@')[0] || 'Neighbour',
      groupId: null,
      status: 'upcoming',
      rsvpCount: 0,
      createdAt: now,
      updatedAt: now,
    });
    this.data.invalidateFeedCaches();
    return ref.id;
  }

  async rsvpEvent(eventId: string, status: 'going' | 'interested'): Promise<void> {
    if (!this.appSettings.featureFlags().eventsEnabled) {
      throw new Error('Events are currently disabled in Application Settings.');
    }
    this.appSettings.assertPermission('create_event_or_group');
    const user = this.auth.user();
    if (!user || user.isAnonymous) {
      throw new Error('Sign in to RSVP to events.');
    }
    await setDoc(adminDoc(this.firebase.db, 'events', eventId, 'rsvps', user.uid), {
      userId: user.uid,
      status,
      createdAt: Date.now(),
    });
  }

  // ===================== BOOKMARKS / NOTIFICATIONS / REPORTS =====================

  async toggleBookmark(
    targetType: 'post' | 'news' | 'event',
    targetId: string,
    titleSnapshot: string,
    localityName: string
  ): Promise<boolean> {
    this.appSettings.assertPermission('bookmark');
    const user = this.auth.user();
    if (!user || user.isAnonymous) throw new Error('Sign in to save items.');
    const bmId = `${targetType}_${targetId}`;
    const ref = adminDoc(this.firebase.db, 'users', user.uid, 'bookmarks', bmId);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await deleteDoc(ref);
      return false;
    }
    await setDoc(ref, {
      id: bmId,
      targetType,
      targetId,
      titleSnapshot: titleSnapshot.slice(0, 200),
      localityName: (localityName || 'Goa').slice(0, 100),
      createdAt: Date.now(),
    });
    return true;
  }

  async markNotificationRead(uid: string, notificationId: string): Promise<void> {
    await updateDoc(adminDoc(this.firebase.db, 'users', uid, 'notifications', notificationId), {
      readAt: Date.now(),
    });
  }

  async submitContentReport(input: {
    targetType: ContentReportTargetType;
    targetId: string;
    targetPathOverride?: string;
    reason: ContentReportReason | 'inappropriate' | 'scam';
    details: string;
  }): Promise<void> {
    this.appSettings.assertPermission('report_content');
    const user = this.auth.user();
    if (!user) throw new Error('Sign in or continue as guest to report content.');
    const ref = doc(adminCollection(this.firebase.db, 'contentReports'));
    const collectionFolder =
      input.targetType === 'news'
        ? 'news'
        : input.targetType === 'group'
          ? 'groups'
          : input.targetType === 'business' || input.targetType === 'businessRecommendation'
            ? 'businesses'
            : input.targetType === 'marketplaceListing'
              ? 'marketplaceListings'
              : input.targetType === 'user'
                ? 'users'
                : 'posts';
    const normalizedReason: ContentReportReason =
      input.reason === 'inappropriate'
        ? 'inappropriate_media'
        : input.reason === 'scam'
          ? 'scam_or_fraud'
          : input.reason;
    await setDoc(ref, {
      id: ref.id,
      reporterId: user.uid,
      targetType: input.targetType,
      targetId: input.targetId,
      targetPath:
        input.targetPathOverride || `nextdoor/data/${collectionFolder}/${input.targetId}`,
      reason: normalizedReason,
      details: input.details.trim().slice(0, 1000),
      status: 'pending',
      reviewedBy: null,
      resolutionNote: null,
      createdAt: Date.now(),
      resolvedAt: null,
    });
  }
}
