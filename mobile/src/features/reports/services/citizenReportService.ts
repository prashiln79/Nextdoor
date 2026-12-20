import {
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  where,
  writeBatch,
  type DocumentData,
  type QueryDocumentSnapshot,
} from '../../../config/firestoreClient';
import { getFirebaseDb } from '../../../config/firebase';
import { appCollection, appDoc } from '../../../config/firestorePaths';
import { uploadCompressedImageToR2 } from '../../../services/mediaService';
import {
  CONTENT_LIMITS,
  createCitizenReportSchema,
  createCommentSchema,
  isExpiredTimestamp,
  type AuthorSnapshot,
  type CitizenReport,
  type CitizenReportCategory,
  type CitizenReportStatusEvent,
  type Comment,
  type LocalityAlert,
  type LocalitySnapshot,
  type MediaAttachment,
  type UserBadges,
  type UserRole,
} from '../../../shared';
import { resolveTokenSafeBadges, sanitizeLocalitySnapshot } from '../../feed/services/feedHelpers';
import { resolveLocalityAncestors } from '../../localities/services/localityService';

export interface CitizenReportPageResult {
  items: CitizenReport[];
  lastDoc: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}

function isMissingIndexError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = 'code' in err ? String((err as { code?: unknown }).code) : '';
  const msg = 'message' in err ? String((err as { message?: unknown }).message) : '';
  return code.includes('failed-precondition') || msg.toLowerCase().includes('requires an index');
}

export async function createCitizenReport(params: {
  reporterId: string;
  reporterDisplay: {
    displayName: string;
    avatarUrl: string | null;
    isVerifiedResident: boolean;
  };
  reporterRole?: UserRole;
  title: string;
  description: string;
  category: CitizenReportCategory;
  locality: LocalitySnapshot;
  incidentCoords: { lat: number; lng: number } | null;
  disclaimerAccepted: boolean;
  localImageUris: string[];
  onUploadProgress?: (completed: number, total: number) => void;
}): Promise<CitizenReport> {
  if (!params.disclaimerAccepted) {
    throw new Error('You must acknowledge that submission does not imply official government receipt.');
  }
  if (params.localImageUris.length > CONTENT_LIMITS.CITIZEN_REPORT_MEDIA_MAX) {
    throw new Error(`Maximum ${CONTENT_LIMITS.CITIZEN_REPORT_MEDIA_MAX} photos allowed per report.`);
  }

  const db = getFirebaseDb();
  const now = Date.now();
  const reportId = `rpt_${params.reporterId.slice(0, 8)}_${now}`;
  const localityAncestors = await resolveLocalityAncestors(params.locality.id);
  const safeLocality = sanitizeLocalitySnapshot(params.locality);

  const media: MediaAttachment[] = [];
  for (let i = 0; i < params.localImageUris.length; i++) {
    const uploaded = await uploadCompressedImageToR2({
      localUri: params.localImageUris[i],
      scope: 'report_image',
      entityId: reportId,
      ownerId: params.reporterId,
      maxWidth: 1280,
      includeThumbnail: true,
    });
    media.push({
      mediaId: uploaded.mediaId,
      objectKey: uploaded.objectKey,
      url: uploaded.url,
      ...(uploaded.thumbUrl ? { thumbUrl: uploaded.thumbUrl } : {}),
      ...(uploaded.thumbnailObjectKey ? { thumbnailObjectKey: uploaded.thumbnailObjectKey } : {}),
      width: uploaded.width,
      height: uploaded.height,
      mimeType: uploaded.mimeType,
      fileSize: uploaded.fileSize,
      type: 'image',
    });
    params.onUploadProgress?.(i + 1, params.localImageUris.length);
  }

  const parsed = createCitizenReportSchema.safeParse({
    title: params.title,
    description: params.description,
    category: params.category,
    media,
    localityId: safeLocality.id,
    localityAncestors,
    localitySnapshot: safeLocality,
    incidentCoords: params.incidentCoords,
    incidentAt: now,
    disclaimerAccepted: true,
  });
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message || 'Please review your report fields.');
  }

  const newReport: CitizenReport = {
    id: reportId,
    reporterId: params.reporterId,
    reporterDisplay: params.reporterDisplay,
    title: parsed.data.title,
    description: parsed.data.description,
    category: parsed.data.category,
    media: parsed.data.media,
    localityId: safeLocality.id,
    localityAncestors,
    localitySnapshot: safeLocality,
    incidentCoords: parsed.data.incidentCoords,
    incidentAt: parsed.data.incidentAt,
    status: 'submitted',
    disclaimerAccepted: true,
    subscriberCount: 1,
    commentCount: 0,
    createdAt: now,
    updatedAt: now,
  };

  const initialEvent: CitizenReportStatusEvent = {
    id: `evt_init_${now}`,
    fromStatus: null,
    toStatus: 'submitted',
    actorId: params.reporterId,
    actorRole: params.reporterRole ?? 'user',
    note: 'Citizen report submitted for moderator triage.',
    createdAt: now,
  };

  const batch = writeBatch(db);
  batch.set(appDoc(db, 'citizenReports', reportId), newReport);
  batch.set(appDoc(db, 'citizenReports', reportId, 'statusHistory', initialEvent.id), initialEvent);
  batch.set(appDoc(db, 'citizenReports', reportId, 'subscribers', params.reporterId), {
    userId: params.reporterId,
    createdAt: now,
  });
  await batch.commit();

  return newReport;
}

export async function fetchCitizenReports(params: {
  localityId: string;
  localityAncestors: readonly string[];
  category?: CitizenReportCategory | 'all';
  pageSize?: number;
}): Promise<CitizenReport[]> {
  const db = getFirebaseDb();
  const limitCount = params.pageSize ?? 25;
  const reportsRef = appCollection(db, 'citizenReports');

  let docs: QueryDocumentSnapshot<DocumentData>[] = [];
  try {
    const snap = await getDocs(
      query(
        reportsRef,
        where('localityAncestors', 'array-contains', params.localityId),
        orderBy('createdAt', 'desc'),
        limit(limitCount)
      )
    );
    docs = snap.docs;
  } catch (err) {
    if (!isMissingIndexError(err)) {
      throw err;
    }
    const fallbackSnap = await getDocs(query(reportsRef, orderBy('createdAt', 'desc'), limit(60)));
    docs = fallbackSnap.docs;
  }

  let items = docs.map((d) => d.data() as CitizenReport);
  if (params.category && params.category !== 'all') {
    items = items.filter((r) => r.category === params.category);
  }

  const localOrParentMatches = items.filter(
    (r) =>
      r.localityId === params.localityId ||
      r.localityAncestors.includes(params.localityId) ||
      params.localityAncestors.includes(r.localityId)
  );

  return (localOrParentMatches.length > 0 ? localOrParentMatches : items).sort(
    (a, b) => b.createdAt - a.createdAt
  );
}

export async function fetchCitizenReportById(reportId: string): Promise<CitizenReport | null> {
  const db = getFirebaseDb();
  const snap = await getDoc(appDoc(db, 'citizenReports', reportId));
  return snap.exists() ? (snap.data() as CitizenReport) : null;
}

export async function fetchReportStatusTimeline(
  reportId: string
): Promise<CitizenReportStatusEvent[]> {
  const db = getFirebaseDb();
  const snap = await getDocs(
    query(
      appCollection(db, 'citizenReports', reportId, 'statusHistory'),
      orderBy('createdAt', 'asc')
    )
  );
  return snap.docs.map((d) => d.data() as CitizenReportStatusEvent);
}

export async function fetchReportComments(reportId: string): Promise<Comment[]> {
  const db = getFirebaseDb();
  const snap = await getDocs(
    query(
      appCollection(db, 'citizenReports', reportId, 'comments'),
      orderBy('createdAt', 'asc'),
      limit(100)
    )
  );
  return snap.docs
    .map((d) => d.data() as Comment)
    .filter((c) => c.moderationStatus !== 'hidden' && c.moderationStatus !== 'removed');
}

export async function addCitizenReportComment(params: {
  reportId: string;
  authorId: string;
  authorSnapshot: AuthorSnapshot;
  tokenBadges?: UserBadges | null;
  body: string;
}): Promise<Comment> {
  const parsed = createCommentSchema.safeParse({
    body: params.body,
    parentCommentId: null,
  });
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message || 'Comment cannot be empty.');
  }

  const db = getFirebaseDb();
  const reportRef = appDoc(db, 'citizenReports', params.reportId);
  const snap = await getDoc(reportRef);
  if (!snap.exists()) {
    throw new Error('This citizen report is no longer available.');
  }

  const now = Date.now();
  const commentId = `rcmt_${params.authorId.slice(0, 8)}_${now}`;
  const safeAuthor: AuthorSnapshot = {
    displayName: params.authorSnapshot.displayName,
    avatarUrl: params.authorSnapshot.avatarUrl,
    badges: resolveTokenSafeBadges(params.tokenBadges, params.authorSnapshot.badges),
  };

  const comment: Comment = {
    id: commentId,
    authorId: params.authorId,
    authorSnapshot: safeAuthor,
    body: parsed.data.body,
    parentCommentId: null,
    replyCount: 0,
    moderationStatus: 'active',
    createdAt: now,
    updatedAt: now,
  };

  return runTransaction(db, async (tx) => {
    const freshSnap = await tx.get(reportRef);
    if (!freshSnap.exists()) {
      throw new Error('This citizen report is no longer available.');
    }
    const prevComments = Math.max(0, (freshSnap.data() as CitizenReport).commentCount ?? 0);
    tx.set(appDoc(db, 'citizenReports', params.reportId, 'comments', commentId), comment);
    tx.update(reportRef, { commentCount: prevComments + 1, updatedAt: now });
    return comment;
  });
}

export async function isSubscribedToReport(
  reportId: string,
  userId: string | null | undefined
): Promise<boolean> {
  if (!userId) return false;
  const db = getFirebaseDb();
  const snap = await getDoc(appDoc(db, 'citizenReports', reportId, 'subscribers', userId));
  return snap.exists();
}

export async function toggleSubscribeReport(params: {
  reportId: string;
  userId: string;
  currentlySubscribed?: boolean;
}): Promise<boolean> {
  const db = getFirebaseDb();
  const reportRef = appDoc(db, 'citizenReports', params.reportId);
  const subRef = appDoc(db, 'citizenReports', params.reportId, 'subscribers', params.userId);

  return runTransaction(db, async (tx) => {
    const [subSnap, reportSnap] = await Promise.all([tx.get(subRef), tx.get(reportRef)]);
    if (!reportSnap.exists()) {
      throw new Error('This report is no longer available.');
    }
    const fresh = reportSnap.data() as CitizenReport;
    const prevCount = Math.max(0, fresh.subscriberCount ?? 0);

    if (subSnap.exists()) {
      tx.delete(subRef);
      tx.update(reportRef, { subscriberCount: Math.max(0, prevCount - 1) });
      return false;
    }

    tx.set(subRef, {
      userId: params.userId,
      createdAt: Date.now(),
    });
    tx.update(reportRef, { subscriberCount: prevCount + 1 });
    return true;
  });
}

export async function fetchActiveLocalityAlerts(
  localityAncestors: readonly string[]
): Promise<LocalityAlert[]> {
  const db = getFirebaseDb();
  const now = Date.now();
  const alertsRef = appCollection(db, 'localityAlerts');

  let docs: QueryDocumentSnapshot<DocumentData>[] = [];
  try {
    const snap = await getDocs(
      query(alertsRef, where('active', '==', true), orderBy('createdAt', 'desc'), limit(25))
    );
    docs = snap.docs;
  } catch (err) {
    if (!isMissingIndexError(err)) {
      throw err;
    }
    const fallbackSnap = await getDocs(query(alertsRef, limit(25)));
    docs = fallbackSnap.docs;
  }

  return docs
    .map((d) => d.data() as LocalityAlert)
    .filter((a) => a.active && !isExpiredTimestamp(a.expiresAt, now))
    .filter(
      (a) =>
        localityAncestors.includes(a.localityId) ||
        a.localityAncestors.some((anc) => localityAncestors.includes(anc))
    )
    .sort((a, b) => b.createdAt - a.createdAt);
}
