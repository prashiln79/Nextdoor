import {
  addPostComment,
  createPost,
  togglePostLike,
} from '../features/feed/services/postService';
import { toggleFollowUser } from '../features/profile/services/profileService';
import type { OutboxHandlers } from './outboxCore';

/**
 * Shared outbox execution handlers used by background reconnect auto-sync
 * and manual retry actions across the mobile app.
 */
export function createOutboxHandlers(): OutboxHandlers {
  return {
    createPost: (payload) =>
      createPost({
        clientPostId: payload.clientPostId,
        author: payload.author,
        tokenBadges: payload.tokenBadges,
        type: payload.type,
        body: payload.body,
        locality: payload.locality,
        visibility: payload.visibility,
        categoryTag: payload.categoryTag,
        localImages: payload.localImages,
      }),
    addComment: async (payload) => {
      await addPostComment({
        clientCommentId: payload.clientCommentId,
        postId: payload.postId,
        postAuthorId: payload.postAuthorId,
        author: payload.author,
        tokenBadges: payload.tokenBadges,
        body: payload.body,
        parentCommentId: payload.parentCommentId,
        parentCommentAuthorId: payload.parentCommentAuthorId,
      });
    },
    toggleLike: async (payload) => {
      await togglePostLike({
        postId: payload.postId,
        userId: payload.userId,
        postAuthorId: payload.postAuthorId,
        actorName: payload.actorName,
        actorAvatarUrl: payload.actorAvatarUrl,
        desiredLiked: payload.desiredLiked,
      });
    },
    toggleFollow: async (payload) => {
      await toggleFollowUser({
        me: payload.me,
        target: payload.target,
        desiredFollowing: payload.desiredFollowing,
      });
    },
  };
}
