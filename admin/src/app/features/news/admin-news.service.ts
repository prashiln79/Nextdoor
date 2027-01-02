import { Injectable, inject } from '@angular/core';
import { Store } from '@ngrx/store';
import { Subject } from 'rxjs';
import { deleteDoc, getDoc, getDocs, limit, orderBy, query, updateDoc, where, writeBatch } from 'firebase/firestore';
import { FirebaseService } from '../../core/firebase/firebase.service';
import { WebCacheActions } from '../../web/store/web-cache.actions';
import { adminCollection, adminDoc } from '../../core/firebase/firestore-paths';
import {
  addPublisherAuditLogToBatch,
  assertSafeExternalHttpUrl,
  detectGoaLocalitiesLocal,
  detectNewsCategoryLocal,
  fetchPublishingSettingsFirestore,
  randomShortId,
  requireStaffContext,
  sha256HexBrowser,
  syncPublisherDimensionDocsFirestore,
} from '../../core/services/admin-firestore-helpers';
import {
  DEFAULT_PUBLISHER_CONTENT_TYPES,
  DEFAULT_PUBLISHER_TYPES,
  DEFAULT_PUBLISHING_SETTINGS,
  type PublisherTypeOption,
} from '../../core/services/cms-seed-constants';
import {
  GOA_LOCALITIES_SEED,
  buildEventFromNewsInput,
  buildLocalityAlertFromNewsInput,
  buildLocalitySnapshot,
  buildYouTubeChannelFeedUrl,
  buildYouTubeChannelUrl,
  extractYouTubeChannelIdFromInput,
  formatNewsCategoryLabel,
  getDeterministicPublisherAlertId,
  getDeterministicPublisherEventId,
  resolveCanonicalLocalityId,
} from '../../shared';
import type {
  AlertSeverity,
  EventCategory,
  EventItem,
  LocalityAlert,
  NewsArticle,
  NewsCategory,
  NewsCategoryConfig,
  NewsImportJob,
  NewsImportLog,
  NewsItem,
  NewsPublishingSettings,
  Publisher,
  PublisherAdminNotification,
  PublisherAuditLog,
  PublisherSource,
  PublisherSourceAdapterConfig,
  PublisherSourceType,
  PublisherTrustLevel,
  PublisherType,
  PublisherVerificationStatus,
  PublishingMode,
  SourceContentClassification,
} from '../../shared';
import { AdminDataService } from '../../core/firebase/admin-data.service';

export interface DiscoveredSourceDto {
  sourceUrl: string;
  feedUrl: string;
  sourceType: PublisherSourceType;
  contentClassification: SourceContentClassification;
  title: string;
  description: string;
  discoveryStatus: 'detected' | 'tested' | 'error';
  lastTestedAt: number | null;
  robotsAllowed: boolean;
  warnings: string[];
  sampleCount: number;
}

export interface FeedSampleArticleDto {
  externalArticleId: string;
  originalUrl: string;
  canonicalUrl: string;
  title: string;
  description: string;
  thumbnailUrl: string | null;
  publishedAt: number | null;
  author: string | null;
  categoryRaw: string | null;
  keywordsRaw?: string | null;
  suggestedLocalityIds?: string[];
  suggestedLocalityNames?: string[];
  matchedLocalityKeywords?: string[];
  suggestedCategoryId?: NewsCategory;
  suggestedCategoryLabel?: string;
  matchedCategoryKeywords?: string[];
  articleSource: string;
  isAudioEnclosure: boolean;
  ytVideoId?: string | null;
  parseWarnings: string[];
}

export interface SourceTestResponse {
  sourceUrl: string;
  feedUrl: string;
  sourceType: PublisherSourceType;
  contentClassification: SourceContentClassification;
  feedTitle: string;
  feedDescription: string;
  robotsAllowed: boolean;
  validStructure: boolean;
  failureCategory?: 'none' | 'temporary' | 'permanent';
  httpStatus?: number | null;
  responseTimeMs?: number | null;
  retryAttempts?: number;
  retryable?: boolean;
  channelIdValid?: boolean;
  errors: string[];
  warnings: string[];
  samples: FeedSampleArticleDto[];
}

export type { PublisherTypeOption };

export const DEFAULT_ADMIN_NEWS_SETTINGS: NewsPublishingSettings = DEFAULT_PUBLISHING_SETTINGS;
export const DEFAULT_NEWS_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

@Injectable({ providedIn: 'root' })
export class AdminNewsService {
  private readonly fb = inject(FirebaseService);
  private readonly adminData = inject(AdminDataService);
  private readonly store = inject(Store, { optional: true });
  private readonly sourcesChangedSubject = new Subject<void>();
  readonly sourcesChanged$ = this.sourcesChangedSubject.asObservable();

  private readonly readCache = new Map<string, { value: unknown; expiresAtMs: number }>();
  private readonly inFlightReads = new Map<string, Promise<unknown>>();
  private readonly syncSourceInFlight = new Map<string, Promise<any>>();
  private syncDueInFlight: Promise<any> | null = null;

  private async cachedRead<T>(
    key: string,
    ttlMs: number,
    loader: () => Promise<T>,
    forceRefresh = false
  ): Promise<T> {
    if (!forceRefresh) {
      const hit = this.readCache.get(key);
      if (hit && Date.now() < hit.expiresAtMs) {
        return hit.value as T;
      }
      const inFlight = this.inFlightReads.get(key);
      if (inFlight) {
        return (await inFlight) as T;
      }
    }
    const promise = (async () => {
      try {
        const value = await loader();
        this.readCache.set(key, { value, expiresAtMs: Date.now() + ttlMs });
        return value;
      } finally {
        this.inFlightReads.delete(key);
      }
    })();
    this.inFlightReads.set(key, promise);
    return promise;
  }

  invalidateCache(...keys: string[]): void {
    for (const key of keys) {
      this.readCache.delete(key);
    }
  }

  // ── Publishers ────────────────────────────────────────────────────────────

  async fetchPublishers(options: { forceRefresh?: boolean } = {}): Promise<Publisher[]> {
    return this.cachedRead(
      'publishers',
      60_000,
      async () => {
        await requireStaffContext(this.fb);
        try {
          const res = await this.fb.callWorker<{ source: string; count: number; items: Publisher[] }>(
            '/v1/admin/news/d1/publishers?limit=500',
            undefined,
            'GET'
          );
          if (Array.isArray(res?.items) && res.items.length > 0) {
            return res.items.sort(
              (a, b) => (b.updatedAt ?? b.createdAt ?? 0) - (a.updatedAt ?? a.createdAt ?? 0)
            );
          }
        } catch (err) {
          console.warn('[d1-read] fetchPublishers D1 read failed, falling back to Firestore:', err);
        }
        const snap = await getDocs(
          query(adminCollection(this.fb.db, 'publishers'), orderBy('updatedAt', 'desc'), limit(500))
        ).catch(() => getDocs(query(adminCollection(this.fb.db, 'publishers'), limit(500))));
        return snap.docs
          .map((d) => d.data() as Publisher)
          .sort((a, b) => (b.updatedAt ?? b.createdAt ?? 0) - (a.updatedAt ?? a.createdAt ?? 0));
      },
      Boolean(options.forceRefresh)
    );
  }

  async createPublisher(input: {
    name: string;
    websiteUrl: string;
    logoUrl: string | null;
    description: string;
    country: string;
    stateId: string;
    districtIds: string[];
    contactEmail: string | null;
    contactPhone: string | null;
    type: PublisherType;
    allowedCategories: string[];
    allowedLocalities: string[];
    languages?: string[];
    supportedContentTypes?: string[];
    supportedContentFormats?: string[];
    verificationEvidenceUrls?: string[];
  }): Promise<Publisher> {
    const staff = await requireStaffContext(this.fb, { requireAdmin: true });
    const name = input.name.trim();
    if (name.length < 2) {
      throw new Error('Publisher name must be at least 2 characters.');
    }
    const websiteUrl = assertSafeExternalHttpUrl(input.websiteUrl);
    const logoUrl = input.logoUrl?.trim() ? assertSafeExternalHttpUrl(input.logoUrl) : null;
    const publisherType = input.type?.trim() || 'news_agency';
    const availableTypes = await this.fetchPublisherTypes();
    if (!availableTypes.some((t) => t.id === publisherType && t.isActive !== false)) {
      throw new Error('Select an active publisher type.');
    }
    const verificationEvidenceUrls = (input.verificationEvidenceUrls ?? [])
      .slice(0, 10)
      .map((url) => assertSafeExternalHttpUrl(url));
    const now = Date.now();
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 28);
    const id = `pub_${slug || 'news'}_${now}`;

    const created: Publisher = {
      id,
      name,
      type: publisherType,
      logoUrl,
      bio: input.description.trim().slice(0, 500),
      description: input.description.trim().slice(0, 1000),
      websiteUrl,
      country: input.country.trim() || 'India',
      stateId: input.stateId.trim() || 'loc_in_ga',
      districtIds: Array.isArray(input.districtIds) ? input.districtIds : [],
      contactEmail: input.contactEmail?.trim() || null,
      contactPhone: input.contactPhone?.trim() || null,
      approvedLocalityIds: input.allowedLocalities.length > 0 ? input.allowedLocalities : ['loc_in_ga'],
      ownerUserIds: [],
      rssFeedUrl: null,
      rssApproved: false,
      isVerified: false,
      status: 'pending',
      verificationStatus: 'unverified',
      trustLevel: 'UNVERIFIED',
      trustScore: 0,
      publishingMode: 'REVIEW_REQUIRED',
      autoPublishEnabled: false,
      maxArticlesPerSync: 20,
      allowedCategories: input.allowedCategories.length > 0 ? input.allowedCategories : ['goa_news', 'local_news'],
      allowedLocalities: input.allowedLocalities.length > 0 ? input.allowedLocalities : ['loc_in_ga'],
      languages: Array.from(new Set((input.languages ?? ['en']).map((v) => v.trim()).filter(Boolean))).slice(0, 10),
      supportedContentTypes: Array.from(
        new Set((input.supportedContentTypes ?? ['news']).map((v) => v.trim()).filter(Boolean))
      ).slice(0, 20),
      supportedContentFormats: Array.from(
        new Set((input.supportedContentFormats ?? ['articles']).map((v) => v.trim()).filter(Boolean))
      ).slice(0, 20),
      verificationEvidenceUrls,
      connectedSourcesCount: 0,
      importedArticleCount: 0,
      publishedArticleCount: 0,
      lastSuccessfulSyncAt: null,
      lastAttemptedSyncAt: null,
      qualityMetrics: {
        feedAvailabilityPct: 100,
        invalidArticlePct: 0,
        duplicateArticlePct: 0,
        brokenUrlPct: 0,
        malformedArticlePct: 0,
        correctionWithdrawalCount: 0,
        moderationIncidentsCount: 0,
      },
      approvedBy: null,
      approvedAt: null,
      lastReviewedAt: now,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };

    const batch = writeBatch(this.fb.db);
    batch.set(adminDoc(this.fb.db, 'publishers', id), created);
    addPublisherAuditLogToBatch(batch, this.fb.db, {
      staff,
      action: 'publisher_created',
      targetType: 'publisher',
      targetId: id,
      publisherId: id,
      details: `Created publisher "${name}" (default mode: REVIEW_REQUIRED, verification=unverified)`,
      nowMs: now,
    });
    await batch.commit();

    await Promise.all([
      syncPublisherDimensionDocsFirestore({
        fb: this.fb,
        publisherId: id,
        collectionName: 'publisherCategories',
        fieldName: 'categoryId',
        values: created.allowedCategories ?? [],
      }),
      syncPublisherDimensionDocsFirestore({
        fb: this.fb,
        publisherId: id,
        collectionName: 'publisherLocations',
        fieldName: 'localityId',
        values: created.allowedLocalities ?? [],
      }),
    ]);

    this.invalidateCache('publishers');
    return created;
  }

  private async fetchConfiguredTypeOptions(
    collectionName: 'publisherTypes' | 'contentTypes',
    defaults: readonly PublisherTypeOption[],
    forceRefresh = false
  ): Promise<PublisherTypeOption[]> {
    return this.cachedRead(
      collectionName,
      5 * 60_000,
      async () => {
        await requireStaffContext(this.fb);
        const snap = await getDocs(query(adminCollection(this.fb.db, collectionName), limit(200)));
        const byId = new Map(defaults.map((t) => [t.id, { ...t }]));
        for (const docSnap of snap.docs) {
          const item = docSnap.data() as PublisherTypeOption;
          if (item.id) byId.set(item.id, item);
        }
        return [...byId.values()].filter((t) => t.isActive !== false);
      },
      forceRefresh
    );
  }

  private async createConfiguredTypeOption(
    collectionName: 'publisherTypes' | 'contentTypes',
    defaults: readonly PublisherTypeOption[],
    actionName: string,
    entityLabel: string,
    label: string
  ): Promise<PublisherTypeOption> {
    const staff = await requireStaffContext(this.fb, { requireAdmin: true });
    const cleanLabel = label.trim().replace(/\s+/g, ' ').slice(0, 80);
    if (cleanLabel.length < 2) {
      throw new Error(`${entityLabel} label must be at least 2 characters.`);
    }
    const id = cleanLabel.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 60);
    if (!id) {
      throw new Error(`A valid ${entityLabel.toLowerCase()} id could not be generated.`);
    }
    const existingSnap = await getDoc(adminDoc(this.fb.db, collectionName, id));
    const existing = existingSnap.exists() ? (existingSnap.data() as PublisherTypeOption) : null;
    if (defaults.some((d) => d.id === id) || (existing && existing.isActive !== false)) {
      throw new Error(`That ${entityLabel.toLowerCase()} already exists.`);
    }
    const now = Date.now();
    const created: PublisherTypeOption = {
      id,
      label: cleanLabel,
      isActive: true,
      isSystem: false,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    const batch = writeBatch(this.fb.db);
    batch.set(adminDoc(this.fb.db, collectionName, id), created);
    addPublisherAuditLogToBatch(batch, this.fb.db, {
      staff,
      action: actionName,
      targetType: 'settings',
      targetId: id,
      publisherId: null,
      details: `Created ${entityLabel.toLowerCase()} "${cleanLabel}"`,
      nowMs: now,
    });
    await batch.commit();
    this.invalidateCache(collectionName);
    return created;
  }

  async fetchPublisherTypes(options: { forceRefresh?: boolean } = {}): Promise<PublisherTypeOption[]> {
    return this.fetchConfiguredTypeOptions('publisherTypes', DEFAULT_PUBLISHER_TYPES, Boolean(options.forceRefresh));
  }

  async createPublisherType(label: string): Promise<PublisherTypeOption> {
    return this.createConfiguredTypeOption(
      'publisherTypes',
      DEFAULT_PUBLISHER_TYPES,
      'publisher_type_created',
      'Publisher type',
      label
    );
  }

  async fetchContentTypes(options: { forceRefresh?: boolean } = {}): Promise<PublisherTypeOption[]> {
    return this.fetchConfiguredTypeOptions('contentTypes', DEFAULT_PUBLISHER_CONTENT_TYPES, Boolean(options.forceRefresh));
  }

  async createContentType(label: string): Promise<PublisherTypeOption> {
    return this.createConfiguredTypeOption(
      'contentTypes',
      DEFAULT_PUBLISHER_CONTENT_TYPES,
      'content_type_created',
      'Content type',
      label
    );
  }

  async updatePublisher(
    publisherId: string,
    patch: {
      name?: string;
      websiteUrl?: string;
      logoUrl?: string | null;
      description?: string;
      type?: PublisherType;
      country?: string;
      stateId?: string;
      districtIds?: string[];
      contactEmail?: string | null;
      contactPhone?: string | null;
      isActive?: boolean;
      allowedCategories?: string[];
      allowedLocalities?: string[];
      languages?: string[];
      supportedContentTypes?: string[];
      supportedContentFormats?: string[];
      verificationEvidenceUrls?: string[];
    }
  ): Promise<Publisher> {
    const staff = await requireStaffContext(this.fb, { requireAdmin: true });
    const pubRef = adminDoc(this.fb.db, 'publishers', publisherId);
    const snap = await getDoc(pubRef);
    if (!snap.exists()) {
      throw new Error('Publisher not found.');
    }
    const pub = snap.data() as Publisher;

    if (patch.type) {
      const types = await this.fetchPublisherTypes();
      if (!types.some((t) => t.id === patch.type && t.isActive !== false)) {
        throw new Error('Select an active publisher type.');
      }
    }

    const now = Date.now();
    const updatePayload: Partial<Publisher> = {
      updatedAt: now,
      ...(patch.name ? { name: patch.name.trim().slice(0, 120) } : {}),
      ...(patch.websiteUrl ? { websiteUrl: assertSafeExternalHttpUrl(patch.websiteUrl) } : {}),
      ...(patch.logoUrl !== undefined
        ? { logoUrl: patch.logoUrl ? assertSafeExternalHttpUrl(patch.logoUrl) : null }
        : {}),
      ...(typeof patch.description === 'string'
        ? {
            description: patch.description.trim().slice(0, 1000),
            bio: patch.description.trim().slice(0, 500),
          }
        : {}),
      ...(patch.type ? { type: patch.type } : {}),
      ...(patch.country ? { country: patch.country.trim() } : {}),
      ...(patch.stateId ? { stateId: patch.stateId.trim() } : {}),
      ...(Array.isArray(patch.districtIds) ? { districtIds: patch.districtIds } : {}),
      ...(patch.contactEmail !== undefined ? { contactEmail: patch.contactEmail } : {}),
      ...(patch.contactPhone !== undefined ? { contactPhone: patch.contactPhone } : {}),
      ...(Array.isArray(patch.allowedCategories) ? { allowedCategories: patch.allowedCategories } : {}),
      ...(Array.isArray(patch.allowedLocalities)
        ? {
            allowedLocalities: patch.allowedLocalities,
            approvedLocalityIds: patch.allowedLocalities,
          }
        : {}),
      ...(Array.isArray(patch.languages) ? { languages: patch.languages.slice(0, 10) } : {}),
      ...(Array.isArray(patch.supportedContentTypes)
        ? { supportedContentTypes: patch.supportedContentTypes.slice(0, 20) }
        : {}),
      ...(Array.isArray(patch.supportedContentFormats)
        ? { supportedContentFormats: patch.supportedContentFormats.slice(0, 20) }
        : {}),
      ...(Array.isArray(patch.verificationEvidenceUrls)
        ? {
            verificationEvidenceUrls: patch.verificationEvidenceUrls
              .slice(0, 10)
              .map((url) => assertSafeExternalHttpUrl(url)),
          }
        : {}),
      ...(typeof patch.isActive === 'boolean'
        ? {
            isActive: patch.isActive,
            ...(patch.isActive ? {} : { autoPublishEnabled: false, status: 'suspended' as const }),
          }
        : {}),
    };

    const nextPublisher: Publisher = { ...pub, ...updatePayload };
    const batch = writeBatch(this.fb.db);
    batch.set(pubRef, nextPublisher);
    addPublisherAuditLogToBatch(batch, this.fb.db, {
      staff,
      action: 'publisher_edited',
      targetType: 'publisher',
      targetId: publisherId,
      publisherId,
      details: `Updated metadata/scope for publisher "${pub.name}"`,
      nowMs: now,
    });
    await batch.commit();

    await Promise.all([
      syncPublisherDimensionDocsFirestore({
        fb: this.fb,
        publisherId,
        collectionName: 'publisherCategories',
        fieldName: 'categoryId',
        values: nextPublisher.allowedCategories ?? ['goa_news'],
      }),
      syncPublisherDimensionDocsFirestore({
        fb: this.fb,
        publisherId,
        collectionName: 'publisherLocations',
        fieldName: 'localityId',
        values: nextPublisher.allowedLocalities ?? ['loc_in_ga'],
      }),
    ]);

    this.invalidateCache('publishers');
    return nextPublisher;
  }

  async verifyPublisher(
    publisherId: string,
    payload: {
      verificationStatus: PublisherVerificationStatus;
      trustLevel: PublisherTrustLevel;
      reason: string;
      evidenceUrl?: string;
    }
  ): Promise<Publisher> {
    const staff = await requireStaffContext(this.fb, { requireAdmin: true });
    const pubRef = adminDoc(this.fb.db, 'publishers', publisherId);
    const snap = await getDoc(pubRef);
    if (!snap.exists()) {
      throw new Error('Publisher not found.');
    }
    const pub = snap.data() as Publisher;
    const verificationStatus = payload.verificationStatus ?? pub.verificationStatus ?? 'unverified';
    const trustLevel = payload.trustLevel ?? pub.trustLevel ?? 'UNVERIFIED';
    const now = Date.now();
    const isVerified = verificationStatus === 'verified';
    const isSuspended = trustLevel === 'SUSPENDED' || verificationStatus === 'suspended';
    const evidenceUrl = payload.evidenceUrl?.trim()
      ? assertSafeExternalHttpUrl(payload.evidenceUrl.trim())
      : null;

    const updated: Publisher = {
      ...pub,
      verificationStatus,
      trustLevel,
      isVerified,
      status: isSuspended ? 'suspended' : isVerified ? 'active' : pub.status,
      approvedBy: isVerified ? staff.uid : pub.approvedBy ?? null,
      approvedAt: isVerified ? now : pub.approvedAt ?? null,
      lastReviewedAt: now,
      updatedAt: now,
      ...(evidenceUrl
        ? {
            verificationEvidenceUrls: Array.from(
              new Set([...(pub.verificationEvidenceUrls ?? []), evidenceUrl])
            ),
          }
        : {}),
      ...(isSuspended || !isVerified
        ? {
            autoPublishEnabled: false,
            ...(pub.publishingMode === 'AUTO_PUBLISH'
              ? { publishingMode: 'REVIEW_REQUIRED' as const }
              : {}),
          }
        : {}),
    };

    const verificationId = `pver_${now}_${randomShortId()}`;
    const batch = writeBatch(this.fb.db);
    batch.set(pubRef, updated);
    batch.set(adminDoc(this.fb.db, 'publisherVerifications', verificationId), {
      id: verificationId,
      publisherId,
      verificationType: 'publisher_identity',
      verificationStatus,
      evidenceUrl,
      note: payload.reason.trim().slice(0, 500),
      reviewerUid: staff.uid,
      reviewerEmail: staff.email,
      reviewedAt: now,
    });
    addPublisherAuditLogToBatch(batch, this.fb.db, {
      staff,
      action: 'publisher_verification_updated',
      targetType: 'publisher',
      targetId: publisherId,
      publisherId,
      details: `verification=${verificationStatus}, trust=${trustLevel}. ${payload.reason}`.trim(),
      nowMs: now,
    });
    await batch.commit();
    this.invalidateCache('publishers');
    return updated;
  }

  async fetchPublisherVerifications(publisherId: string): Promise<Record<string, unknown>[]> {
    await requireStaffContext(this.fb);
    const snap = await getDocs(
      query(
        adminCollection(this.fb.db, 'publisherVerifications'),
        where('publisherId', '==', publisherId),
        limit(100)
      )
    );
    return snap.docs
      .map((d) => d.data() as Record<string, unknown>)
      .sort((a, b) => Number(b['reviewedAt'] ?? 0) - Number(a['reviewedAt'] ?? 0));
  }

  async fetchPublisherContent(publisherId: string): Promise<NewsArticle[]> {
    await requireStaffContext(this.fb);
    const snap = await getDocs(
      query(
        adminCollection(this.fb.db, 'newsArticles'),
        where('publisherId', '==', publisherId),
        limit(500)
      )
    );
    return snap.docs
      .map((d) => d.data() as NewsArticle)
      .sort((a, b) => (b.importedAt ?? 0) - (a.importedAt ?? 0));
  }

  async addPublisherVerification(
    publisherId: string,
    payload: {
      verificationType:
        | 'publisher_identity'
        | 'publisher_authorization'
        | 'source_authenticity'
        | 'content_authenticity';
      verificationStatus: PublisherVerificationStatus;
      targetId?: string;
      evidenceUrl?: string;
      note?: string;
    }
  ): Promise<Record<string, unknown>> {
    const staff = await requireStaffContext(this.fb, { requireAdmin: true });
    const pubRef = adminDoc(this.fb.db, 'publishers', publisherId);
    const pubSnap = await getDoc(pubRef);
    if (!pubSnap.exists()) {
      throw new Error('Publisher not found.');
    }
    const publisher = pubSnap.data() as Publisher;
    const verificationStatus = payload.verificationStatus ?? 'pending';
    const targetId = payload.targetId?.trim() || '';
    const needsTarget =
      payload.verificationType === 'source_authenticity' ||
      payload.verificationType === 'content_authenticity' ||
      (payload.verificationType === 'publisher_authorization' && verificationStatus === 'verified');
    if (needsTarget && !targetId) {
      throw new Error('Source or article ID is required for this verification track.');
    }
    const evidenceUrl = payload.evidenceUrl?.trim()
      ? assertSafeExternalHttpUrl(payload.evidenceUrl.trim())
      : null;

    const now = Date.now();
    const batch = writeBatch(this.fb.db);

    if (payload.verificationType === 'source_authenticity') {
      const srcRef = adminDoc(this.fb.db, 'publisherSources', targetId);
      const srcSnap = await getDoc(srcRef);
      const src = srcSnap.exists() ? (srcSnap.data() as PublisherSource) : null;
      if (!src || src.publisherId !== publisherId) {
        throw new Error('Publisher source not found.');
      }
      batch.set(srcRef, {
        ...src,
        verificationStatus,
        verificationEvidenceUrl: evidenceUrl,
        updatedAt: now,
      });
    } else if (payload.verificationType === 'content_authenticity') {
      const artSnap = await getDoc(adminDoc(this.fb.db, 'newsArticles', targetId));
      const article = artSnap.exists() ? (artSnap.data() as NewsArticle) : null;
      if (!article || article.publisherId !== publisherId) {
        throw new Error('Publisher article not found.');
      }
    }

    let authorizedOwnerUserIds = [...(publisher.ownerUserIds ?? [])];
    if (payload.verificationType === 'publisher_authorization' && targetId) {
      if (targetId === staff.uid && verificationStatus === 'verified') {
        throw new Error('A reviewer cannot self-authorize a publisher account.');
      }
      const userSnap = await getDoc(adminDoc(this.fb.db, 'users', targetId));
      const userData = userSnap.exists() ? (userSnap.data() as Record<string, unknown>) : null;
      if (
        !userData ||
        userData['accountStatus'] === 'suspended' ||
        userData['accountStatus'] === 'deleted'
      ) {
        throw new Error('Authorized Firebase user was not found or is inactive.');
      }
      if (verificationStatus === 'verified') {
        if (!evidenceUrl) {
          throw new Error('Authorization evidence URL is required before approval.');
        }
        authorizedOwnerUserIds = Array.from(new Set([...authorizedOwnerUserIds, targetId]));
      } else if (verificationStatus === 'rejected' || verificationStatus === 'suspended') {
        authorizedOwnerUserIds = authorizedOwnerUserIds.filter((uid) => uid !== targetId);
      }
    }

    const id = `pver_${now}_${randomShortId()}`;
    const verification = {
      id,
      publisherId,
      verificationType: payload.verificationType,
      verificationStatus,
      ...(targetId ? { targetId } : {}),
      evidenceUrl,
      note: payload.note?.trim().slice(0, 500) ?? '',
      reviewerUid: staff.uid,
      reviewerEmail: staff.email,
      reviewedAt: now,
    };
    const existingTracks =
      ((publisher as unknown as Record<string, unknown>)['verificationTracks'] as
        | Record<string, unknown>
        | undefined) ?? {};

    batch.set(adminDoc(this.fb.db, 'publisherVerifications', id), verification);
    batch.set(pubRef, {
      ...publisher,
      verificationTracks: {
        ...existingTracks,
        [payload.verificationType]: verificationStatus,
      },
      ...(payload.verificationType === 'publisher_authorization' && targetId
        ? { ownerUserIds: authorizedOwnerUserIds }
        : {}),
      ...(payload.verificationType === 'publisher_identity' && evidenceUrl
        ? {
            verificationEvidenceUrls: Array.from(
              new Set([...(publisher.verificationEvidenceUrls ?? []), evidenceUrl])
            ),
          }
        : {}),
      updatedAt: now,
    });
    addPublisherAuditLogToBatch(batch, this.fb.db, {
      staff,
      action: 'publisher_verification_recorded',
      targetType: payload.verificationType === 'source_authenticity' ? 'source' : 'publisher',
      targetId: targetId || publisherId,
      publisherId,
      details: `${payload.verificationType}=${verificationStatus}. ${verification.note}`.trim(),
      nowMs: now,
    });
    await batch.commit();
    return verification;
  }

  async updatePublishingConfig(
    publisherId: string,
    payload: {
      publishingMode: PublishingMode;
      autoPublishEnabled: boolean;
      maxArticlesPerSync: number;
      allowedCategories: string[];
      allowedLocalities: string[];
      isActive?: boolean;
      note?: string;
    }
  ): Promise<Publisher> {
    const staff = await requireStaffContext(this.fb, { requireAdmin: true });
    const pubRef = adminDoc(this.fb.db, 'publishers', publisherId);
    const snap = await getDoc(pubRef);
    if (!snap.exists()) {
      throw new Error('Publisher not found.');
    }
    const pub = snap.data() as Publisher;

    const nextMode: PublishingMode = payload.publishingMode ?? pub.publishingMode ?? 'REVIEW_REQUIRED';
    const wantsAuto = nextMode === 'AUTO_PUBLISH' && payload.autoPublishEnabled !== false;
    const currentVerStatus = pub.verificationStatus ?? (pub.isVerified ? 'verified' : 'unverified');
    const currentTrust = pub.trustLevel ?? 'UNVERIFIED';

    if (wantsAuto) {
      if (currentTrust === 'SUSPENDED' || pub.status === 'suspended') {
        throw new Error('Cannot enable AUTO_PUBLISH while publisher is SUSPENDED.');
      }
      if (
        currentVerStatus !== 'verified' ||
        (currentTrust !== 'VERIFIED' && currentTrust !== 'TRUSTED')
      ) {
        throw new Error(
          'Publisher must be explicitly VERIFIED (VERIFIED or TRUSTED level) before AUTO_PUBLISH can be enabled.'
        );
      }
    }

    const now = Date.now();
    const maxArticlesPerSync = Math.min(
      100,
      Math.max(1, Number(payload.maxArticlesPerSync ?? pub.maxArticlesPerSync ?? 20))
    );
    const updated: Publisher = {
      ...pub,
      publishingMode: nextMode,
      autoPublishEnabled: wantsAuto,
      rssApproved: wantsAuto || pub.rssApproved,
      maxArticlesPerSync,
      allowedCategories: payload.allowedCategories ?? pub.allowedCategories ?? ['goa_news'],
      allowedLocalities: payload.allowedLocalities ?? pub.allowedLocalities ?? ['loc_in_ga'],
      approvedLocalityIds: payload.allowedLocalities ?? pub.approvedLocalityIds ?? ['loc_in_ga'],
      ...(typeof payload.isActive === 'boolean'
        ? {
            isActive: payload.isActive,
            status: payload.isActive ? 'active' : 'suspended',
          }
        : {}),
      lastReviewedAt: now,
      updatedAt: now,
    };

    const batch = writeBatch(this.fb.db);
    batch.set(pubRef, updated);
    addPublisherAuditLogToBatch(batch, this.fb.db, {
      staff,
      action: 'publisher_publishing_config_updated',
      targetType: 'publisher',
      targetId: publisherId,
      publisherId,
      details: `mode=${nextMode}, autoPublish=${wantsAuto}, maxPerSync=${maxArticlesPerSync}. ${payload.note ?? ''}`.trim(),
      nowMs: now,
    });
    await batch.commit();

    await Promise.all([
      syncPublisherDimensionDocsFirestore({
        fb: this.fb,
        publisherId,
        collectionName: 'publisherCategories',
        fieldName: 'categoryId',
        values: updated.allowedCategories ?? ['goa_news'],
      }),
      syncPublisherDimensionDocsFirestore({
        fb: this.fb,
        publisherId,
        collectionName: 'publisherLocations',
        fieldName: 'localityId',
        values: updated.allowedLocalities ?? ['loc_in_ga'],
      }),
    ]);

    this.invalidateCache('publishers');
    return updated;
  }

  async disconnectPublisher(publisherId: string): Promise<void> {
    const staff = await requireStaffContext(this.fb, { requireAdmin: true });
    const pubRef = adminDoc(this.fb.db, 'publishers', publisherId);
    const [pubSnap, sourcesSnap] = await Promise.all([
      getDoc(pubRef),
      getDocs(
        query(adminCollection(this.fb.db, 'publisherSources'), where('publisherId', '==', publisherId))
      ),
    ]);
    if (!pubSnap.exists()) {
      throw new Error('Publisher not found.');
    }
    const pub = pubSnap.data() as Publisher;
    const now = Date.now();
    const batch = writeBatch(this.fb.db);
    batch.set(pubRef, {
      ...pub,
      isActive: false,
      status: 'suspended',
      autoPublishEnabled: false,
      publishingMode: 'IMPORT_ONLY',
      updatedAt: now,
    });
    for (const sourceDoc of sourcesSnap.docs) {
      batch.set(sourceDoc.ref, {
        ...(sourceDoc.data() as PublisherSource),
        isActive: false,
        autoSyncEnabled: false,
        updatedAt: now,
      });
    }
    addPublisherAuditLogToBatch(batch, this.fb.db, {
      staff,
      action: 'publisher_disconnected',
      targetType: 'publisher',
      targetId: publisherId,
      publisherId,
      details: `Disconnected publisher "${pub.name}" and disabled ${sourcesSnap.size} connected source(s); imported history preserved.`,
      nowMs: now,
    });
    await batch.commit();
    this.invalidateCache('publishers', 'sources');
    this.sourcesChangedSubject.next();
  }

  async deletePublisher(publisherId: string): Promise<void> {
    const staff = await requireStaffContext(this.fb, { requireAdmin: true });
    const pubRef = adminDoc(this.fb.db, 'publishers', publisherId);
    const [pubSnap, sourcesSnap] = await Promise.all([
      getDoc(pubRef),
      getDocs(
        query(
          adminCollection(this.fb.db, 'publisherSources'),
          where('publisherId', '==', publisherId),
          limit(300)
        )
      ),
    ]);
    if (!pubSnap.exists()) {
      throw new Error('Publisher not found.');
    }
    if (sourcesSnap.size >= 300) {
      throw new Error(
        'Publisher has a large source history. Disconnect it first and review source cleanup.'
      );
    }
    const pub = pubSnap.data() as Publisher;
    const now = Date.now();
    const batch = writeBatch(this.fb.db);
    for (const sourceDoc of sourcesSnap.docs) {
      batch.delete(sourceDoc.ref);
    }
    batch.delete(pubRef);
    addPublisherAuditLogToBatch(batch, this.fb.db, {
      staff,
      action: 'publisher_deleted',
      targetType: 'publisher',
      targetId: publisherId,
      publisherId,
      details: `Permanently deleted publisher "${pub.name}" and ${sourcesSnap.size} source(s); imported article history was preserved.`,
      nowMs: now,
    });
    await batch.commit();
    this.invalidateCache('publishers', 'sources');
    this.sourcesChangedSubject.next();
  }

  // ── Source Discovery, Testing & Management ────────────────────────────────

  async discoverSources(
    websiteUrl: string,
    respectRobotsTxt = true
  ): Promise<{ websiteUrl: string; robotsAllowed: boolean; sources: DiscoveredSourceDto[] }> {
    return this.fb.callWorker(
      '/v1/admin/news/sources/discover',
      { websiteUrl, respectRobotsTxt },
      'POST'
    );
  }

  async testSourceConnection(input: {
    feedUrl: string;
    sourceType?: PublisherSourceType;
    youtubeMode?: boolean;
    adapterConfig?: PublisherSourceAdapterConfig;
    respectRobotsTxt?: boolean;
  }): Promise<SourceTestResponse> {
    return this.fb.callWorker('/v1/admin/news/sources/test', input, 'POST');
  }

  async fetchSources(options: { forceRefresh?: boolean } = {}): Promise<PublisherSource[]> {
    return this.cachedRead(
      'sources',
      60_000,
      async () => {
        await requireStaffContext(this.fb);
        try {
          const res = await this.fb.callWorker<{ source: string; count: number; items: PublisherSource[] }>(
            '/v1/admin/news/d1/sources?limit=500',
            undefined,
            'GET'
          );
          if (Array.isArray(res?.items) && res.items.length > 0) {
            return res.items.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
          }
        } catch (err) {
          console.warn('[d1-read] fetchSources D1 read failed, falling back to Firestore:', err);
        }
        const snap = await getDocs(
          query(adminCollection(this.fb.db, 'publisherSources'), orderBy('updatedAt', 'desc'), limit(500))
        ).catch(() => getDocs(query(adminCollection(this.fb.db, 'publisherSources'), limit(500))));
        return snap.docs
          .map((d) => d.data() as PublisherSource)
          .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
      },
      Boolean(options.forceRefresh)
    );
  }

  async registerSource(input: {
    publisherId: string;
    sourceUrl: string;
    feedUrl: string;
    sourceType: PublisherSourceType;
    contentClassification: SourceContentClassification;
    contentTypes?: string[];
    title: string;
    description: string;
    syncFrequencyMinutes: number;
    autoSyncEnabled: boolean;
    isActive: boolean;
    discoveryStatus: PublisherSource['discoveryStatus'];
    lastError?: string | null;
    articleSampleCount?: number;
    overrideRobotsTxt?: boolean;
    adapterConfig?: PublisherSourceAdapterConfig;
  }): Promise<PublisherSource> {
    const staff = await requireStaffContext(this.fb, { requireAdmin: true });
    const publisherId = input.publisherId.trim();
    const pubRef = adminDoc(this.fb.db, 'publishers', publisherId);
    const [pubSnap, existingSourcesSnap] = await Promise.all([
      getDoc(pubRef),
      getDocs(
        query(
          adminCollection(this.fb.db, 'publisherSources'),
          where('publisherId', '==', publisherId),
          limit(100)
        )
      ),
    ]);
    if (!pubSnap.exists()) {
      throw new Error('Target publisher does not exist.');
    }
    const pub = pubSnap.data() as Publisher;
    const rawFeedInput = input.feedUrl.trim();
    const ytChannelId = extractYouTubeChannelIdFromInput(rawFeedInput);
    const feedUrl = assertSafeExternalHttpUrl(
      ytChannelId && !/feeds\/videos\.xml/i.test(rawFeedInput)
        ? buildYouTubeChannelFeedUrl(ytChannelId)
        : rawFeedInput
    );
    const sourceUrl = input.sourceUrl
      ? assertSafeExternalHttpUrl(input.sourceUrl)
      : ytChannelId
        ? buildYouTubeChannelUrl(ytChannelId)
        : feedUrl;
    const isPodcast =
      input.sourceType === 'podcast_rss' || input.contentClassification === 'podcast_audio';
    const isYouTube = /youtube\.com\/feeds\/videos\.xml/i.test(feedUrl);
    const contentTypes = Array.from(
      new Set(
        (input.contentTypes ?? [
          isPodcast ? 'podcast' : isYouTube || input.contentClassification === 'video' ? 'video' : 'news',
        ])
          .map((value) => value.trim())
          .filter(Boolean)
      )
    ).slice(0, 10);
    const classification: SourceContentClassification =
      input.contentClassification ?? (isPodcast ? 'podcast_audio' : isYouTube ? 'video' : 'news_article');
    const syncableSource = this.isSyncableSource(classification, contentTypes);

    const now = Date.now();
    const hash = await sha256HexBrowser(`${publisherId}::${feedUrl}`);
    const id = `src_${hash.slice(0, 18)}`;

    const discoveryStatus = input.discoveryStatus ?? 'confirmed';
    const isValidated = discoveryStatus === 'confirmed';

    const doc: PublisherSource = {
      id,
      publisherId,
      publisherName: pub.name,
      sourceUrl,
      feedUrl,
      sourceType: input.sourceType ?? 'rss',
      contentClassification: classification,
      contentTypes,
      verificationStatus: 'pending',
      verificationEvidenceUrl: null,
      title: (input.title || feedUrl).trim().slice(0, 160),
      description: (input.description || '').trim().slice(0, 500),
      discoveryStatus,
      isActive: isValidated && Boolean(input.isActive ?? true),
      autoSyncEnabled: isValidated && syncableSource && Boolean(input.autoSyncEnabled ?? true),
      syncFrequencyMinutes: Math.round(
        Math.min(43200, Math.max(5, Number(input.syncFrequencyMinutes ?? 1440)))
      ),
      robotsAllowed: true,
      ...(input.overrideRobotsTxt === true ? { overrideRobotsTxt: true } : {}),
      ...(input.adapterConfig ? { adapterConfig: input.adapterConfig } : {}),
      lastTestedAt: now,
      lastAttemptedSyncAt: null,
      lastSuccessfulSyncAt: null,
      nextSyncAt: now,
      consecutiveFailures: isValidated ? 0 : 1,
      backoffUntil: null,
      lastError: input.lastError ? input.lastError.slice(0, 500) : null,
      articleSampleCount: Math.max(0, Math.floor(input.articleSampleCount ?? 0)),
      createdAt: now,
      updatedAt: now,
    };

    const existingIds = new Set(existingSourcesSnap.docs.map((d) => d.id));
    const connectedSourcesCount = existingIds.has(id)
      ? existingSourcesSnap.size
      : existingSourcesSnap.size + 1;

    const batch = writeBatch(this.fb.db);
    batch.set(adminDoc(this.fb.db, 'publisherSources', id), doc);
    batch.set(pubRef, {
      ...pub,
      connectedSourcesCount,
      rssFeedUrl: doc.isActive ? doc.feedUrl : pub.rssFeedUrl,
      updatedAt: now,
    });
    addPublisherAuditLogToBatch(batch, this.fb.db, {
      staff,
      action: 'source_connected',
      targetType: 'source',
      targetId: id,
      publisherId,
      details: `Connected ${doc.sourceType} (${contentTypes.join(', ')} / ${doc.contentClassification}): ${doc.feedUrl}`,
      nowMs: now,
    });
    await batch.commit();
    this.invalidateCache('publishers', 'sources');
    this.sourcesChangedSubject.next();
    return doc;
  }

  private isSyncableSource(
    contentClassification: SourceContentClassification,
    contentTypes?: string[]
  ): boolean {
    const syncableClass =
      contentClassification === 'news_article' || contentClassification === 'video';
    return (
      syncableClass &&
      (!contentTypes ||
        contentTypes.length === 0 ||
        contentTypes.every(
          (t) =>
            t === 'news' ||
            t === 'video' ||
            t === 'public_alert' ||
            t === 'government_notice'
        ))
    );
  }

  async updateSource(
    sourceId: string,
    patch: {
      publisherId?: string;
      sourceUrl?: string;
      feedUrl?: string;
      sourceType?: PublisherSourceType;
      contentClassification?: SourceContentClassification;
      contentTypes?: string[];
      description?: string;
      verificationStatus?: PublisherVerificationStatus;
      verificationEvidenceUrl?: string | null;
      discoveryStatus?: PublisherSource['discoveryStatus'];
      lastTestedAt?: number | null;
      lastError?: string | null;
      consecutiveFailures?: number;
      articleSampleCount?: number;
      isActive?: boolean;
      autoSyncEnabled?: boolean;
      syncFrequencyMinutes?: number;
      title?: string;
      overrideRobotsTxt?: boolean;
      adapterConfig?: PublisherSourceAdapterConfig | null;
    }
  ): Promise<PublisherSource> {
    const staff = await requireStaffContext(this.fb, { requireAdmin: true });
    const srcRef = adminDoc(this.fb.db, 'publisherSources', sourceId);
    const snap = await getDoc(srcRef);
    if (!snap.exists()) {
      throw new Error('Source not found.');
    }
    const source = snap.data() as PublisherSource;

    const nextPublisherId = patch.publisherId?.trim() || source.publisherId;
    let nextPublisherName = source.publisherName;
    let nextPubDoc: Publisher | null = null;
    let prevPubDoc: Publisher | null = null;
    let prevSiblingCount = 0;
    let nextSiblingCount = 0;

    if (nextPublisherId !== source.publisherId) {
      const [nextPubSnap, prevPubSnap, nextSiblingsSnap, prevSiblingsSnap] = await Promise.all([
        getDoc(adminDoc(this.fb.db, 'publishers', nextPublisherId)),
        getDoc(adminDoc(this.fb.db, 'publishers', source.publisherId)),
        getDocs(
          query(
            adminCollection(this.fb.db, 'publisherSources'),
            where('publisherId', '==', nextPublisherId),
            limit(100)
          )
        ),
        getDocs(
          query(
            adminCollection(this.fb.db, 'publisherSources'),
            where('publisherId', '==', source.publisherId),
            limit(100)
          )
        ),
      ]);
      if (!nextPubSnap.exists()) {
        throw new Error('Target publisher does not exist.');
      }
      nextPubDoc = nextPubSnap.data() as Publisher;
      nextPublisherName = nextPubDoc.name;
      nextSiblingCount = nextSiblingsSnap.docs.filter((d) => d.id !== sourceId).length + 1;
      if (prevPubSnap.exists()) {
        prevPubDoc = prevPubSnap.data() as Publisher;
        prevSiblingCount = prevSiblingsSnap.docs.filter((d) => d.id !== sourceId).length;
      }
    }

    const nextFeedUrl =
      patch.feedUrl !== undefined ? assertSafeExternalHttpUrl(patch.feedUrl) : source.feedUrl;
    const nextSourceUrl =
      patch.sourceUrl !== undefined
        ? patch.sourceUrl.trim()
          ? assertSafeExternalHttpUrl(patch.sourceUrl)
          : nextFeedUrl
        : source.sourceUrl;
    const nextSourceType = patch.sourceType ?? source.sourceType;
    const nextClassification = patch.contentClassification ?? source.contentClassification;
    const nextContentTypes =
      patch.contentTypes !== undefined
        ? Array.from(new Set(patch.contentTypes.map((v) => v.trim()).filter(Boolean))).slice(0, 10)
        : source.contentTypes;

    if (patch.title !== undefined && !patch.title.trim()) {
      throw new Error('Source title cannot be empty.');
    }
    const nextTitle =
      patch.title !== undefined ? patch.title.trim().slice(0, 160) : source.title;
    const nextDescription =
      patch.description !== undefined ? patch.description.trim().slice(0, 500) : source.description;
    const nextEvidenceUrl =
      patch.verificationEvidenceUrl !== undefined
        ? patch.verificationEvidenceUrl?.trim()
          ? assertSafeExternalHttpUrl(patch.verificationEvidenceUrl)
          : null
        : source.verificationEvidenceUrl;

    const syncableSource = this.isSyncableSource(nextClassification, nextContentTypes);
    if (!syncableSource && patch.autoSyncEnabled === true) {
      throw new Error(
        'Only written news, government notice, and public alert sources can be enabled for automated sync.'
      );
    }

    const nextAutoSync = syncableSource
      ? typeof patch.autoSyncEnabled === 'boolean'
        ? patch.autoSyncEnabled
        : source.autoSyncEnabled
      : false;

    const { adapterConfig: existingAdapter, overrideRobotsTxt: existingOverride, ...baseSource } = source;
    const nextOverrideRobotsTxt =
      typeof patch.overrideRobotsTxt === 'boolean' ? patch.overrideRobotsTxt : existingOverride;
    const nextAdapter =
      patch.adapterConfig === null
        ? undefined
        : patch.adapterConfig !== undefined
          ? patch.adapterConfig
          : nextSourceType === 'api'
            ? existingAdapter
            : undefined;

    const nextDiscoveryStatus = patch.discoveryStatus ?? source.discoveryStatus;
    const isConfirmed = nextDiscoveryStatus === 'confirmed';
    const nextIsActive = isConfirmed
      ? typeof patch.isActive === 'boolean'
        ? patch.isActive
        : source.isActive
      : false;
    const finalAutoSync = isConfirmed ? nextAutoSync : false;

    const now = Date.now();
    const updated: PublisherSource = {
      ...baseSource,
      publisherId: nextPublisherId,
      ...(nextPublisherName ? { publisherName: nextPublisherName } : {}),
      sourceUrl: nextSourceUrl,
      feedUrl: nextFeedUrl,
      sourceType: nextSourceType,
      contentClassification: nextClassification,
      ...(nextContentTypes !== undefined ? { contentTypes: nextContentTypes } : {}),
      ...(patch.verificationStatus !== undefined
        ? { verificationStatus: patch.verificationStatus }
        : {}),
      ...(nextEvidenceUrl !== undefined ? { verificationEvidenceUrl: nextEvidenceUrl } : {}),
      discoveryStatus: nextDiscoveryStatus,
      ...(patch.lastTestedAt !== undefined ? { lastTestedAt: patch.lastTestedAt } : {}),
      ...(patch.lastError !== undefined
        ? { lastError: patch.lastError ? patch.lastError.slice(0, 500) : null }
        : {}),
      ...(patch.consecutiveFailures !== undefined
        ? { consecutiveFailures: Math.max(0, Math.floor(patch.consecutiveFailures)) }
        : {}),
      ...(patch.articleSampleCount !== undefined
        ? { articleSampleCount: Math.max(0, Math.floor(patch.articleSampleCount)) }
        : {}),
      title: nextTitle,
      description: nextDescription,
      updatedAt: now,
      isActive: nextIsActive,
      autoSyncEnabled: finalAutoSync,
      syncFrequencyMinutes:
        typeof patch.syncFrequencyMinutes === 'number'
          ? Math.round(Math.min(43200, Math.max(5, patch.syncFrequencyMinutes)))
          : Math.round(source.syncFrequencyMinutes),
      ...(nextOverrideRobotsTxt === true ? { overrideRobotsTxt: true } : {}),
      ...(nextAdapter ? { adapterConfig: nextAdapter } : {}),
    };

    const batch = writeBatch(this.fb.db);
    batch.set(srcRef, updated);
    if (nextPubDoc) {
      batch.set(adminDoc(this.fb.db, 'publishers', nextPublisherId), {
        ...nextPubDoc,
        connectedSourcesCount: nextSiblingCount,
        ...(updated.isActive ? { rssFeedUrl: updated.feedUrl } : {}),
        updatedAt: now,
      });
    }
    if (prevPubDoc) {
      batch.set(adminDoc(this.fb.db, 'publishers', source.publisherId), {
        ...prevPubDoc,
        connectedSourcesCount: prevSiblingCount,
        updatedAt: now,
      });
    }
    addPublisherAuditLogToBatch(batch, this.fb.db, {
      staff,
      action: 'source_updated',
      targetType: 'source',
      targetId: sourceId,
      publisherId: nextPublisherId,
      details: `Updated source configuration (${updated.feedUrl})`,
      nowMs: now,
    });
    await batch.commit();
    this.invalidateCache('publishers', 'sources');
    this.sourcesChangedSubject.next();
    return updated;
  }

  async deleteSource(sourceId: string): Promise<void> {
    const staff = await requireStaffContext(this.fb, { requireAdmin: true });
    const srcRef = adminDoc(this.fb.db, 'publisherSources', sourceId);
    const snap = await getDoc(srcRef);
    if (!snap.exists()) {
      throw new Error('Source not found.');
    }
    const source = snap.data() as PublisherSource;
    const now = Date.now();

    // Delete the source document directly so audit log or publisher metadata rule quirks cannot roll back deletion.
    await deleteDoc(srcRef);

    try {
      const pubRef = adminDoc(this.fb.db, 'publishers', source.publisherId);
      const [pubSnap, pubSourcesSnap] = await Promise.all([
        getDoc(pubRef),
        getDocs(
          query(
            adminCollection(this.fb.db, 'publisherSources'),
            where('publisherId', '==', source.publisherId),
            limit(500)
          )
        ),
      ]);
      if (pubSnap.exists()) {
        const pub = pubSnap.data() as Publisher;
        const remainingSources = pubSourcesSnap.docs
          .filter((d) => d.id !== sourceId)
          .map((d) => d.data() as PublisherSource);
        const nextActiveFeed =
          remainingSources.find((s) => s.isActive)?.feedUrl ?? remainingSources[0]?.feedUrl ?? null;
        const currentFeedExists =
          Boolean(pub.rssFeedUrl) && remainingSources.some((s) => s.feedUrl === pub.rssFeedUrl);
        await updateDoc(pubRef, {
          connectedSourcesCount: remainingSources.length,
          ...(pub.rssFeedUrl === source.feedUrl || !currentFeedExists
            ? { rssFeedUrl: nextActiveFeed }
            : {}),
          updatedAt: now,
        });
      }
    } catch {
      // Non-blocking: source deletion is already committed; stale publisher metadata must not fail the action.
    }

    try {
      const notifSnap = await getDocs(
        query(
          adminCollection(this.fb.db, 'publisherNotifications'),
          where('sourceId', '==', sourceId),
          limit(100)
        )
      );
      if (!notifSnap.empty) {
        const notifBatch = writeBatch(this.fb.db);
        for (const notifDoc of notifSnap.docs) {
          notifBatch.delete(notifDoc.ref);
        }
        await notifBatch.commit();
      }
    } catch {
      // Non-blocking notification cleanup.
    }

    try {
      const auditBatch = writeBatch(this.fb.db);
      addPublisherAuditLogToBatch(auditBatch, this.fb.db, {
        staff,
        action: 'source_deleted',
        targetType: 'source',
        targetId: sourceId,
        publisherId: source.publisherId,
        details: `Deleted source "${source.title}" (${source.feedUrl})`,
        nowMs: now,
      });
      await auditBatch.commit();
    } catch {
      // Non-blocking audit log write.
    }

    this.invalidateCache('publishers', 'sources');
    this.sourcesChangedSubject.next();
  }

  async syncSourceNow(sourceId: string): Promise<{
    logId: string;
    discovered: number;
    imported: number;
    published: number;
    queued: number;
    duplicates: number;
    errors: string[];
  }> {
    const existing = this.syncSourceInFlight.get(sourceId);
    if (existing) {
      return existing;
    }
    const promise = (async () => {
      try {
        const res = await this.fb.callWorker<{
          logId: string;
          discovered: number;
          imported: number;
          published: number;
          queued: number;
          duplicates: number;
          errors: string[];
        }>(
          `/v1/admin/news/sources/${encodeURIComponent(sourceId)}/sync`,
          {},
          'POST'
        );
        this.invalidateCache('publishers', 'sources');
        return res;
      } finally {
        this.syncSourceInFlight.delete(sourceId);
      }
    })();
    this.syncSourceInFlight.set(sourceId, promise);
    return promise;
  }

  async syncAllDueSources(): Promise<{
    skippedReason?: string;
    sourcesChecked: number;
    sourcesSynced: number;
    totalPublished: number;
    totalQueued: number;
  }> {
    if (this.syncDueInFlight) {
      return this.syncDueInFlight;
    }
    this.syncDueInFlight = (async () => {
      try {
        const res = await this.fb.callWorker<{
          skippedReason?: string;
          sourcesChecked: number;
          sourcesSynced: number;
          totalPublished: number;
          totalQueued: number;
        }>('/v1/admin/news/sync-due', {}, 'POST');
        this.invalidateCache('publishers', 'sources');
        return res;
      } finally {
        this.syncDueInFlight = null;
      }
    })();
    return this.syncDueInFlight;
  }

  // ── Articles: Manual URL, Queue & Published News ──────────────────────────

  async submitManualArticleUrl(input: {
    publisherId: string;
    articleUrl: string;
    categoryOverride?: NewsCategory;
    localityIds?: string[];
  }): Promise<NewsArticle> {
    const res = await this.fb.callWorker<{ article: NewsArticle }>(
      '/v1/admin/news/articles/manual-url',
      input,
      'POST'
    );
    return res.article;
  }

  /**
   * Updates news retention (`expiresAt = null` pins indefinitely; timestamp sets auto-archive date).
   * Re-activates expired/archived articles when pinned or extended into the future.
   */
  async updateNewsRetention(
    article: NewsArticle,
    expiresAt: number | null
  ): Promise<void> {
    await requireStaffContext(this.fb);
    const now = Date.now();
    const shouldBeLive = expiresAt === null || expiresAt > now;

    const newsRef = adminDoc(this.fb.db, 'news', article.id);
    const newsSnap = await getDoc(newsRef).catch(() => null);
    if (newsSnap?.exists()) {
      await updateDoc(newsRef, {
        expiresAt,
        ...(shouldBeLive ? { status: 'published', isWithdrawn: false } : {}),
        updatedAt: now,
      });
    }

    await updateDoc(adminDoc(this.fb.db, 'newsArticles', article.id), {
      expiresAt,
      ...(shouldBeLive ? { publishingStatus: 'published', isWithdrawn: false } : {}),
      updatedAt: now,
    });

    await this.adminData
      .writeAuditLog(
        expiresAt === null ? 'news_pinned' : 'news_retention_updated',
        'news',
        article.id,
        expiresAt === null
          ? `Pinned "${article.title}" (no auto-expiry)`
          : `Set retention expiry for "${article.title}" to ${new Date(expiresAt).toISOString()}`
      )
      .catch(() => undefined);
  }

  private async fetchAllD1NewsPages<T>(path: string, maxTotal = 1000): Promise<T[]> {
    const pageSize = 500;
    const all: T[] = [];
    let offset = 0;
    while (all.length < maxTotal) {
      const sep = path.includes('?') ? '&' : '?';
      const res = await this.fb.callWorker<{
        source: string;
        count: number;
        hasMore?: boolean;
        items: T[];
      }>(`${path}${sep}limit=${pageSize}&offset=${offset}`, undefined, 'GET');
      if (!Array.isArray(res?.items) || res.items.length === 0) break;
      all.push(...res.items);
      if (!res.hasMore && res.items.length < pageSize) break;
      offset += res.items.length;
    }
    return all.slice(0, maxTotal);
  }

  async fetchArticles(maxItems = 600): Promise<NewsArticle[]> {
    await requireStaffContext(this.fb);
    try {
      const items = await this.fetchAllD1NewsPages<NewsArticle>(
        '/v1/admin/news/d1/articles',
        maxItems
      );
      if (items.length > 0) {
        return items.sort((a, b) => (b.importedAt ?? 0) - (a.importedAt ?? 0));
      }
    } catch (err) {
      console.warn('[d1-read] fetchArticles D1 read failed, falling back to Firestore:', err);
    }
    const snap = await getDocs(
      query(adminCollection(this.fb.db, 'newsArticles'), orderBy('importedAt', 'desc'), limit(maxItems))
    ).catch(() => getDocs(query(adminCollection(this.fb.db, 'newsArticles'), limit(maxItems))));
    return snap.docs
      .map((d) => d.data() as NewsArticle)
      .sort((a, b) => (b.importedAt ?? 0) - (a.importedAt ?? 0));
  }

  /**
   * Fetches all non-published queue articles directly by `publishingStatus` so older
   * queued/draft items are never hidden behind newer published articles (and saves reads).
   */
  async fetchQueueArticles(maxPerStatus = 250): Promise<NewsArticle[]> {
    await requireStaffContext(this.fb);
    const statuses = ['queued', 'imported_draft', 'rejected', 'duplicate', 'archived'] as const;
    // Read all pages from D1 first so Editorial Queue always matches Admin Overview's D1 counts (0 Firestore reads)
    try {
      const byId = new Map<string, NewsArticle>();
      const pages = await Promise.all(
        statuses.map((status) =>
          this.fb.callWorker<{ source: string; count: number; items: NewsArticle[] }>(
            `/v1/admin/news/d1/articles?status=${status}&limit=${Math.min(500, maxPerStatus)}`,
            undefined,
            'GET'
          )
        )
      );
      for (const res of pages) {
        for (const item of res?.items ?? []) {
          if (item?.id) byId.set(item.id, item);
        }
      }
      if (byId.size > 0) {
        return [...byId.values()].sort((a, b) => (b.importedAt ?? 0) - (a.importedAt ?? 0));
      }
    } catch (err) {
      console.warn('[d1-read] fetchQueueArticles D1 read failed, falling back to Firestore:', err);
    }

    const col = adminCollection(this.fb.db, 'newsArticles');
    const statusList = ['queued', 'imported_draft', 'rejected', 'duplicate', 'archived'] as const;
    const snaps = await Promise.all(
      statusList.map((status) =>
        getDocs(query(col, where('publishingStatus', '==', status), limit(maxPerStatus)))
      )
    );
    const byId = new Map<string, NewsArticle>();
    for (const snap of snaps) {
      for (const d of snap.docs) {
        const item = d.data() as NewsArticle;
        if (item?.id) byId.set(item.id, item);
      }
    }
    return [...byId.values()].sort((a, b) => (b.importedAt ?? 0) - (a.importedAt ?? 0));
  }

  private async adjustPublisherArticleCounts(
    deltasByPublisher: Map<string, { importedDelta?: number; publishedDelta?: number }>,
    nowMs: number
  ): Promise<void> {
    for (const [publisherId, delta] of deltasByPublisher.entries()) {
      if (!publisherId || (!delta.importedDelta && !delta.publishedDelta)) continue;
      try {
        const pubRef = adminDoc(this.fb.db, 'publishers', publisherId);
        const pubSnap = await getDoc(pubRef);
        if (!pubSnap.exists()) continue;
        const pub = pubSnap.data() as Publisher;
        await updateDoc(pubRef, {
          ...(delta.importedDelta
            ? {
                importedArticleCount: Math.max(
                  0,
                  (pub.importedArticleCount ?? 0) + delta.importedDelta
                ),
              }
            : {}),
          ...(delta.publishedDelta
            ? {
                publishedArticleCount: Math.max(
                  0,
                  (pub.publishedArticleCount ?? 0) + delta.publishedDelta
                ),
              }
            : {}),
          updatedAt: nowMs,
        });
      } catch {
        // Non-blocking: moderators may lack publisher update permission, and UI computes live counts.
      }
    }
  }

  private readonly seedById = new Map(GOA_LOCALITIES_SEED.map((loc) => [loc.id, loc]));

  private resolvePublicNewsLabel(
    article: Pick<NewsArticle, 'publisherVerified' | 'publishingStatus' | 'reviewRequired' | 'categoryId'>,
    publisherType?: string | null
  ): NewsItem['label'] {
    const pubType = (publisherType ?? '').trim().toLowerCase();
    const isTrustedOrPublished =
      article.publisherVerified ||
      (article.publishingStatus === 'published' && article.reviewRequired === false);
    if (article.categoryId === 'global_emergency' && isTrustedOrPublished) {
      return 'global_advisory';
    }
    if (
      pubType === 'government_department' ||
      pubType === 'local_authority' ||
      pubType === 'official'
    ) {
      return 'official_update';
    }
    if (isTrustedOrPublished) {
      return 'verified_news';
    }
    return 'under_review';
  }

  private buildPublicNewsItemFromArticle(
    article: NewsArticle,
    statusOverride?: 'published' | 'corrected',
    publisherType?: string | null
  ): NewsItem {
    const rawLocId = article.localityIds[0] ?? 'loc_in_ga';
    const canonicalId = resolveCanonicalLocalityId(rawLocId);
    const seedLoc =
      this.seedById.get(canonicalId) ??
      this.seedById.get(rawLocId) ??
      this.seedById.get('loc_in_ga')!;
    const snapshot = buildLocalitySnapshot(seedLoc, this.seedById);

    return {
      id: article.id,
      headline: article.title.slice(0, 160),
      excerpt: (article.description || article.title).slice(0, 500),
      category: article.categoryId,
      categoryLabel: formatNewsCategoryLabel(article.categoryId, article.categoryLabel),
      label: this.resolvePublicNewsLabel(article, publisherType),
      sourceType: 'publisher',
      publisherId: article.publisherId,
      publisherSnapshot: {
        name: article.publisherName,
        logoUrl: article.publisherLogoUrl ?? null,
        isVerified: article.publisherVerified,
      },
      authorId: `publisher:${article.publisherId}`,
      sourceName: article.publisherName,
      sourceUrl: article.originalUrl,
      canonicalUrl: article.canonicalUrl,
      thumbnailUrl: article.thumbnailUrl ?? null,
      imageRightsStatus: article.imageRightsStatus,
      localityId: seedLoc.id,
      localityAncestors: [...seedLoc.ancestors],
      localitySnapshot: snapshot,
      sourcePublishedAt: article.originalPublishedAt,
      ingestedAt: article.importedAt,
      ...(article.expiresAt !== undefined ? { expiresAt: article.expiresAt } : {}),
      status: statusOverride ?? 'published',
      isWithdrawn: article.isWithdrawn,
      engagement: {
        likeCount: 0,
        commentCount: 0,
        shareCount: 0,
        bookmarkCount: 0,
      },
      createdAt: article.publishedAt ?? article.importedAt,
      updatedAt: article.updatedAt,
    };
  }

  async decideArticle(
    articleId: string,
    payload: {
      action:
        | 'approve_publish'
        | 'reject'
        | 'ignore'
        | 'mark_duplicate'
        | 'unpublish'
        | 'archive'
        | 'withdraw'
        | 'correct'
        | 'edit_metadata'
        | 'flag_source';
      title?: string;
      description?: string;
      categoryId?: NewsCategory;
      categoryLabel?: string;
      localityIds?: string[];
      expiresAt?: number | null;
      note?: string;
      duplicateOfArticleId?: string;
    }
  ): Promise<NewsArticle> {
    const snap = await getDoc(adminDoc(this.fb.db, 'newsArticles', articleId));
    if (!snap.exists()) {
      throw new Error(`Article "${articleId}" not found.`);
    }
    const existing = snap.data() as NewsArticle;
    const staffRole = await this.fb.getCurrentStaffRole(false);
    const actorUid = this.fb.auth.currentUser?.uid ?? 'admin';
    const actorRole: 'admin' | 'moderator' = staffRole === 'admin' ? 'admin' : 'moderator';
    const now = Date.now();

    if (payload.title !== undefined && payload.title.trim().length > 0 && payload.title.trim().length < 3) {
      throw new Error('Headline must be at least 3 characters.');
    }
    const nextTitle = payload.title?.trim() ? payload.title.trim().slice(0, 180) : existing.title;
    const nextDesc =
      typeof payload.description === 'string'
        ? payload.description.trim().slice(0, 500)
        : existing.description;
    const nextCategoryId = payload.categoryId ?? existing.categoryId;
    const nextCategoryLabel = formatNewsCategoryLabel(
      nextCategoryId,
      payload.categoryLabel?.trim() || existing.categoryLabel
    );
    const nextLocalityIds =
      Array.isArray(payload.localityIds) && payload.localityIds.length > 0
        ? payload.localityIds
        : existing.localityIds;

    let publishingStatus = existing.publishingStatus;
    let reviewRequired = existing.reviewRequired;
    let isWithdrawn = existing.isWithdrawn;
    let publishedAt = existing.publishedAt;
    let rejectionReason = existing.rejectionReason;
    let duplicateOf = existing.duplicateOfArticleId ?? null;
    let validationStatus = existing.validationStatus;

    if (payload.action === 'approve_publish') {
      publishingStatus = 'published';
      reviewRequired = false;
      isWithdrawn = false;
      publishedAt = publishedAt ?? now;
      rejectionReason = null;
      validationStatus = 'valid';
    } else if (payload.action === 'reject') {
      publishingStatus = 'rejected';
      reviewRequired = false;
      rejectionReason = payload.note?.trim() || 'Rejected by moderator';
    } else if (payload.action === 'ignore') {
      publishingStatus = 'archived';
      reviewRequired = false;
    } else if (payload.action === 'mark_duplicate') {
      publishingStatus = 'duplicate';
      validationStatus = 'duplicate';
      reviewRequired = false;
      duplicateOf = payload.duplicateOfArticleId ?? null;
    } else if (payload.action === 'unpublish') {
      publishingStatus = 'unpublished';
    } else if (payload.action === 'archive') {
      publishingStatus = 'archived';
    } else if (payload.action === 'withdraw') {
      publishingStatus = 'withdrawn';
      isWithdrawn = true;
    } else if (payload.action === 'correct') {
      publishingStatus = 'published';
      isWithdrawn = false;
    }

    const updated: NewsArticle = {
      ...existing,
      title: nextTitle,
      description: nextDesc,
      categoryId: nextCategoryId,
      categoryLabel: nextCategoryLabel,
      localityIds: nextLocalityIds,
      publishingStatus,
      reviewRequired,
      isWithdrawn,
      publishedAt,
      expiresAt:
        payload.expiresAt !== undefined
          ? payload.expiresAt
          : existing.expiresAt ?? null,
      rejectionReason,
      duplicateOfArticleId: duplicateOf,
      validationStatus,
      ...(['correct', 'edit_metadata'].includes(payload.action)
        ? { revisionCount: (existing.revisionCount ?? 0) + 1 }
        : {}),
      updatedAt: now,
    };

    const batch = writeBatch(this.fb.db);
    batch.set(adminDoc(this.fb.db, 'newsArticles', articleId), updated);

    if (
      (updated.publishingStatus === 'published' && !updated.isWithdrawn) ||
      payload.action === 'approve_publish'
    ) {
      const [existingNewsSnap, pubSnap] = await Promise.all([
        getDoc(adminDoc(this.fb.db, 'news', articleId)),
        existing.publisherId
          ? getDoc(adminDoc(this.fb.db, 'publishers', existing.publisherId)).catch(() => null)
          : Promise.resolve(null),
      ]);
      const existingNewsData = existingNewsSnap.exists()
        ? (existingNewsSnap.data() as Partial<NewsItem>)
        : null;
      const pubType = pubSnap && pubSnap.exists() ? (pubSnap.data() as Publisher).type : null;
      const publicNews = this.buildPublicNewsItemFromArticle(
        updated,
        payload.action === 'correct' ? 'corrected' : 'published',
        pubType
      );
      if (existingNewsData) {
        if (existingNewsData.createdAt !== undefined) {
          publicNews.createdAt = existingNewsData.createdAt;
        }
        if (existingNewsData.engagement) {
          publicNews.engagement = existingNewsData.engagement;
        }
      }
      batch.set(adminDoc(this.fb.db, 'news', articleId), publicNews);
    } else if (
      payload.action === 'unpublish' ||
      payload.action === 'archive' ||
      payload.action === 'withdraw' ||
      payload.action === 'reject' ||
      payload.action === 'mark_duplicate'
    ) {
      const existingNewsSnap = await getDoc(adminDoc(this.fb.db, 'news', articleId)).catch(() => null);
      if (existingNewsSnap?.exists()) {
        const existingNewsData = existingNewsSnap.data() as Partial<NewsItem>;
        const removedNews = this.buildPublicNewsItemFromArticle(updated);
        removedNews.status = 'removed';
        removedNews.isWithdrawn = updated.isWithdrawn;
        if (existingNewsData.createdAt !== undefined) {
          removedNews.createdAt = existingNewsData.createdAt;
        }
        if (existingNewsData.engagement) {
          removedNews.engagement = existingNewsData.engagement;
        }
        batch.set(adminDoc(this.fb.db, 'news', articleId), removedNews);
      }
      if (existing.originalUrl) {
        const sameUrlSnap = await getDocs(
          query(
            adminCollection(this.fb.db, 'news'),
            where('sourceUrl', '==', existing.originalUrl),
            limit(10)
          )
        ).catch(() => null);
        for (const dupDoc of sameUrlSnap?.docs ?? []) {
          if (dupDoc.id === articleId) continue;
          const dupData = dupDoc.data() as Partial<NewsItem>;
          if (dupData.status === 'published' || dupData.status === 'corrected') {
            batch.update(adminDoc(this.fb.db, 'news', dupDoc.id), {
              status: 'removed',
              isWithdrawn: updated.isWithdrawn,
              updatedAt: now,
            });
          }
        }
      }
      const linkedAlertId = getDeterministicPublisherAlertId(articleId);
      const linkedAlertSnap = await getDoc(
        adminDoc(this.fb.db, 'localityAlerts', linkedAlertId)
      ).catch(() => null);
      if (linkedAlertSnap?.exists() && (linkedAlertSnap.data() as LocalityAlert).active) {
        batch.update(adminDoc(this.fb.db, 'localityAlerts', linkedAlertId), { active: false });
      }
      const linkedEventId = getDeterministicPublisherEventId(articleId);
      const linkedEventSnap = await getDoc(
        adminDoc(this.fb.db, 'events', linkedEventId)
      ).catch(() => null);
      const linkedEventStatus = linkedEventSnap?.exists()
        ? (linkedEventSnap.data() as Partial<EventItem>).status
        : null;
      if (linkedEventStatus === 'upcoming' || linkedEventStatus === 'ongoing') {
        batch.update(adminDoc(this.fb.db, 'events', linkedEventId), {
          status: 'cancelled',
          updatedAt: now,
        });
      }
    }

    if (payload.action === 'correct') {
      const corrId = `corr_${now}`;
      const rawNote = payload.note?.trim() ?? '';
      const summary =
        rawNote.length >= 3
          ? rawNote.slice(0, 500)
          : rawNote.length > 0
            ? `Correction: ${rawNote}`.slice(0, 500)
            : 'Editorial metadata correction';
      batch.set(adminDoc(this.fb.db, 'news', articleId, 'corrections', corrId), {
        id: corrId,
        summary,
        ...(updated.title !== existing.title
          ? { previousHeadline: existing.title.slice(0, 180) }
          : {}),
        correctedBy: actorUid,
        correctedAt: now,
      });
    }

    const auditId = `paud_${now}_${Math.random().toString(36).slice(2, 7)}`;
    batch.set(adminDoc(this.fb.db, 'publisherAuditLogs', auditId), {
      id: auditId,
      actorId: actorUid,
      actorRole,
      action: `article_${payload.action}`,
      targetType: 'article',
      targetId: articleId,
      publisherId: existing.publisherId,
      details: `${payload.action}: ${updated.title}${payload.note ? ` (${payload.note})` : ''}`.slice(0, 480),
      createdAt: now,
    });

    await batch.commit();
    const wasPublished = existing.publishingStatus === 'published' && !existing.isWithdrawn;
    const isNowPublished = updated.publishingStatus === 'published' && !updated.isWithdrawn;
    if (wasPublished !== isNowPublished && existing.publisherId) {
      await this.adjustPublisherArticleCounts(
        new Map([[existing.publisherId, { publishedDelta: isNowPublished ? 1 : -1 }]]),
        now
      );
      this.invalidateCache('publishers');
    }
    this.store?.dispatch(WebCacheActions.invalidateFeedCaches());
    return updated;
  }

  async fetchPublisherLinkedAlerts(): Promise<Record<string, LocalityAlert>> {
    await requireStaffContext(this.fb);
    const snap = await getDocs(
      query(adminCollection(this.fb.db, 'localityAlerts'), orderBy('createdAt', 'desc'), limit(120))
    ).catch(() => getDocs(query(adminCollection(this.fb.db, 'localityAlerts'), limit(120))));
    const out: Record<string, LocalityAlert> = {};
    for (const d of snap.docs) {
      const alert = { id: d.id, ...(d.data() as Omit<LocalityAlert, 'id'>) };
      out[alert.id] = alert;
    }
    return out;
  }

  async publishArticleAsAlert(
    articleId: string,
    payload: {
      approveArticle?: boolean;
      title?: string;
      body?: string;
      severity: AlertSeverity;
      localityId: string;
      expiresAt: number | null;
      newsExpiresAt?: number | null;
      note?: string;
    }
  ): Promise<{ alert: LocalityAlert; article: NewsArticle }> {
    const staff = await requireStaffContext(this.fb);
    const artSnap = await getDoc(adminDoc(this.fb.db, 'newsArticles', articleId));
    if (!artSnap.exists()) {
      throw new Error(`Article "${articleId}" not found.`);
    }
    const existing = artSnap.data() as NewsArticle;
    const now = Date.now();
    const canonicalLocId = resolveCanonicalLocalityId(payload.localityId || existing.localityIds[0] || 'loc_in_ga');
    const node = this.seedById.get(canonicalLocId) ?? this.seedById.get('loc_in_ga')!;
    const snapshot = buildLocalitySnapshot(node, this.seedById);
    const alertId = getDeterministicPublisherAlertId(articleId);

    const alert = buildLocalityAlertFromNewsInput({
      alertId,
      title: payload.title?.trim() || existing.title,
      body: payload.body?.trim() || existing.description || existing.title,
      publisherName: existing.publisherName,
      severity: payload.severity,
      localityNode: node,
      snapshot,
      expiresAt: payload.expiresAt ?? null,
      createdBy: staff.uid,
      nowMs: now,
    });

    let updatedArticle: NewsArticle = existing;
    const batch = writeBatch(this.fb.db);
    batch.set(adminDoc(this.fb.db, 'localityAlerts', alert.id), alert);

    const shouldPublishNews = Boolean(payload.approveArticle) || existing.publishingStatus === 'published';
    if (shouldPublishNews || payload.newsExpiresAt !== undefined) {
      updatedArticle = {
        ...existing,
        ...(payload.approveArticle
          ? {
              publishingStatus: 'published',
              reviewRequired: false,
              isWithdrawn: false,
              publishedAt: existing.publishedAt ?? now,
              rejectionReason: null,
              validationStatus: 'valid',
            }
          : {}),
        ...(payload.newsExpiresAt !== undefined ? { expiresAt: payload.newsExpiresAt } : {}),
        updatedAt: now,
      };
      batch.set(adminDoc(this.fb.db, 'newsArticles', articleId), updatedArticle);

      if (updatedArticle.publishingStatus === 'published' && !updatedArticle.isWithdrawn) {
        const existingNewsSnap = await getDoc(adminDoc(this.fb.db, 'news', articleId));
        const existingNewsData = existingNewsSnap.exists()
          ? (existingNewsSnap.data() as Partial<NewsItem>)
          : null;
        const publicNews = this.buildPublicNewsItemFromArticle(updatedArticle);
        if (existingNewsData) {
          if (existingNewsData.createdAt !== undefined) {
            publicNews.createdAt = existingNewsData.createdAt;
          }
          if (existingNewsData.engagement) {
            publicNews.engagement = existingNewsData.engagement;
          }
        }
        batch.set(adminDoc(this.fb.db, 'news', articleId), publicNews);
      }
    }

    addPublisherAuditLogToBatch(batch, this.fb.db, {
      staff,
      action: 'article_alert_published',
      targetType: 'article',
      targetId: articleId,
      publisherId: existing.publisherId,
      details: `Published alert "${alert.title}" (${alert.severity}${alert.expiresAt ? `, expires=${alert.expiresAt}` : ''}). ${payload.note ?? ''}`.trim(),
      nowMs: now,
    });
    await batch.commit();
    const wasPublished = existing.publishingStatus === 'published' && !existing.isWithdrawn;
    const isNowPublished =
      updatedArticle.publishingStatus === 'published' && !updatedArticle.isWithdrawn;
    if (wasPublished !== isNowPublished && existing.publisherId) {
      await this.adjustPublisherArticleCounts(
        new Map([[existing.publisherId, { publishedDelta: isNowPublished ? 1 : -1 }]]),
        now
      );
    }
    this.store?.dispatch(WebCacheActions.invalidateFeedCaches());

    return { alert, article: updatedArticle };
  }

  async deactivateArticleAlert(articleId: string): Promise<LocalityAlert | null> {
    const staff = await requireStaffContext(this.fb);
    const alertId = getDeterministicPublisherAlertId(articleId);
    const alertRef = adminDoc(this.fb.db, 'localityAlerts', alertId);
    const snap = await getDoc(alertRef);
    if (!snap.exists()) return null;
    const current = { id: snap.id, ...(snap.data() as Omit<LocalityAlert, 'id'>) };
    const updated: LocalityAlert = { ...current, active: false };
    const batch = writeBatch(this.fb.db);
    batch.set(alertRef, updated);
    addPublisherAuditLogToBatch(batch, this.fb.db, {
      staff,
      action: 'article_alert_deactivated',
      targetType: 'article',
      targetId: articleId,
      publisherId: null,
      details: `Deactivated publisher alert "${current.title}"`,
      nowMs: Date.now(),
    });
    await batch.commit();
    this.store?.dispatch(WebCacheActions.invalidateFeedCaches());
    return updated;
  }

  async fetchPublisherLinkedEvents(): Promise<Record<string, EventItem>> {
    await requireStaffContext(this.fb);
    const snap = await getDocs(
      query(adminCollection(this.fb.db, 'events'), orderBy('createdAt', 'desc'), limit(120))
    ).catch(() => getDocs(query(adminCollection(this.fb.db, 'events'), limit(120))));
    const out: Record<string, EventItem> = {};
    for (const d of snap.docs) {
      const ev = { id: d.id, ...(d.data() as Omit<EventItem, 'id'>) };
      out[ev.id] = ev;
    }
    return out;
  }

  async publishArticleAsEvent(
    articleId: string,
    payload: {
      approveArticle?: boolean;
      title?: string;
      description?: string;
      category: EventCategory;
      venue: string;
      startAt: number;
      endAt?: number | null;
      localityId: string;
      coverUrl?: string | null;
      note?: string;
    }
  ): Promise<{ event: EventItem; article: NewsArticle }> {
    const staff = await requireStaffContext(this.fb);
    const artSnap = await getDoc(adminDoc(this.fb.db, 'newsArticles', articleId));
    if (!artSnap.exists()) {
      throw new Error(`Article "${articleId}" not found.`);
    }
    const existing = artSnap.data() as NewsArticle;
    const now = Date.now();
    const canonicalLocId = resolveCanonicalLocalityId(
      payload.localityId || existing.localityIds[0] || 'loc_in_ga'
    );
    const node = this.seedById.get(canonicalLocId) ?? this.seedById.get('loc_in_ga')!;
    const snapshot = buildLocalitySnapshot(node, this.seedById);
    const eventId = getDeterministicPublisherEventId(articleId);

    const existingEventSnap = await getDoc(adminDoc(this.fb.db, 'events', eventId)).catch(
      () => null
    );
    const existingEvent = existingEventSnap?.exists()
      ? (existingEventSnap.data() as Partial<EventItem>)
      : null;

    const event = buildEventFromNewsInput({
      eventId,
      title: payload.title?.trim() || existing.title,
      description: payload.description?.trim() || existing.description || existing.title,
      category: payload.category,
      startAt: payload.startAt,
      endAt: payload.endAt ?? null,
      venue: payload.venue?.trim() || node.name,
      localityNode: node,
      snapshot,
      coverUrl:
        payload.coverUrl !== undefined ? payload.coverUrl : existing.thumbnailUrl ?? null,
      organizerId: existingEvent?.organizerId ?? staff.uid,
      organizerName: existing.publisherName || existingEvent?.organizerName || 'Goa Connect',
      status: 'upcoming',
      rsvpCount: existingEvent?.rsvpCount ?? 0,
      createdAt: existingEvent?.createdAt ?? now,
      nowMs: now,
    });

    let updatedArticle: NewsArticle = existing;
    const batch = writeBatch(this.fb.db);
    batch.set(adminDoc(this.fb.db, 'events', event.id), event);

    const shouldPublishNews =
      Boolean(payload.approveArticle) || existing.publishingStatus === 'published';
    if (payload.approveArticle) {
      updatedArticle = {
        ...existing,
        publishingStatus: 'published',
        reviewRequired: false,
        isWithdrawn: false,
        publishedAt: existing.publishedAt ?? now,
        rejectionReason: null,
        validationStatus: 'valid',
        updatedAt: now,
      };
      batch.set(adminDoc(this.fb.db, 'newsArticles', articleId), updatedArticle);

      if (updatedArticle.publishingStatus === 'published' && !updatedArticle.isWithdrawn) {
        const existingNewsSnap = await getDoc(adminDoc(this.fb.db, 'news', articleId));
        const existingNewsData = existingNewsSnap.exists()
          ? (existingNewsSnap.data() as Partial<NewsItem>)
          : null;
        const publicNews = this.buildPublicNewsItemFromArticle(updatedArticle);
        if (existingNewsData) {
          if (existingNewsData.createdAt !== undefined) {
            publicNews.createdAt = existingNewsData.createdAt;
          }
          if (existingNewsData.engagement) {
            publicNews.engagement = existingNewsData.engagement;
          }
        }
        batch.set(adminDoc(this.fb.db, 'news', articleId), publicNews);
      }
    } else if (shouldPublishNews) {
      updatedArticle = existing;
    }

    addPublisherAuditLogToBatch(batch, this.fb.db, {
      staff,
      action: 'article_event_published',
      targetType: 'article',
      targetId: articleId,
      publisherId: existing.publisherId,
      details: `Published event "${event.title}" (${event.category}, start=${event.startAt}). ${payload.note ?? ''}`.trim(),
      nowMs: now,
    });
    await batch.commit();

    const wasPublished = existing.publishingStatus === 'published' && !existing.isWithdrawn;
    const isNowPublished =
      updatedArticle.publishingStatus === 'published' && !updatedArticle.isWithdrawn;
    if (wasPublished !== isNowPublished && existing.publisherId) {
      await this.adjustPublisherArticleCounts(
        new Map([[existing.publisherId, { publishedDelta: isNowPublished ? 1 : -1 }]]),
        now
      );
    }
    this.store?.dispatch(WebCacheActions.invalidateFeedCaches());

    return { event, article: updatedArticle };
  }

  async cancelArticleEvent(articleId: string): Promise<EventItem | null> {
    const staff = await requireStaffContext(this.fb);
    const eventId = getDeterministicPublisherEventId(articleId);
    const eventRef = adminDoc(this.fb.db, 'events', eventId);
    const snap = await getDoc(eventRef);
    if (!snap.exists()) return null;
    const current = { id: snap.id, ...(snap.data() as Omit<EventItem, 'id'>) };
    const updated: EventItem = {
      ...current,
      status: 'cancelled',
      updatedAt: Date.now(),
    };
    const batch = writeBatch(this.fb.db);
    batch.set(eventRef, updated);
    addPublisherAuditLogToBatch(batch, this.fb.db, {
      staff,
      action: 'article_event_cancelled',
      targetType: 'article',
      targetId: articleId,
      publisherId: null,
      details: `Cancelled publisher event "${current.title}"`,
      nowMs: Date.now(),
    });
    await batch.commit();
    this.store?.dispatch(WebCacheActions.invalidateFeedCaches());
    return updated;
  }

  async bulkDecideArticles(
    articleIds: string[],
    action: 'approve_publish' | 'reject',
    note?: string
  ): Promise<{ count: number; articles: NewsArticle[] }> {
    const snapshots = await Promise.all(
      articleIds.map((id) => getDoc(adminDoc(this.fb.db, 'newsArticles', id)))
    );

    const staffRole = await this.fb.getCurrentStaffRole(false);
    const actorUid = this.fb.auth.currentUser?.uid ?? 'admin';
    const actorRole: 'admin' | 'moderator' = staffRole === 'admin' ? 'admin' : 'moderator';
    const now = Date.now();
    const updatedArticles: NewsArticle[] = [];
    const pubDeltas = new Map<string, { publishedDelta: number }>();

    // Direct Firestore writeBatch (<= 500 writes/commit, 0 Worker requests)
    const BATCH_LIMIT = 200; // 2 writes per approved article => 400 ops (< 500 Firestore max)
    for (let i = 0; i < snapshots.length; i += BATCH_LIMIT) {
      const slice = snapshots.slice(i, i + BATCH_LIMIT);
      const batch = writeBatch(this.fb.db);
      let sliceCount = 0;
      let firstPubId: string | null = null;
      let firstArticleId: string | null = null;

      for (const snap of slice) {
        if (!snap.exists()) continue;
        const existing = snap.data() as NewsArticle;
        firstPubId ??= existing.publisherId;
        firstArticleId ??= existing.id;

        const nextDoc: NewsArticle =
          action === 'approve_publish'
            ? {
                ...existing,
                publishingStatus: 'published',
                reviewRequired: false,
                isWithdrawn: false,
                publishedAt: existing.publishedAt ?? now,
                rejectionReason: null,
                validationStatus: 'valid',
                updatedAt: now,
              }
            : {
                ...existing,
                publishingStatus: 'rejected',
                reviewRequired: false,
                rejectionReason: note?.trim() || 'Rejected by moderator',
                updatedAt: now,
              };

        const wasPublished = existing.publishingStatus === 'published' && !existing.isWithdrawn;
        const isNowPublished = nextDoc.publishingStatus === 'published' && !nextDoc.isWithdrawn;
        if (wasPublished !== isNowPublished && existing.publisherId) {
          const prev = pubDeltas.get(existing.publisherId) ?? { publishedDelta: 0 };
          prev.publishedDelta += isNowPublished ? 1 : -1;
          pubDeltas.set(existing.publisherId, prev);
        }

        updatedArticles.push(nextDoc);
        batch.set(adminDoc(this.fb.db, 'newsArticles', nextDoc.id), nextDoc);
        if (action === 'approve_publish') {
          batch.set(
            adminDoc(this.fb.db, 'news', nextDoc.id),
            this.buildPublicNewsItemFromArticle(nextDoc)
          );
        }
        sliceCount += 1;
      }

      if (sliceCount > 0 && firstArticleId) {
        const auditId = `paud_${now}_${i}_${Math.random().toString(36).slice(2, 6)}`;
        batch.set(adminDoc(this.fb.db, 'publisherAuditLogs', auditId), {
          id: auditId,
          actorId: actorUid,
          actorRole,
          action: `articles_bulk_${action}`,
          targetType: 'article',
          targetId: firstArticleId,
          publisherId: firstPubId,
          details: `Bulk ${action} on ${sliceCount} article(s). ${note ?? ''}`.trim().slice(0, 480),
          createdAt: now,
        });
        await batch.commit();
      }
    }

    if (pubDeltas.size > 0) {
      await this.adjustPublisherArticleCounts(pubDeltas, now);
      this.invalidateCache('publishers');
    }
    this.store?.dispatch(WebCacheActions.invalidateFeedCaches());
    return { count: updatedArticles.length, articles: updatedArticles };
  }

  /**
   * Permanently deletes non-published articles from `newsArticles` in chunked batches.
   */
  async bulkDeleteArticles(
    articleIds: string[],
    note?: string
  ): Promise<{ count: number; deletedIds: string[] }> {
    const uniqueIds = Array.from(new Set(articleIds.map((id) => id.trim()).filter(Boolean)));
    if (uniqueIds.length === 0) return { count: 0, deletedIds: [] };

    const actorRole = await this.fb.getCurrentStaffRole(false);
    const actorUid = this.fb.auth.currentUser?.uid ?? 'admin';
    const now = Date.now();
    const deletedIds: string[] = [];

    for (let i = 0; i < uniqueIds.length; i += 400) {
      const slice = uniqueIds.slice(i, i + 400);
      const batch = writeBatch(this.fb.db);
      for (const id of slice) {
        batch.delete(adminDoc(this.fb.db, 'newsArticles', id));
        deletedIds.push(id);
      }
      const auditId = `paud_${now}_${i}_${Math.random().toString(36).slice(2, 6)}`;
      batch.set(adminDoc(this.fb.db, 'publisherAuditLogs', auditId), {
        id: auditId,
        actorId: actorUid,
        actorRole,
        action: 'articles_bulk_delete',
        targetType: 'article',
        targetId: slice[0]!,
        publisherId: null,
        details: `Bulk deleted ${slice.length} non-published article(s). ${note ?? ''}`.trim().slice(0, 480),
        createdAt: now,
      });
      await batch.commit();
    }

    this.store?.dispatch(WebCacheActions.invalidateFeedCaches());
    return { count: deletedIds.length, deletedIds };
  }

  async fetchLegacyPublicNews(): Promise<NewsItem[]> {
    return this.adminData.fetchNewsList(100);
  }

  async backfillExistingNewsLocalities(options?: {
    scope?: 'all' | 'queued';
  }): Promise<{
    scannedArticles: number;
    updatedArticles: number;
    updatedPublicNews: number;
    samples: Array<{ id: string; title: string; localityNames: string[] }>;
  }> {
    const scope = options?.scope ?? 'all';
    const isQueuedOnly = scope === 'queued';
    const staff = await requireStaffContext(this.fb);
    const [articlesSnap, publicNewsSnap, publishersSnap, aliasesSnap] = await Promise.all([
      isQueuedOnly
        ? getDocs(
            query(
              adminCollection(this.fb.db, 'newsArticles'),
              where('publishingStatus', '==', 'queued'),
              orderBy('importedAt', 'desc'),
              limit(500)
            )
          ).catch(() =>
            getDocs(
              query(
                adminCollection(this.fb.db, 'newsArticles'),
                orderBy('importedAt', 'desc'),
                limit(500)
              )
            ).catch(() => getDocs(query(adminCollection(this.fb.db, 'newsArticles'), limit(500))))
          )
        : getDocs(
            query(
              adminCollection(this.fb.db, 'newsArticles'),
              orderBy('importedAt', 'desc'),
              limit(500)
            )
          ).catch(() => getDocs(query(adminCollection(this.fb.db, 'newsArticles'), limit(500)))),
      isQueuedOnly
        ? Promise.resolve(null)
        : getDocs(
            query(
              adminCollection(this.fb.db, 'news'),
              orderBy('sourcePublishedAt', 'desc'),
              limit(500)
            )
          ).catch(() => getDocs(query(adminCollection(this.fb.db, 'news'), limit(500)))),
      getDocs(query(adminCollection(this.fb.db, 'publishers'), limit(200))),
      getDocs(query(adminCollection(this.fb.db, 'cmsLocationAliases'), limit(300))).catch(
        () => null
      ),
    ]);

    const publisherAllowedMap = new Map<string, string[]>();
    const publisherTypeMap = new Map<string, string>();
    for (const d of publishersSnap.docs) {
      const pub = d.data() as Publisher;
      if (pub.id) {
        publisherAllowedMap.set(pub.id, pub.allowedLocalities ?? ['loc_in_ga']);
        if (pub.type) publisherTypeMap.set(pub.id, pub.type);
      }
    }

    const customAliases: Array<{ locationId: string; alias: string }> = aliasesSnap
      ? aliasesSnap.docs
          .map((d) => d.data() as Record<string, unknown>)
          .filter(
            (a) => typeof a['locationId'] === 'string' && typeof a['alias'] === 'string'
          )
          .map((a) => ({
            locationId: String(a['locationId']),
            alias: String(a['alias']),
          }))
      : [];

    const existingPublicById = new Map<string, NewsItem>();
    if (publicNewsSnap) {
      for (const d of publicNewsSnap.docs) {
        const item = d.data() as NewsItem;
        if (item.id) existingPublicById.set(item.id, item);
      }
    }

    const targetArticles = articlesSnap.docs
      .map((docSnap) => docSnap.data() as NewsArticle)
      .filter((article) => Boolean(article.id) && (!isQueuedOnly || article.publishingStatus === 'queued'));

    const now = Date.now();
    const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
    const updatedArticleIds = new Set<string>();
    const samples: Array<{ id: string; title: string; localityNames: string[] }> = [];
    let updatedArticles = 0;
    let updatedPublicNews = 0;

    for (const article of targetArticles) {
      const cleanTitle = (article.title ?? '').replace(/\[object Object\]/gi, '').replace(/\s+/g, ' ').trim();
      const cleanDescription = (article.description ?? '').replace(/\[object Object\]/gi, '').replace(/\s+/g, ' ').trim();
      const textCorrupt =
        cleanTitle !== (article.title ?? '').trim() ||
        cleanDescription !== (article.description ?? '').trim();

      const allowedLocalities = publisherAllowedMap.get(article.publisherId);
      const detected = detectGoaLocalitiesLocal({
        title: cleanTitle,
        description: cleanDescription,
        url: article.originalUrl ?? article.canonicalUrl ?? null,
        categoryRaw: null,
        allowedLocalities,
        customAliases,
        maxLocalities: 5,
      });

      const detectedCat = detectNewsCategoryLocal({
        title: cleanTitle,
        description: cleanDescription,
        url: article.originalUrl ?? article.canonicalUrl ?? null,
        categoryRaw: null,
      });

      const isGenericLocOnly =
        detected.localityIds.length === 1 && detected.localityIds[0] === 'loc_in_ga';
      const isGenericCatOnly = detectedCat.categoryId === 'goa_news';
      const isManuallyRevised = (article.revisionCount ?? 0) > 0;

      const currentIds = (article.localityIds ?? []).map((id) =>
        resolveCanonicalLocalityId(id)
      );
      const currentIsGenericLoc =
        currentIds.length === 0 || (currentIds.length === 1 && currentIds[0] === 'loc_in_ga');
      const nextIds = isGenericLocOnly
        ? currentIds.length > 0
          ? currentIds
          : ['loc_in_ga']
        : isManuallyRevised && !currentIsGenericLoc
          ? currentIds
          : detected.localityIds.map((id) => resolveCanonicalLocalityId(id));
      const sameLocalityList =
        isGenericLocOnly ||
        (currentIds.length === nextIds.length &&
          currentIds.every((id, idx) => id === nextIds[idx]));

      const canUpgradeCategory =
        !isGenericCatOnly &&
        (!article.categoryId || article.categoryId === 'goa_news' || !isManuallyRevised) &&
        article.categoryId !== detectedCat.categoryId;

      const nextCategoryId = canUpgradeCategory ? detectedCat.categoryId : article.categoryId;
      const canonicalLabel = formatNewsCategoryLabel(
        nextCategoryId,
        canUpgradeCategory ? detectedCat.categoryLabel : article.categoryLabel
      );
      const labelNeedsCanonical =
        article.categoryLabel !== canonicalLabel;

      const existingPub = existingPublicById.get(article.id);
      const pubType = publisherTypeMap.get(article.publisherId) ?? null;
      const expectedTrustLabel = this.resolvePublicNewsLabel(article, pubType);
      const pubTextCorrupt = Boolean(
        existingPub &&
          (/\[object Object\]/i.test(existingPub.headline ?? '') ||
            /\[object Object\]/i.test(existingPub.excerpt ?? ''))
      );
      const needsPublicSync =
        Boolean(existingPub) &&
        (pubTextCorrupt ||
          resolveCanonicalLocalityId(existingPub!.localityId) !== nextIds[0] ||
          existingPub!.category !== nextCategoryId ||
          existingPub!.categoryLabel !== canonicalLabel ||
          existingPub!.label !== expectedTrustLabel);

      if (sameLocalityList && !canUpgradeCategory && !labelNeedsCanonical && !needsPublicSync && !textCorrupt) continue;

      const updatedArticle: NewsArticle = {
        ...article,
        title: cleanTitle || article.title,
        description: cleanDescription,
        categoryId: nextCategoryId,
        categoryLabel: canonicalLabel,
        localityIds: nextIds,
        localitySnapshots: nextIds.map((id) => {
          const seedLoc = this.seedById.get(id) ?? this.seedById.get('loc_in_ga')!;
          return buildLocalitySnapshot(seedLoc, this.seedById);
        }),
        updatedAt: now,
      };

      if (!sameLocalityList || canUpgradeCategory || labelNeedsCanonical || textCorrupt) {
        ops.push((batch) =>
          batch.set(adminDoc(this.fb.db, 'newsArticles', article.id), updatedArticle)
        );
        updatedArticles += 1;
        if (samples.length < 15) {
          samples.push({
            id: article.id,
            title: article.title,
            localityNames: detected.matchedNames,
          });
        }
      }

      if (
        existingPub &&
        (updatedArticle.publishingStatus === 'published' || needsPublicSync)
      ) {
        const publicNews = this.buildPublicNewsItemFromArticle(
          updatedArticle,
          existingPub.status === 'corrected' ? 'corrected' : 'published',
          pubType
        );
        publicNews.createdAt = existingPub.createdAt;
        publicNews.engagement = existingPub.engagement;
        ops.push((batch) =>
          batch.set(adminDoc(this.fb.db, 'news', article.id), publicNews)
        );
        updatedArticleIds.add(article.id);
        updatedPublicNews += 1;
      }
    }

    for (const d of publicNewsSnap?.docs ?? []) {
      const pubItem = d.data() as NewsItem;
      if (!pubItem.id || updatedArticleIds.has(pubItem.id)) continue;
      const cleanHeadline = (pubItem.headline ?? '').replace(/\[object Object\]/gi, '').replace(/\s+/g, ' ').trim();
      const rawCleanExcerpt = (pubItem.excerpt ?? '').replace(/\[object Object\]/gi, '').replace(/\s+/g, ' ').trim();
      const cleanExcerpt = rawCleanExcerpt || cleanHeadline;
      const pubTextCorrupt =
        cleanHeadline !== (pubItem.headline ?? '').trim() ||
        rawCleanExcerpt !== (pubItem.excerpt ?? '').trim();

      const detected = detectGoaLocalitiesLocal({
        title: cleanHeadline,
        description: cleanExcerpt,
        url: pubItem.sourceUrl ?? pubItem.canonicalUrl ?? null,
        categoryRaw: null,
        customAliases,
        maxLocalities: 3,
      });
      const detectedCat = detectNewsCategoryLocal({
        title: cleanHeadline,
        description: cleanExcerpt,
        url: pubItem.sourceUrl ?? pubItem.canonicalUrl ?? null,
        categoryRaw: null,
      });
      const isGenericLocOnly =
        detected.localityIds.length === 1 && detected.localityIds[0] === 'loc_in_ga';
      const isGenericCatOnly = detectedCat.categoryId === 'goa_news';

      const primaryId = isGenericLocOnly
        ? resolveCanonicalLocalityId(pubItem.localityId)
        : resolveCanonicalLocalityId(detected.primary.id);
      const locChanged =
        !isGenericLocOnly && resolveCanonicalLocalityId(pubItem.localityId) !== primaryId;
      const catChanged =
        !isGenericCatOnly &&
        (!pubItem.category || pubItem.category === 'goa_news') &&
        pubItem.category !== detectedCat.categoryId;
      const targetPubCatId = catChanged ? detectedCat.categoryId : pubItem.category;
      const canonicalPubCatLabel = formatNewsCategoryLabel(targetPubCatId, pubItem.categoryLabel);
      const pubCatLabelNeedsFix = pubItem.categoryLabel !== canonicalPubCatLabel;
      const pubTrustLabelNeedsFix =
        (pubItem.status === 'published' || pubItem.status === 'corrected') &&
        pubItem.label === 'under_review';

      if (!locChanged && !catChanged && !pubCatLabelNeedsFix && !pubTrustLabelNeedsFix && !pubTextCorrupt) continue;

      const seedLoc = this.seedById.get(primaryId) ?? this.seedById.get('loc_in_ga')!;
      const updatedPub: NewsItem = {
        ...pubItem,
        headline: cleanHeadline || pubItem.headline,
        excerpt: cleanExcerpt,
        category: targetPubCatId,
        categoryLabel: canonicalPubCatLabel,
        ...(pubTrustLabelNeedsFix ? { label: 'verified_news' as const } : {}),
        localityId: seedLoc.id,
        localityAncestors: [...seedLoc.ancestors],
        localitySnapshot: buildLocalitySnapshot(seedLoc, this.seedById),
        updatedAt: now,
      };
      ops.push((batch) => batch.set(adminDoc(this.fb.db, 'news', pubItem.id), updatedPub));
      updatedPublicNews += 1;
      if (samples.length < 15) {
        samples.push({
          id: pubItem.id,
          title: pubItem.headline,
          localityNames: detected.matchedNames,
        });
      }
    }

    if (ops.length > 0) {
      ops.push((batch) =>
        addPublisherAuditLogToBatch(batch, this.fb.db, {
          staff,
          action: 'news_localities_backfilled',
          targetType: 'article',
          targetId: 'bulk_locality_backfill',
          publisherId: null,
          details: `Keyword locality backfill updated ${updatedArticles} article(s) and ${updatedPublicNews} public news item(s).`,
          nowMs: now,
        })
      );

      for (let i = 0; i < ops.length; i += 400) {
        const batch = writeBatch(this.fb.db);
        for (const op of ops.slice(i, i + 400)) {
          op(batch);
        }
        await batch.commit();
      }
    }

    return {
      scannedArticles: targetArticles.length,
      updatedArticles,
      updatedPublicNews,
      samples,
    };
  }

  // ── Settings, Categories, Logs & Alerts ───────────────────────────────────

  async fetchPublishingSettings(options: { forceRefresh?: boolean } = {}): Promise<NewsPublishingSettings> {
    return this.cachedRead(
      'publishingSettings',
      2 * 60_000,
      async () => {
        await requireStaffContext(this.fb);
        return fetchPublishingSettingsFirestore(this.fb.db);
      },
      Boolean(options.forceRefresh)
    );
  }

  async savePublishingSettings(
    patch: Partial<NewsPublishingSettings> & { pauseReason?: string }
  ): Promise<NewsPublishingSettings> {
    const staff = await requireStaffContext(this.fb, { requireAdmin: true });
    const current = await fetchPublishingSettingsFirestore(this.fb.db);
    const now = Date.now();
    const nextPaused =
      typeof patch.pauseAllAutoPublishing === 'boolean'
        ? patch.pauseAllAutoPublishing
        : current.pauseAllAutoPublishing;

    const updated: NewsPublishingSettings = {
      ...current,
      pauseAllAutoPublishing: nextPaused,
      scheduledSyncEnabled:
        typeof patch.scheduledSyncEnabled === 'boolean'
          ? patch.scheduledSyncEnabled
          : current.scheduledSyncEnabled,
      communityPostSchedulingEnabled:
        typeof patch.communityPostSchedulingEnabled === 'boolean'
          ? patch.communityPostSchedulingEnabled
          : current.communityPostSchedulingEnabled,
      defaultSyncFrequencyMinutes: Math.min(
        43200,
        Math.max(5, Number(patch.defaultSyncFrequencyMinutes ?? current.defaultSyncFrequencyMinutes))
      ),
      defaultMaxArticlesPerSync: Math.min(
        100,
        Math.max(1, Number(patch.defaultMaxArticlesPerSync ?? current.defaultMaxArticlesPerSync))
      ),
      respectRobotsTxt:
        typeof patch.respectRobotsTxt === 'boolean'
          ? patch.respectRobotsTxt
          : current.respectRobotsTxt,
      trustThresholds: {
        ...DEFAULT_ADMIN_NEWS_SETTINGS.trustThresholds,
        ...current.trustThresholds,
        ...(patch.trustThresholds ?? {}),
      },
      ...(nextPaused && !current.pauseAllAutoPublishing
        ? {
            pausedBy: staff.uid,
            pausedAt: now,
            pauseReason: patch.pauseReason?.trim() || 'Paused globally by administrator',
          }
        : !nextPaused
          ? { pausedBy: null, pausedAt: null, pauseReason: null }
          : {}),
      updatedBy: staff.uid,
      updatedAt: now,
    };

    const batch = writeBatch(this.fb.db);
    batch.set(adminDoc(this.fb.db, 'newsPublishingSettings', 'global'), updated);
    if (nextPaused !== current.pauseAllAutoPublishing) {
      const notifId = `pnotif_${now}_${randomShortId()}`;
      batch.set(adminDoc(this.fb.db, 'publisherNotifications', notifId), {
        id: notifId,
        type: 'auto_publish_paused',
        severity: nextPaused ? 'critical' : 'info',
        publisherId: null,
        sourceId: null,
        title: nextPaused ? 'PAUSE_ALL_AUTO_PUBLISHING enabled' : 'Global auto-publishing resumed',
        message: nextPaused
          ? 'All newly imported articles are held in Import Queue until resumed.'
          : 'Trusted, authorized publishers may now resume auto-publishing.',
        isRead: false,
        createdAt: now,
      });
    }
    addPublisherAuditLogToBatch(batch, this.fb.db, {
      staff,
      action: 'news_publishing_settings_updated',
      targetType: 'settings',
      targetId: 'global',
      publisherId: null,
      details: `pauseAllAutoPublishing=${updated.pauseAllAutoPublishing}, scheduledSync=${updated.scheduledSyncEnabled}`,
      nowMs: now,
    });
    await batch.commit();
    this.invalidateCache('publishingSettings');
    return updated;
  }

  async fetchCategories(options: { forceRefresh?: boolean } = {}): Promise<NewsCategoryConfig[]> {
    return this.cachedRead(
      'newsCategories',
      5 * 60_000,
      async () => {
        await requireStaffContext(this.fb);
        const snap = await getDocs(
          query(adminCollection(this.fb.db, 'newsCategories'), limit(100))
        );
        return snap.docs
          .map((d) => d.data() as NewsCategoryConfig)
          .sort((a, b) => (a.sortOrder ?? 100) - (b.sortOrder ?? 100));
      },
      Boolean(options.forceRefresh)
    );
  }

  async saveCategory(input: {
    id?: string;
    slug?: string;
    label: string;
    mappedFeedCategory: NewsCategory;
    isActive: boolean;
    sortOrder?: number;
  }): Promise<NewsCategoryConfig> {
    const staff = await requireStaffContext(this.fb, { requireAdmin: true });
    const label = input.label.trim();
    if (label.length < 2) {
      throw new Error('Category label is required.');
    }
    const slug = (input.slug || label)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '');
    const id = input.id || `cat_${slug}`;
    const now = Date.now();
    const catDoc: NewsCategoryConfig = {
      id,
      slug,
      label,
      mappedFeedCategory: input.mappedFeedCategory ?? 'local_news',
      isDefault: false,
      isActive: input.isActive ?? true,
      sortOrder: input.sortOrder ?? 100,
      updatedAt: now,
    };
    const batch = writeBatch(this.fb.db);
    batch.set(adminDoc(this.fb.db, 'newsCategories', id), catDoc);
    addPublisherAuditLogToBatch(batch, this.fb.db, {
      staff,
      action: 'news_category_upserted',
      targetType: 'category',
      targetId: id,
      publisherId: null,
      details: `${catDoc.label} -> ${catDoc.mappedFeedCategory} (active=${catDoc.isActive})`,
      nowMs: now,
    });
    await batch.commit();
    this.invalidateCache('newsCategories');
    return catDoc;
  }

  async fetchLogsAndAlerts(): Promise<{
    logs: NewsImportLog[];
    jobs: NewsImportJob[];
    auditLogs: PublisherAuditLog[];
    notifications: PublisherAdminNotification[];
  }> {
    await requireStaffContext(this.fb);
    const sortDesc = <T extends { createdAt?: number; startedAt?: number }>(rows: T[]): T[] =>
      rows.sort(
        (a, b) => Number(b.createdAt ?? b.startedAt ?? 0) - Number(a.createdAt ?? a.startedAt ?? 0)
      );

    try {
      const [fetchLogsRes, auditRes, notifRes] = await Promise.all([
        this.fb.callWorker<{ items: NewsImportJob[] }>('/v1/admin/news/d1/fetch-logs?limit=120', undefined, 'GET'),
        this.fb.callWorker<{ items: PublisherAuditLog[] }>('/v1/admin/news/d1/audit-logs?limit=120', undefined, 'GET'),
        this.fb.callWorker<{ items: PublisherAdminNotification[] }>('/v1/admin/news/d1/notifications?limit=80', undefined, 'GET'),
      ]);
      const d1Jobs = fetchLogsRes?.items ?? [];
      const d1Audit = auditRes?.items ?? [];
      const d1Notifs = notifRes?.items ?? [];
      if (d1Jobs.length > 0 || d1Audit.length > 0 || d1Notifs.length > 0) {
        return {
          logs: [],
          jobs: sortDesc(d1Jobs),
          auditLogs: sortDesc(d1Audit),
          notifications: sortDesc(d1Notifs),
        };
      }
    } catch (err) {
      console.warn('[d1-read] fetchLogsAndAlerts D1 read failed, falling back to Firestore:', err);
    }

    const [lSnap, jSnap, aSnap, nSnap] = await Promise.all([
      getDocs(
        query(adminCollection(this.fb.db, 'newsImportLogs'), orderBy('startedAt', 'desc'), limit(120))
      ).catch(() => getDocs(query(adminCollection(this.fb.db, 'newsImportLogs'), limit(120))).catch(() => null)),
      getDocs(
        query(adminCollection(this.fb.db, 'newsImportJobs'), orderBy('startedAt', 'desc'), limit(80))
      ).catch(() => getDocs(query(adminCollection(this.fb.db, 'newsImportJobs'), limit(80))).catch(() => null)),
      getDocs(
        query(adminCollection(this.fb.db, 'publisherAuditLogs'), orderBy('createdAt', 'desc'), limit(120))
      ).catch(() => getDocs(query(adminCollection(this.fb.db, 'publisherAuditLogs'), limit(120))).catch(() => null)),
      getDocs(
        query(adminCollection(this.fb.db, 'publisherNotifications'), orderBy('createdAt', 'desc'), limit(80))
      ).catch(() => getDocs(query(adminCollection(this.fb.db, 'publisherNotifications'), limit(80))).catch(() => null)),
    ]);
    return {
      logs: sortDesc(lSnap ? lSnap.docs.map((d) => d.data() as NewsImportLog) : []),
      jobs: sortDesc(jSnap ? jSnap.docs.map((d) => d.data() as NewsImportJob) : []),
      auditLogs: sortDesc(aSnap ? aSnap.docs.map((d) => d.data() as PublisherAuditLog) : []),
      notifications: sortDesc(
        nSnap ? nSnap.docs.map((d) => d.data() as PublisherAdminNotification) : []
      ),
    };
  }

  async markAlertRead(notificationId: string): Promise<void> {
    await requireStaffContext(this.fb);
    await updateDoc(adminDoc(this.fb.db, 'publisherNotifications', notificationId), {
      isRead: true,
    });
  }
}
