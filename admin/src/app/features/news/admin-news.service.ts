import { Injectable, inject } from '@angular/core';
import { getDoc, getDocs, limit, query, writeBatch } from 'firebase/firestore';
import {
  GOA_LOCALITIES_SEED,
  PUBLISHER_TYPES,
  buildLocalitySnapshot,
  resolveCanonicalLocalityId,
} from '../../shared';
import type {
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
import { FirebaseService } from '../../core/firebase/firebase.service';
import { adminCollection, adminDoc } from '../../core/firebase/firestore-paths';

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
  articleSource: string;
  isAudioEnclosure: boolean;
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
  errors: string[];
  warnings: string[];
  samples: FeedSampleArticleDto[];
}

export interface PublisherTypeOption {
  id: string;
  label: string;
  isActive: boolean;
  isSystem: boolean;
}

export const DEFAULT_ADMIN_NEWS_SETTINGS: NewsPublishingSettings = {
  id: 'global',
  pauseAllAutoPublishing: false,
  scheduledSyncEnabled: true,
  communityPostSchedulingEnabled: false,
  defaultSyncFrequencyMinutes: 30,
  defaultMaxArticlesPerSync: 20,
  respectRobotsTxt: true,
  trustThresholds: {
    minTrustScoreForAutoPublish: 65,
    maxInvalidArticlePct: 25,
    maxDuplicateArticlePct: 65,
    maxBrokenUrlPct: 20,
    maxMalformedArticlePct: 25,
    maxConsecutiveFailures: 3,
  },
  updatedAt: 0,
};

@Injectable({ providedIn: 'root' })
export class AdminNewsService {
  private readonly fb = inject(FirebaseService);
  private readonly adminData = inject(AdminDataService);

  // ── Publishers ────────────────────────────────────────────────────────────

  async fetchPublishers(): Promise<Publisher[]> {
    try {
      const res = await this.fb.callWorker<{ publishers: Publisher[] }>(
        '/v1/admin/news/publishers',
        undefined,
        'GET'
      );
      return res.publishers;
    } catch {
      return this.adminData.fetchPublishers();
    }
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
    const res = await this.fb.callWorker<{ publisher: Publisher }>(
      '/v1/admin/news/publishers',
      input,
      'POST'
    );
    return res.publisher;
  }

  async fetchPublisherTypes(): Promise<PublisherTypeOption[]> {
    try {
      const res = await this.fb.callWorker<{ types: PublisherTypeOption[] }>(
        '/v1/admin/news/publisher-types',
        undefined,
        'GET'
      );
      return res.types;
    } catch {
      return PUBLISHER_TYPES.map((id) => ({
        id,
        label: id.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()),
        isActive: true,
        isSystem: true,
      }));
    }
  }

  async createPublisherType(label: string): Promise<PublisherTypeOption> {
    const res = await this.fb.callWorker<{ type: PublisherTypeOption }>(
      '/v1/admin/news/publisher-types',
      { label },
      'POST'
    );
    return res.type;
  }

  async fetchContentTypes(): Promise<PublisherTypeOption[]> {
    try {
      const res = await this.fb.callWorker<{ types: PublisherTypeOption[] }>(
        '/v1/admin/news/content-types', undefined, 'GET'
      );
      return res.types;
    } catch {
      return [
        ['news', 'News'], ['government_notice', 'Government Notices'], ['public_alert', 'Public Alerts'],
        ['event', 'Events'], ['community_update', 'Community Updates'], ['video', 'Videos'],
        ['podcast', 'Podcasts'], ['guide', 'Articles & Guides'],
      ].map(([id, label]) => ({ id, label, isActive: true, isSystem: true }));
    }
  }

  async createContentType(label: string): Promise<PublisherTypeOption> {
    const res = await this.fb.callWorker<{ type: PublisherTypeOption }>(
      '/v1/admin/news/content-types', { label }, 'POST'
    );
    return res.type;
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
    const res = await this.fb.callWorker<{ publisher: Publisher }>(
      `/v1/admin/news/publishers/${encodeURIComponent(publisherId)}`,
      patch,
      'PATCH'
    );
    return res.publisher;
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
    const res = await this.fb.callWorker<{ publisher: Publisher }>(
      `/v1/admin/news/publishers/${encodeURIComponent(publisherId)}/verify`,
      payload,
      'POST'
    );
    return res.publisher;
  }

  async fetchPublisherVerifications(publisherId: string): Promise<Record<string, unknown>[]> {
    const res = await this.fb.callWorker<{ items: Record<string, unknown>[] }>(
      `/v1/admin/news/publishers/${encodeURIComponent(publisherId)}/verifications`,
      undefined,
      'GET'
    );
    return res.items;
  }

  async fetchPublisherContent(publisherId: string): Promise<NewsArticle[]> {
    const res = await this.fb.callWorker<{ items: NewsArticle[] }>(
      `/v1/admin/news/publishers/${encodeURIComponent(publisherId)}/content`,
      undefined,
      'GET'
    );
    return res.items;
  }

  async addPublisherVerification(
    publisherId: string,
    payload: {
      verificationType: 'publisher_identity' | 'publisher_authorization' | 'source_authenticity' | 'content_authenticity';
      verificationStatus: PublisherVerificationStatus;
      targetId?: string;
      evidenceUrl?: string;
      note?: string;
    }
  ): Promise<Record<string, unknown>> {
    const res = await this.fb.callWorker<{ verification: Record<string, unknown> }>(
      `/v1/admin/news/publishers/${encodeURIComponent(publisherId)}/verifications`,
      payload,
      'POST'
    );
    return res.verification;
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
    const res = await this.fb.callWorker<{ publisher: Publisher }>(
      `/v1/admin/news/publishers/${encodeURIComponent(publisherId)}/publishing-config`,
      payload,
      'POST'
    );
    return res.publisher;
  }

  async disconnectPublisher(publisherId: string): Promise<void> {
    await this.fb.callWorker(
      `/v1/admin/news/publishers/${encodeURIComponent(publisherId)}`,
      {},
      'DELETE'
    );
  }

  async deletePublisher(publisherId: string): Promise<void> {
    await this.fb.callWorker(
      `/v1/admin/news/publishers/${encodeURIComponent(publisherId)}/permanent`,
      {},
      'DELETE'
    );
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
    adapterConfig?: PublisherSourceAdapterConfig;
    respectRobotsTxt?: boolean;
  }): Promise<SourceTestResponse> {
    return this.fb.callWorker('/v1/admin/news/sources/test', input, 'POST');
  }

  async fetchSources(): Promise<PublisherSource[]> {
    try {
      const res = await this.fb.callWorker<{ sources: PublisherSource[] }>(
        '/v1/admin/news/sources',
        undefined,
        'GET'
      );
      return res.sources;
    } catch {
      const snap = await getDocs(
        query(adminCollection(this.fb.db, 'publisherSources'), limit(200))
      ).catch(() => null);
      return snap ? snap.docs.map((d) => d.data() as PublisherSource) : [];
    }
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
    adapterConfig?: PublisherSourceAdapterConfig;
  }): Promise<PublisherSource> {
    const res = await this.fb.callWorker<{ source: PublisherSource }>(
      '/v1/admin/news/sources',
      input,
      'POST'
    );
    return res.source;
  }

  async updateSource(
    sourceId: string,
    patch: {
      isActive?: boolean;
      autoSyncEnabled?: boolean;
      syncFrequencyMinutes?: number;
      title?: string;
      adapterConfig?: PublisherSourceAdapterConfig;
    }
  ): Promise<PublisherSource> {
    const res = await this.fb.callWorker<{ source: PublisherSource }>(
      `/v1/admin/news/sources/${encodeURIComponent(sourceId)}`,
      patch,
      'PATCH'
    );
    return res.source;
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
    return this.fb.callWorker(
      `/v1/admin/news/sources/${encodeURIComponent(sourceId)}/sync`,
      {},
      'POST'
    );
  }

  async syncAllDueSources(): Promise<{
    skippedReason?: string;
    sourcesChecked: number;
    sourcesSynced: number;
    totalPublished: number;
    totalQueued: number;
  }> {
    return this.fb.callWorker('/v1/admin/news/sync-due', {}, 'POST');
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

  async fetchArticles(): Promise<NewsArticle[]> {
    try {
      const res = await this.fb.callWorker<{ articles: NewsArticle[] }>(
        '/v1/admin/news/articles',
        undefined,
        'GET'
      );
      return res.articles;
    } catch {
      const snap = await getDocs(
        query(adminCollection(this.fb.db, 'newsArticles'), limit(250))
      ).catch(() => null);
      return snap
        ? snap.docs
            .map((d) => d.data() as NewsArticle)
            .sort((a, b) => b.importedAt - a.importedAt)
        : [];
    }
  }

  private readonly seedById = new Map(GOA_LOCALITIES_SEED.map((loc) => [loc.id, loc]));

  private buildPublicNewsItemFromArticle(
    article: NewsArticle,
    statusOverride?: 'published' | 'corrected'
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
      categoryLabel: article.categoryLabel,
      label: article.publisherVerified ? 'verified_news' : 'under_review',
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

    const nextTitle = payload.title?.trim() ? payload.title.trim().slice(0, 180) : existing.title;
    const nextDesc =
      typeof payload.description === 'string'
        ? payload.description.trim().slice(0, 500)
        : existing.description;
    const nextCategoryId = payload.categoryId ?? existing.categoryId;
    const nextCategoryLabel = payload.categoryLabel?.trim() || existing.categoryLabel;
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
      const publicNews = this.buildPublicNewsItemFromArticle(
        updated,
        payload.action === 'correct' ? 'corrected' : 'published'
      );
      batch.set(adminDoc(this.fb.db, 'news', articleId), publicNews);
    } else if (
      payload.action === 'unpublish' ||
      payload.action === 'archive' ||
      payload.action === 'withdraw' ||
      payload.action === 'reject' ||
      payload.action === 'mark_duplicate'
    ) {
      batch.set(
        adminDoc(this.fb.db, 'news', articleId),
        { status: 'removed', isWithdrawn: updated.isWithdrawn, updatedAt: now },
        { merge: true }
      );
    }

    if (payload.action === 'correct') {
      const corrId = `corr_${now}`;
      batch.set(adminDoc(this.fb.db, 'news', articleId, 'corrections', corrId), {
        id: corrId,
        summary: payload.note?.trim() || 'Editorial metadata correction',
        ...(updated.title !== existing.title ? { previousHeadline: existing.title } : {}),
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

    return { count: updatedArticles.length, articles: updatedArticles };
  }

  async fetchLegacyPublicNews(): Promise<NewsItem[]> {
    return this.adminData.fetchNewsList(100);
  }

  // ── Settings, Categories, Logs & Alerts ───────────────────────────────────

  async fetchPublishingSettings(): Promise<NewsPublishingSettings> {
    try {
      const res = await this.fb.callWorker<{ settings: NewsPublishingSettings }>(
        '/v1/admin/news/settings',
        undefined,
        'GET'
      );
      return res.settings;
    } catch {
      const snap = await getDoc(adminDoc(this.fb.db, 'newsPublishingSettings', 'global')).catch(
        () => null
      );
      return snap?.exists()
        ? (snap.data() as NewsPublishingSettings)
        : { ...DEFAULT_ADMIN_NEWS_SETTINGS };
    }
  }

  async savePublishingSettings(
    patch: Partial<NewsPublishingSettings> & { pauseReason?: string }
  ): Promise<NewsPublishingSettings> {
    const res = await this.fb.callWorker<{ settings: NewsPublishingSettings }>(
      '/v1/admin/news/settings',
      patch,
      'PATCH'
    );
    return res.settings;
  }

  async fetchCategories(): Promise<NewsCategoryConfig[]> {
    try {
      const res = await this.fb.callWorker<{ categories: NewsCategoryConfig[] }>(
        '/v1/admin/news/categories',
        undefined,
        'GET'
      );
      return res.categories;
    } catch {
      const snap = await getDocs(
        query(adminCollection(this.fb.db, 'newsCategories'), limit(100))
      ).catch(() => null);
      return snap ? snap.docs.map((d) => d.data() as NewsCategoryConfig) : [];
    }
  }

  async saveCategory(input: {
    id?: string;
    slug?: string;
    label: string;
    mappedFeedCategory: NewsCategory;
    isActive: boolean;
    sortOrder?: number;
  }): Promise<NewsCategoryConfig> {
    const res = await this.fb.callWorker<{ category: NewsCategoryConfig }>(
      '/v1/admin/news/categories',
      input,
      'POST'
    );
    return res.category;
  }

  async fetchLogsAndAlerts(): Promise<{
    logs: NewsImportLog[];
    jobs: NewsImportJob[];
    auditLogs: PublisherAuditLog[];
    notifications: PublisherAdminNotification[];
  }> {
    try {
      return await this.fb.callWorker('/v1/admin/news/logs', undefined, 'GET');
    } catch {
      const [lSnap, jSnap, aSnap, nSnap] = await Promise.all([
        getDocs(query(adminCollection(this.fb.db, 'newsImportLogs'), limit(100))).catch(() => null),
        getDocs(query(adminCollection(this.fb.db, 'newsImportJobs'), limit(80))).catch(() => null),
        getDocs(query(adminCollection(this.fb.db, 'publisherAuditLogs'), limit(100))).catch(
          () => null
        ),
        getDocs(query(adminCollection(this.fb.db, 'publisherNotifications'), limit(80))).catch(
          () => null
        ),
      ]);
      return {
        logs: lSnap ? lSnap.docs.map((d) => d.data() as NewsImportLog) : [],
        jobs: jSnap ? jSnap.docs.map((d) => d.data() as NewsImportJob) : [],
        auditLogs: aSnap ? aSnap.docs.map((d) => d.data() as PublisherAuditLog) : [],
        notifications: nSnap
          ? nSnap.docs.map((d) => d.data() as PublisherAdminNotification)
          : [],
      };
    }
  }

  async markAlertRead(notificationId: string): Promise<void> {
    await this.fb.callWorker(
      '/v1/admin/news/notifications/read',
      { notificationId },
      'POST'
    );
  }
}
