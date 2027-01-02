import { Injectable, inject } from '@angular/core';
import { Store } from '@ngrx/store';
import {
  deleteDoc,
  getCountFromServer,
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
import { WebCacheActions } from '../../web/store/web-cache.actions';
import {
  DEFAULT_GUEST_ACCESS_CONFIG,
  GOA_LOCALITIES_SEED,
  REMOTE_CONFIG_DEFAULTS,
  buildEventFromNewsInput,
  buildLocalityAlertFromNewsInput,
  buildLocalitySnapshot,
  formatNewsCategoryLabel,
  getDeterministicPublisherAlertId,
  getDeterministicPublisherEventId,
  isExpiredTimestamp,
  isValidCitizenReportTransition,
  normalizeGuestAccessConfig,
  type AlertSeverity,
  type AppSettings,
  type BusinessClaimRequest,
  type BusinessProfile,
  type CitizenReport,
  type CitizenReportStatus,
  type CitizenReportStatusEvent,
  type Comment,
  type ContentReport,
  type ContentReportStatus,
  type EventCategory,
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
import {
  assertSafeExternalHttpUrl,
  hasCmsPermission,
  randomShortId,
  requireStaffContext,
  safeCommunityExternalLinks,
  type StaffActorContext,
} from '../services/admin-firestore-helpers';

export interface LocalityUserCount {
  localityId: string;
  localityName: string;
  talukaName: string | null;
  districtName: string | null;
  count: number;
  users: UserPublic[];
}

export interface OverviewStats {
  totalUsersLoaded: number;
  activeLocalitiesLoaded: number;
  activePostsCount: number;
  publishedNewsCount: number;
  openCitizenReportsCount: number;
  pendingContentReportsCount: number;
  pendingVerificationsCount: number;
  pendingBusinessClaimsCount: number;
  activeAlertsCount: number;
  expiredActiveAlertsCount: number;
  queuedNewsCount: number;
  draftNewsCount: number;
  rejectedNewsCount: number;
  d1Overview?: {
    businessesTotal: number;
    businessesActive: number;
    businessRecommendations: number;
    newsArticlesTotal: number;
    newsPublished: number;
    cache: 'KV-HIT' | 'D1-FRESH';
    generatedAt: number;
  } | null;
  totalLikesCount: number;
  totalCommentsCount: number;
  totalBookmarksCount: number;
  activeUsers7dCount: number;
  recentLogs: ModerationLog[];
  localityUserCounts: LocalityUserCount[];
}

export interface CommunityIdentityOption {
  id: string;
  kind: NonNullable<Post['publisherIdentity']>['kind'];
  label: string;
  avatarUrl: string | null;
  verified: boolean;
}

export function buildAdminPostReplyDocLocal(params: {
  commentId: string;
  actorUid: string;
  isAdmin: boolean;
  post: Pick<Post, 'id' | 'moderationStatus'>;
  body: string;
  authorLabel?: string | null;
  nowMs?: number;
}): Comment {
  if (!params.isAdmin) {
    throw new Error('Administrator privileges are required to post official replies.');
  }
  if (params.post.moderationStatus !== 'active') {
    throw new Error('Only active community posts can receive replies.');
  }
  const cleanBody = params.body.trim();
  if (!cleanBody) {
    throw new Error('Enter a reply before posting.');
  }
  const rawLabel = (params.authorLabel ?? '').trim();
  const displayName = (rawLabel.length >= 2 ? rawLabel : 'Goa Connect').slice(0, 60);
  const now = params.nowMs ?? Date.now();
  return {
    id: params.commentId,
    authorId: params.actorUid,
    authorSnapshot: {
      displayName,
      avatarUrl: null,
      badges: {
        verifiedResident: false,
        verifiedLocalityId: null,
        verifiedPublisher: false,
        verifiedBusiness: false,
      },
    },
    parentCommentId: null,
    body: cleanBody.slice(0, 1000),
    replyCount: 0,
    moderationStatus: 'active',
    createdAt: now,
    updatedAt: now,
  };
}

export function resolveCitizenReportClosureSteps(
  fromStatus: CitizenReportStatus,
  resolution: 'resolved' | 'rejected'
): CitizenReportStatus[] {
  if (fromStatus === 'resolved' || fromStatus === 'rejected') {
    return [];
  }
  if (resolution === 'rejected') {
    return isValidCitizenReportTransition(fromStatus, 'rejected') ? ['rejected'] : [];
  }
  if (isValidCitizenReportTransition(fromStatus, 'resolved')) {
    return ['resolved'];
  }
  if (
    (fromStatus === 'submitted' || fromStatus === 'under_review') &&
    isValidCitizenReportTransition(fromStatus, 'verified') &&
    isValidCitizenReportTransition('verified', 'resolved')
  ) {
    return ['verified', 'resolved'];
  }
  return [];
}

@Injectable({ providedIn: 'root' })
export class AdminDataService {
  private readonly fb = inject(FirebaseService);
  private readonly store = inject(Store, { optional: true });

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

  private overviewCache: { data: OverviewStats; cachedAt: number } | null = null;
  private readonly overviewCacheTtlMs = 2 * 60 * 1000;

  async fetchOverviewStats(forceRefresh = false): Promise<OverviewStats> {
    if (
      !forceRefresh &&
      this.overviewCache &&
      Date.now() - this.overviewCache.cachedAt < this.overviewCacheTtlMs
    ) {
      return this.overviewCache.data;
    }
    const safeDocs = async (promise: Promise<{ docs: Array<{ data: () => unknown }>; size: number }>) => {
      try {
        return await this.withTimeout(promise, 'Firestore overview', 12_000);
      } catch {
        return { docs: [], size: 0 };
      }
    };

    const safeCount = async (q: ReturnType<typeof query>): Promise<number> => {
      try {
        const snap = await getCountFromServer(q);
        return snap.data().count ?? 0;
      } catch {
        return 0;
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
      pendingBusinessClaimsCount,
      queuedNewsCount,
      draftNewsCount,
      rejectedNewsCount,
      d1OverviewStats,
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
      safeCount(
        query(adminCollection(this.fb.db, 'businessClaims'), where('status', '==', 'pending'))
      ),
      safeCount(
        query(adminCollection(this.fb.db, 'newsArticles'), where('publishingStatus', '==', 'queued'))
      ),
      safeCount(
        query(
          adminCollection(this.fb.db, 'newsArticles'),
          where('publishingStatus', '==', 'imported_draft')
        )
      ),
      safeCount(
        query(adminCollection(this.fb.db, 'newsArticles'), where('publishingStatus', '==', 'rejected'))
      ),
      this.fb
        .callWorker<{
          cache: 'KV-HIT' | 'D1-FRESH';
          generatedAt: number;
          d1Counts: {
            businessesTotal: number;
            businessesActive: number;
            businessRecommendations: number;
            newsArticlesTotal: number;
            newsPublished: number;
            newsQueued: number;
            newsDraft: number;
            newsRejected: number;
          };
        }>(`/v1/admin/overview/stats${forceRefresh ? '?refresh=true' : ''}`, undefined, 'GET')
        .catch(() => null),
    ]);

    const posts = postsSnap.docs.map((d) => d.data() as Post);
    const newsItems = newsSnap.docs.map((d) => d.data() as NewsItem);
    const citizenReports = reportsSnap.docs.map((d) => d.data() as CitizenReport);
    const contentReports = contentReportsSnap.docs.map((d) => d.data() as ContentReport);
    const verifications = verificationsSnap.docs.map((d) => d.data() as VerificationRequest);
    const alerts = alertsSnap.docs.map((d) => d.data() as LocalityAlert);
    const localities = locSnap.docs.map((d) => d.data() as Locality);
    const locMap = new Map<string, Locality>();
    for (const loc of localities) {
      if (loc.id) locMap.set(loc.id, loc);
    }

    const userCountMap = new Map<string, LocalityUserCount>();
    for (const docSnap of usersSnap.docs) {
      const user = docSnap.data() as UserPublic;
      const locId = user.homeLocalityId || user.homeLocalitySnapshot?.id || '__none__';
      if (locId === 'loc_in_ga') continue;
      const existing = userCountMap.get(locId);
      if (existing) {
        existing.count += 1;
        existing.users.push(user);
        continue;
      }
      if (locId === '__none__') {
        userCountMap.set(locId, {
          localityId: locId,
          localityName: 'No locality selected',
          talukaName: null,
          districtName: null,
          count: 1,
          users: [user],
        });
      } else {
        const seeded = locMap.get(locId);
        const snap = user.homeLocalitySnapshot;
        const resolvedName = snap?.name || seeded?.name || locId;
        if (resolvedName.trim().toLowerCase() === 'goa') continue;
        userCountMap.set(locId, {
          localityId: locId,
          localityName: resolvedName,
          talukaName: snap?.talukaName || (seeded?.parentId ? locMap.get(seeded.parentId)?.name : null) || null,
          districtName: snap?.districtName || null,
          count: 1,
          users: [user],
        });
      }
    }
    const localityUserCounts = Array.from(userCountMap.values()).sort(
      (a, b) => b.count - a.count || a.localityName.localeCompare(b.localityName)
    );

    const now = Date.now();
    const sevenDaysAgo = now - 7 * 24 * 60 * 60 * 1000;
    const totalLikesCount =
      posts.reduce((sum, p) => sum + (p.engagement?.likeCount ?? 0), 0) +
      newsItems.reduce((sum, n) => sum + (n.engagement?.likeCount ?? 0), 0);
    const totalCommentsCount =
      posts.reduce((sum, p) => sum + (p.engagement?.commentCount ?? 0), 0) +
      newsItems.reduce((sum, n) => sum + (n.engagement?.commentCount ?? 0), 0);
    const totalBookmarksCount =
      posts.reduce((sum, p) => sum + (p.engagement?.bookmarkCount ?? 0), 0) +
      newsItems.reduce((sum, n) => sum + (n.engagement?.bookmarkCount ?? 0), 0);
    const activeUsers7dCount = usersSnap.docs.filter((docSnap) => {
      const u = docSnap.data() as Partial<UserPublic>;
      return (u.lastActiveAt ?? u.updatedAt ?? 0) >= sevenDaysAgo;
    }).length;

    const recentLogs = logsSnap.docs
      .map((d) => d.data() as ModerationLog)
      .sort((a, b) => b.createdAt - a.createdAt);

    const result: OverviewStats = {
      totalUsersLoaded: usersSnap.size,
      activeLocalitiesLoaded: localities.filter((l) => l.isActive !== false).length,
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
      pendingBusinessClaimsCount,
      activeAlertsCount: alerts.filter((a) => a.active && !isExpiredTimestamp(a.expiresAt, now)).length,
      expiredActiveAlertsCount: alerts.filter((a) => a.active && isExpiredTimestamp(a.expiresAt, now)).length,
      queuedNewsCount:
        d1OverviewStats && d1OverviewStats.d1Counts.newsArticlesTotal > 0
          ? d1OverviewStats.d1Counts.newsQueued
          : queuedNewsCount,
      draftNewsCount:
        d1OverviewStats && d1OverviewStats.d1Counts.newsArticlesTotal > 0
          ? d1OverviewStats.d1Counts.newsDraft
          : draftNewsCount,
      rejectedNewsCount:
        d1OverviewStats && d1OverviewStats.d1Counts.newsArticlesTotal > 0
          ? d1OverviewStats.d1Counts.newsRejected
          : rejectedNewsCount,
      d1Overview: d1OverviewStats
        ? {
            businessesTotal: d1OverviewStats.d1Counts.businessesTotal,
            businessesActive: d1OverviewStats.d1Counts.businessesActive,
            businessRecommendations: d1OverviewStats.d1Counts.businessRecommendations,
            newsArticlesTotal: d1OverviewStats.d1Counts.newsArticlesTotal,
            newsPublished: d1OverviewStats.d1Counts.newsPublished,
            cache: d1OverviewStats.cache,
            generatedAt: d1OverviewStats.generatedAt,
          }
        : null,
      totalLikesCount,
      totalCommentsCount,
      totalBookmarksCount,
      activeUsers7dCount,
      recentLogs,
      localityUserCounts,
    };
    this.overviewCache = { data: result, cachedAt: Date.now() };
    return result;
  }

  /**
   * Lightweight server-side counts for urgent sidebar badges (1 read per query).
   */
  async fetchUrgentAttentionCounts(): Promise<{
    moderationTotal: number;
    contentReportsPending: number;
    citizenReportsOpen: number;
    verificationsTotal: number;
    newsQueuePending: number;
  }> {
    const safeCount = async (q: ReturnType<typeof query>): Promise<number> => {
      try {
        const snap = await getCountFromServer(q);
        return snap.data().count ?? 0;
      } catch {
        return 0;
      }
    };

    const [
      contentReportsPending,
      citizenReportsOpen,
      verificationsPending,
      businessClaimsPending,
      newsQueuePending,
    ] = await Promise.all([
      safeCount(
        query(
          adminCollection(this.fb.db, 'contentReports'),
          where('status', 'in', ['pending', 'reviewing'])
        )
      ),
      safeCount(
        query(
          adminCollection(this.fb.db, 'citizenReports'),
          where('status', 'in', ['submitted', 'under_review'])
        )
      ),
      safeCount(
        query(
          adminCollection(this.fb.db, 'verificationRequests'),
          where('status', '==', 'pending')
        )
      ),
      safeCount(
        query(adminCollection(this.fb.db, 'businessClaims'), where('status', '==', 'pending'))
      ),
      safeCount(
        query(
          adminCollection(this.fb.db, 'newsArticles'),
          where('publishingStatus', 'in', ['queued', 'imported_draft'])
        )
      ),
    ]);

    return {
      moderationTotal: contentReportsPending + citizenReportsOpen,
      contentReportsPending,
      citizenReportsOpen,
      verificationsTotal: verificationsPending + businessClaimsPending,
      newsQueuePending,
    };
  }

  // ── Users & Verifications ───────────────────────────────────────────────

  async fetchUsers(maxCount = 80): Promise<UserPublic[]> {
    const snap = await getDocs(
      query(adminCollection(this.fb.db, 'users'), orderBy('createdAt', 'desc'), limit(maxCount))
    ).catch(() => getDocs(query(adminCollection(this.fb.db, 'users'), limit(maxCount))));
    return snap.docs.map((d) => d.data() as UserPublic);
  }

  /**
   * Reads `email` from `users/{uid}/private/profile` for each user (moderator/admin only).
   * Missing docs or read errors resolve gracefully so the table always renders.
   */
  async fetchUserEmails(userIds: readonly string[]): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    const unique = Array.from(new Set(userIds.filter(Boolean)));
    if (unique.length === 0) return map;

    const batchSize = 15;
    for (let i = 0; i < unique.length; i += batchSize) {
      const chunk = unique.slice(i, i + batchSize);
      const entries = await Promise.all(
        chunk.map(async (uid) => {
          try {
            const snap = await getDoc(adminDoc(this.fb.db, 'users', uid, 'private', 'profile'));
            const email = snap.exists()
              ? String((snap.data() as { email?: string | null }).email ?? '').trim()
              : '';
            return [uid, email] as const;
          } catch {
            return [uid, ''] as const;
          }
        })
      );
      for (const [uid, email] of entries) {
        if (email) map.set(uid, email);
      }
    }
    return map;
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

  async deleteUserProfile(user: UserPublic): Promise<void> {
    await deleteDoc(adminDoc(this.fb.db, 'users', user.id));
    await this.writeAuditLog(
      'user_profile_deleted',
      'user',
      user.id,
      `Deleted Firestore profile for ${user.displayName} (@${user.handle})`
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

  // ── Business Claims & Verification Governance ───────────────────────────

  async fetchBusinessClaims(maxCount = 80): Promise<BusinessClaimRequest[]> {
    const snap = await getDocs(
      query(
        adminCollection(this.fb.db, 'businessClaims'),
        orderBy('createdAt', 'desc'),
        limit(maxCount)
      )
    ).catch(() => getDocs(query(adminCollection(this.fb.db, 'businessClaims'), limit(maxCount))));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<BusinessClaimRequest, 'id'>) }))
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  async fetchBusinessesAdmin(maxCount = 120): Promise<BusinessProfile[]> {
    const snap = await getDocs(
      query(adminCollection(this.fb.db, 'businesses'), orderBy('updatedAt', 'desc'), limit(maxCount))
    ).catch(() => getDocs(query(adminCollection(this.fb.db, 'businesses'), limit(maxCount))));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<BusinessProfile, 'id'>) }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async decideBusinessClaimAdmin(params: {
    claim: BusinessClaimRequest;
    approve: boolean;
    verifyBusiness: boolean;
    note: string;
  }): Promise<void> {
    const { actorId } = this.currentActor();
    const now = Date.now();
    try {
      await this.fb.callWorker(`/v1/community/admin/claims/${params.claim.id}/decision`, {
        decision: params.approve ? 'approved' : 'rejected',
        verifyBusiness: params.verifyBusiness,
        note: params.note,
      });
    } catch {
      await updateDoc(adminDoc(this.fb.db, 'businessClaims', params.claim.id), {
        status: params.approve ? 'approved' : 'rejected',
        reviewedBy: actorId,
        rejectionReason: params.approve ? null : params.note.trim() || 'Claim rejected',
        reviewedAt: now,
        updatedAt: now,
      });
      if (params.approve) {
        const bizSnap = await getDoc(adminDoc(this.fb.db, 'businesses', params.claim.businessId));
        const existing = bizSnap.exists() ? (bizSnap.data() as BusinessProfile) : null;
        const reps = Array.from(
          new Set([...(existing?.authorizedRepresentatives ?? []), params.claim.claimantUserId])
        );
        await updateDoc(adminDoc(this.fb.db, 'businesses', params.claim.businessId), {
          ownerId: params.claim.claimantUserId,
          claimedStatus: 'claimed',
          claimedBy: params.claim.claimantUserId,
          claimedAt: now,
          authorizedRepresentatives: reps,
          status: existing?.status === 'pending' ? 'active' : (existing?.status ?? 'active'),
          ...(params.verifyBusiness
            ? {
                isVerified: true,
                verificationStatus: 'verified',
                verifiedBy: actorId,
                verifiedAt: now,
              }
            : {}),
          updatedAt: now,
        });
      }
      await this.writeAuditLog(
        params.approve ? 'approve_business_claim' : 'reject_business_claim',
        'business',
        params.claim.businessId,
        params.note || `Claim ${params.claim.id} ${params.approve ? 'approved' : 'rejected'}`
      );
    }
  }

  async verifyOrSuspendBusinessAdmin(params: {
    business: BusinessProfile;
    verificationStatus?: 'verified' | 'unverified' | 'rejected';
    status?: 'pending' | 'active' | 'suspended';
    note: string;
  }): Promise<void> {
    const { actorId } = this.currentActor();
    const now = Date.now();
    try {
      await this.fb.callWorker(`/v1/community/admin/businesses/${params.business.id}/verify`, {
        verificationStatus: params.verificationStatus,
        status: params.status,
        note: params.note,
      });
    } catch {
      const nextVerif =
        params.verificationStatus ??
        params.business.verificationStatus ??
        (params.business.isVerified ? 'verified' : 'unverified');
      const nextVerified = nextVerif === 'verified';
      await updateDoc(adminDoc(this.fb.db, 'businesses', params.business.id), {
        verificationStatus: nextVerif,
        isVerified: nextVerified,
        status: params.status ?? params.business.status,
        verifiedBy: nextVerified ? actorId : null,
        verifiedAt: nextVerified ? now : null,
        updatedAt: now,
      });
      await this.writeAuditLog(
        `business_${params.status ?? params.business.status}_${nextVerif}`,
        'business',
        params.business.id,
        params.note
      );
    }
  }

  // ── Publishers & News ───────────────────────────────────────────────────

  async fetchPublishers(): Promise<Publisher[]> {
    const snap = await getDocs(query(adminCollection(this.fb.db, 'publishers'), limit(200)));
    return snap.docs
      .map((d) => d.data() as Publisher)
      .sort((a, b) => (b.updatedAt ?? b.createdAt ?? 0) - (a.updatedAt ?? a.createdAt ?? 0));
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
    expiresAt?: number | null;
    alsoPublishAlert?: {
      severity: AlertSeverity;
      expiresAt?: number | null;
      title?: string;
      body?: string;
    } | null;
    alsoPublishEvent?: {
      category: EventCategory;
      startAt: number;
      endAt?: number | null;
      venue?: string;
      coverUrl?: string | null;
      title?: string;
      description?: string;
    } | null;
  }): Promise<NewsItem> {
    const now = Date.now();
    const uid = this.fb.auth.currentUser?.uid ?? 'admin';
    const seedById = new Map(GOA_LOCALITIES_SEED.map((l) => [l.id, l]));
    const node = seedById.get(input.localityId) ?? seedById.get('loc_in_ga')!;
    const snapshot = buildLocalitySnapshot(node, seedById);
    const newsId = `news_${now}_${Math.floor(Math.random() * 1000)}`;
    const newsExpiresAt = input.expiresAt ?? null;

    const item: NewsItem = {
      id: newsId,
      headline: input.headline.trim(),
      excerpt: input.excerpt.trim().slice(0, 500),
      category: input.category,
      categoryLabel: formatNewsCategoryLabel(input.category),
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
      ...(newsExpiresAt !== null ? { expiresAt: newsExpiresAt } : {}),
      status: 'published',
      engagement: { likeCount: 0, commentCount: 0, shareCount: 0, bookmarkCount: 0 },
      createdAt: now,
      updatedAt: now,
    };

    const batch = writeBatch(this.fb.db);
    batch.set(adminDoc(this.fb.db, 'news', newsId), item);
    if (input.alsoPublishAlert) {
      const alertId = getDeterministicPublisherAlertId(newsId);
      const alert = buildLocalityAlertFromNewsInput({
        alertId,
        title: input.alsoPublishAlert.title ?? item.headline,
        body: input.alsoPublishAlert.body ?? item.excerpt,
        publisherName: item.sourceName,
        severity: input.alsoPublishAlert.severity,
        localityNode: node,
        snapshot,
        expiresAt:
          input.alsoPublishAlert.expiresAt !== undefined
            ? input.alsoPublishAlert.expiresAt
            : newsExpiresAt,
        createdBy: uid,
        nowMs: now,
      });
      batch.set(adminDoc(this.fb.db, 'localityAlerts', alertId), alert);
    }
    if (input.alsoPublishEvent) {
      const eventId = getDeterministicPublisherEventId(newsId);
      const ev = buildEventFromNewsInput({
        eventId,
        title: input.alsoPublishEvent.title ?? item.headline,
        description: input.alsoPublishEvent.description ?? item.excerpt,
        category: input.alsoPublishEvent.category,
        startAt: input.alsoPublishEvent.startAt,
        endAt: input.alsoPublishEvent.endAt ?? null,
        venue: input.alsoPublishEvent.venue?.trim() || node.name,
        localityNode: node,
        snapshot,
        coverUrl:
          input.alsoPublishEvent.coverUrl !== undefined
            ? input.alsoPublishEvent.coverUrl
            : item.thumbnailUrl ?? null,
        organizerId: uid,
        organizerName: item.sourceName,
        nowMs: now,
      });
      batch.set(adminDoc(this.fb.db, 'events', eventId), ev);
    }
    await batch.commit();
    await this.writeAuditLog('news_published', 'news', newsId, item.headline);
    if (input.alsoPublishAlert) {
      await this.writeAuditLog(
        'locality_alert_published',
        'localityAlert',
        getDeterministicPublisherAlertId(newsId),
        item.headline
      );
    }
    if (input.alsoPublishEvent) {
      await this.writeAuditLog(
        'event_published',
        'event',
        getDeterministicPublisherEventId(newsId),
        item.headline
      );
    }
    this.store?.dispatch(WebCacheActions.invalidateFeedCaches());
    return item;
  }

  async updateNewsStatus(news: NewsItem, nextStatus: NewsItem['status'], note: string): Promise<void> {
    const now = Date.now();
    await updateDoc(adminDoc(this.fb.db, 'news', news.id), {
      status: nextStatus,
      updatedAt: now,
    });
    const artSnap = await getDoc(adminDoc(this.fb.db, 'newsArticles', news.id)).catch(() => null);
    if (artSnap?.exists()) {
      await updateDoc(adminDoc(this.fb.db, 'newsArticles', news.id), {
        publishingStatus:
          nextStatus === 'removed'
            ? 'unpublished'
            : nextStatus === 'published'
              ? 'published'
              : nextStatus === 'rejected'
                ? 'rejected'
                : 'unpublished',
        updatedAt: now,
      }).catch(() => undefined);
    }
    if (news.id.startsWith('cms_')) {
      const cmsId = news.id.slice(4);
      const nextWorkflow = nextStatus === 'removed' ? 'archived' : 'published';
      const cmsRef = adminDoc(this.fb.db, 'cmsContent', cmsId);
      await updateDoc(cmsRef, {
        workflowState: nextWorkflow,
        updatedAt: now,
      }).catch((err) => {
        console.warn('[d1-sync] cmsContent Firestore update failed:', cmsId, err);
      });
      try {
        const freshCms = await getDoc(cmsRef);
        if (freshCms.exists()) {
          await this.fb.callWorker(
            '/v1/admin/phase5/d1/upsert',
            { type: 'cms_content', record: { id: cmsId, ...freshCms.data() }, rebuild: false },
            'POST'
          );
        }
      } catch (err) {
        console.warn('[d1-sync] cmsContent D1 sync failed after news status update:', cmsId, err);
      }
      await updateDoc(adminDoc(this.fb.db, 'posts', news.id), {
        moderationStatus: nextStatus === 'removed' ? 'hidden' : 'active',
        updatedAt: now,
      }).catch(() => undefined);
    }
    if (nextStatus === 'removed' || nextStatus === 'rejected') {
      const linkedAlertId = getDeterministicPublisherAlertId(news.id);
      await updateDoc(adminDoc(this.fb.db, 'localityAlerts', linkedAlertId), {
        active: false,
      }).catch(() => undefined);
      const linkedEventId = getDeterministicPublisherEventId(news.id);
      await updateDoc(adminDoc(this.fb.db, 'events', linkedEventId), {
        status: 'cancelled',
        updatedAt: now,
      }).catch(() => undefined);
    }
    this.store?.dispatch(WebCacheActions.invalidateFeedCaches());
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
    const cleanNote = params.note.trim();
    if (cleanNote.length < 3) {
      throw new Error('Enter a moderation note of at least 3 characters.');
    }
    const role = (await this.fb.getCurrentStaffRole(false)) ?? 'moderator';
    const uid = this.fb.auth.currentUser?.uid ?? 'mod';
    const now = Date.now();
    const eventId = `evt_${now}_${Math.random().toString(36).slice(2, 6)}`;
    const eventDoc: CitizenReportStatusEvent = {
      id: eventId,
      fromStatus: params.report.status,
      toStatus: params.toStatus,
      note: cleanNote.slice(0, 500),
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
      cleanNote.slice(0, 500)
    );
  }

  async closeCitizenReport(params: {
    report: CitizenReport;
    resolution: 'resolved' | 'rejected';
    note?: string;
  }): Promise<CitizenReportStatus> {
    const steps = resolveCitizenReportClosureSteps(params.report.status, params.resolution);
    if (steps.length === 0) {
      throw new Error(`Report is already closed (${params.report.status}).`);
    }
    const trimmed = (params.note ?? '').trim();
    const finalNote =
      trimmed.length >= 3
        ? trimmed
        : params.resolution === 'resolved'
          ? 'Marked resolved and closed by moderator review.'
          : 'Closed and rejected by moderator review.';

    let currentReport: CitizenReport = params.report;
    for (let i = 0; i < steps.length; i += 1) {
      const toStatus = steps[i]!;
      const stepNote =
        i < steps.length - 1
          ? `Verified during issue closure: ${finalNote}`
          : finalNote;
      await this.transitionCitizenReport({
        report: currentReport,
        toStatus,
        note: stepNote,
      });
      currentReport = {
        ...currentReport,
        status: toStatus,
        updatedAt: Date.now(),
      };
    }
    return steps[steps.length - 1]!;
  }

  async deleteCitizenReport(reportId: string, title?: string): Promise<void> {
    await deleteDoc(adminDoc(this.fb.db, 'citizenReports', reportId));
    await this.writeAuditLog(
      'citizen_report_deleted',
      'citizenReport',
      reportId,
      `Deleted citizen report ${title ? `"${title}"` : reportId}`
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

  async fetchQuestionPosts(maxCount = 100): Promise<Post[]> {
    const snap = await getDocs(
      query(
        adminCollection(this.fb.db, 'posts'),
        where('type', '==', 'question'),
        limit(maxCount)
      )
    ).catch(() => ({ docs: [] as never[] }));
    return snap.docs
      .map((d) => d.data() as Post)
      .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
  }

  async fetchCommunityPostIdentities(): Promise<{
    identities: CommunityIdentityOption[];
    communityPostSchedulingEnabled: boolean;
    warnings?: string[];
  }> {
    const staff = await requireStaffContext(this.fb, { permission: 'moderate_community' });
    const identities: CommunityIdentityOption[] = [];
    const warnings: string[] = [];

    if (hasCmsPermission(staff.cmsRole, 'publish_community_post')) {
      identities.push({
        id: 'goa_connect_official',
        kind: 'goa_connect_official',
        label: 'Goa Connect Official',
        avatarUrl: null,
        verified: true,
      });
    }

    const [publisherRes, contributorRes, settingsRes] = await Promise.allSettled([
      getDocs(query(adminCollection(this.fb.db, 'publishers'), limit(200))),
      getDocs(query(adminCollection(this.fb.db, 'cmsContributors'), limit(150))),
      getDoc(adminDoc(this.fb.db, 'newsPublishingSettings', 'global')),
    ]);

    if (publisherRes.status === 'fulfilled') {
      for (const docSnap of publisherRes.value.docs) {
        const pub = docSnap.data() as Record<string, unknown>;
        const tracks = (pub['verificationTracks'] ?? {}) as Record<string, unknown>;
        const owners = Array.isArray(pub['ownerUserIds']) ? pub['ownerUserIds'] : [];
        if (
          pub['status'] !== 'active' ||
          pub['verificationStatus'] !== 'verified' ||
          tracks['publisher_identity'] !== 'verified' ||
          tracks['publisher_authorization'] !== 'verified' ||
          !owners.includes(staff.uid)
        ) {
          continue;
        }
        const type = String(pub['type'] ?? '');
        const isGov = ['government_department', 'local_authority'].includes(type);
        identities.push({
          id: String(pub['id'] ?? docSnap.id),
          kind: isGov ? 'government_institution' : 'verified_organization',
          label: String(pub['name'] ?? docSnap.id),
          avatarUrl: typeof pub['logoUrl'] === 'string' ? pub['logoUrl'] : null,
          verified: true,
        });
      }
    } else {
      warnings.push('Verified publisher identities could not be loaded.');
    }

    if (contributorRes.status === 'fulfilled') {
      for (const docSnap of contributorRes.value.docs) {
        const contributor = docSnap.data() as Record<string, unknown>;
        const authorizedAdmins = Array.isArray(contributor['authorizedAdminUids'])
          ? contributor['authorizedAdminUids']
          : [];
        const cUid = String(contributor['uid'] ?? contributor['id'] ?? docSnap.id);
        if (
          contributor['isActive'] === false ||
          (!authorizedAdmins.includes(staff.uid) && cUid !== staff.uid)
        ) {
          continue;
        }
        identities.push({
          id: cUid,
          kind: 'authorized_community_account',
          label: String(contributor['displayName'] ?? cUid),
          avatarUrl: typeof contributor['avatarUrl'] === 'string' ? contributor['avatarUrl'] : null,
          verified: true,
        });
      }
    } else {
      warnings.push('Authorized community accounts could not be loaded.');
    }

    let communityPostSchedulingEnabled = false;
    if (settingsRes.status === 'fulfilled' && settingsRes.value.exists()) {
      const settingsData = settingsRes.value.data() as Record<string, unknown>;
      communityPostSchedulingEnabled = settingsData['communityPostSchedulingEnabled'] === true;
    } else if (settingsRes.status === 'rejected') {
      warnings.push('Publishing settings could not be loaded; scheduling is treated as disabled.');
    }

    return { identities, communityPostSchedulingEnabled, warnings };
  }

  async fetchAdminCommunityPosts(): Promise<Post[]> {
    await requireStaffContext(this.fb, { permission: 'moderate_community' });
    const snap = await getDocs(
      query(adminCollection(this.fb.db, 'posts'), orderBy('updatedAt', 'desc'), limit(300))
    ).catch(() => getDocs(query(adminCollection(this.fb.db, 'posts'), limit(300))));
    return snap.docs
      .map((d) => d.data() as Post)
      .filter((post) => Boolean(post.publisherIdentity))
      .sort((a, b) => (b.updatedAt ?? b.createdAt ?? 0) - (a.updatedAt ?? a.createdAt ?? 0))
      .slice(0, 150);
  }

  async saveAdminCommunityPost(
    payload: {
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
    },
    postId?: string
  ): Promise<Post> {
    return this.commitAdminCommunityPost(payload, postId);
  }

  async transitionAdminCommunityPost(
    postId: string,
    workflowState: NonNullable<Post['workflowState']>,
    scheduledAt: number | null = null
  ): Promise<Post> {
    return this.commitAdminCommunityPost({ workflowState, scheduledAt }, postId);
  }

  private async commitAdminCommunityPost(
    payload: {
      postId?: string;
      body?: string;
      locationId?: string;
      categoryTag?: string;
      externalLinks?: string[];
      media?: MediaAttachment[];
      visibility?: 'public' | 'locality';
      workflowState: NonNullable<Post['workflowState']>;
      scheduledAt: number | null;
      publisherIdentityId?: string;
    },
    targetPostId?: string
  ): Promise<Post> {
    const staff = await requireStaffContext(this.fb, { permission: 'moderate_community' });
    const existingId = targetPostId?.trim() || payload.postId?.trim() || null;
    const existingSnap = existingId
      ? await getDoc(adminDoc(this.fb.db, 'posts', existingId))
      : null;
    const existing = existingSnap?.exists() ? (existingSnap.data() as Post) : null;

    if (targetPostId && !existing) {
      throw new Error('Community post not found.');
    }
    if (existing && !existing.publisherIdentity) {
      throw new Error('This post was not created through Community Management.');
    }

    const workflowState = payload.workflowState ?? existing?.workflowState ?? 'draft';
    const allowedStates: NonNullable<Post['workflowState']>[] = [
      'draft',
      'pending_approval',
      'scheduled',
      'published',
      'hidden',
      'archived',
    ];
    if (!allowedStates.includes(workflowState)) {
      throw new Error('Invalid community post status.');
    }
    if (
      (workflowState === 'published' || workflowState === 'scheduled') &&
      !hasCmsPermission(staff.cmsRole, 'publish_community_post')
    ) {
      throw new Error('Publishing or scheduling community posts requires publish_community_post permission.');
    }

    const now = Date.now();
    const scheduledAt =
      workflowState === 'scheduled'
        ? Number(payload.scheduledAt ?? existing?.scheduledAt ?? 0)
        : null;
    if (workflowState === 'scheduled') {
      const settingsSnap = await getDoc(
        adminDoc(this.fb.db, 'newsPublishingSettings', 'global')
      );
      const schedulingEnabled =
        settingsSnap.exists() &&
        (settingsSnap.data() as Record<string, unknown>)['communityPostSchedulingEnabled'] === true;
      if (!schedulingEnabled) {
        throw new Error('Scheduled community posts are disabled in Publishing Settings.');
      }
      if (
        !Number.isFinite(scheduledAt) ||
        scheduledAt! < now + 60_000 ||
        scheduledAt! > now + 365 * 24 * 60 * 60_000
      ) {
        throw new Error(
          'Choose a schedule time at least one minute from now and within one year.'
        );
      }
    }

    const identityId =
      payload.publisherIdentityId ?? existing?.publisherIdentity?.id ?? 'goa_connect_official';
    let identity: NonNullable<Post['publisherIdentity']>;
    if (identityId === 'goa_connect_official') {
      if (!hasCmsPermission(staff.cmsRole, 'publish_community_post')) {
        throw new Error('Publishing as Goa Connect Official requires publish_community_post permission.');
      }
      identity = {
        id: identityId,
        kind: 'goa_connect_official',
        label: 'Goa Connect Official',
        avatarUrl: null,
        verified: true,
      };
    } else if (existing?.publisherIdentity?.id === identityId && existing.publisherIdentity) {
      identity = existing.publisherIdentity;
    } else {
      const [pubSnap, contribSnap] = await Promise.all([
        getDoc(adminDoc(this.fb.db, 'publishers', identityId)),
        getDoc(adminDoc(this.fb.db, 'cmsContributors', identityId)),
      ]);
      if (pubSnap.exists()) {
        const publisher = pubSnap.data() as Record<string, unknown>;
        const tracks = (publisher['verificationTracks'] ?? {}) as Record<string, unknown>;
        const owners = Array.isArray(publisher['ownerUserIds']) ? publisher['ownerUserIds'] : [];
        const type = String(publisher['type'] ?? '');
        const isGov = ['government_department', 'local_authority'].includes(type);
        if (
          publisher['status'] !== 'active' ||
          publisher['verificationStatus'] !== 'verified' ||
          tracks['publisher_identity'] !== 'verified' ||
          tracks['publisher_authorization'] !== 'verified' ||
          !owners.includes(staff.uid)
        ) {
          throw new Error('You are not authorized to publish for that verified organization.');
        }
        identity = {
          id: String(publisher['id'] ?? pubSnap.id),
          kind: isGov ? 'government_institution' : 'verified_organization',
          label: String(publisher['name'] ?? pubSnap.id).slice(0, 100),
          avatarUrl: typeof publisher['logoUrl'] === 'string' ? publisher['logoUrl'] : null,
          verified: true,
        };
      } else if (contribSnap.exists()) {
        const contributor = contribSnap.data() as Record<string, unknown>;
        const admins = Array.isArray(contributor['authorizedAdminUids'])
          ? contributor['authorizedAdminUids']
          : [];
        const cUid = String(contributor['uid'] ?? contributor['id'] ?? contribSnap.id);
        if (
          contributor['isActive'] === false ||
          (!admins.includes(staff.uid) && cUid !== staff.uid)
        ) {
          throw new Error('This account has not authorized you to publish on its behalf.');
        }
        const displayName =
          typeof contributor['displayName'] === 'string'
            ? contributor['displayName'].trim()
            : '';
        if (displayName.length < 2) {
          throw new Error('The authorized community account needs a display name.');
        }
        identity = {
          id: cUid,
          kind: 'authorized_community_account',
          label: displayName.slice(0, 100),
          avatarUrl: typeof contributor['avatarUrl'] === 'string' ? contributor['avatarUrl'] : null,
          verified: true,
        };
      } else {
        throw new Error('Selected publishing identity could not be verified.');
      }
    }

    const bodyText = (payload.body ?? existing?.body ?? '').trim().slice(0, 3000);
    if (!bodyText) throw new Error('Post text is required.');

    const supportedCategories = [
      'local_updates',
      'community_announcements',
      'public_information',
      'lost_found',
      'events',
      'infrastructure_issues',
      'water_electricity',
      'traffic_transport',
      'public_safety',
      'general_community',
    ];
    const categoryTag = payload.categoryTag ?? existing?.categoryTag ?? 'general_community';
    if (!supportedCategories.includes(categoryTag)) {
      throw new Error('Choose a supported community category.');
    }

    const localityId = payload.locationId ?? existing?.localityId ?? '';
    if (!localityId) throw new Error('Choose a Goa location.');
    const locSnap = await getDoc(adminDoc(this.fb.db, 'localities', localityId));
    if (!locSnap.exists()) {
      throw new Error('The selected location is not available.');
    }
    const locality = locSnap.data() as Record<string, unknown>;
    if (locality['isActive'] === false) {
      throw new Error('The selected location is not active.');
    }
    const ancestors = Array.isArray(locality['ancestors'])
      ? locality['ancestors'].filter((v): v is string => typeof v === 'string').slice(0, 6)
      : [];
    if (!ancestors.includes('loc_in_ga') && localityId !== 'loc_in_ga') {
      throw new Error('Community posts must target a Goa location.');
    }

    const id = existing?.id ?? payload.postId?.trim() ?? `post_admin_${now.toString(36)}_${randomShortId()}`;
    if (!/^[a-zA-Z0-9_-]{3,120}$/.test(id)) {
      throw new Error('Invalid post ID.');
    }

    const media = payload.media ?? existing?.media ?? [];
    if (media.length > 10) {
      throw new Error('Up to 10 image attachments are allowed per post.');
    }
    if (new Set(media.map((m) => m.mediaId)).size !== media.length) {
      throw new Error('An image attachment can only appear once in a post.');
    }
    if (media.length > 0) {
      const mediaSnaps = await Promise.all(
        media.map((m) => getDoc(adminDoc(this.fb.db, 'media', m.mediaId)))
      );
      for (let i = 0; i < media.length; i++) {
        const attachment = media[i]!;
        assertSafeExternalHttpUrl(attachment.url);
        const snap = mediaSnaps[i];
        const asset = snap?.exists() ? (snap.data() as Record<string, unknown>) : null;
        const alreadyAttached = Boolean(
          existing?.media.some((item) => item.mediaId === attachment.mediaId)
        );
        if (
          attachment.type !== 'image' ||
          !attachment.objectKey.startsWith(`posts/${id}/images/`) ||
          !asset ||
          asset['uploadStatus'] !== 'uploaded' ||
          asset['postId'] !== id ||
          asset['objectKey'] !== attachment.objectKey ||
          asset['publicUrl'] !== attachment.url ||
          (!alreadyAttached && asset['ownerId'] !== staff.uid)
        ) {
          throw new Error(
            'An image is missing a valid uploaded media record. Upload it again.'
          );
        }
      }
    }

    const externalLinks =
      payload.externalLinks === undefined && existing
        ? existing.externalLinks ?? []
        : safeCommunityExternalLinks(payload.externalLinks);

    const moderationStatus: ModerationStatus =
      workflowState === 'published'
        ? 'active'
        : workflowState === 'hidden'
          ? 'hidden'
          : workflowState === 'archived'
            ? 'removed'
            : 'under_review';

    const postType: Post['type'] =
      existing?.type ??
      (media.length > 1 ? 'multi_photo' : media.length === 1 ? 'photo' : 'text');

    const post: Post = {
      ...(existing ?? ({} as Post)),
      id,
      authorId: existing?.authorId ?? staff.uid,
      authorSnapshot: existing
        ? {
            ...existing.authorSnapshot,
            displayName: identity.label.slice(0, 50),
            avatarUrl: identity.avatarUrl,
          }
        : {
            displayName: identity.label.slice(0, 50),
            avatarUrl: identity.avatarUrl,
            badges: {
              verifiedResident: false,
              verifiedLocalityId: null,
              verifiedPublisher: false,
              verifiedBusiness: false,
            },
          },
      publisherIdentity: identity,
      type: postType,
      body: bodyText,
      media,
      externalLinks,
      localityId,
      localityAncestors: ancestors.length ? ancestors : [localityId],
      localitySnapshot: {
        id: localityId,
        name: String(locality['name'] ?? localityId),
        level: (locality['level'] as LocalityLevel | undefined) ?? 'city_village',
      },
      visibility: localityId === 'loc_in_ga' ? 'public' : 'locality',
      groupId: null,
      groupVisibility: null,
      categoryTag,
      moderationStatus,
      workflowState,
      scheduledAt,
      engagement: existing?.engagement ?? {
        likeCount: 0,
        commentCount: 0,
        shareCount: 0,
        bookmarkCount: 0,
      },
      isEdited: Boolean(existing),
      editedAt: existing ? now : null,
      createdAt:
        existing && workflowState === 'published' && existing.workflowState !== 'published'
          ? now
          : existing?.createdAt ?? now,
      updatedAt: now,
    };

    const historyId = `posthist_${id}_${now}`;
    const auditId = `cmsaudit_${now.toString(36)}_${randomShortId()}`;
    const action = existing
      ? workflowState === 'published' && existing.workflowState !== 'published'
        ? 'published'
        : 'edited'
      : workflowState === 'published'
        ? 'published'
        : 'created';

    const batch = writeBatch(this.fb.db);
    batch.set(adminDoc(this.fb.db, 'posts', id), post);
    batch.set(adminDoc(this.fb.db, 'communityPostHistory', historyId), {
      id: historyId,
      postId: id,
      action,
      fromWorkflowState: existing?.workflowState ?? null,
      workflowState,
      actorUid: staff.uid,
      actorRole: staff.cmsRole,
      createdAt: now,
    });
    batch.set(adminDoc(this.fb.db, 'cmsAuditLogs', auditId), {
      id: auditId,
      actorUid: staff.uid,
      actorCmsRole: staff.cmsRole,
      action: existing
        ? workflowState === 'published' && existing.workflowState !== 'published'
          ? 'community_post_published'
          : 'community_post_updated'
        : `community_post_${workflowState}`,
      targetCollection: 'posts',
      targetId: id,
      summary: `${workflowState}: ${identity.label} — ${bodyText.slice(0, 160)}`,
      createdAt: now,
    });
    await batch.commit();

    return post;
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

  async deleteCommunityPost(post: Post): Promise<void> {
    await requireStaffContext(this.fb, { permission: 'moderate_community' });
    await deleteDoc(adminDoc(this.fb.db, 'posts', post.id));
    await this.writeAuditLog(
      'post_deleted',
      'post',
      post.id,
      `Deleted post by ${post.authorSnapshot?.displayName || post.authorId || 'unknown'}`
    );
  }

  async fetchCurrentStaffContext(): Promise<StaffActorContext | null> {
    try {
      return await requireStaffContext(this.fb);
    } catch {
      return null;
    }
  }

  async fetchPostCommentsForModeration(postId: string, maxCount = 100): Promise<Comment[]> {
    await requireStaffContext(this.fb, { permission: 'moderate_community' });
    const snap = await getDocs(
      query(
        adminCollection(this.fb.db, 'posts', postId, 'comments'),
        orderBy('createdAt', 'asc'),
        limit(maxCount)
      )
    ).catch(() =>
      getDocs(query(adminCollection(this.fb.db, 'posts', postId, 'comments'), limit(maxCount)))
    );
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<Comment, 'id'>) }))
      .sort((a, b) => a.createdAt - b.createdAt);
  }

  async replyToCommunityPostAsAdmin(params: {
    post: Post;
    body: string;
    authorLabel?: string;
  }): Promise<Comment> {
    const staff = await requireStaffContext(this.fb, { requireAdmin: true });
    const postRef = adminDoc(this.fb.db, 'posts', params.post.id);
    const postSnap = await getDoc(postRef);
    if (!postSnap.exists()) {
      throw new Error('Community post no longer exists.');
    }
    const latestPost = postSnap.data() as Post;
    const commentId = `cmt_admin_${randomShortId()}`;
    const fallbackLabel = 'Goa Connect';
    const commentDoc = buildAdminPostReplyDocLocal({
      commentId,
      actorUid: staff.uid,
      isAdmin: staff.isAdmin,
      post: { id: params.post.id, moderationStatus: latestPost.moderationStatus },
      body: params.body,
      authorLabel: params.authorLabel ?? fallbackLabel,
    });
    const commentRef = adminDoc(this.fb.db, 'posts', params.post.id, 'comments', commentId);
    const batch = writeBatch(this.fb.db);
    batch.set(commentRef, commentDoc);
    batch.update(postRef, {
      engagement: {
        likeCount: Math.max(0, latestPost.engagement?.likeCount ?? 0),
        commentCount: Math.max(0, latestPost.engagement?.commentCount ?? 0) + 1,
        shareCount: Math.max(0, latestPost.engagement?.shareCount ?? 0),
        bookmarkCount: Math.max(0, latestPost.engagement?.bookmarkCount ?? 0),
      },
      updatedAt: commentDoc.updatedAt,
    });
    await batch.commit();
    await this.writeAuditLog(
      'post_admin_reply',
      'post',
      params.post.id,
      `Admin reply (${commentDoc.authorSnapshot.displayName}): ${commentDoc.body.slice(0, 120)}`
    );
    return commentDoc;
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
      businessRecommendation: ['businesses'],
      marketplaceListing: ['marketplaceListings'],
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
      const ignoreNotFound = (err: unknown): void => {
        const code = (err as { code?: string })?.code ?? '';
        if (code === 'not-found') return;
        throw err;
      };

      if (params.report.targetType === 'post') {
        await updateDoc(adminDoc(this.fb.db, 'posts', params.report.targetId), {
          moderationStatus: 'removed',
          updatedAt: now,
        }).catch(ignoreNotFound);
      } else if (params.report.targetType === 'group') {
        await updateDoc(adminDoc(this.fb.db, 'groups', params.report.targetId), {
          status: 'removed',
          updatedAt: now,
        }).catch(ignoreNotFound);
      } else if (params.report.targetType === 'comment') {
        const segments = params.report.targetPath
          .replace(/^\/?nextdoor\/data\//, '')
          .split('/')
          .filter(Boolean);
        if (segments.length >= 4 && segments[2] === 'comments') {
          await updateDoc(
            adminDoc(this.fb.db, segments[0]!, segments[1]!, 'comments', segments[3]!),
            { moderationStatus: 'removed', updatedAt: now }
          ).catch(ignoreNotFound);
        } else {
          throw new Error(`Invalid comment targetPath: ${params.report.targetPath}`);
        }
      } else if (params.report.targetType === 'news') {
        await updateDoc(adminDoc(this.fb.db, 'news', params.report.targetId), {
          status: 'removed',
          isWithdrawn: true,
          updatedAt: now,
        }).catch(ignoreNotFound);
        try {
          await this.fb.callWorker('/v1/admin/news/snapshots/rebuild', {}, 'POST');
        } catch (err) {
          console.warn('[d1-sync] news snapshot rebuild failed after removal:', params.report.targetId, err);
        }
      } else if (params.report.targetType === 'marketplaceListing') {
        const mktRef = adminDoc(this.fb.db, 'marketplaceListings', params.report.targetId);
        await updateDoc(mktRef, {
          status: 'removed',
          updatedAt: now,
        }).catch(ignoreNotFound);
        try {
          const freshMkt = await getDoc(mktRef);
          if (freshMkt.exists()) {
            await this.fb.callWorker(
              '/v1/admin/phase5/d1/upsert',
              { type: 'marketplace', record: { id: params.report.targetId, ...freshMkt.data() }, rebuild: true },
              'POST'
            );
          } else {
            await this.fb.callWorker(
              `/v1/admin/phase5/d1/marketplace/${encodeURIComponent(params.report.targetId)}`,
              undefined,
              'DELETE'
            );
          }
        } catch (err) {
          console.warn('[d1-sync] moderated marketplace sync failed:', params.report.targetId, err);
          throw new Error(
            `Listing removed in Firestore, but Cloudflare D1 sync failed for marketplace/${params.report.targetId}: ${err instanceof Error ? err.message : String(err)}`
          );
        }
      } else if (params.report.targetType === 'business') {
        const bizRef = adminDoc(this.fb.db, 'businesses', params.report.targetId);
        await updateDoc(bizRef, {
          status: 'suspended',
          updatedAt: now,
        }).catch(ignoreNotFound);
        // Keep Phase 3 D1 & R2 public snapshot in sync when moderating a business
        try {
          const freshBiz = await getDoc(bizRef);
          if (freshBiz.exists()) {
            await this.fb.callWorker(
              '/v1/admin/businesses/d1/upsert',
              { business: { id: params.report.targetId, ...freshBiz.data() }, rebuild: true },
              'POST'
            );
          }
        } catch (err) {
          console.warn('[d1-sync] moderated business sync failed:', params.report.targetId, err);
        }
      } else if (params.report.targetType === 'businessRecommendation') {
        const parts = params.report.targetPath.split('/');
        const businessId = parts[3];
        const recUserId = parts[5] ?? params.report.targetId;
        if (businessId && recUserId) {
          await this.fb.callWorker('/v1/community/admin/recommendations/moderate', {
            businessId,
            userId: recUserId,
            status: 'removed',
            note: params.note,
          });
        }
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

  async updateReportedTargetContent(params: {
    report: ContentReport;
    businessPatch?: {
      name: string;
      description: string;
      address?: string | null;
      openingHours?: string | null;
      contactPhone?: string | null;
      websiteUrl?: string | null;
    };
    postBody?: string;
    resolveReport?: boolean;
    resolutionNote?: string;
  }): Promise<void> {
    const uid = this.fb.auth.currentUser?.uid ?? 'mod';
    const now = Date.now();
    const note = (params.resolutionNote ?? '').trim();

    if (params.report.targetType === 'business' && params.businessPatch) {
      const name = params.businessPatch.name.trim();
      const description = params.businessPatch.description.trim();
      if (name.length < 2 || description.length < 5) {
        throw new Error('Business name (2+ chars) and description (5+ chars) are required.');
      }
      const patch: Record<string, unknown> = {
        name: name.slice(0, 140),
        description: description.slice(0, 2000),
        address: params.businessPatch.address?.trim() ? params.businessPatch.address.trim().slice(0, 300) : null,
        openingHours: params.businessPatch.openingHours?.trim()
          ? params.businessPatch.openingHours.trim().slice(0, 200)
          : null,
        contactPhone: params.businessPatch.contactPhone?.trim()
          ? params.businessPatch.contactPhone.trim().slice(0, 40)
          : null,
        websiteUrl: params.businessPatch.websiteUrl?.trim()
          ? params.businessPatch.websiteUrl.trim().slice(0, 400)
          : null,
        updatedAt: now,
      };
      await updateDoc(adminDoc(this.fb.db, 'businesses', params.report.targetId), patch);
    } else if (params.report.targetType === 'post' && typeof params.postBody === 'string') {
      const body = params.postBody.trim();
      if (body.length < 2) {
        throw new Error('Post body must be at least 2 characters.');
      }
      await updateDoc(adminDoc(this.fb.db, 'posts', params.report.targetId), {
        body: body.slice(0, 3000),
        updatedAt: now,
      });
    } else {
      throw new Error(`Direct editing is not supported for ${params.report.targetType}.`);
    }

    this.store?.dispatch(WebCacheActions.invalidateFeedCaches());

    if (params.resolveReport) {
      await updateDoc(adminDoc(this.fb.db, 'contentReports', params.report.id), {
        status: 'action_taken',
        reviewedBy: uid,
        resolutionNote: note || 'Updated reported content',
        resolvedAt: now,
      });
    }

    await this.writeAuditLog(
      params.resolveReport ? 'content_report_updated_and_resolved' : 'content_report_target_updated',
      params.report.targetType,
      params.report.targetId,
      note || `Updated ${params.report.targetType} from report ${params.report.id}`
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
    alertId?: string;
    localityId: string;
    title: string;
    body: string;
    severity: AlertSeverity;
    expiresInHours?: number | null;
    expiresAt?: number | null;
  }): Promise<LocalityAlert> {
    const now = Date.now();
    const uid = this.fb.auth.currentUser?.uid ?? 'admin';
    const seedById = new Map(GOA_LOCALITIES_SEED.map((l) => [l.id, l]));
    const node = seedById.get(input.localityId) ?? seedById.get('loc_in_ga')!;
    const snapshot = buildLocalitySnapshot(node, seedById);
    const id = input.alertId?.trim() || `alert_${now}`;
    const resolvedExpiresAt =
      input.expiresAt !== undefined
        ? input.expiresAt
        : input.expiresInHours
          ? now + input.expiresInHours * 3600_000
          : null;

    const alert = buildLocalityAlertFromNewsInput({
      alertId: id,
      title: input.title,
      body: input.body,
      severity: input.severity,
      localityNode: node,
      snapshot,
      expiresAt: resolvedExpiresAt,
      createdBy: uid,
      nowMs: now,
    });

    await setDoc(adminDoc(this.fb.db, 'localityAlerts', alert.id), alert);
    this.store?.dispatch(WebCacheActions.invalidateFeedCaches());
    await this.writeAuditLog('locality_alert_published', 'localityAlert', alert.id, alert.title);
    return alert;
  }

  async deactivateLocalityAlert(alert: LocalityAlert): Promise<void> {
    await updateDoc(adminDoc(this.fb.db, 'localityAlerts', alert.id), { active: false });
    this.store?.dispatch(WebCacheActions.invalidateFeedCaches());
    await this.writeAuditLog('locality_alert_deactivated', 'localityAlert', alert.id, alert.title);
  }

  async deleteLocalityAlert(alert: LocalityAlert): Promise<void> {
    await deleteDoc(adminDoc(this.fb.db, 'localityAlerts', alert.id));
    this.store?.dispatch(WebCacheActions.invalidateFeedCaches());
    await this.writeAuditLog('locality_alert_deleted', 'localityAlert', alert.id, alert.title);
  }

  async updateLocalityAlert(input: {
    alertId: string;
    localityId: string;
    title: string;
    body: string;
    severity: AlertSeverity;
    active: boolean;
    expiresAt: number | null;
  }): Promise<void> {
    const seedById = new Map(GOA_LOCALITIES_SEED.map((l) => [l.id, l]));
    const node = seedById.get(input.localityId) ?? seedById.get('loc_in_ga')!;
    const snapshot = buildLocalitySnapshot(node, seedById);
    const title = input.title.trim().slice(0, 140);
    const body = input.body.trim().slice(0, 1500);
    if (title.length < 3 || body.length < 5) {
      throw new Error('Alert title (3+ chars) and body (5+ chars) are required.');
    }
    await updateDoc(adminDoc(this.fb.db, 'localityAlerts', input.alertId), {
      localityId: snapshot.id,
      localityAncestors: node.ancestors,
      localitySnapshot: snapshot,
      title,
      body,
      severity: input.severity,
      active: input.active,
      expiresAt: input.expiresAt,
    });
    this.store?.dispatch(WebCacheActions.invalidateFeedCaches());
    await this.writeAuditLog('locality_alert_updated', 'localityAlert', input.alertId, title);
  }

  async deactivateExpiredLocalityAlerts(): Promise<number> {
    const alerts = await this.fetchLocalityAlerts();
    const now = Date.now();
    const expiredActive = alerts.filter(
      (a) => a.active && isExpiredTimestamp(a.expiresAt, now)
    );
    if (expiredActive.length === 0) return 0;

    const batch = writeBatch(this.fb.db);
    for (const alert of expiredActive) {
      batch.update(adminDoc(this.fb.db, 'localityAlerts', alert.id), { active: false });
    }
    await batch.commit();
    this.store?.dispatch(WebCacheActions.invalidateFeedCaches());
    await this.writeAuditLog(
      'locality_alerts_expired_cleanup',
      'localityAlert',
      expiredActive[0].id,
      `Deactivated ${expiredActive.length} expired alert(s)`
    );
    return expiredActive.length;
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
      const data = snap.data() as Partial<AppSettings>;
      return {
        id: 'global',
        appDisplayName: data.appDisplayName || REMOTE_CONFIG_DEFAULTS.app_display_name,
        featureFlags: {
          marketplaceEnabled:
            data.featureFlags?.marketplaceEnabled ?? REMOTE_CONFIG_DEFAULTS.marketplace_enabled,
          groupsEnabled:
            data.featureFlags?.groupsEnabled ?? REMOTE_CONFIG_DEFAULTS.groups_enabled,
          eventsEnabled:
            data.featureFlags?.eventsEnabled ?? REMOTE_CONFIG_DEFAULTS.events_enabled,
          businessesEnabled:
            data.featureFlags?.businessesEnabled ?? REMOTE_CONFIG_DEFAULTS.businesses_enabled,
        },
        guestAccess: normalizeGuestAccessConfig(data.guestAccess),
        updatedAt: data.updatedAt ?? Date.now(),
      };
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
      guestAccess: { ...DEFAULT_GUEST_ACCESS_CONFIG },
      updatedAt: Date.now(),
    };
  }

  async saveAppSettings(settings: AppSettings): Promise<void> {
    const payload: AppSettings = {
      id: 'global',
      appDisplayName: settings.appDisplayName.trim() || REMOTE_CONFIG_DEFAULTS.app_display_name,
      featureFlags: {
        marketplaceEnabled: Boolean(settings.featureFlags.marketplaceEnabled),
        groupsEnabled: Boolean(settings.featureFlags.groupsEnabled),
        eventsEnabled: Boolean(settings.featureFlags.eventsEnabled),
        businessesEnabled: Boolean(settings.featureFlags.businessesEnabled),
      },
      guestAccess: normalizeGuestAccessConfig(settings.guestAccess),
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

  async fetchGroupsForAdmin(maxItems = 250): Promise<Array<{
    id: string;
    name: string;
    description: string;
    category: string;
    visibility: 'public' | 'private';
    status: 'active' | 'archived' | 'suspended';
    localityId: string;
    localitySnapshot?: { id?: string; name?: string; level?: string };
    memberCount: number;
    createdBy: string;
    createdAt: number;
    updatedAt: number;
  }>> {
    const col = adminCollection(this.fb.db, 'groups');
    const snap = await getDocs(
      query(col, orderBy('updatedAt', 'desc'), limit(maxItems))
    ).catch(() => getDocs(query(col, limit(maxItems))));
    return snap.docs.map((d) => {
      const raw = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        name: String(raw['name'] ?? d.id),
        description: String(raw['description'] ?? ''),
        category: String(raw['category'] ?? 'community'),
        visibility: raw['visibility'] === 'private' ? 'private' : 'public',
        status:
          raw['status'] === 'suspended'
            ? 'suspended'
            : raw['status'] === 'archived'
              ? 'archived'
              : 'active',
        localityId: String(raw['localityId'] ?? 'loc_in_ga'),
        localitySnapshot: raw['localitySnapshot'] as { id?: string; name?: string; level?: string } | undefined,
        memberCount: Number(raw['memberCount'] ?? 1) || 1,
        createdBy: String(raw['createdBy'] ?? ''),
        createdAt: Number(raw['createdAt'] ?? 0) || 0,
        updatedAt: Number(raw['updatedAt'] ?? 0) || 0,
      };
    });
  }

  async fetchGroupMembersForAdmin(groupId: string): Promise<Array<{
    userId: string;
    role: string;
    status: string;
    joinedAt: number;
  }>> {
    const snap = await getDocs(
      query(adminCollection(this.fb.db, 'groups', groupId, 'members'), limit(200))
    );
    return snap.docs.map((d) => {
      const raw = d.data() as Record<string, unknown>;
      return {
        userId: String(raw['userId'] ?? d.id),
        role: String(raw['role'] ?? 'member'),
        status: String(raw['status'] ?? 'active'),
        joinedAt: Number(raw['joinedAt'] ?? 0) || 0,
      };
    });
  }

  async updateGroupForAdmin(
    groupId: string,
    patch: {
      name: string;
      description: string;
      category: string;
      visibility: 'public' | 'private';
      status: 'active' | 'archived' | 'suspended';
    }
  ): Promise<void> {
    await updateDoc(adminDoc(this.fb.db, 'groups', groupId), {
      name: patch.name.trim().slice(0, 100),
      description: patch.description.trim().slice(0, 1000),
      category: patch.category.trim().slice(0, 60) || 'community',
      visibility: patch.visibility,
      status: patch.status,
      updatedAt: Date.now(),
    });
    await this.writeAuditLog(
      'group_updated',
      'group',
      groupId,
      `${patch.name.trim()} (status=${patch.status}, visibility=${patch.visibility})`
    );
  }

  async deleteGroupForAdmin(groupId: string, groupName: string): Promise<void> {
    await deleteDoc(adminDoc(this.fb.db, 'groups', groupId));
    await this.writeAuditLog('group_deleted', 'group', groupId, `Deleted group: ${groupName}`);
  }
}
