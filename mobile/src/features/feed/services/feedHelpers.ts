import type {
  Comment,
  EngagementCounters,
  LocalitySnapshot,
  NewsItem,
  Post,
  PostType,
  UserBadges,
} from "../../../shared";
import {
  GOA_LOCALITIES_SEED,
  buildYouTubeThumbnailUrl,
  extractYouTubeVideoId,
  resolveCanonicalLocalityId,
  sanitizeNewsDisplayText,
} from "../../../shared";
import { shouldShowNewsInPublicFeed, sortNewsArticles } from '../../news/services/newsHelpers';

const seedAncestorsById = new Map(
  GOA_LOCALITIES_SEED.map((loc) => [loc.id, loc.ancestors])
);

export const ZERO_USER_BADGES: UserBadges = {
  verifiedResident: false,
  verifiedLocalityId: null,
  verifiedPublisher: false,
  verifiedBusiness: false,
};

export const ZERO_ENGAGEMENT_COUNTERS: EngagementCounters = {
  likeCount: 0,
  commentCount: 0,
  shareCount: 0,
  bookmarkCount: 0,
};

/**
 * Ensures authorSnapshot.badges matches Firebase Auth ID Token custom claims so
 * `authorBadgesMatchToken()` in Firestore Rules never rejects a valid write.
 */
export function resolveTokenSafeBadges(
  tokenBadges?: UserBadges | null,
  profileBadges?: UserBadges | null
): UserBadges {
  if (!tokenBadges) {
    return { ...ZERO_USER_BADGES };
  }

  const verifiedResident =
    tokenBadges.verifiedResident === true && (profileBadges?.verifiedResident ?? true);
  const verifiedLocalityId =
    verifiedResident &&
    tokenBadges.verifiedLocalityId &&
    (!profileBadges?.verifiedLocalityId ||
      profileBadges.verifiedLocalityId === tokenBadges.verifiedLocalityId)
      ? tokenBadges.verifiedLocalityId
      : tokenBadges.verifiedLocalityId && profileBadges == null
        ? tokenBadges.verifiedLocalityId
        : null;

  return {
    verifiedResident,
    verifiedLocalityId,
    verifiedPublisher:
      tokenBadges.verifiedPublisher === true && (profileBadges?.verifiedPublisher ?? true),
    verifiedBusiness:
      tokenBadges.verifiedBusiness === true && (profileBadges?.verifiedBusiness ?? true),
  };
}

export function sanitizeLocalitySnapshot(snapshot: LocalitySnapshot): LocalitySnapshot {
  return {
    id: snapshot.id,
    name: snapshot.name,
    level: snapshot.level,
    ...(snapshot.talukaName ? { talukaName: snapshot.talukaName } : {}),
    ...(snapshot.districtName ? { districtName: snapshot.districtName } : {}),
    ...(snapshot.stateName ? { stateName: snapshot.stateName } : {}),
  };
}

export function resolvePostTypeForMedia(
  requestedType: PostType,
  mediaCount: number
): PostType {
  if (
    requestedType === 'text' ||
    requestedType === 'photo' ||
    requestedType === 'multi_photo'
  ) {
    if (mediaCount > 1) return 'multi_photo';
    if (mediaCount === 1) return 'photo';
    return 'text';
  }
  return requestedType;
}

export function resolveNearbyScopeLocalityId(
  localityId: string,
  ancestors: readonly string[]
): string {
  if (ancestors.length <= 2) {
    return ancestors[ancestors.length - 1] ?? localityId;
  }
  // Parent of current locality (e.g., Ward -> City/Village, Village/City -> Taluka, Taluka -> District)
  const parent = ancestors[ancestors.length - 2];
  if (parent === 'loc_in') {
    return localityId;
  }
  return parent ?? localityId;
}

export function resolveForYouLocalityTargets(
  activeLocality: LocalitySnapshot,
  followedLocalities: readonly LocalitySnapshot[],
  maxStreams = 3
): string[] {
  const ordered: string[] = [activeLocality.id];
  for (const loc of followedLocalities) {
    if (!ordered.includes(loc.id)) {
      ordered.push(loc.id);
    }
    if (ordered.length >= maxStreams) break;
  }
  return ordered;
}

export const HOME_FEED_RANKING_WEIGHTS = {
  exactLocality: 40,
  childLocality: 30,
  sameTaluka: 20,
  sameDistrict: 10,
  followedAuthor: 25,
  followedGroup: 20,
  followedLocality: 15,
  verifiedPublicInfo: 25,
  emergencySafety: 45,
  maxRecency: 20,
  maxEngagement: 5,
} as const;

export interface HomeFeedRankingContext {
  activeLocalityId: string;
  activeAncestors: readonly string[];
  followedLocalityIds?: readonly string[];
  followedAuthorIds?: ReadonlySet<string>;
  followedGroupIds?: ReadonlySet<string>;
  nowMs?: number;
}

export function computeHomePostRecencyScore(createdAt: number | undefined, nowMs = Date.now()): number {
  if (typeof createdAt !== 'number' || !Number.isFinite(createdAt) || createdAt <= 0) {
    return 0;
  }
  const ageMs = Math.max(0, nowMs - Math.min(createdAt, nowMs));
  const ageHours = ageMs / 3_600_000;
  if (ageHours <= 2) return HOME_FEED_RANKING_WEIGHTS.maxRecency;
  if (ageHours <= 6) return 17;
  if (ageHours <= 12) return 14;
  if (ageHours <= 24) return 11;
  if (ageHours <= 48) return 7;
  if (ageHours <= 120) return 3;
  return 0;
}

function getHomePostCategoryKey(post: Post): string {
  return String(post.categoryTag || post.type || 'general').trim().toLowerCase();
}

export function scoreHomeFeedPost(post: Post, ctx: HomeFeedRankingContext): number {
  const nowMs = ctx.nowMs ?? Date.now();
  const canonicalActive = resolveCanonicalLocalityId(ctx.activeLocalityId);
  const canonicalAncestors = ctx.activeAncestors.map((id) => resolveCanonicalLocalityId(id));
  const districtId =
    canonicalAncestors.find((id) => id.includes('_ng') || id.includes('_sg') || id.includes('_kv')) ??
    null;
  const talukaId =
    canonicalAncestors[3] && canonicalAncestors[3] !== canonicalActive
      ? canonicalAncestors[3]
      : null;

  const postLoc = resolveCanonicalLocalityId(post.localityId || 'loc_in_ga');
  const postAncs = (post.localityAncestors ?? []).map((id) => resolveCanonicalLocalityId(id));

  let score = 0;

  // 1. Locality relevance (heaviest signal)
  if (canonicalActive !== 'loc_in_ga') {
    if (postLoc === canonicalActive) {
      score += HOME_FEED_RANKING_WEIGHTS.exactLocality;
    } else if (postLoc.startsWith(`${canonicalActive}_`) || postAncs.includes(canonicalActive)) {
      score += HOME_FEED_RANKING_WEIGHTS.childLocality;
    } else if (talukaId && (postLoc === talukaId || postAncs.includes(talukaId))) {
      score += HOME_FEED_RANKING_WEIGHTS.sameTaluka;
    } else if (districtId && (postLoc === districtId || postAncs.includes(districtId))) {
      score += HOME_FEED_RANKING_WEIGHTS.sameDistrict;
    }
  }

  // 2. Social / follow relevance
  if (ctx.followedAuthorIds?.has(post.authorId)) {
    score += HOME_FEED_RANKING_WEIGHTS.followedAuthor;
  }
  if (post.groupId && ctx.followedGroupIds?.has(post.groupId)) {
    score += HOME_FEED_RANKING_WEIGHTS.followedGroup;
  }
  if (
    ctx.followedLocalityIds?.some((rawLoc) => {
      const fLoc = resolveCanonicalLocalityId(rawLoc);
      return fLoc !== canonicalActive && (postLoc === fLoc || postAncs.includes(fLoc));
    })
  ) {
    score += HOME_FEED_RANKING_WEIGHTS.followedLocality;
  }

  // 3. Safety & verified public information boost
  const catLower = getHomePostCategoryKey(post);
  if (
    catLower.includes('emergency') ||
    catLower.includes('safety') ||
    catLower.includes('alert') ||
    catLower.includes('water_electricity')
  ) {
    score += HOME_FEED_RANKING_WEIGHTS.emergencySafety;
  } else if (
    post.type === 'announcement' ||
    catLower.includes('official') ||
    catLower.includes('public_information') ||
    catLower.includes('government') ||
    post.authorSnapshot?.badges?.verifiedPublisher
  ) {
    score += HOME_FEED_RANKING_WEIGHTS.verifiedPublicInfo;
  }

  // 4. Recency decay (bounded so old posts cannot dominate via engagement)
  score += computeHomePostRecencyScore(post.createdAt, nowMs);

  // 5. Capped useful engagement (0..5)
  const likes = Math.max(0, post.engagement?.likeCount ?? 0);
  const comments = Math.max(0, post.engagement?.commentCount ?? 0);
  const engagementScore = Math.min(
    HOME_FEED_RANKING_WEIGHTS.maxEngagement,
    Math.round(Math.log1p(likes + comments * 1.5))
  );
  score += engagementScore;

  return score;
}

/**
 * Deterministically ranks Home "For You" posts using locality relevance, follows,
 * verified safety/public info, recency decay, and capped engagement, then applies
 * soft diversity so the same author or category does not dominate consecutive slots.
 */
export function rankHomeForYouPosts(
  posts: readonly Post[],
  ctx: HomeFeedRankingContext
): Post[] {
  const deduped = mergeAndSortFeedPosts(posts);
  if (deduped.length <= 1) return deduped;

  const scored = deduped
    .map((post) => ({
      post,
      score: scoreHomeFeedPost(post, ctx),
      categoryKey: getHomePostCategoryKey(post),
    }))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.post.createdAt !== a.post.createdAt) return b.post.createdAt - a.post.createdAt;
      return a.post.id.localeCompare(b.post.id);
    });

  // Soft diversity pass: avoid consecutive same-author posts when an alternative exists
  // within the next few high-scoring candidates.
  const remaining = [...scored];
  const ordered: Post[] = [];
  while (remaining.length > 0) {
    const prev = ordered[ordered.length - 1];
    const prevPrev = ordered[ordered.length - 2];
    const prevCat = prev ? getHomePostCategoryKey(prev) : null;
    const prevPrevCat = prevPrev ? getHomePostCategoryKey(prevPrev) : null;

    let pickIdx = 0;
    if (prev) {
      const candidateLimit = Math.min(remaining.length, 6);
      for (let i = 0; i < candidateLimit; i += 1) {
        const cand = remaining[i]!;
        const sameAuthor = cand.post.authorId === prev.authorId;
        const tripleCategory =
          prevCat !== null &&
          prevPrevCat !== null &&
          prevCat === prevPrevCat &&
          cand.categoryKey === prevCat;
        if (!sameAuthor && !tripleCategory) {
          pickIdx = i;
          break;
        }
      }
    }
    ordered.push(remaining.splice(pickIdx, 1)[0]!.post);
  }
  return ordered;
}

export function mergeAndSortFeedPosts(
  posts: readonly Post[],
  maxItems?: number
): Post[] {
  const map = new Map<string, Post>();
  for (const post of posts) {
    const prev = map.get(post.id);
    if (!prev || post.updatedAt >= prev.updatedAt) {
      map.set(post.id, post);
    }
  }
  const sorted = Array.from(map.values()).sort((a, b) => {
    if (b.createdAt !== a.createdAt) return b.createdAt - a.createdAt;
    return a.id.localeCompare(b.id);
  });
  return typeof maxItems === 'number' ? sorted.slice(0, maxItems) : sorted;
}

export interface CommentThreadGroup {
  parent: Comment;
  replies: Comment[];
}

export function buildCommentThreads(comments: readonly Comment[]): CommentThreadGroup[] {
  const ordered = [...comments].sort((a, b) => a.createdAt - b.createdAt);
  const byId = new Map(ordered.map((c) => [c.id, c]));

  const findRootId = (comment: Comment): string => {
    let current: Comment | undefined = comment;
    let guard = 0;
    while (current?.parentCommentId && guard < 12) {
      const parent = byId.get(current.parentCommentId);
      if (!parent) break;
      current = parent;
      guard += 1;
    }
    return current?.id ?? comment.id;
  };

  const topLevel = ordered.filter((c) => c.parentCommentId === null || !byId.has(c.parentCommentId));
  const repliesByRoot = new Map<string, Comment[]>();

  for (const comment of ordered) {
    if (comment.parentCommentId === null || !byId.has(comment.parentCommentId)) {
      continue;
    }
    const rootId = findRootId(comment);
    const existing = repliesByRoot.get(rootId) ?? [];
    existing.push(comment);
    repliesByRoot.set(rootId, existing);
  }

  return topLevel.map((parent) => ({
    parent,
    replies: repliesByRoot.get(parent.id) ?? [],
  }));
}

export function isMissingIndexError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = 'code' in err ? String((err as { code?: unknown }).code).toLowerCase() : '';
  const msg = 'message' in err ? String((err as { message?: unknown }).message).toLowerCase() : '';
  return code.includes('failed-precondition') || msg.includes('requires an index');
}

export function isPostVisibleInPublicFeed(post: Post | null | undefined): post is Post {
  return Boolean(
    post &&
      post.moderationStatus === 'active' &&
      (post.groupVisibility === null || post.groupVisibility === undefined)
  );
}

export function resolveSeedAncestorsSync(localityId: string): string[] {
  const found = seedAncestorsById.get(localityId);
  return found?.length ? [...found] : ['loc_in', 'loc_in_ga', localityId];
}

export function doesPostMatchFeedScope(params: {
  post: Post;
  filter: 'for_you' | 'nearby' | 'following' | 'latest' | 'my_locality';
  activeLocalityId: string;
  followedLocalityIds?: readonly string[];
  followedUserIds?: ReadonlySet<string>;
  includeOwnInFollowing?: boolean;
}): boolean {
  const { post, filter, activeLocalityId } = params;
  if (!isPostVisibleInPublicFeed(post)) return false;

  const ancestors = post.localityAncestors ?? [];

  switch (filter) {
    case 'latest':
      return ancestors.includes('loc_in_ga') || ancestors.includes('loc_in') || post.visibility === 'public';
    case 'my_locality':
      return post.localityId === activeLocalityId;
    case 'nearby': {
      const nearbyScope = resolveNearbyScopeLocalityId(
        activeLocalityId,
        resolveSeedAncestorsSync(activeLocalityId)
      );
      return (
        post.localityId === activeLocalityId ||
        ancestors.includes(activeLocalityId) ||
        ancestors.includes(nearbyScope)
      );
    }
    case 'following':
      if (params.followedUserIds?.has(post.authorId)) return true;
      return Boolean(params.includeOwnInFollowing && post.authorId);
    case 'for_you': {
      if (post.visibility === 'public') return true;
      if (post.localityId === activeLocalityId || ancestors.includes(activeLocalityId)) {
        return true;
      }
      return (params.followedLocalityIds ?? []).some(
        (locId) => post.localityId === locId || ancestors.includes(locId)
      );
    }
  }
}

/**
 * Checks whether an optimistic/newly-created post belongs in a cached React Query
 * feed query key (`['feed', filter, uid, localityId?, followedIdsKey?]`).
 */
export function doesPostBelongToFeedQueryKey(
  post: Post,
  queryKey: readonly unknown[]
): boolean {
  if (!Array.isArray(queryKey) || queryKey[0] !== 'feed') return false;
  const filter = queryKey[1];
  if (
    filter !== 'for_you' &&
    filter !== 'nearby' &&
    filter !== 'following' &&
    filter !== 'latest' &&
    filter !== 'my_locality'
  ) {
    return false;
  }

  if (filter === 'following') {
    // Only prepend to 'following' if viewer doesn't require an explicit follow list match
    return false;
  }

  const localityId = typeof queryKey[3] === 'string' ? queryKey[3] : '';
  const followedRaw = typeof queryKey[4] === 'string' ? queryKey[4] : '';
  const followedIds = followedRaw ? followedRaw.split(',').filter(Boolean) : [];

  if (!localityId && filter !== 'latest') {
    return filter === 'for_you' && post.visibility === 'public';
  }

  return doesPostMatchFeedScope({
    post,
    filter,
    activeLocalityId: localityId || post.localityId,
    followedLocalityIds: followedIds,
  });
}

export function formatPostShareText(
  post: Pick<Post, 'id' | 'authorSnapshot' | 'localitySnapshot' | 'body'>
): string {
  const snippet =
    post.body.length > 160 ? `${post.body.slice(0, 157).trimEnd()}...` : post.body;
  return `${post.authorSnapshot.displayName} in ${post.localitySnapshot.name} on Goa Connect:\n\n"${snippet}"\n\nhttps://goaconnect.app/posts/${post.id}`;
}

/**
 * Mirrors Web Home's `cmsFeedItems`: maps published CMS editorial/community/guide/official/event
 * items stored in `news` into `Post` cards for the vertical Home feed while avoiding duplicates
 * with `posts` collection docs (`cms_<id>`).
 */
export function mapCmsNewsItemsToFeedPosts(params: {
  newsItems: readonly NewsItem[];
  existingPostIds: ReadonlySet<string>;
  filter: 'for_you' | 'nearby' | 'following' | 'latest' | 'my_locality';
  activeLocalityId: string;
  activeAncestors: readonly string[];
}): Post[] {
  if (params.filter === 'following') return [];

  const canonicalActiveId = resolveCanonicalLocalityId(params.activeLocalityId);
  const nearbyScopeId = resolveNearbyScopeLocalityId(
    canonicalActiveId,
    resolveSeedAncestorsSync(canonicalActiveId)
  );
  const activeAncestorsSet = new Set(params.activeAncestors);

  const visible = sortNewsArticles(
    params.newsItems.filter((item) => shouldShowNewsInPublicFeed(item))
  );

  const mapped: Post[] = [];
  for (const item of visible) {
    if (params.existingPostIds.has(item.id)) continue;

    const catLabel = String(item.categoryLabel ?? '').trim().toLowerCase();
    if (
      catLabel === 'news' ||
      catLabel === 'publisher news' ||
      (!catLabel && (!item.category || item.category === 'goa_news'))
    ) {
      continue;
    }

    if (canonicalActiveId !== 'loc_in_ga') {
      const itemLocId = resolveCanonicalLocalityId(item.localityId || 'loc_in_ga');
      const itemAncs = item.localityAncestors ?? [];
      if (params.filter === 'my_locality') {
        if (itemLocId !== canonicalActiveId) continue;
      } else if (params.filter === 'nearby') {
        const matchesNearby =
          itemLocId === canonicalActiveId ||
          itemLocId === 'loc_in_ga' ||
          itemAncs.includes(canonicalActiveId) ||
          itemAncs.includes(nearbyScopeId);
        if (!matchesNearby) continue;
      } else if (params.filter === 'for_you') {
        const matchesForYou =
          itemLocId === canonicalActiveId ||
          itemLocId === 'loc_in_ga' ||
          item.category === 'tourism' ||
          item.category === 'goa_news' ||
          itemAncs.includes(canonicalActiveId) ||
          activeAncestorsSet.has(itemLocId);
        if (!matchesForYou) continue;
      }
    }

    const postType: PostType =
      catLabel.includes('official') ||
      catLabel.includes('service') ||
      item.category === 'government'
        ? 'announcement'
        : catLabel.includes('guide') || catLabel.includes('event')
          ? 'recommendation'
          : 'text';

    const cleanHeadline = sanitizeNewsDisplayText(item.headline);
    const cleanExcerpt = sanitizeNewsDisplayText(item.excerpt);
    const ytId = extractYouTubeVideoId(item.sourceUrl);
    const thumbUrl = item.thumbnailUrl || (ytId ? buildYouTubeThumbnailUrl(ytId) : null);
    mapped.push({
      id: item.id,
      authorId: item.authorId || `publisher:${item.publisherId ?? 'editorial'}`,
      authorSnapshot: {
        displayName:
          item.publisherSnapshot?.name || item.sourceName || 'Goa Connect Editorial',
        avatarUrl: item.publisherSnapshot?.logoUrl ?? null,
        badges: {
          ...ZERO_USER_BADGES,
          verifiedPublisher: Boolean(item.publisherSnapshot?.isVerified),
        },
      },
      type: postType,
      body:
        cleanExcerpt && cleanExcerpt !== cleanHeadline
          ? `${cleanHeadline}\n\n${cleanExcerpt}`
          : cleanHeadline,
      externalLinks: ytId && item.sourceUrl ? [item.sourceUrl] : undefined,
      media: thumbUrl
        ? [
            {
              mediaId: `cms_thumb_${item.id}`,
              objectKey: '',
              url: ytId && item.sourceUrl ? item.sourceUrl : thumbUrl,
              thumbUrl,
              type: ytId ? 'video' : 'image',
              mimeType: 'image/jpeg',
              fileSize: 1,
              width: 1200,
              height: 675,
            },
          ]
        : [],
      localityId: item.localityId || 'loc_in_ga',
      localityAncestors: item.localityAncestors?.length
        ? [...item.localityAncestors]
        : resolveSeedAncestorsSync(item.localityId || 'loc_in_ga'),
      localitySnapshot: sanitizeLocalitySnapshot(item.localitySnapshot),
      visibility: 'public',
      groupId: null,
      groupVisibility: null,
      categoryTag: item.categoryLabel || item.category || 'update',
      moderationStatus: 'active',
      engagement: {
        likeCount: item.engagement?.likeCount ?? 0,
        commentCount: item.engagement?.commentCount ?? 0,
        shareCount: item.engagement?.shareCount ?? 0,
        bookmarkCount: item.engagement?.bookmarkCount ?? 0,
      },
      isEdited: false,
      editedAt: null,
      createdAt: item.sourcePublishedAt || item.ingestedAt || item.createdAt,
      updatedAt: item.updatedAt || item.sourcePublishedAt || item.createdAt,
    });
  }

  return mapped;
}
