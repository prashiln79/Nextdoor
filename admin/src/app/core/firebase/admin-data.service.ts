import { Injectable, inject } from '@angular/core';
import {
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  GOA_LOCALITIES_SEED,
  REMOTE_CONFIG_DEFAULTS,
  buildLocalitySnapshot,
  isValidCitizenReportTransition,
  type AlertSeverity,
  type AppSettings,
  type CitizenReport,
  type CitizenReportStatus,
  type CitizenReportStatusEvent,
  type ContentReport,
  type ContentReportStatus,
  type Locality,
  type LocalityAlert,
  type LocalityLevel,
  type ModerationLog,
  type ModerationStatus,
  type NewsCategory,
  type NewsCorrection,
  type NewsItem,
  type NewsLabel,
  type NewsSourceType,
  type Post,
  type MediaAttachment,
  type Publisher,
  type UserPublic,
  type UserRole,
  type VerificationRequest,
} from '../../shared';
import { FirebaseService } from './firebase.service';
import { adminCollection, adminDoc } from './firestore-paths';

export interface OverviewStats {
  totalUsersLoaded: number;
  activeLocalitiesLoaded: number;
  activePostsCount: number;
  publishedNewsCount: number;
  openCitizenReportsCount: number;
  pendingContentReportsCount: number;
  pendingVerificationsCount: number;
  activeAlertsCount: number;
  recentLogs: ModerationLog[];
}

export interface CommunityIdentityOption {
  id: string;
  kind: NonNullable<Post['publisherIdentity']>['kind'];
  label: string;
  avatarUrl: string | null;
  verified: boolean;
}

@Injectable({ providedIn: 'root' })
export class AdminDataService {
  private readonly fb = inject(FirebaseService);

  private currentActor(): { actorId: string; actorRole: UserRole } {
    const uid = this.fb.auth.currentUser?.uid ?? 'admin-unknown';
    return { actorId: uid, actorRole: 'admin' };
  }

  async writeAuditLog(
    action: string,
    targetType: string,
    targetId: string,
    note: string
  ): Promise<void> {
    const role = (await this.fb.getCurrentStaffRole(false)) ?? 'moderator';
    const uid = this.fb.auth.currentUser?.uid ?? 'staff-unknown';
    const now = Date.now();
    const logId = `log_${uid.slice(0, 8)}_${now}_${Math.floor(Math.random() * 1000)}`;
    const entry: ModerationLog = {
      id: logId,
      actorId: uid,
      actorRole: role,
      action,
      targetType,
      targetId,
      note: note.trim().slice(0, 500),
      createdAt: now,
    };
    await setDoc(adminDoc(this.fb.db, 'moderationLogs', logId), entry);
  }

  private async withTimeout<T>(promise: Promise<T>, label: string, ms = 12_000): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        promise,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error(`Timed out loading ${label}.`)), ms);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async fetchOverviewStats(): Promise<OverviewStats> {
    const safeDocs = async (promise: Promise<{ docs: Array<{ data: () => unknown }>; size: number }>) => {
      try {
        return await this.withTimeout(promise, 'Firestore overview', 12_000);
      } catch {
        return { docs: [], size: 0 };
      }
    };

    const [
      usersSnap,
      locSnap,
      postsSnap,
      newsSnap,
      reportsSnap,
      contentReportsSnap,
      verificationsSnap,
      alertsSnap,
      logsSnap,
    ] = await Promise.all([
      safeDocs(getDocs(query(adminCollection(this.fb.db, 'users'), limit(100)))),
      safeDocs(getDocs(query(adminCollection(this.fb.db, 'localities'), limit(250)))),
      safeDocs(getDocs(query(adminCollection(this.fb.db, 'posts'), limit(200)))),
      safeDocs(getDocs(query(adminCollection(this.fb.db, 'news'), limit(100)))),
      safeDocs(getDocs(query(adminCollection(this.fb.db, 'citizenReports'), limit(100)))),
      safeDocs(getDocs(query(adminCollection(this.fb.db, 'contentReports'), limit(100)))),
      safeDocs(getDocs(query(adminCollection(this.fb.db, 'verificationRequests'), limit(100)))),
      safeDocs(getDocs(query(adminCollection(this.fb.db, 'localityAlerts'), limit(50)))),
      safeDocs(
        getDocs(
          query(adminCollection(this.fb.db, 'moderationLogs'), orderBy('createdAt', 'desc'), limit(15))
        ).catch(() => getDocs(query(adminCollection(this.fb.db, 'moderationLogs'), limit(15))))
      ),
    ]);

    const posts = postsSnap.docs.map((d) => d.data() as Post);
    const newsItems = newsSnap.docs.map((d) => d.data() as NewsItem);
    const citizenReports = reportsSnap.docs.map((d) => d.data() as CitizenReport);
    const contentReports = contentReportsSnap.docs.map((d) => d.data() as ContentReport);
    const verifications = verificationsSnap.docs.map((d) => d.data() as VerificationRequest);
    const alerts = alertsSnap.docs.map((d) => d.data() as LocalityAlert);
    const recentLogs = logsSnap.docs
      .map((d) => d.data() as ModerationLog)
      .sort((a, b) => b.createdAt - a.createdAt);

    return {
      totalUsersLoaded: usersSnap.size,
      activeLocalitiesLoaded: locSnap.docs.filter((d) => (d.data() as Locality).isActive !== false)
        .length,
      activePostsCount: posts.filter((p) => p.moderationStatus === 'active').length,
      publishedNewsCount: newsItems.filter(
        (n) => n.status === 'published' || n.status === 'corrected'
      ).length,
      openCitizenReportsCount: citizenReports.filter(
        (r) => r.status !== 'resolved' && r.status !== 'rejected'
      ).length,
      pendingContentReportsCount: contentReports.filter(
        (c) => c.status === 'pending' || c.status === 'reviewing'
      ).length,
      pendingVerificationsCount: verifications.filter((v) => v.status === 'pending').length,
      activeAlertsCount: alerts.filter((a) => a.active).length,
      recentLogs,
    };
  }

  // ── Users & Verifications ───────────────────────────────────────────────

  async fetchUsers(maxCount = 80): Promise<UserPublic[]> {
    const snap = await getDocs(
      query(adminCollection(this.fb.db, 'users'), orderBy('createdAt', 'desc'), limit(maxCount))
    ).catch(() => getDocs(query(adminCollection(this.fb.db, 'users'), limit(maxCount))));
    return snap.docs.map((d) => d.data() as UserPublic);
  }

  async updateUserAccountStatusAndRole(params: {
    user: UserPublic;
    accountStatus?: 'active' | 'suspended';
    role?: UserRole;
    note: string;
  }): Promise<void> {
    await this.fb.setUserClaimsViaWorker({
      targetUid: params.user.id,
      ...(params.accountStatus ? { accountStatus: params.accountStatus } : {}),
      ...(params.role ? { role: params.role } : {}),
    });

    await updateDoc(adminDoc(this.fb.db, 'users', params.user.id), {
      ...(params.accountStatus ? { accountStatus: params.accountStatus } : {}),
      ...(params.role ? { role: params.role } : {}),
      updatedAt: Date.now(),
    });

    await this.writeAuditLog(
      params.accountStatus === 'suspended'
        ? 'user_suspended'
        : params.role
          ? 'user_role_updated'
          : 'user_status_updated',
      'user',
      params.user.id,
      params.note || `Updated account (${params.user.displayName})`
    );
  }

  async fetchVerificationRequests(maxCount = 80): Promise<VerificationRequest[]> {
    const snap = await getDocs(
      query(
        adminCollection(this.fb.db, 'verificationRequests'),
        orderBy('createdAt', 'desc'),
        limit(maxCount)
      )
    ).catch(() =>
      getDocs(query(adminCollection(this.fb.db, 'verificationRequests'), limit(maxCount)))
    );
    return snap.docs
      .map((d) => d.data() as VerificationRequest)
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  async resolveVerificationRequest(params: {
    request: VerificationRequest;
    approve: boolean;
    reasonOrNote: string;
  }): Promise<void> {
    const { actorId } = this.currentActor();
    const now = Date.now();
    const nextStatus = params.approve ? 'approved' : 'rejected';

    if (params.approve) {
      const claimPayload =
        params.request.type === 'resident'
          ? {
              verifiedResident: true,
              verifiedLocalityId: params.request.localityId,
            }
          : params.request.type === 'publisher'
            ? { verifiedPublisher: true }
            : { verifiedBusiness: true };

      await this.fb.setUserClaimsViaWorker({
        targetUid: params.request.userId,
        ...claimPayload,
      });

      const userRef = adminDoc(this.fb.db, 'users', params.request.userId);
      const userSnap = await getDoc(userRef);
      if (userSnap.exists()) {
        const existingBadges = (userSnap.data() as UserPublic).badges;
        await updateDoc(userRef, {
          badges: {
            ...existingBadges,
            ...claimPayload,
          },
          updatedAt: now,
        });
      }
      await updateDoc(adminDoc(this.fb.db, 'users', params.request.userId, 'private', 'profile'), {
        verificationStatus: 'approved',
        updatedAt: now,
      }).catch(() => undefined);
    } else {
      await updateDoc(adminDoc(this.fb.db, 'users', params.request.userId, 'private', 'profile'), {
        verificationStatus: 'rejected',
        updatedAt: now,
      }).catch(() => undefined);
    }

    await updateDoc(adminDoc(this.fb.db, 'verificationRequests', params.request.id), {
      status: nextStatus,
      reviewedBy: actorId,
      rejectionReason: params.approve ? null : params.reasonOrNote.trim(),
      reviewedAt: now,
    });

    await this.writeAuditLog(
      params.approve ? `verification_approved_${params.request.type}` : 'verification_rejected',
      'verificationRequest',
      params.request.id,
      params.reasonOrNote || `${nextStatus} ${params.request.type} verification for ${params.request.userId}`
    );
  }

  // ── Publishers & News ───────────────────────────────────────────────────

  async fetchPublishers(): Promise<Publisher[]> {
    const snap = await getDocs(query(adminCollection(this.fb.db, 'publishers'), limit(100)));
    return snap.docs
      .map((d) => d.data() as Publisher)
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  async createOrUpdatePublisher(input: {
    id?: string;
    name: string;
    type: Publisher['type'];
    bio: string;
    websiteUrl: string;
    isVerified: boolean;
    status: Publisher['status'];
  }): Promise<Publisher> {
    const now = Date.now();
    const id = input.id || `pub_${input.name.toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 24)}_${now}`;
    const docData: Publisher = {
      id,
      name: input.name.trim(),
      type: input.type,
      logoUrl: null,
      bio: input.bio.trim(),
      websiteUrl: input.websiteUrl.trim(),
      approvedLocalityIds: ['loc_in_ga'],
      ownerUserIds: [],
      rssFeedUrl: null,
      rssApproved: false,
      isVerified: input.isVerified,
      status: input.status,
      createdAt: now,
      updatedAt: now,
    };
    await setDoc(adminDoc(this.fb.db, 'publishers', id), docData, { merge: true });
    await this.writeAuditLog('publisher_upserted', 'publisher', id, `${docData.name} (${docData.status})`);
    return docData;
  }

  async updatePublisherStatus(
    publisher: Publisher,
    status: Publisher['status'],
    isVerified: boolean
  ): Promise<void> {
    await updateDoc(adminDoc(this.fb.db, 'publishers', publisher.id), {
      status,
      isVerified,
      updatedAt: Date.now(),
    });
    await this.writeAuditLog(
      'publisher_status_updated',
      'publisher',
      publisher.id,
      `${publisher.name} -> ${status}, verified=${isVerified}`
    );
  }

  async fetchNewsList(maxCount = 80): Promise<NewsItem[]> {
    const snap = await getDocs(
      query(
        adminCollection(this.fb.db, 'news'),
        orderBy('sourcePublishedAt', 'desc'),
        limit(maxCount)
      )
    ).catch(() => getDocs(query(adminCollection(this.fb.db, 'news'), limit(maxCount))));
    return snap.docs
      .map((d) => d.data() as NewsItem)
      .sort((a, b) => b.sourcePublishedAt - a.sourcePublishedAt);
  }

  async publishNewsItem(input: {
    headline: string;
    excerpt: string;
    category: NewsCategory;
    label: NewsLabel;
    sourceType: NewsSourceType;
    publisherId: string | null;
    sourceName: string;
    sourceUrl: string;
    thumbnailUrl: string | null;
    localityId: string;
  }): Promise<NewsItem> {
    const now = Date.now();
    const uid = this.fb.auth.currentUser?.uid ?? 'admin';
    const seedById = new Map(GOA_LOCALITIES_SEED.map((l) => [l.id, l]));
    const node = seedById.get(input.localityId) ?? seedById.get('loc_in_ga')!;
    const snapshot = buildLocalitySnapshot(node, seedById);
    const newsId = `news_${now}_${Math.floor(Math.random() * 1000)}`;

    const item: NewsItem = {
      id: newsId,
      headline: input.headline.trim(),
      excerpt: input.excerpt.trim().slice(0, 500),
      category: input.category,
      label: input.label,
      sourceType: input.sourceType,
      publisherId: input.publisherId,
      publisherSnapshot: {
        name: input.sourceName.trim(),
        logoUrl: null,
        isVerified: input.label === 'verified_news' || input.label === 'official_update',
      },
      authorId: uid,
      sourceName: input.sourceName.trim(),
      sourceUrl: input.sourceUrl.trim(),
      thumbnailUrl: input.thumbnailUrl?.trim() || null,
      localityId: node.id,
      localityAncestors: [...node.ancestors],
      localitySnapshot: snapshot,
      sourcePublishedAt: now,
      ingestedAt: now,
      status: 'published',
      engagement: { likeCount: 0, commentCount: 0, shareCount: 0, bookmarkCount: 0 },
      createdAt: now,
      updatedAt: now,
    };

    await setDoc(adminDoc(this.fb.db, 'news', newsId), item);
    await this.writeAuditLog('news_published', 'news', newsId, item.headline);
    return item;
  }

  async updateNewsStatus(news: NewsItem, nextStatus: NewsItem['status'], note: string): Promise<void> {
    await updateDoc(adminDoc(this.fb.db, 'news', news.id), {
      status: nextStatus,
      updatedAt: Date.now(),
    });
    await this.writeAuditLog('news_status_updated', 'news', news.id, `${nextStatus}: ${note}`);
  }

  async issueNewsCorrection(params: {
    news: NewsItem;
    updatedHeadline: string;
    updatedExcerpt: string;
    correctionSummary: string;
  }): Promise<void> {
    const now = Date.now();
    const uid = this.fb.auth.currentUser?.uid ?? 'admin';
    const corrId = `corr_${now}`;
    const correction: NewsCorrection = {
      id: corrId,
      summary: params.correctionSummary.trim(),
      ...(params.updatedHeadline.trim() !== params.news.headline
        ? { previousHeadline: params.news.headline }
        : {}),
      correctedBy: uid,
      correctedAt: now,
    };

    const batch = writeBatch(this.fb.db);
    batch.update(adminDoc(this.fb.db, 'news', params.news.id), {
      headline: params.updatedHeadline.trim(),
      excerpt: params.updatedExcerpt.trim().slice(0, 500),
      status: 'corrected',
      updatedAt: now,
    });
    batch.set(adminDoc(this.fb.db, 'news', params.news.id, 'corrections', corrId), correction);
    await batch.commit();

    await this.writeAuditLog('news_corrected', 'news', params.news.id, params.correctionSummary);
  }

  // ── Citizen Reports ─────────────────────────────────────────────────────

  async fetchCitizenReports(maxCount = 80): Promise<CitizenReport[]> {
    const snap = await getDocs(
      query(
        adminCollection(this.fb.db, 'citizenReports'),
        orderBy('createdAt', 'desc'),
        limit(maxCount)
      )
    ).catch(() => getDocs(query(adminCollection(this.fb.db, 'citizenReports'), limit(maxCount))));
    return snap.docs
      .map((d) => d.data() as CitizenReport)
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  async transitionCitizenReport(params: {
    report: CitizenReport;
    toStatus: CitizenReportStatus;
    note: string;
  }): Promise<void> {
    if (!isValidCitizenReportTransition(params.report.status, params.toStatus)) {
      throw new Error(
        `Transition from "${params.report.status}" to "${params.toStatus}" is not permitted.`
      );
    }
    const role = (await this.fb.getCurrentStaffRole(false)) ?? 'moderator';
    const uid = this.fb.auth.currentUser?.uid ?? 'mod';
    const now = Date.now();
    const eventId = `evt_${now}`;
    const eventDoc: CitizenReportStatusEvent = {
      id: eventId,
      fromStatus: params.report.status,
      toStatus: params.toStatus,
      note: params.note.trim(),
      actorId: uid,
      actorRole: role,
      createdAt: now,
    };

    const batch = writeBatch(this.fb.db);
    batch.update(adminDoc(this.fb.db, 'citizenReports', params.report.id), {
      status: params.toStatus,
      updatedAt: now,
    });
    batch.set(
      adminDoc(this.fb.db, 'citizenReports', params.report.id, 'statusHistory', eventId),
      eventDoc
    );
    await batch.commit();

    await this.writeAuditLog(
      `citizen_report_${params.toStatus}`,
      'citizenReport',
      params.report.id,
      params.note
    );
  }

  // ── Content Moderation, Community Posts & Emergency Alerts ──────────────

  async fetchRecentPosts(maxCount = 80): Promise<Post[]> {
    const snap = await getDocs(
      query(adminCollection(this.fb.db, 'posts'), orderBy('createdAt', 'desc'), limit(maxCount))
    ).catch(() => getDocs(query(adminCollection(this.fb.db, 'posts'), limit(maxCount))));
    return snap.docs
      .map((d) => d.data() as Post)
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  async fetchCommunityPostIdentities(): Promise<{ identities: CommunityIdentityOption[]; communityPostSchedulingEnabled: boolean; warnings?: string[] }> {
    const res = await this.fb.callWorker<{ identities: CommunityIdentityOption[]; communityPostSchedulingEnabled: boolean; warnings?: string[] }>(
      '/v1/admin/cms/community-identities', undefined, 'GET'
    );
    return res;
  }

  async fetchAdminCommunityPosts(): Promise<Post[]> {
    const res = await this.fb.callWorker<{ items: Post[] }>(
      '/v1/admin/cms/community-posts', undefined, 'GET'
    );
    return res.items;
  }

  async saveAdminCommunityPost(payload: {
    postId: string;
    body: string;
    locationId: string;
    categoryTag: string;
    externalLinks: string[];
    media: MediaAttachment[];
    visibility: 'public' | 'locality';
    workflowState: NonNullable<Post['workflowState']>;
    scheduledAt: number | null;
    publisherIdentityId: string;
  }, postId?: string): Promise<Post> {
    const res = await this.fb.callWorker<{ post: Post }>(
      postId
        ? `/v1/admin/cms/community-posts/${encodeURIComponent(postId)}`
        : '/v1/admin/cms/community-posts',
      payload,
      postId ? 'PATCH' : 'POST'
    );
    return res.post;
  }

  async transitionAdminCommunityPost(
    postId: string,
    workflowState: NonNullable<Post['workflowState']>,
    scheduledAt: number | null = null
  ): Promise<Post> {
    const res = await this.fb.callWorker<{ post: Post }>(
      `/v1/admin/cms/community-posts/${encodeURIComponent(postId)}`,
      { workflowState, scheduledAt },
      'PATCH'
    );
    return res.post;
  }

  async uploadAdminPostImage(postId: string, file: File): Promise<MediaAttachment> {
    if (!file.type.startsWith('image/') || file.size > 10 * 1024 * 1024) {
      throw new Error('Choose an image no larger than 10 MB.');
    }
    const source = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(source.width, source.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(source.width * scale));
    canvas.height = Math.max(1, Math.round(source.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Image compression is not supported in this browser.');
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    source.close();
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error('Could not compress image.')), 'image/jpeg', 0.82));
    if (blob.size > 10 * 1024 * 1024) throw new Error('Compressed image exceeds the 10 MB upload limit.');

    const presign = await this.fb.callWorker<{
      mediaId: string; objectKey: string; uploadUrl: string; publicUrl: string;
      requiredHeaders: Record<string, string>; thumbnailUrl: string | null; thumbnailObjectKey: string | null;
    }>('/v1/media/presign-upload', {
      scope: 'post_image', entityId: postId, mimeType: 'image/jpeg', fileSize: blob.size,
      width: canvas.width, height: canvas.height, includeThumbnail: false,
    }, 'POST');
    const upload = await fetch(presign.uploadUrl, { method: 'PUT', headers: presign.requiredHeaders, body: blob });
    if (!upload.ok) throw new Error(`Image upload failed (${upload.status}).`);
    const now = Date.now();
    const asset = {
      mediaId: presign.mediaId,
      ownerId: this.fb.auth.currentUser?.uid ?? '',
      postId,
      objectKey: presign.objectKey,
      publicUrl: presign.publicUrl,
      mediaType: 'image' as const,
      mimeType: 'image/jpeg',
      fileSize: blob.size,
      width: canvas.width,
      height: canvas.height,
      thumbnailUrl: presign.thumbnailUrl,
      thumbnailObjectKey: presign.thumbnailObjectKey,
      createdAt: now,
      uploadStatus: 'uploaded' as const,
    };
    await setDoc(adminDoc(this.fb.db, 'media', presign.mediaId), asset);
    return {
      mediaId: presign.mediaId,
      objectKey: presign.objectKey,
      url: presign.publicUrl,
      ...(presign.thumbnailUrl ? { thumbUrl: presign.thumbnailUrl } : {}),
      ...(presign.thumbnailObjectKey ? { thumbnailObjectKey: presign.thumbnailObjectKey } : {}),
      type: 'image', mimeType: 'image/jpeg', fileSize: blob.size,
      width: canvas.width, height: canvas.height,
    };
  }

  async updatePostModerationStatus(params: {
    post: Post;
    moderationStatus: ModerationStatus;
    note: string;
  }): Promise<void> {
    const patch: Record<string, unknown> = {
      moderationStatus: params.moderationStatus,
      updatedAt: Date.now(),
    };
    if (params.post.publisherIdentity) {
      patch['workflowState'] = params.moderationStatus === 'active'
        ? 'published'
        : params.moderationStatus === 'hidden'
          ? 'hidden'
          : params.moderationStatus === 'removed'
            ? 'archived'
            : 'pending_approval';
      if (params.moderationStatus !== 'active') patch['scheduledAt'] = null;
    }
    await updateDoc(adminDoc(this.fb.db, 'posts', params.post.id), patch);
    await this.writeAuditLog(
      `post_${params.moderationStatus}`,
      'post',
      params.post.id,
      params.note || `Marked post ${params.moderationStatus}`
    );
  }

  async fetchContentReports(maxCount = 80): Promise<ContentReport[]> {
    const snap = await getDocs(
      query(
        adminCollection(this.fb.db, 'contentReports'),
        orderBy('createdAt', 'desc'),
        limit(maxCount)
      )
    ).catch(() =>
      getDocs(query(adminCollection(this.fb.db, 'contentReports'), limit(maxCount)))
    );
    return snap.docs
      .map((d) => d.data() as ContentReport)
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  async fetchReportedContent(report: ContentReport): Promise<Record<string, unknown> | null> {
    const normalizedPath = report.targetPath.trim().replace(/^\/+|\/+$/g, '');
    const pathParts = normalizedPath.split('/');
    if (pathParts[0] !== 'nextdoor' || pathParts[1] !== 'data') {
      throw new Error('The report contains an invalid Firestore target path.');
    }
    const documentParts = pathParts.slice(2);
    const allowedCollections: Record<ContentReport['targetType'], string[]> = {
      post: ['posts'],
      comment: ['posts', 'news'],
      news: ['news'],
      citizenReport: ['citizenReports'],
      group: ['groups'],
      user: ['users'],
      business: ['businesses'],
    };
    if (
      documentParts.length < 2 ||
      documentParts.length % 2 !== 0 ||
      !allowedCollections[report.targetType].includes(documentParts[0]!) ||
      documentParts.at(-1) !== report.targetId ||
      documentParts.some((part) => !part || part === '.' || part === '..')
    ) {
      throw new Error('The report target does not match a supported content record.');
    }

    const [collectionName, documentId, ...nestedSegments] = documentParts;
    const snapshot = await getDoc(
      adminDoc(this.fb.db, collectionName!, documentId!, ...nestedSegments)
    );
    return snapshot.exists() ? (snapshot.data() as Record<string, unknown>) : null;
  }

  async resolveContentReport(params: {
    report: ContentReport;
    status: ContentReportStatus;
    hideTargetContent: boolean;
    note: string;
  }): Promise<void> {
    const uid = this.fb.auth.currentUser?.uid ?? 'mod';
    const now = Date.now();

    if (params.hideTargetContent) {
      if (params.report.targetType === 'post') {
        await updateDoc(adminDoc(this.fb.db, 'posts', params.report.targetId), {
          moderationStatus: 'removed',
          updatedAt: now,
        }).catch(() => undefined);
      } else if (params.report.targetType === 'news') {
        await updateDoc(adminDoc(this.fb.db, 'news', params.report.targetId), {
          status: 'removed',
          updatedAt: now,
        }).catch(() => undefined);
      }
    }

    await updateDoc(adminDoc(this.fb.db, 'contentReports', params.report.id), {
      status: params.status,
      reviewedBy: uid,
      resolutionNote: params.note.trim(),
      resolvedAt: now,
    });

    await this.writeAuditLog(
      `content_report_${params.status}`,
      params.report.targetType,
      params.report.targetId,
      params.note
    );
  }

  async fetchLocalityAlerts(): Promise<LocalityAlert[]> {
    const snap = await getDocs(
      query(adminCollection(this.fb.db, 'localityAlerts'), orderBy('createdAt', 'desc'), limit(60))
    ).catch(() => getDocs(query(adminCollection(this.fb.db, 'localityAlerts'), limit(60))));
    return snap.docs
      .map((d) => d.data() as LocalityAlert)
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  async publishLocalityAlert(input: {
    localityId: string;
    title: string;
    body: string;
    severity: AlertSeverity;
    expiresInHours: number | null;
  }): Promise<LocalityAlert> {
    const now = Date.now();
    const uid = this.fb.auth.currentUser?.uid ?? 'admin';
    const seedById = new Map(GOA_LOCALITIES_SEED.map((l) => [l.id, l]));
    const node = seedById.get(input.localityId) ?? seedById.get('loc_in_ga')!;
    const snapshot = buildLocalitySnapshot(node, seedById);
    const id = `alert_${now}`;

    const alert: LocalityAlert = {
      id,
      localityId: node.id,
      localityAncestors: [...node.ancestors],
      localitySnapshot: snapshot,
      title: input.title.trim(),
      body: input.body.trim(),
      severity: input.severity,
      active: true,
      expiresAt: input.expiresInHours ? now + input.expiresInHours * 3600_000 : null,
      createdBy: uid,
      createdAt: now,
    };

    await setDoc(adminDoc(this.fb.db, 'localityAlerts', id), alert);
    await this.writeAuditLog('locality_alert_published', 'localityAlert', id, alert.title);
    return alert;
  }

  async deactivateLocalityAlert(alert: LocalityAlert): Promise<void> {
    await updateDoc(adminDoc(this.fb.db, 'localityAlerts', alert.id), { active: false });
    await this.writeAuditLog('locality_alert_deactivated', 'localityAlert', alert.id, alert.title);
  }

  // ── Localities & App Settings ───────────────────────────────────────────

  async fetchLocalities(): Promise<Locality[]> {
    // The bundled 3-district seed contains 475 nodes; keep the full seed visible after sync.
    const snap = await getDocs(query(adminCollection(this.fb.db, 'localities'), limit(500)));
    return snap.docs
      .map((d) => d.data() as Locality)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async syncSeedLocalitiesToFirestore(): Promise<number> {
    const now = Date.now();
    let count = 0;
    for (let i = 0; i < GOA_LOCALITIES_SEED.length; i += 400) {
      const chunk = GOA_LOCALITIES_SEED.slice(i, i + 400);
      const batch = writeBatch(this.fb.db);
      for (const node of chunk) {
        const docData: Locality = {
          ...node,
          createdAt: now,
          updatedAt: now,
        };
        batch.set(adminDoc(this.fb.db, 'localities', node.id), docData, { merge: true });
        count += 1;
      }
      await batch.commit();
    }
    await this.writeAuditLog('localities_seed_synced', 'locality', 'goa', `Synced ${count} nodes`);
    return count;
  }

  async createLocalityNode(input: {
    name: string;
    level: LocalityLevel;
    parentId: string;
  }): Promise<Locality> {
    const cleanSlug = input.name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const idSlug = cleanSlug.replace(/-/g, '_');
    const id = `${input.parentId}_${idSlug}`.slice(0, 120);
    const parentSnap = await getDoc(adminDoc(this.fb.db, 'localities', input.parentId));
    const seedParent = GOA_LOCALITIES_SEED.find((l) => l.id === input.parentId);
    const parentAncestors = parentSnap.exists()
      ? (parentSnap.data() as Locality).ancestors
      : seedParent?.ancestors ?? ['loc_in', 'loc_in_ga', input.parentId];
    const now = Date.now();

    const locality: Locality = {
      id,
      name: input.name.trim(),
      slug: cleanSlug,
      level: input.level,
      parentId: input.parentId,
      ancestors: [...parentAncestors, id],
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };

    await setDoc(adminDoc(this.fb.db, 'localities', id), locality);
    await this.writeAuditLog('locality_created', 'locality', id, locality.name);
    return locality;
  }

  async toggleLocalityActive(locality: Locality): Promise<void> {
    await updateDoc(adminDoc(this.fb.db, 'localities', locality.id), {
      isActive: !locality.isActive,
      updatedAt: Date.now(),
    });
    await this.writeAuditLog(
      'locality_toggled',
      'locality',
      locality.id,
      `${locality.name} -> isActive=${!locality.isActive}`
    );
  }

  async fetchAppSettings(): Promise<AppSettings> {
    const snap = await getDoc(adminDoc(this.fb.db, 'appSettings', 'global'));
    if (snap.exists()) {
      return snap.data() as AppSettings;
    }
    return {
      id: 'global',
      appDisplayName: REMOTE_CONFIG_DEFAULTS.app_display_name,
      featureFlags: {
        marketplaceEnabled: REMOTE_CONFIG_DEFAULTS.marketplace_enabled,
        groupsEnabled: REMOTE_CONFIG_DEFAULTS.groups_enabled,
        eventsEnabled: REMOTE_CONFIG_DEFAULTS.events_enabled,
        businessesEnabled: REMOTE_CONFIG_DEFAULTS.businesses_enabled,
      },
      updatedAt: Date.now(),
    };
  }

  async saveAppSettings(settings: AppSettings): Promise<void> {
    const payload: AppSettings = {
      ...settings,
      id: 'global',
      updatedAt: Date.now(),
    };
    await setDoc(adminDoc(this.fb.db, 'appSettings', 'global'), payload, { merge: true });
    await this.writeAuditLog(
      'app_settings_updated',
      'appSettings',
      'global',
      JSON.stringify(payload.featureFlags)
    );
  }
}
