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
} from 'firebase/firestore';
import {
  BUSINESS_CATEGORIES,
  EVENT_CATEGORIES,
  GOA_LOCALITIES_SEED,
  MARKETPLACE_CATEGORIES,
  VERIFIED_GOA_SOURCE_DIRECTORY,
  buildLocalitySnapshot,
  isExpiredTimestamp,
  resolveCanonicalLocalityId,
  type BusinessCategory,
  type EventCategory,
  type LocalityAlert,
  type MarketplaceCategory,
  type MediaAttachment,
} from '../../shared';
import { FirebaseService } from '../../core/firebase/firebase.service';
import { adminCollection, adminDoc } from '../../core/firebase/firestore-paths';
import { WebAppSettingsService } from './web-app-settings.service';
import { WebAuthService } from './web-auth.service';
import { WebDataService, type WebEventItem, type WebPost } from './web-data.service';

export { BUSINESS_CATEGORIES, EVENT_CATEGORIES, MARKETPLACE_CATEGORIES };

export interface WebMarketplaceListing {
  id: string;
  sellerId: string;
  sellerSnapshot?: { displayName?: string; avatarUrl?: string | null };
  title: string;
  description: string;
  category: MarketplaceCategory | string;
  priceInr: number;
  isFree: boolean;
  media: MediaAttachment[];
  localityId: string;
  localityAncestors: string[];
  localitySnapshot?: { id: string; name: string; level: string; talukaName?: string; districtName?: string };
  status: 'active' | 'reserved' | 'sold' | 'removed';
  createdAt: number;
  updatedAt: number;
}

export interface WebBusinessProfile {
  id: string;
  ownerId: string;
  name: string;
  logoUrl: string | null;
  coverUrl: string | null;
  description: string;
  category: BusinessCategory | string;
  serviceAreaText: string;
  localityId: string;
  localityAncestors: string[];
  localitySnapshot?: { id: string; name: string; level: string };
  contactPhone: string | null;
  websiteUrl: string | null;
  openingHours: string | null;
  isVerified: boolean;
  recommendationCount: number;
  status: 'pending' | 'active' | 'suspended';
  createdAt: number;
  updatedAt: number;
}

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
    const a = this.resolveCoords(fromLocalityId);
    const b = this.resolveCoords(toLocalityId);
    if (!a || !b) return null;
    const toRad = (deg: number) => (deg * Math.PI) / 180;
    const dLat = toRad(b[0] - a[0]);
    const dLon = toRad(b[1] - a[1]);
    const sinLat = Math.sin(dLat / 2);
    const sinLon = Math.sin(dLon / 2);
    const h =
      sinLat * sinLat +
      Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * sinLon * sinLon;
    return Math.round(2 * 6371 * Math.asin(Math.sqrt(h)) * 10) / 10;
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
    scope: 'post_image' | 'business_image' | 'event_image' | 'avatar',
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
      const fallback = await getDocs(query(ref, orderBy('createdAt', 'desc'), limit(maxItems)));
      return fallback.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<WebMarketplaceListing, 'id'>) }))
        .filter((item) => item.status !== 'removed');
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
    isFree: boolean;
    localityId: string;
    files?: File[];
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
      uploadedMedia.push(await this.uploadImageToR2(file, 'post_image', listingRef.id));
    }

    const { ancestors, snapshot } = this.resolveAncestors6(input.localityId);
    const now = Date.now();
    await setDoc(listingRef, {
      id: listingRef.id,
      sellerId: user.uid,
      sellerSnapshot: {
        displayName: user.displayName || user.email?.split('@')[0] || 'Neighbour',
        avatarUrl: user.photoURL ?? null,
        badges: {
          verifiedResident: false,
          verifiedPublisher: false,
          verifiedBusiness: false,
        },
      },
      title: cleanTitle,
      description: cleanDesc,
      category: input.isFree ? 'free_items' : input.category,
      priceInr: input.isFree ? 0 : Math.max(0, Math.round(input.priceInr)),
      isFree: input.isFree,
      media: uploadedMedia,
      localityId: snapshot.id,
      localityAncestors: ancestors,
      localitySnapshot: snapshot,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    });
    return listingRef.id;
  }

  async updateListingStatus(
    listingId: string,
    status: 'active' | 'reserved' | 'sold' | 'removed'
  ): Promise<void> {
    const user = this.auth.user();
    if (!user || user.isAnonymous) throw new Error('Sign in required.');
    await updateDoc(adminDoc(this.firebase.db, 'marketplaceListings', listingId), {
      status,
      updatedAt: Date.now(),
    });
  }

  // ===================== LOCAL FAVES (BUSINESSES) =====================

  async fetchBusinesses(maxItems = 60): Promise<WebBusinessProfile[]> {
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
      const fallback = await getDocs(query(ref, limit(maxItems)));
      return fallback.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<WebBusinessProfile, 'id'>) }))
        .filter((b) => b.status === 'active');
    }
  }

  async createBusinessSubmission(input: {
    name: string;
    category: BusinessCategory;
    description: string;
    serviceAreaText: string;
    localityId: string;
    contactPhone?: string;
    websiteUrl?: string;
    openingHours?: string;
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
    await setDoc(ref, {
      id: ref.id,
      ownerId: user.uid,
      name: input.name.trim(),
      logoUrl: null,
      coverUrl: null,
      description: input.description.trim(),
      category: input.category,
      serviceAreaText: input.serviceAreaText.trim() || snapshot.name,
      localityId: snapshot.id,
      localityAncestors: ancestors,
      localitySnapshot: snapshot,
      contactPhone: input.contactPhone?.trim() || null,
      websiteUrl: input.websiteUrl?.trim() || null,
      openingHours: input.openingHours?.trim() || null,
      isVerified: false,
      recommendationCount: 0,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    });
    return ref.id;
  }

  // ===================== PUBLIC AGENCIES =====================

  getVerifiedPublicAgencies(): WebAgencyDirectoryItem[] {
    return VERIFIED_GOA_SOURCE_DIRECTORY.map((entry) => ({
      id: entry.id,
      name: entry.name,
      sourceType: entry.sourceType,
      websiteUrl: entry.websiteUrl,
      description: entry.notes,
      localityIds: [...entry.localityIds],
      categories: [entry.sourceType],
      verified: entry.verifiedLive,
    }));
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
    const [cmsEvents, communityEventsSnap] = await Promise.all([
      this.data.fetchUpcomingEvents(maxItems),
      getDocs(
        query(adminCollection(this.firebase.db, 'events'), orderBy('startAt', 'asc'), limit(maxItems))
      ).catch(() => null),
    ]);
    const communityEvents: WebEventItem[] = (communityEventsSnap?.docs ?? []).map((d) => {
      const raw = d.data() as Record<string, unknown>;
      const locSnap = raw['localitySnapshot'] as { name?: string } | undefined;
      return {
        id: d.id,
        title: String(raw['title'] ?? 'Community Event'),
        description: String(raw['description'] ?? ''),
        venue: String(raw['venue'] ?? locSnap?.name ?? 'Goa'),
        organizerName: String(raw['organizerName'] ?? 'Community'),
        category: String(raw['category'] ?? 'cultural'),
        localityIds: Array.isArray(raw['localityAncestors']) ? (raw['localityAncestors'] as string[]) : [],
        startAt: typeof raw['startAt'] === 'number' ? raw['startAt'] : undefined,
        endAt: typeof raw['endAt'] === 'number' ? raw['endAt'] : undefined,
        confirmationStatus: String(raw['status'] ?? 'upcoming'),
        coverUrl:
          (typeof raw['coverUrl'] === 'string' && raw['coverUrl'].trim()) ||
          (typeof raw['imageUrl'] === 'string' && raw['imageUrl'].trim()) ||
          null,
      };
    });
    const seen = new Set(communityEvents.map((e) => e.id));
    return [...communityEvents, ...cmsEvents.filter((e) => !seen.has(e.id))];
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
    targetType: 'post' | 'comment' | 'news' | 'citizenReport' | 'group' | 'user' | 'business';
    targetId: string;
    reason: 'spam' | 'harassment' | 'hate_speech' | 'misinformation' | 'scam' | 'inappropriate' | 'other';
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
          : input.targetType === 'business'
            ? 'businesses'
            : input.targetType === 'user'
              ? 'users'
              : 'posts';
    await setDoc(ref, {
      id: ref.id,
      reporterId: user.uid,
      targetType: input.targetType,
      targetId: input.targetId,
      targetPath: `nextdoor/data/${collectionFolder}/${input.targetId}`,
      reason: input.reason,
      details: input.details.trim().slice(0, 1000),
      status: 'open',
      reviewedBy: null,
      resolutionNote: null,
      createdAt: Date.now(),
      resolvedAt: null,
    });
  }
}
