import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Post } from "../../../shared";
import {
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  SocialPostCard,
  useTheme,
} from '../../../design-system';
import { CACHE_POLICIES } from '../../../cache/cachePolicies';
import { queryKeys } from '../../../cache/queryKeys';
import { getFriendlyErrorMessage } from '../../../services/errorHandler';
import { useUiPrefsStore } from '../../../store/uiPrefsStore';
import { useAuth } from '../../auth/context/AuthContext';
import { ContentReportModal } from '../../moderation/ContentReportModal';
import {
  usePostEngagementActions,
  useUserBookmarksSet,
} from '../hooks/usePostFeed';
import {
  fetchLikedPostIds,
  fetchPostsByAuthor,
  subscribeToAuthorPosts,
} from '../services/postService';
import { PostActionsSheet } from './PostActionsSheet';

export interface AuthorPostsSectionProps {
  userId: string;
  isSelf: boolean;
  onPressCreateFirst?: () => void;
}

export function AuthorPostsSection({
  userId,
  isSelf,
  onPressCreateFirst,
}: AuthorPostsSectionProps): React.JSX.Element {
  const { spacing } = useTheme();
  const navigation = useNavigation();
  const isFocused = useIsFocused();
  const isOffline = useUiPrefsStore((s) => s.isOffline);
  const queryClient = useQueryClient();
  const { firebaseUser } = useAuth();
  const myUid = firebaseUser?.uid ?? null;

  const { bookmarkedPostIds } = useUserBookmarksSet();
  const { toggleLike, toggleBookmark, deletePost, sharePost } =
    usePostEngagementActions();

  const [actionPost, setActionPost] = useState<Post | null>(null);
  const [confirmDeletePost, setConfirmDeletePost] = useState<Post | null>(null);
  const [reportTargetPost, setReportTargetPost] = useState<Post | null>(null);

  const postsQuery = useQuery({
    queryKey: queryKeys.feeds.userProfilePosts(myUid, userId),
    staleTime: CACHE_POLICIES.feed.staleTime,
    gcTime: CACHE_POLICIES.feed.gcTime,
    queryFn: () => fetchPostsByAuthor(userId, CACHE_POLICIES.feed.pageSize),
    enabled: Boolean(userId),
  });

  useEffect(() => {
    if (!userId || !isFocused || isOffline) return;
    return subscribeToAuthorPosts({
      authorId: userId,
      maxItems: CACHE_POLICIES.feed.pageSize,
      onUpdate: (livePosts) => {
        queryClient.setQueryData(queryKeys.feeds.userProfilePosts(myUid, userId), livePosts);
      },
    });
  }, [isFocused, isOffline, myUid, queryClient, userId]);

  const postIdsKey = (postsQuery.data ?? []).map((p) => p.id).join(',');
  const likedQuery = useQuery({
    queryKey: queryKeys.posts.userPostsLikes(myUid, postIdsKey),
    staleTime: CACHE_POLICIES.postDetail.staleTime,
    queryFn: () =>
      fetchLikedPostIds(
        myUid,
        (postsQuery.data ?? []).map((p) => p.id)
      ),
    enabled: Boolean(myUid) && (postsQuery.data?.length ?? 0) > 0,
  });

  if (postsQuery.isLoading) {
    return <LoadingSkeleton count={2} />;
  }

  if (postsQuery.isError) {
    return (
      <ErrorState
        body={getFriendlyErrorMessage(postsQuery.error, 'Could not load posts.')}
        onRetry={() => void postsQuery.refetch()}
      />
    );
  }

  const posts = postsQuery.data ?? [];
  if (posts.length === 0) {
    return (
      <EmptyState
        title={isSelf ? 'No posts published yet' : 'No public posts yet'}
        body={
          isSelf
            ? 'Share local updates, photos, questions, or recommendations with your neighbourhood.'
            : 'Public and locality posts from this neighbour will appear here.'
        }
        actionLabel={isSelf ? 'Create a post' : undefined}
        onAction={isSelf ? onPressCreateFirst ?? (() => navigation.navigate('CreatePost')) : undefined}
      />
    );
  }

  const likedMap = likedQuery.data ?? {};

  return (
    <View style={{ gap: spacing.md }}>
      {posts.map((post) => (
        <SocialPostCard
          key={post.id}
          post={post}
          liked={Boolean(likedMap[post.id])}
          bookmarked={bookmarkedPostIds.has(post.id)}
          onPressCard={() => navigation.navigate('PostDetail', { postId: post.id })}
          onPressAuthor={() =>
            post.authorId === myUid
              ? undefined
              : navigation.navigate('UserProfile', { userId: post.authorId })
          }
          onPressLike={() =>
            toggleLike({ post, currentlyLiked: Boolean(likedMap[post.id]) })
          }
          onPressComment={() => navigation.navigate('PostDetail', { postId: post.id })}
          onPressBookmark={() =>
            toggleBookmark({
              post,
              currentlyBookmarked: bookmarkedPostIds.has(post.id),
            })
          }
          onPressShare={() => void sharePost(post)}
          onPressMore={() => setActionPost(post)}
        />
      ))}

      <PostActionsSheet
        visible={Boolean(actionPost)}
        post={actionPost}
        isOwnPost={Boolean(actionPost && myUid && actionPost.authorId === myUid)}
        isBookmarked={Boolean(actionPost && bookmarkedPostIds.has(actionPost.id))}
        onClose={() => setActionPost(null)}
        onPressEdit={(post) =>
          navigation.navigate('CreatePost', { editPostId: post.id })
        }
        onPressDelete={(post) => setConfirmDeletePost(post)}
        onPressToggleBookmark={(post) =>
          toggleBookmark({
            post,
            currentlyBookmarked: bookmarkedPostIds.has(post.id),
          })
        }
        onPressShare={(post) => void sharePost(post)}
        onPressViewAuthor={(post) =>
          navigation.navigate('UserProfile', { userId: post.authorId })
        }
        onPressReport={(post) => setReportTargetPost(post)}
      />

      <ConfirmDialog
        visible={Boolean(confirmDeletePost)}
        title="Delete this post?"
        body="This post and all comments will be removed permanently."
        confirmLabel="Delete"
        destructive
        onCancel={() => setConfirmDeletePost(null)}
        onConfirm={() => {
          const target = confirmDeletePost;
          setConfirmDeletePost(null);
          if (target) {
            void deletePost(target.id);
          }
        }}
      />

      <ContentReportModal
        visible={Boolean(reportTargetPost)}
        targetType="post"
        targetId={reportTargetPost?.id ?? ''}
        targetPath={reportTargetPost ? `nextdoor/data/posts/${reportTargetPost.id}` : ''}
        targetPreview={reportTargetPost?.body}
        onClose={() => setReportTargetPost(null)}
      />
    </View>
  );
}
