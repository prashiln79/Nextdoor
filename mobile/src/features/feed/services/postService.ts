import {
  CONTENT_LIMITS,
  createCommentSchema,
  createContentReportSchema,
  createPostSchema,
  getDeterministicNotificationId,
  resolveCanonicalLocalityId,
  type Comment,
  type ContentReport,
  type ContentReportReason,
  type ContentReportTargetType,
  type LocalitySnapshot,
  type MediaAttachment,
  type NewsItem,
  type NotificationItem,
  type Post,
  type PostType,
  type PostVisibility,
  type UserBadges,
  type UserPublic,
} from "../../../shared";
import { getFirebaseDb } from '../../../config/firebase';
import { triggerDomainEventPushNotification } from '../../notifications/services/notificationService';
import {
  deleteDoc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  setDoc,
  startAfter,
  updateDoc,
  where,
  type DocumentData,
  type Query,
  type QueryDocumentSnapshot,
} from '../../../config/firestoreClient';
import { appCollection, appDoc } from '../../../config/firestorePaths';
import { getSeedLocalityAncestors } from '../../localities/services/localityService';
import { selectLocalCarouselNews, shouldShowNewsInPublicFeed, sortNewsArticles } from '../../news/services/newsHelpers';
import { performanceTracker } from '../../../cache/performanceMetrics';
import {
  cleanupEntityMediaViaWorker,
  deleteMediaObjectViaWorker,
  uploadCompressedImageToR2,
  type PickedImageAsset,
} from '../../../services/mediaService';
import type { FeedTabFilter } from '../../../store/localityStore';
import { resolveLocalityAncestors } from '../../localities/services/localityService';
import {
  isMissingIndexError,
  isPostVisibleInPublicFeed,
  mergeAndSortFeedPosts,
  resolveForYouLocalityTargets,
  resolveNearbyScopeLocalityId,
  resolvePostTypeForMedia,
  resolveTokenSafeBadges,
  sanitizeLocalitySnapshot,
  ZERO_ENGAGEMENT_COUNTERS,
} from './feedHelpers';

/**
 * Fully JSON-serializable cursor state so paginated infinite feeds persist
 * cleanly in AsyncStorage across app restarts, backed by an in-memory live
 * QueryDocumentSnapshot map during active sessions.
 */
export interface FeedCursorState {
  lastCreatedAtByKey: Record<string, number>;
  lastPostIdByKey: Record<string, string>;
  exhaustedKeys: string[];
  followingChunks?: string[][];
}

export interface FeedPageResult {
  items: Post[];
  likedByPostId: Record<string, boolean>;
  nextCursor: FeedCursorState | null;
  emptyReason?: 'not_following_anyone' | 'no_posts';
  fetchedAtMs?: number;
}

const streamSnapshotCache = new Map<string, QueryDocumentSnapshot<DocumentData>>();

function snapshotCacheKey(streamKey: string, postId: string): string {
  return `${streamKey}:${postId}`;
}

function generateId(prefix: string, uid: string): string {
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}_${uid.slice(0, 8)}_${Date.now()}_${rand}`;
}

async function sendBestEffortPostNotification(params: {
  recipientId: string;
  actorId: string;
  actorName: string;
  actorAvatarUrl: string | null;
  type: 'post_like' | 'post_comment' | 'comment_reply';
  postId: string;
  dedupeKey: string;
  title: string;
  body: string;
}): Promise<void> {
  if (!params.recipientId || params.recipientId === params.actorId) return;
  try {
    const db = getFirebaseDb();
    const notifId = getDeterministicNotificationId(
      params.type,
      params.dedupeKey,
      params.recipientId
    );
    const notif: NotificationItem = {
      id: notifId,
      type: params.type,
      actorId: params.actorId,
      actorName: (params.actorName || 'Neighbour').slice(0, 100),
      actorAvatarUrl: params.actorAvatarUrl ?? null,
      targetType: 'post',
      targetId: params.postId,
      deepLink: `goaconnect://posts/${params.postId}`,
      title: params.title.slice(0, 160),
      body: params.body.slice(0, 500),
      readAt: null,
      createdAt: Date.now(),
    };
    await setDoc(
      appDoc(db, 'users', params.recipientId, 'notifications', notifId),
      notif
    );
  } catch {
    // Non-fatal: notification dedupe conflict or recipient pref restrictions never block primary action
  }
}

export async function uploadPostImages(
  uid: string,
  postId: string,
  assets: readonly PickedImageAsset[],
  onProgress?: (fraction: number) => void
): Promise<MediaAttachment[]> {
  if (assets.length === 0) return [];
  const progressByIdx = new Array<number>(assets.length).fill(0);
  const reportAggregate = () => {
    if (!onProgress) return;
    const sum = progressByIdx.reduce((acc, n) => acc + n, 0);
    onProgress(sum / assets.length);
  };

  const uploads = await Promise.all(
    assets.map(async (asset, idx) => {
      const uploaded = await uploadCompressedImageToR2({
        localUri: asset.uri,
        scope: 'post_image',
        entityId: postId,
        ownerId: uid,
        postId,
        maxWidth: 1280,
        includeThumbnail: true,
        onProgress: (p) => {
          progressByIdx[idx] = p;
          reportAggregate();
        },
      });
      return {
        mediaId: uploaded.mediaId,
        objectKey: uploaded.objectKey,
        url: uploaded.url,
        ...(uploaded.thumbUrl ? { thumbUrl: uploaded.thumbUrl } : {}),
        ...(uploaded.thumbnailObjectKey
          ? { thumbnailObjectKey: uploaded.thumbnailObjectKey }
          : {}),
        type: 'image' as const,
        mimeType: uploaded.mimeType,
        fileSize: uploaded.fileSize,
        width: Math.round(uploaded.width),
        height: Math.round(uploaded.height),
      };
    })
  );
  return uploads;
}

export async function createPost(params: {
  clientPostId?: string;
  author: UserPublic;
  tokenBadges?: UserBadges | null;
  type: PostType;
  body: string;
  locality: LocalitySnapshot;
  visibility: Extract<PostVisibility, 'public' | 'locality'>;
  categoryTag?: string | null;
  localImages?: readonly PickedImageAsset[];
  onUploadProgress?: (fraction: number) => void;
}): Promise<Post> {
  const db = getFirebaseDb();
  const postId = params.clientPostId || generateId('post', params.author.id);
  const postRef = appDoc(db, 'posts', postId);

  // Idempotent guard if this post was already created on a retried offline outbox flush
  const existingSnap = await getDoc(postRef);
  if (existingSnap.exists()) {
    return existingSnap.data() as Post;
  }

  const localImages = (params.localImages ?? []).slice(0, CONTENT_LIMITS.POST_MEDIA_MAX);

  const [media, localityAncestors] = await Promise.all([
    uploadPostImages(params.author.id, postId, localImages, params.onUploadProgress),
    resolveLocalityAncestors(params.locality.id),
  ]);

  const sanitizedLocality = sanitizeLocalitySnapshot(params.locality);
  const resolvedType = resolvePostTypeForMedia(params.type, media.length);
  const normalizedTag = params.categoryTag?.trim()
    ? params.categoryTag.trim().slice(0, 40)
    : null;

  const validatedInput = createPostSchema.parse({
    type: resolvedType,
    body: params.body,
    media,
    localityId: sanitizedLocality.id,
    localityAncestors,
    localitySnapshot: sanitizedLocality,
    visibility: params.visibility,
    groupId: null,
    categoryTag: normalizedTag,
  });

  const now = Date.now();
  const postDoc: Post = {
    id: postId,
    authorId: params.author.id,
    authorSnapshot: {
      displayName: params.author.displayName.slice(0, 50),
      avatarUrl: params.author.avatarUrl ?? null,
      badges: resolveTokenSafeBadges(params.tokenBadges, params.author.badges),
    },
    type: validatedInput.type,
    body: validatedInput.body,
    media: validatedInput.media,
    localityId: validatedInput.localityId,
    localityAncestors: validatedInput.localityAncestors,
    localitySnapshot: validatedInput.localitySnapshot,
    visibility: validatedInput.visibility,
    groupId: null,
    groupVisibility: null,
    categoryTag: validatedInput.categoryTag,
    moderationStatus: 'active',
    engagement: { ...ZERO_ENGAGEMENT_COUNTERS },
    isEdited: false,
    editedAt: null,
    createdAt: now,
    updatedAt: now,
  };

  let createdNew = false;
  const saved = await runTransaction(db, async (tx) => {
    const snap = await tx.get(postRef);
    if (snap.exists()) {
      return snap.data() as Post;
    }
    tx.set(postRef, postDoc);
    createdNew = true;
    return postDoc;
  });

  if (createdNew) {
    await updateDoc(appDoc(db, 'users', params.author.id), {
      postCount: increment(1),
      updatedAt: Date.now(),
    }).catch(() => undefined);

    if (
      validatedInput.categoryTag &&
      [
        'lost_found',
        'water_electricity',
        'public_safety',
        'local_updates',
        'community_announcements',
        'public_information',
      ].includes(validatedInput.categoryTag)
    ) {
      void triggerDomainEventPushNotification({
        eventKind: 'locality_post',
        targetId: postId,
      });
    }
  }

  return saved;
}

export async function updateOwnPost(params: {
  postId: string;
  authorId: string;
  body: string;
  categoryTag?: string | null;
  keptMedia: readonly MediaAttachment[];
  removedMedia?: readonly MediaAttachment[];
  newImages?: readonly PickedImageAsset[];
  onUploadProgress?: (fraction: number) => void;
}): Promise<Post> {
  const trimmedBody = params.body.trim();
  if (trimmedBody.length < 1 || trimmedBody.length > CONTENT_LIMITS.POST_BODY_MAX) {
    throw new Error(
      `Post text must be between 1 and ${CONTENT_LIMITS.POST_BODY_MAX} characters.`
    );
  }

  const newImages = params.newImages ?? [];
  if (params.keptMedia.length + newImages.length > CONTENT_LIMITS.POST_MEDIA_MAX) {
    throw new Error(`Maximum ${CONTENT_LIMITS.POST_MEDIA_MAX} photos allowed per post.`);
  }

  const db = getFirebaseDb();
  const uploaded = await uploadPostImages(
    params.authorId,
    params.postId,
    newImages,
    params.onUploadProgress
  );
  const nextMedia = [...params.keptMedia, ...uploaded];
  const normalizedTag = params.categoryTag?.trim()
    ? params.categoryTag.trim().slice(0, 40)
    : null;
  const now = Date.now();

  const postRef = appDoc(db, 'posts', params.postId);
  await updateDoc(postRef, {
    body: trimmedBody,
    media: nextMedia,
    categoryTag: normalizedTag,
    isEdited: true,
    editedAt: now,
    updatedAt: now,
  });

  if (params.removedMedia && params.removedMedia.length > 0) {
    await Promise.allSettled(
      params.removedMedia.map((removed) =>
        deleteMediaObjectViaWorker({
          mediaId: removed.mediaId,
          objectKey: removed.objectKey,
        })
      )
    );
  }

  const snap = await getDoc(postRef);
  if (!snap.exists()) {
    throw new Error('Updated post could not be reloaded.');
  }
  return snap.data() as Post;
}

export async function deleteOwnPost(postId: string, authorId?: string): Promise<void> {
  const db = getFirebaseDb();
  const postRef = appDoc(db, 'posts', postId);
  let resolvedAuthorId = authorId;
  if (!resolvedAuthorId) {
    const snap = await getDoc(postRef).catch(() => null);
    if (snap?.exists()) {
      resolvedAuthorId = (snap.data() as Post).authorId;
    }
  }

  await deleteDoc(postRef);
  try {
    await cleanupEntityMediaViaWorker({ scope: 'post', postId });
  } catch {
    // Non-blocking R2 cleanup if worker is unreachable offline
  }

  if (resolvedAuthorId) {
    const userRef = appDoc(db, 'users', resolvedAuthorId);
    await runTransaction(db, async (tx) => {
      const userSnap = await tx.get(userRef);
      if (!userSnap.exists()) return;
      const currentCount = Math.max(0, (userSnap.data() as UserPublic).postCount ?? 0);
      tx.update(userRef, {
        postCount: Math.max(0, currentCount - 1),
        updatedAt: Date.now(),
      });
    }).catch(() => undefined);
  }
}

export async function fetchPostById(postId: string): Promise<Post | null> {
  const db = getFirebaseDb();
  const snap = await getDoc(appDoc(db, 'posts', postId));
  return snap.exists() ? (snap.data() as Post) : null;
}

export async function fetchLikedPostIds(
  userId: string | null | undefined,
  postIds: readonly string[]
): Promise<Record<string, boolean>> {
  if (!userId || postIds.length === 0) return {};
  const db = getFirebaseDb();
  const unique = Array.from(new Set(postIds));
  const entries = await Promise.all(
    unique.map(async (postId) => {
      try {
        const snap = await getDoc(appDoc(db, 'posts', postId, 'reactions', userId));
        return [postId, snap.exists()] as const;
      } catch {
        return [postId, false] as const;
      }
    })
  );
  return Object.fromEntries(entries);
}

export async function togglePostLike(params: {
  postId: string;
  userId: string;
  postAuthorId: string;
  actorName: string;
  actorAvatarUrl: string | null;
  desiredLiked?: boolean;
}): Promise<boolean> {
  const db = getFirebaseDb();
  const postRef = appDoc(db, 'posts', params.postId);
  const reactionRef = appDoc(db, 'posts', params.postId, 'reactions', params.userId);

  const result = await runTransaction(db, async (tx) => {
    const [reactionSnap, postSnap] = await Promise.all([
      tx.get(reactionRef),
      tx.get(postRef),
    ]);
    if (!postSnap.exists()) {
      throw new Error('This post is no longer available.');
    }

    const freshPost = postSnap.data() as Post;
    const currentlyLiked = reactionSnap.exists();
    const targetLiked = params.desiredLiked ?? !currentlyLiked;
    const currentLikeCount = Math.max(0, freshPost.engagement?.likeCount ?? 0);

    // Idempotent no-op if already in desired state (prevents duplicate increments/decrements)
    if (currentlyLiked === targetLiked) {
      return { nextLiked: targetLiked, changed: false, previewBody: freshPost.body };
    }

    if (targetLiked) {
      tx.set(reactionRef, {
        userId: params.userId,
        type: 'like',
        createdAt: Date.now(),
      });
      tx.update(postRef, {
        'engagement.likeCount': currentLikeCount + 1,
      });
    } else {
      tx.delete(reactionRef);
      tx.update(postRef, {
        'engagement.likeCount': Math.max(0, currentLikeCount - 1),
      });
    }

    return { nextLiked: targetLiked, changed: true, previewBody: freshPost.body };
  });

  if (result.changed && result.nextLiked) {
    void sendBestEffortPostNotification({
      recipientId: params.postAuthorId,
      actorId: params.userId,
      actorName: params.actorName,
      actorAvatarUrl: params.actorAvatarUrl,
      type: 'post_like',
      postId: params.postId,
      dedupeKey: `${params.postId}_${params.userId}`,
      title: `${params.actorName} liked your post`,
      body: result.previewBody.slice(0, 140),
    });
    void triggerDomainEventPushNotification({
      eventKind: 'post_like',
      targetId: params.postId,
    });
  }

  return result.nextLiked;
}

export async function togglePostBookmark(params: {
  post: Post;
  userId: string;
}): Promise<boolean> {
  const db = getFirebaseDb();
  const bookmarkId = `post_${params.post.id}`;
  const postRef = appDoc(db, 'posts', params.post.id);
  const bmRef = appDoc(db, 'users', params.userId, 'bookmarks', bookmarkId);

  return runTransaction(db, async (tx) => {
    const [bmSnap, postSnap] = await Promise.all([tx.get(bmRef), tx.get(postRef)]);
    if (!postSnap.exists()) {
      throw new Error('This post is no longer available.');
    }
    const freshPost = postSnap.data() as Post;
    const currentCount = Math.max(0, freshPost.engagement?.bookmarkCount ?? 0);

    if (bmSnap.exists()) {
      tx.delete(bmRef);
      tx.update(postRef, {
        'engagement.bookmarkCount': Math.max(0, currentCount - 1),
      });
      return false;
    }

    tx.set(bmRef, {
      id: bookmarkId,
      targetType: 'post',
      targetId: params.post.id,
      titleSnapshot: params.post.body.trim().slice(0, 160),
      localityName: (params.post.localitySnapshot.name || 'Goa').slice(0, 100),
      createdAt: Date.now(),
    });
    tx.update(postRef, {
      'engagement.bookmarkCount': currentCount + 1,
    });
    return true;
  });
}

async function runSingleStreamQuery(params: {
  streamKey: string;
  baseQuery: Query<DocumentData>;
  fallbackQuery?: Query<DocumentData>;
  filterFallback?: (post: Post) => boolean;
  pageSize: number;
  prevCreatedAt?: number;
  prevPostId?: string;
}): Promise<{
  streamKey: string;
  posts: Post[];
  lastCreatedAt: number | null;
  lastPostId: string | null;
  rawDocsCount: number;
  exhausted: boolean;
}> {
  const cachedSnap =
    params.prevPostId
      ? streamSnapshotCache.get(snapshotCacheKey(params.streamKey, params.prevPostId))
      : undefined;

  const q = cachedSnap
    ? query(params.baseQuery, startAfter(cachedSnap), limit(params.pageSize))
    : typeof params.prevCreatedAt === 'number'
      ? query(params.baseQuery, startAfter(params.prevCreatedAt), limit(params.pageSize))
      : query(params.baseQuery, limit(params.pageSize));

  try {
    const snap = await getDocs(q);
    const rawDocsCount = snap.docs.length;
    const posts = snap.docs
      .map((d) => d.data() as Post)
      .filter((p) => isPostVisibleInPublicFeed(p));

    const lastDoc = rawDocsCount > 0 ? snap.docs[rawDocsCount - 1]! : null;
    const lastPost = lastDoc ? (lastDoc.data() as Post) : null;
    if (lastDoc && lastPost) {
      streamSnapshotCache.set(snapshotCacheKey(params.streamKey, lastPost.id), lastDoc);
    }

    return {
      streamKey: params.streamKey,
      posts,
      lastCreatedAt: lastPost?.createdAt ?? null,
      lastPostId: lastPost?.id ?? null,
      rawDocsCount,
      exhausted: rawDocsCount < params.pageSize,
    };
  } catch (err) {
    if (!isMissingIndexError(err) || !params.fallbackQuery) {
      throw err;
    }

    const fallbackSnap = await getDocs(
      query(params.fallbackQuery, limit(Math.max(params.pageSize * 4, 80)))
    );
    const eligible = mergeAndSortFeedPosts(
      fallbackSnap.docs
        .map((d) => d.data() as Post)
        .filter((p) => isPostVisibleInPublicFeed(p) && (params.filterFallback?.(p) ?? true))
    );

    const cursorFiltered =
      typeof params.prevCreatedAt === 'number'
        ? eligible.filter(
            (p) =>
              p.createdAt < params.prevCreatedAt! ||
              (p.createdAt === params.prevCreatedAt! &&
                params.prevPostId !== undefined &&
                p.id.localeCompare(params.prevPostId) > 0)
          )
        : eligible;

    const posts = cursorFiltered.slice(0, params.pageSize);
    const lastPost = posts.length > 0 ? posts[posts.length - 1]! : null;

    return {
      streamKey: params.streamKey,
      posts,
      lastCreatedAt: lastPost?.createdAt ?? null,
      lastPostId: lastPost?.id ?? null,
      rawDocsCount: fallbackSnap.docs.length,
      exhausted: cursorFiltered.length <= params.pageSize,
    };
  }
}

export async function fetchFeedPage(params: {
  filter: FeedTabFilter;
  activeLocality: LocalitySnapshot;
  followedLocalities: readonly LocalitySnapshot[];
  currentUserId: string | null;
  cursor?: FeedCursorState | null;
  pageSize?: number;
}): Promise<FeedPageResult> {
  const db = getFirebaseDb();
  const pageSize = params.pageSize ?? CONTENT_LIMITS.FEED_PAGE_SIZE;
  const prevExhausted = new Set(params.cursor?.exhaustedKeys ?? []);
  const streamSpecs: Array<{
    key: string;
    baseQuery: Query<DocumentData>;
    fallbackQuery?: Query<DocumentData>;
    filterFallback?: (post: Post) => boolean;
    limitPerStream: number;
  }> = [];
  let followingChunks = params.cursor?.followingChunks;

  if (params.filter === 'my_locality') {
    streamSpecs.push({
      key: `exact_${params.activeLocality.id}`,
      limitPerStream: pageSize,
      baseQuery: query(
        appCollection(db, 'posts'),
        where('moderationStatus', '==', 'active'),
        where('groupVisibility', '==', null),
        where('localityId', '==', params.activeLocality.id),
        orderBy('createdAt', 'desc')
      ),
      fallbackQuery: query(
        appCollection(db, 'posts'),
        where('moderationStatus', '==', 'active'),
        where('groupVisibility', '==', null),
        where('localityId', '==', params.activeLocality.id)
      ),
    });
  } else if (params.filter === 'nearby') {
    const ancestors = await resolveLocalityAncestors(params.activeLocality.id);
    const nearbyId = resolveNearbyScopeLocalityId(params.activeLocality.id, ancestors);
    streamSpecs.push({
      key: `nearby_${nearbyId}`,
      limitPerStream: pageSize,
      baseQuery: query(
        appCollection(db, 'posts'),
        where('moderationStatus', '==', 'active'),
        where('groupVisibility', '==', null),
        where('localityAncestors', 'array-contains', nearbyId),
        orderBy('createdAt', 'desc')
      ),
      fallbackQuery: query(
        appCollection(db, 'posts'),
        where('moderationStatus', '==', 'active'),
        where('groupVisibility', '==', null),
        where('localityAncestors', 'array-contains', nearbyId)
      ),
    });
  } else if (params.filter === 'latest') {
    const ancestors = await resolveLocalityAncestors(params.activeLocality.id);
    const stateOrGoaId = ancestors[1] ?? ancestors[0] ?? 'loc_in_ga';
    streamSpecs.push({
      key: `latest_${stateOrGoaId}`,
      limitPerStream: pageSize,
      baseQuery: query(
        appCollection(db, 'posts'),
        where('moderationStatus', '==', 'active'),
        where('visibility', 'in', ['public', 'locality']),
        orderBy('createdAt', 'desc')
      ),
      fallbackQuery: query(
        appCollection(db, 'posts'),
        where('moderationStatus', '==', 'active'),
        where('visibility', 'in', ['public', 'locality'])
      ),
      filterFallback: (p) =>
        (p.localityAncestors ?? []).includes(stateOrGoaId) || p.visibility === 'public',
    });
  } else if (params.filter === 'following') {
    if (!params.currentUserId) {
      return {
        items: [],
        likedByPostId: {},
        nextCursor: null,
        emptyReason: 'not_following_anyone',
      };
    }

    if (!followingChunks) {
      const followSnap = await getDocs(
        appCollection(db, 'users', params.currentUserId, 'following')
      );
      const followedIds = followSnap.docs.map((d) => d.id);
      if (followedIds.length === 0) {
        return {
          items: [],
          likedByPostId: {},
          nextCursor: null,
          emptyReason: 'not_following_anyone',
        };
      }
      followingChunks = [];
      for (let i = 0; i < Math.min(followedIds.length, 30); i += 10) {
        followingChunks.push(followedIds.slice(i, i + 10));
      }
    }

    const perChunkLimit = Math.max(8, Math.ceil(pageSize / followingChunks.length));
    followingChunks.forEach((chunk, index) => {
      streamSpecs.push({
        key: `follow_chunk_${index}`,
        limitPerStream: perChunkLimit,
        baseQuery: query(
          appCollection(db, 'posts'),
          where('moderationStatus', '==', 'active'),
          where('groupVisibility', '==', null),
          where('authorId', 'in', chunk),
          orderBy('createdAt', 'desc')
        ),
        fallbackQuery: query(
          appCollection(db, 'posts'),
          where('moderationStatus', '==', 'active'),
          where('groupVisibility', '==', null),
          where('authorId', 'in', chunk)
        ),
      });
    });
  } else {
    // 'for_you': blend active locality + followed localities + "All Goa" public/locality posts
    const targets = resolveForYouLocalityTargets(
      params.activeLocality,
      params.followedLocalities,
      3
    );
    const totalStreams = targets.length + 1;
    const perTargetLimit = Math.max(8, Math.ceil(pageSize / totalStreams) + 3);
    for (const targetLocId of targets) {
      streamSpecs.push({
        key: `for_you_${targetLocId}`,
        limitPerStream: perTargetLimit,
        baseQuery: query(
          appCollection(db, 'posts'),
          where('moderationStatus', '==', 'active'),
          where('groupVisibility', '==', null),
          where('localityAncestors', 'array-contains', targetLocId),
          orderBy('createdAt', 'desc')
        ),
        fallbackQuery: query(
          appCollection(db, 'posts'),
          where('moderationStatus', '==', 'active'),
          where('groupVisibility', '==', null),
          where('localityAncestors', 'array-contains', targetLocId)
        ),
      });
    }
    streamSpecs.push({
      key: 'for_you_public_goa',
      limitPerStream: perTargetLimit,
      baseQuery: query(
        appCollection(db, 'posts'),
        where('moderationStatus', '==', 'active'),
        where('visibility', 'in', ['public', 'locality']),
        orderBy('createdAt', 'desc')
      ),
      fallbackQuery: query(
        appCollection(db, 'posts'),
        where('moderationStatus', '==', 'active'),
        where('visibility', 'in', ['public', 'locality'])
      ),
    });
  }

  const activeSpecs = streamSpecs.filter((spec) => !prevExhausted.has(spec.key));
  if (activeSpecs.length === 0) {
    return {
      items: [],
      likedByPostId: {},
      nextCursor: null,
      emptyReason: 'no_posts',
    };
  }

  const results = await Promise.all(
    activeSpecs.map((spec) =>
      runSingleStreamQuery({
        streamKey: spec.key,
        baseQuery: spec.baseQuery,
        fallbackQuery: spec.fallbackQuery,
        filterFallback: spec.filterFallback,
        pageSize: spec.limitPerStream,
        prevCreatedAt: params.cursor?.lastCreatedAtByKey[spec.key],
        prevPostId: params.cursor?.lastPostIdByKey[spec.key],
      })
    )
  );

  const lastCreatedAtByKey: Record<string, number> = {
    ...(params.cursor?.lastCreatedAtByKey ?? {}),
  };
  const lastPostIdByKey: Record<string, string> = {
    ...(params.cursor?.lastPostIdByKey ?? {}),
  };
  const nextExhausted = new Set(prevExhausted);

  const collectedPosts: Post[] = [];
  let totalRawDocs = 0;
  for (const res of results) {
    collectedPosts.push(...res.posts);
    totalRawDocs += res.rawDocsCount;
    if (res.lastCreatedAt !== null && res.lastPostId !== null) {
      lastCreatedAtByKey[res.streamKey] = res.lastCreatedAt;
      lastPostIdByKey[res.streamKey] = res.lastPostId;
    }
    if (res.exhausted) {
      nextExhausted.add(res.streamKey);
    }
  }

  const merged = mergeAndSortFeedPosts(collectedPosts);
  const duplicatesRemoved = Math.max(0, collectedPosts.length - merged.length);
  performanceTracker.recordFeedNetworkFetch(totalRawDocs);
  performanceTracker.recordDuplicatesRemoved(duplicatesRemoved);

  const allExhausted = streamSpecs.every((spec) => nextExhausted.has(spec.key));
  const likedByPostId = await fetchLikedPostIds(
    params.currentUserId,
    merged.map((p) => p.id)
  );

  return {
    items: merged,
    likedByPostId,
    nextCursor: allExhausted
      ? null
      : {
          lastCreatedAtByKey,
          lastPostIdByKey,
          exhaustedKeys: Array.from(nextExhausted),
          ...(followingChunks ? { followingChunks } : {}),
        },
    emptyReason: merged.length === 0 ? 'no_posts' : undefined,
    fetchedAtMs: Date.now(),
  };
}

export async function fetchPostsByAuthor(
  authorId: string,
  maxItems = 25
): Promise<Post[]> {
  const db = getFirebaseDb();
  const q = query(
    appCollection(db, 'posts'),
    where('moderationStatus', '==', 'active'),
    where('groupVisibility', '==', null),
    where('authorId', '==', authorId),
    orderBy('createdAt', 'desc'),
    limit(maxItems)
  );
  try {
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Post).filter((p) => isPostVisibleInPublicFeed(p));
  } catch (err) {
    if (!isMissingIndexError(err)) {
      throw err;
    }
    const fallbackSnap = await getDocs(
      query(
        appCollection(db, 'posts'),
        where('authorId', '==', authorId),
        limit(Math.max(maxItems * 3, 60))
      )
    );
    return mergeAndSortFeedPosts(
      fallbackSnap.docs.map((d) => d.data() as Post).filter((p) => isPostVisibleInPublicFeed(p)),
      maxItems
    );
  }
}

export async function searchPostsInLocality(params: {
  localityId: string;
  searchText: string;
  limitCount?: number;
}): Promise<Post[]> {
  const db = getFirebaseDb();
  const limitCount = params.limitCount ?? 45;
  const q = query(
    appCollection(db, 'posts'),
    where('moderationStatus', '==', 'active'),
    where('groupVisibility', '==', null),
    where('localityAncestors', 'array-contains', params.localityId),
    orderBy('createdAt', 'desc'),
    limit(limitCount)
  );

  let posts: Post[];
  try {
    const snap = await getDocs(q);
    posts = snap.docs.map((d) => d.data() as Post).filter((p) => isPostVisibleInPublicFeed(p));
  } catch (err) {
    if (!isMissingIndexError(err)) {
      throw err;
    }
    const fallbackSnap = await getDocs(
      query(appCollection(db, 'posts'), orderBy('createdAt', 'desc'), limit(Math.max(limitCount * 2, 90)))
    );
    posts = mergeAndSortFeedPosts(
      fallbackSnap.docs
        .map((d) => d.data() as Post)
        .filter(
          (p) =>
            isPostVisibleInPublicFeed(p) &&
            (p.localityId === params.localityId ||
              (p.localityAncestors ?? []).includes(params.localityId) ||
              (params.localityId === 'loc_in_ga' && p.visibility === 'public'))
        ),
      limitCount
    );
  }

  const needle = params.searchText.trim().toLowerCase();
  if (!needle) return posts.slice(0, limitCount);
  return posts.filter(
    (p) =>
      (p.body?.toLowerCase().includes(needle) ?? false) ||
      (p.authorSnapshot?.displayName?.toLowerCase().includes(needle) ?? false) ||
      (p.localitySnapshot?.name?.toLowerCase().includes(needle) ?? false) ||
      (p.categoryTag?.toLowerCase().includes(needle) ?? false) ||
      (p.type?.toLowerCase().includes(needle) ?? false)
  );
}

/**
 * Lightweight real-time listener over the newest posts (single-field `createdAt` index;
 * no composite index needed) so feeds sync across devices automatically.
 */
export function subscribeToRecentPosts(params: {
  maxItems?: number;
  onUpdate: (
    posts: Post[],
    meta: { fromCache: boolean; hasPendingWrites: boolean }
  ) => void;
  onError?: (err: unknown) => void;
}): () => void {
  const db = getFirebaseDb();
  const q = query(
    appCollection(db, 'posts'),
    orderBy('createdAt', 'desc'),
    limit(params.maxItems ?? 25)
  );

  return onSnapshot(
    q,
    (snap) => {
      const posts = mergeAndSortFeedPosts(
        snap.docs.map((d) => d.data() as Post).filter((p) => isPostVisibleInPublicFeed(p))
      );
      const metadata = (snap as { metadata?: { fromCache?: boolean; hasPendingWrites?: boolean } })
        .metadata;
      params.onUpdate(posts, {
        fromCache: Boolean(metadata?.fromCache),
        hasPendingWrites: Boolean(metadata?.hasPendingWrites),
      });
    },
    (err) => {
      params.onError?.(err);
    }
  );
}

/**
 * Real-time listener for an author's public posts (`where('authorId', '==', ...)` single-field index).
 */
export function subscribeToAuthorPosts(params: {
  authorId: string;
  maxItems?: number;
  onUpdate: (posts: Post[]) => void;
  onError?: (err: unknown) => void;
}): () => void {
  const db = getFirebaseDb();
  const maxItems = params.maxItems ?? 25;
  const q = query(
    appCollection(db, 'posts'),
    where('authorId', '==', params.authorId),
    limit(Math.max(maxItems * 2, 50))
  );

  return onSnapshot(
    q,
    (snap) => {
      const posts = mergeAndSortFeedPosts(
        snap.docs.map((d) => d.data() as Post).filter((p) => isPostVisibleInPublicFeed(p)),
        maxItems
      );
      params.onUpdate(posts);
    },
    (err) => {
      params.onError?.(err);
    }
  );
}

export async function fetchLocalNewsCarousel(
  localityId: string,
  maxItems = 12
): Promise<NewsItem[]> {
  const db = getFirebaseDb();
  const canonicalId = resolveCanonicalLocalityId(localityId);
  const ancestors = getSeedLocalityAncestors(canonicalId);

  try {
    const candidateLimit = Math.max(maxItems * 6, 48);
    const localQ = query(
      appCollection(db, 'news'),
      where('status', 'in', ['published', 'corrected']),
      where('localityAncestors', 'array-contains', canonicalId),
      orderBy('sourcePublishedAt', 'desc'),
      limit(candidateLimit)
    );
    const localSnap = await getDocs(localQ);
    const exactLocal = selectLocalCarouselNews(
      localSnap.docs.map((d) => d.data() as NewsItem),
      canonicalId,
      ancestors,
      maxItems
    );
    if (exactLocal.length >= maxItems || canonicalId === 'loc_in_ga') {
      return exactLocal;
    }
  } catch {
    // Missing composite index or offline: fall through to single-field recent query below
  }

  try {
    const [recentSnap, createdSnap] = await Promise.all([
      getDocs(
        query(appCollection(db, 'news'), orderBy('sourcePublishedAt', 'desc'), limit(120))
      ),
      getDocs(
        query(appCollection(db, 'news'), orderBy('createdAt', 'desc'), limit(40))
      ).catch(() => null),
    ]);
    const byId = new Map<string, NewsItem>();
    for (const d of recentSnap.docs) {
      byId.set(d.id, d.data() as NewsItem);
    }
    for (const d of createdSnap?.docs ?? []) {
      if (!byId.has(d.id)) {
        byId.set(d.id, d.data() as NewsItem);
      }
    }
    return selectLocalCarouselNews(
      Array.from(byId.values()),
      canonicalId,
      ancestors,
      maxItems
    );
  } catch {
    try {
      const fallbackQ = query(
        appCollection(db, 'news'),
        orderBy('createdAt', 'desc'),
        limit(80)
      );
      const fallbackSnap = await getDocs(fallbackQ);
      return selectLocalCarouselNews(
        fallbackSnap.docs.map((d) => d.data() as NewsItem),
        canonicalId,
        ancestors,
        maxItems
      );
    } catch {
      return [];
    }
  }
}

export async function fetchHomeCmsFeedNews(maxItems = 80): Promise<NewsItem[]> {
  const db = getFirebaseDb();
  let primaryItems: NewsItem[] = [];
  try {
    const q = query(
      appCollection(db, 'news'),
      where('status', 'in', ['published', 'corrected']),
      orderBy('sourcePublishedAt', 'desc'),
      limit(maxItems)
    );
    const snap = await getDocs(q);
    primaryItems = snap.docs.map((d) => d.data() as NewsItem);
  } catch {
    try {
      const fallbackQ = query(
        appCollection(db, 'news'),
        orderBy('sourcePublishedAt', 'desc'),
        limit(200)
      );
      const snap = await getDocs(fallbackQ);
      primaryItems = snap.docs.map((d) => d.data() as NewsItem);
    } catch {
      primaryItems = [];
    }
  }

  let recentCreatedItems: NewsItem[] = [];
  try {
    const createdSnap = await getDocs(
      query(appCollection(db, 'news'), orderBy('createdAt', 'desc'), limit(40))
    );
    recentCreatedItems = createdSnap.docs.map((d) => d.data() as NewsItem);
  } catch {
    recentCreatedItems = [];
  }

  const byId = new Map<string, NewsItem>();
  for (const item of [...primaryItems, ...recentCreatedItems]) {
    if (!byId.has(item.id) && shouldShowNewsInPublicFeed(item)) {
      byId.set(item.id, item);
    }
  }
  return sortNewsArticles(Array.from(byId.values())).slice(0, Math.max(maxItems, 100));
}

export async function fetchPostComments(postId: string): Promise<Comment[]> {
  const db = getFirebaseDb();
  const q = query(
    appCollection(db, 'posts', postId, 'comments'),
    where('moderationStatus', '==', 'active'),
    orderBy('createdAt', 'asc')
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data() as Comment);
}

export async function addPostComment(params: {
  clientCommentId?: string;
  postId: string;
  postAuthorId: string;
  author: UserPublic;
  tokenBadges?: UserBadges | null;
  body: string;
  parentCommentId?: string | null;
  parentCommentAuthorId?: string | null;
}): Promise<Comment> {
  const parsed = createCommentSchema.parse({
    body: params.body,
    parentCommentId: params.parentCommentId ?? null,
  });

  const db = getFirebaseDb();
  const commentId = params.clientCommentId || generateId('cmt', params.author.id);
  const postRef = appDoc(db, 'posts', params.postId);
  const commentRef = appDoc(db, 'posts', params.postId, 'comments', commentId);
  const now = Date.now();
  const commentDoc: Comment = {
    id: commentId,
    authorId: params.author.id,
    authorSnapshot: {
      displayName: params.author.displayName.slice(0, 50),
      avatarUrl: params.author.avatarUrl ?? null,
      badges: resolveTokenSafeBadges(params.tokenBadges, params.author.badges),
    },
    parentCommentId: parsed.parentCommentId,
    body: parsed.body,
    replyCount: 0,
    moderationStatus: 'active',
    createdAt: now,
    updatedAt: now,
  };

  const created = await runTransaction(db, async (tx) => {
    const [existingComment, postSnap] = await Promise.all([
      tx.get(commentRef),
      tx.get(postRef),
    ]);
    if (existingComment.exists()) {
      return existingComment.data() as Comment;
    }
    if (!postSnap.exists()) {
      throw new Error('This post is no longer available.');
    }
    const postData = postSnap.data() as Post;
    const prevComments = Math.max(0, postData.engagement?.commentCount ?? 0);
    tx.set(commentRef, commentDoc);
    tx.update(postRef, {
      'engagement.commentCount': prevComments + 1,
    });
    return commentDoc;
  });

  if (parsed.parentCommentId && params.parentCommentAuthorId) {
    void sendBestEffortPostNotification({
      recipientId: params.parentCommentAuthorId,
      actorId: params.author.id,
      actorName: params.author.displayName,
      actorAvatarUrl: params.author.avatarUrl,
      type: 'comment_reply',
      postId: params.postId,
      dedupeKey: commentId,
      title: `${params.author.displayName} replied to your comment`,
      body: parsed.body.slice(0, 140),
    });
    void triggerDomainEventPushNotification({
      eventKind: 'comment_reply',
      targetId: params.postId,
      commentId,
    });
  } else {
    void sendBestEffortPostNotification({
      recipientId: params.postAuthorId,
      actorId: params.author.id,
      actorName: params.author.displayName,
      actorAvatarUrl: params.author.avatarUrl,
      type: 'post_comment',
      postId: params.postId,
      dedupeKey: commentId,
      title: `${params.author.displayName} commented on your post`,
      body: parsed.body.slice(0, 140),
    });
    void triggerDomainEventPushNotification({
      eventKind: 'post_comment',
      targetId: params.postId,
      commentId,
    });
  }

  return created;
}

export async function editPostComment(params: {
  postId: string;
  commentId: string;
  body: string;
}): Promise<void> {
  const parsed = createCommentSchema.parse({
    body: params.body,
    parentCommentId: null,
  });
  const db = getFirebaseDb();
  await updateDoc(appDoc(db, 'posts', params.postId, 'comments', params.commentId), {
    body: parsed.body,
    updatedAt: Date.now(),
  });
}

export async function deletePostComment(postId: string, commentId: string): Promise<void> {
  const db = getFirebaseDb();
  const postRef = appDoc(db, 'posts', postId);
  const commentRef = appDoc(db, 'posts', postId, 'comments', commentId);
  await runTransaction(db, async (tx) => {
    const [commentSnap, postSnap] = await Promise.all([
      tx.get(commentRef),
      tx.get(postRef),
    ]);
    if (!commentSnap.exists()) return;
    tx.delete(commentRef);
    if (postSnap.exists()) {
      const prevCount = Math.max(0, (postSnap.data() as Post).engagement?.commentCount ?? 0);
      tx.update(postRef, {
        'engagement.commentCount': Math.max(0, prevCount - 1),
      });
    }
  });
}

export async function submitContentReport(params: {
  reporterId: string;
  targetType: ContentReportTargetType;
  targetId: string;
  targetPath: string;
  reason: ContentReportReason;
  details: string;
}): Promise<ContentReport> {
  const validated = createContentReportSchema.parse({
    targetType: params.targetType,
    targetId: params.targetId,
    targetPath: params.targetPath,
    reason: params.reason,
    details: params.details,
  });

  const db = getFirebaseDb();
  const reportId = generateId('crep', params.reporterId);
  const reportDoc: ContentReport = {
    id: reportId,
    reporterId: params.reporterId,
    targetType: validated.targetType,
    targetId: validated.targetId,
    targetPath: validated.targetPath,
    reason: validated.reason,
    details: validated.details,
    status: 'pending',
    reviewedBy: null,
    resolutionNote: null,
    createdAt: Date.now(),
    resolvedAt: null,
  };

  await setDoc(appDoc(db, 'contentReports', reportId), reportDoc);
  return reportDoc;
}
