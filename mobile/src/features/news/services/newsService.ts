import {
  deleteDoc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  setDoc,
  startAfter,
  where,
  type DocumentData,
  type QueryDocumentSnapshot,
} from '../../../config/firestoreClient';
import { getFirebaseDb } from '../../../config/firebase';
import { R2_WORKER_URL } from '../../../config/env';
import { appCollection, appDoc } from '../../../config/firestorePaths';
import {
  CONTENT_LIMITS,
  createCommentSchema,
  sanitizeNewsDisplayText,
  type AuthorSnapshot,
  type Bookmark,
  type Comment,
  type NewsCategory,
  type NewsCorrection,
  type NewsItem,
  type Publisher,
  type UserBadges,
} from '../../../shared';
import { resolveTokenSafeBadges } from '../../feed/services/feedHelpers';
import {
  dedupeNewsArticles,
  interleaveNewsByPublisher,
  isNewsRelevantToLocality,
  matchesLocalNewsFilter,
  rankNewsArticles,
  type NewsSortMode,
  prioritizeNewsByLocality,
  shouldShowNewsInPublicFeed,
} from './newsHelpers';

export interface NewsFeedCursor {
  firestoreCursor: QueryDocumentSnapshot<DocumentData> | null;
  queuedItems: NewsItem[];
}

export interface NewsPageResult {
  items: NewsItem[];
  lastDoc: NewsFeedCursor | null;
  hasMore: boolean;
  likedByNewsId: Record<string, boolean>;
}

function isMissingIndexError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = 'code' in err ? String((err as { code?: unknown }).code) : '';
  const msg = 'message' in err ? String((err as { message?: unknown }).message) : '';
  return code.includes('failed-precondition') || msg.toLowerCase().includes('requires an index');
}

export async function fetchLikedNewsIds(
  userId: string | null | undefined,
  newsIds: readonly string[]
): Promise<Record<string, boolean>> {
  if (!userId || newsIds.length === 0) return {};
  const db = getFirebaseDb();
  const unique = Array.from(new Set(newsIds));
  const entries = await Promise.all(
    unique.map(async (newsId) => {
      try {
        const snap = await getDoc(appDoc(db, 'news', newsId, 'reactions', userId));
        return [newsId, snap.exists()] as const;
      } catch {
        return [newsId, false] as const;
      }
    })
  );
  return Object.fromEntries(entries);
}

let publishedSnapshotMemCache: { items: NewsItem[]; fetchedAt: number } | null = null;

async function tryFetchPublishedNewsSnapshotMobile(): Promise<NewsItem[] | null> {
  if (
    publishedSnapshotMemCache &&
    Date.now() - publishedSnapshotMemCache.fetchedAt < 120_000
  ) {
    return publishedSnapshotMemCache.items;
  }
  if (!R2_WORKER_URL) return null;
  try {
    const res = await fetch(`${R2_WORKER_URL}/v1/news/published-snapshot`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { items?: NewsItem[] };
    if (!Array.isArray(body?.items)) return null;
    const sanitized = body.items.map((raw) => ({
      ...raw,
      headline: sanitizeNewsDisplayText(raw.headline),
      excerpt: sanitizeNewsDisplayText(raw.excerpt),
    }));
    publishedSnapshotMemCache = { items: sanitized, fetchedAt: Date.now() };
    return sanitized;
  } catch {
    return null;
  }
}

export async function fetchNewsFeedPage(params: {
  category: NewsCategory | 'all';
  sortMode?: NewsSortMode;
  localityId: string;
  localityAncestors: readonly string[];
  followedOnly?: boolean;
  followedPublisherIds?: readonly string[];
  userId?: string | null;
  cursor?: NewsFeedCursor | QueryDocumentSnapshot<DocumentData> | null;
  pageSize?: number;
}): Promise<NewsPageResult> {
  const db = getFirebaseDb();
  const pageSize = params.pageSize ?? CONTENT_LIMITS.FEED_PAGE_SIZE;
  const followedSet = new Set(params.followedPublisherIds ?? []);
  const newsRef = appCollection(db, 'news');

  const cursorObj: NewsFeedCursor | null =
    params.cursor && 'queuedItems' in params.cursor
      ? params.cursor
      : params.cursor
        ? { firestoreCursor: params.cursor, queuedItems: [] }
        : null;

  if (cursorObj && cursorObj.queuedItems.length >= pageSize) {
    const items = cursorObj.queuedItems.slice(0, pageSize);
    const remaining = cursorObj.queuedItems.slice(pageSize);
    const likedByNewsId = await fetchLikedNewsIds(
      params.userId,
      items.map((item) => item.id)
    );
    return {
      items,
      lastDoc:
        remaining.length > 0 || cursorObj.firestoreCursor
          ? { firestoreCursor: cursorObj.firestoreCursor, queuedItems: remaining }
          : null,
      hasMore: remaining.length > 0 || Boolean(cursorObj.firestoreCursor),
      likedByNewsId,
    };
  }

  const isLocalNewsTab = params.category === 'local_news';

  // Fast path: read public CDN-cached R2 snapshot (0 Firestore reads!)
  if (!cursorObj) {
    const snapItems = await tryFetchPublishedNewsSnapshotMobile();
    if (snapItems && snapItems.length > 0) {
      let filtered = snapItems
        .filter((item) => shouldShowNewsInPublicFeed(item))
        .filter((item) => {
          const lbl = String(item.categoryLabel ?? '').trim().toLowerCase().replace(/_/g, ' ');
          return (
            lbl !== 'local guide' &&
            lbl !== 'guide' &&
            lbl !== 'editorial original' &&
            lbl !== 'community update' &&
            lbl !== 'event'
          );
        })
        .filter((item) => {
          if (params.category === 'all') return true;
          if (isLocalNewsTab) {
            return (
              item.category === 'local_news' ||
              (Boolean(item.localityId) && item.localityId !== 'loc_in_ga')
            );
          }
          return item.category === params.category;
        });

      if (params.followedOnly) {
        filtered = filtered.filter((item) =>
          Boolean(item.publisherId && followedSet.has(item.publisherId))
        );
      } else if (isLocalNewsTab) {
        const localMatches = filtered.filter((item) =>
          matchesLocalNewsFilter(item, params.localityId, params.localityAncestors)
        );
        if (localMatches.length > 0) filtered = localMatches;
      } else {
        const localMatches = filtered.filter((item) =>
          isNewsRelevantToLocality(item, params.localityId, params.localityAncestors)
        );
        if (localMatches.length > 0) filtered = localMatches;
      }

      const ignoreLocalityWeight =
        params.followedOnly ||
        (params.category !== 'all' && params.category !== 'local_news');
      const ordered = rankNewsArticles(filtered, {
        sortMode: params.sortMode ?? 'for_you',
        activeLocalityId: params.localityId,
        activeAncestors: params.localityAncestors,
        ignoreLocalityWeight,
      });
      const items = ordered.slice(0, pageSize);
      const remaining = ordered.slice(pageSize);
      const likedByNewsId = await fetchLikedNewsIds(
        params.userId,
        items.map((item) => item.id)
      );
      return {
        items,
        lastDoc:
          remaining.length > 0
            ? { firestoreCursor: null, queuedItems: remaining }
            : null,
        hasMore: remaining.length > 0,
        likedByNewsId,
      };
    }
  }

  const fetchLimit = Math.max(pageSize * 6, 120);
  let combinedPool = [...(cursorObj?.queuedItems ?? [])];
  const seenIds = new Set(combinedPool.map((item) => item.id));
  let nextFirestoreCursor = cursorObj?.firestoreCursor ?? null;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    let docs: QueryDocumentSnapshot<DocumentData>[] = [];
    let hasMoreRemote = false;

    try {
      const constraints = [
        where('status', 'in', ['published', 'corrected']),
        ...(params.category !== 'all' && !isLocalNewsTab
          ? [where('category', '==', params.category)]
          : []),
        orderBy('sourcePublishedAt', 'desc'),
        ...(nextFirestoreCursor ? [startAfter(nextFirestoreCursor)] : []),
        limit(fetchLimit),
      ];
      const snap = await getDocs(query(newsRef, ...constraints));
      docs = snap.docs;
      hasMoreRemote = docs.length >= fetchLimit;
    } catch (err) {
      if (!isMissingIndexError(err)) {
        throw err;
      }
      const fallbackSnap = await getDocs(
        query(newsRef, orderBy('sourcePublishedAt', 'desc'), limit(200))
      );
      docs = fallbackSnap.docs;
      hasMoreRemote = false;
    }

    let filteredBatch = docs
      .map((d) => {
        const raw = d.data() as NewsItem;
        return {
          ...raw,
          headline: sanitizeNewsDisplayText(raw.headline),
          excerpt: sanitizeNewsDisplayText(raw.excerpt),
        };
      })
      .filter((item) => !seenIds.has(item.id))
      .filter((item) => shouldShowNewsInPublicFeed(item))
      .filter((item) => {
        const lbl = String(item.categoryLabel ?? '').trim().toLowerCase().replace(/_/g, ' ');
        return (
          lbl !== 'local guide' &&
          lbl !== 'guide' &&
          lbl !== 'editorial original' &&
          lbl !== 'community update' &&
          lbl !== 'event'
        );
      })
      .filter((item) => {
        if (params.category === 'all') return true;
        if (isLocalNewsTab) {
          return (
            item.category === 'local_news' ||
            (Boolean(item.localityId) && item.localityId !== 'loc_in_ga')
          );
        }
        return item.category === params.category;
      });

    if (params.followedOnly) {
      filteredBatch = filteredBatch.filter((item) =>
        Boolean(item.publisherId && followedSet.has(item.publisherId))
      );
    } else if (isLocalNewsTab) {
      const localMatches = filteredBatch.filter((item) =>
        matchesLocalNewsFilter(item, params.localityId, params.localityAncestors)
      );
      if (localMatches.length > 0) {
        filteredBatch = localMatches;
      }
    } else {
      const localMatches = filteredBatch.filter((item) =>
        isNewsRelevantToLocality(item, params.localityId, params.localityAncestors)
      );
      if (localMatches.length > 0) {
        filteredBatch = localMatches;
      }
    }

    const ignoreLocalityWeight =
      params.followedOnly ||
      (params.category !== 'all' && params.category !== 'local_news');
    const orderedBatch = rankNewsArticles(dedupeNewsArticles(filteredBatch), {
      sortMode: params.sortMode ?? 'for_you',
      activeLocalityId: params.localityId,
      activeAncestors: params.localityAncestors,
      ignoreLocalityWeight,
    });

    for (const item of orderedBatch) {
      if (!seenIds.has(item.id)) {
        seenIds.add(item.id);
        combinedPool.push(item);
      }
    }

    nextFirestoreCursor =
      hasMoreRemote && docs.length > 0 ? docs[docs.length - 1]! : null;
    if (combinedPool.length >= pageSize || !nextFirestoreCursor) {
      break;
    }
  }

  const items = combinedPool.slice(0, pageSize);
  const remaining = combinedPool.slice(pageSize);
  const hasMore = remaining.length > 0 || nextFirestoreCursor !== null;

  const likedByNewsId = await fetchLikedNewsIds(
    params.userId,
    items.map((item) => item.id)
  );

  return {
    items,
    lastDoc: hasMore
      ? { firestoreCursor: nextFirestoreCursor, queuedItems: remaining }
      : null,
    hasMore,
    likedByNewsId,
  };
}

export async function fetchNewsById(newsId: string): Promise<NewsItem | null> {
  const db = getFirebaseDb();
  const snap = await getDoc(appDoc(db, 'news', newsId));
  if (!snap.exists()) return null;
  const raw = snap.data() as NewsItem;
  const item: NewsItem = {
    ...raw,
    headline: sanitizeNewsDisplayText(raw.headline),
    excerpt: sanitizeNewsDisplayText(raw.excerpt),
  };
  return shouldShowNewsInPublicFeed(item) ? item : null;
}

export async function fetchPublisherById(publisherId: string): Promise<Publisher | null> {
  if (!publisherId) return null;
  const db = getFirebaseDb();
  const snap = await getDoc(appDoc(db, 'publishers', publisherId));
  return snap.exists() ? (snap.data() as Publisher) : null;
}

export async function fetchNewsCorrections(newsId: string): Promise<NewsCorrection[]> {
  const db = getFirebaseDb();
  const snap = await getDocs(
    query(appCollection(db, 'news', newsId, 'corrections'), orderBy('correctedAt', 'desc'))
  );
  return snap.docs.map((d) => d.data() as NewsCorrection);
}

export async function fetchNewsComments(newsId: string): Promise<Comment[]> {
  const db = getFirebaseDb();
  const snap = await getDocs(
    query(appCollection(db, 'news', newsId, 'comments'), orderBy('createdAt', 'asc'), limit(100))
  );
  return snap.docs
    .map((d) => d.data() as Comment)
    .filter((c) => c.moderationStatus !== 'hidden' && c.moderationStatus !== 'removed');
}

export async function addNewsComment(params: {
  clientCommentId?: string;
  newsId: string;
  authorId: string;
  authorSnapshot: AuthorSnapshot;
  tokenBadges?: UserBadges | null;
  body: string;
  parentCommentId?: string | null;
}): Promise<Comment> {
  const parsed = createCommentSchema.safeParse({
    body: params.body,
    parentCommentId: params.parentCommentId ?? null,
  });
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message || 'Comment cannot be empty.');
  }

  const db = getFirebaseDb();
  const newsRef = appDoc(db, 'news', params.newsId);
  const newsSnap = await getDoc(newsRef);
  if (!newsSnap.exists()) {
    throw new Error('This news story is no longer available.');
  }

  const now = Date.now();
  const commentId = params.clientCommentId?.trim() || `ncmt_${params.authorId.slice(0, 8)}_${now}`;
  const commentRef = appDoc(db, 'news', params.newsId, 'comments', commentId);
  const safeAuthorSnapshot: AuthorSnapshot = {
    displayName: params.authorSnapshot.displayName,
    avatarUrl: params.authorSnapshot.avatarUrl,
    badges: resolveTokenSafeBadges(params.tokenBadges, params.authorSnapshot.badges),
  };

  const newComment: Comment = {
    id: commentId,
    authorId: params.authorId,
    authorSnapshot: safeAuthorSnapshot,
    body: parsed.data.body,
    parentCommentId: parsed.data.parentCommentId,
    replyCount: 0,
    moderationStatus: 'active',
    createdAt: now,
    updatedAt: now,
  };

  return runTransaction(db, async (tx) => {
    const freshNewsSnap = await tx.get(newsRef);
    if (!freshNewsSnap.exists()) {
      throw new Error('This news story is no longer available.');
    }
    const freshNews = freshNewsSnap.data() as NewsItem;
    const prevCount = Math.max(0, freshNews.engagement?.commentCount ?? 0);
    tx.set(commentRef, newComment);
    tx.update(newsRef, {
      'engagement.commentCount': prevCount + 1,
    });
    return newComment;
  });
}

export async function deleteNewsComment(
  newsId: string,
  commentId: string
): Promise<void> {
  const db = getFirebaseDb();
  const newsRef = appDoc(db, 'news', newsId);
  const commentRef = appDoc(db, 'news', newsId, 'comments', commentId);

  await runTransaction(db, async (tx) => {
    const [newsSnap, commentSnap] = await Promise.all([
      tx.get(newsRef),
      tx.get(commentRef),
    ]);
    if (!commentSnap.exists()) return;
    tx.delete(commentRef);
    if (newsSnap.exists()) {
      const freshNews = newsSnap.data() as NewsItem;
      const prevCount = Math.max(0, freshNews.engagement?.commentCount ?? 0);
      tx.update(newsRef, {
        'engagement.commentCount': Math.max(0, prevCount - 1),
      });
    }
  });
}

export async function toggleNewsLike(params: {
  newsId: string;
  userId: string;
}): Promise<boolean> {
  const db = getFirebaseDb();
  const newsRef = appDoc(db, 'news', params.newsId);
  const reactionRef = appDoc(db, 'news', params.newsId, 'reactions', params.userId);

  return runTransaction(db, async (tx) => {
    const [reactionSnap, newsSnap] = await Promise.all([
      tx.get(reactionRef),
      tx.get(newsRef),
    ]);
    if (!newsSnap.exists()) {
      throw new Error('This news article is no longer available.');
    }
    const fresh = newsSnap.data() as NewsItem;
    const prevCount = Math.max(0, fresh.engagement?.likeCount ?? 0);

    if (reactionSnap.exists()) {
      tx.delete(reactionRef);
      tx.update(newsRef, { 'engagement.likeCount': Math.max(0, prevCount - 1) });
      return false;
    }

    tx.set(reactionRef, {
      userId: params.userId,
      type: 'like',
      createdAt: Date.now(),
    });
    tx.update(newsRef, { 'engagement.likeCount': prevCount + 1 });
    return true;
  });
}

export async function toggleNewsBookmark(params: {
  article: NewsItem;
  userId: string;
}): Promise<boolean> {
  const db = getFirebaseDb();
  const bookmarkId = `news_${params.article.id}`;
  const newsRef = appDoc(db, 'news', params.article.id);
  const bmRef = appDoc(db, 'users', params.userId, 'bookmarks', bookmarkId);

  return runTransaction(db, async (tx) => {
    const [bmSnap, newsSnap] = await Promise.all([tx.get(bmRef), tx.get(newsRef)]);
    if (!newsSnap.exists()) {
      throw new Error('This news article is no longer available.');
    }
    const fresh = newsSnap.data() as NewsItem;
    const prevCount = Math.max(0, fresh.engagement?.bookmarkCount ?? 0);

    if (bmSnap.exists()) {
      tx.delete(bmRef);
      tx.update(newsRef, { 'engagement.bookmarkCount': Math.max(0, prevCount - 1) });
      return false;
    }

    const bookmark: Bookmark = {
      id: bookmarkId,
      targetType: 'news',
      targetId: params.article.id,
      titleSnapshot: params.article.headline.slice(0, 140),
      localityName: params.article.localitySnapshot.name,
      createdAt: Date.now(),
    };
    tx.set(bmRef, bookmark);
    tx.update(newsRef, { 'engagement.bookmarkCount': prevCount + 1 });
    return true;
  });
}

export async function fetchFollowedPublisherIds(userId: string | undefined): Promise<string[]> {
  if (!userId) return [];
  const db = getFirebaseDb();
  const snap = await getDocs(appCollection(db, 'users', userId, 'followedPublishers'));
  return snap.docs.map((d) => d.id);
}

export async function toggleFollowPublisher(params: {
  userId: string;
  publisherId: string;
  publisherName: string;
  currentlyFollowing: boolean;
}): Promise<boolean> {
  const db = getFirebaseDb();
  const ref = appDoc(db, 'users', params.userId, 'followedPublishers', params.publisherId);

  if (params.currentlyFollowing) {
    await deleteDoc(ref);
    return false;
  }

  await setDoc(ref, {
    publisherId: params.publisherId,
    publisherName: params.publisherName,
    createdAt: Date.now(),
  });
  return true;
}
