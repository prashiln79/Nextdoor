import { Injectable, inject } from '@angular/core';
import { getDoc, getDocs, limit, query } from 'firebase/firestore';
import { PUBLISHER_TYPES } from '../../shared';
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
    const res = await this.fb.callWorker<{ article: NewsArticle }>(
      `/v1/admin/news/articles/${encodeURIComponent(articleId)}/decision`,
      payload,
      'POST'
    );
    return res.article;
  }

  async bulkDecideArticles(
    articleIds: string[],
    action: 'approve_publish' | 'reject',
    note?: string
  ): Promise<{ count: number; articles: NewsArticle[] }> {
    return this.fb.callWorker(
      '/v1/admin/news/articles/bulk-decision',
      { articleIds, action, note },
      'POST'
    );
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
