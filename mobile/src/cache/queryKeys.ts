import type { FeedTabFilter } from '../store/localityStore';

export const queryKeys = {
  feeds: {
    all: ['feed'] as const,
    byFilter: (params: {
      filter: FeedTabFilter;
      uid: string | null | undefined;
      localityId: string;
      followedIdsKey: string;
    }) => {
      const safeUid = params.uid ?? 'anon';
      switch (params.filter) {
        case 'for_you':
          return ['feed', 'for_you', safeUid, params.localityId, params.followedIdsKey] as const;
        case 'nearby':
          return ['feed', 'nearby', safeUid, params.localityId] as const;
        case 'following':
          return ['feed', 'following', safeUid] as const;
        case 'latest':
          return ['feed', 'latest', safeUid, params.localityId] as const;
        case 'my_locality':
          return ['feed', 'my_locality', safeUid, params.localityId] as const;
      }
    },
    forYou: (uid: string | null | undefined, localityId: string, followedIdsKey: string) =>
      ['feed', 'for_you', uid ?? 'anon', localityId, followedIdsKey] as const,
    nearby: (uid: string | null | undefined, localityId: string) =>
      ['feed', 'nearby', uid ?? 'anon', localityId] as const,
    following: (uid: string | null | undefined) =>
      ['feed', 'following', uid ?? 'anon'] as const,
    latest: (uid: string | null | undefined, localityId: string) =>
      ['feed', 'latest', uid ?? 'anon', localityId] as const,
    locality: (uid: string | null | undefined, localityId: string) =>
      ['feed', 'my_locality', uid ?? 'anon', localityId] as const,
    userFeed: (uid: string | null | undefined, scopeKey: string) =>
      ['feed', 'user_feed', uid ?? 'anon', scopeKey] as const,
    userProfilePosts: (viewerUid: string | null | undefined, authorId: string) =>
      ['userPosts', viewerUid ?? 'anon', authorId] as const,
  },
  posts: {
    detail: (postId: string) => ['postDetail', postId] as const,
    likeState: (uid: string | null | undefined, postId: string) =>
      ['postLiked', uid ?? 'anon', postId] as const,
    comments: (postId: string) => ['postComments', postId] as const,
    userPostsLikes: (viewerUid: string | null | undefined, postIdsKey: string) =>
      ['userPostsLikes', viewerUid ?? 'anon', postIdsKey] as const,
  },
  profiles: {
    publicProfile: (userId: string) => ['userPublic', userId] as const,
    followingState: (viewerUid: string | null | undefined, targetUid: string) =>
      ['isFollowing', viewerUid ?? 'anon', targetUid] as const,
    bookmarks: (uid: string | null | undefined) => ['bookmarks', uid ?? 'anon'] as const,
  },
  localities: {
    all: ['localities'] as const,
    ancestors: (localityId: string) => ['localities', 'ancestors', localityId] as const,
    followed: (uid: string | null | undefined) =>
      ['localities', 'followed', uid ?? 'anon'] as const,
  },
  news: {
    carousel: (localityId: string) => ['homeNewsCarousel', localityId] as const,
    detail: (newsId: string) => ['newsDetail', newsId] as const,
    comments: (newsId: string) => ['newsComments', newsId] as const,
  },
} as const;
