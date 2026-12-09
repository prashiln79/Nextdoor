import type {
  Comment,
  EngagementCounters,
  LocalitySnapshot,
  Post,
  PostType,
  UserBadges,
} from '@goa-connect/shared';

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

export function formatPostShareText(
  post: Pick<Post, 'id' | 'authorSnapshot' | 'localitySnapshot' | 'body'>
): string {
  const snippet =
    post.body.length > 160 ? `${post.body.slice(0, 157).trimEnd()}...` : post.body;
  return `${post.authorSnapshot.displayName} in ${post.localitySnapshot.name} on Goa Connect:\n\n"${snippet}"\n\nhttps://goaconnect.app/posts/${post.id}`;
}
