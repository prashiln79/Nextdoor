import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bookmark,
  CornerDownRight,
  Flag,
  Heart,
  MessageCircle,
  MoreHorizontal,
  Send,
  Share2,
  X,
} from 'lucide-react-native';
import {
  CONTENT_LIMITS,
  formatIndianDateTime,
  formatRelativeTime,
  type Comment,
  type Post,
} from "../../../shared";
import {
  AppButton,
  ConfirmDialog,
  ErrorState,
  LoadingSkeleton,
  StatusPill,
  UserAvatar,
  VerificationBadge,
  useTheme,
} from '../../../design-system';
import type { RootStackParamList } from '../../../navigation/types';
import { getFriendlyErrorMessage } from '../../../services/errorHandler';
import { useAuth } from '../../auth/context/AuthContext';
import { ContentReportModal } from '../../moderation/ContentReportModal';
import {
  fetchUserPublicProfile,
  isFollowingUser,
  toggleFollowUser,
} from '../../profile/services/profileService';
import { MediaGalleryViewer } from '../components/MediaGalleryViewer';
import { PostActionsSheet } from '../components/PostActionsSheet';
import {
  usePostEngagementActions,
  useUserBookmarksSet,
} from '../hooks/usePostFeed';
import { buildCommentThreads } from '../services/feedHelpers';
import {
  addPostComment,
  deletePostComment,
  editPostComment,
  fetchLikedPostIds,
  fetchPostById,
  fetchPostComments,
} from '../services/postService';

export function PostDetailScreen(): React.JSX.Element {
  const { colors, radii, shadows, spacing, typography } = useTheme();
  const navigation = useNavigation();
  const route = useRoute<RouteProp<RootStackParamList, 'PostDetail'>>();
  const queryClient = useQueryClient();
  const { firebaseUser, profile, claims } = useAuth();
  const myUid = firebaseUser?.uid ?? profile?.id ?? null;
  const { postId } = route.params;

  const { bookmarkedPostIds } = useUserBookmarksSet();
  const { toggleLike, toggleBookmark, deletePost, sharePost } =
    usePostEngagementActions();

  const [commentText, setCommentText] = useState('');
  const [replyTarget, setReplyTarget] = useState<Comment | null>(null);
  const [editingComment, setEditingComment] = useState<Comment | null>(null);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [confirmDeletePost, setConfirmDeletePost] = useState(false);
  const [confirmDeleteComment, setConfirmDeleteComment] = useState<Comment | null>(null);
  const [reportTarget, setReportTarget] = useState<{
    type: 'post' | 'comment';
    id: string;
    path: string;
    preview: string;
  } | null>(null);
  const [galleryIndex, setGalleryIndex] = useState<number | null>(null);

  const postQuery = useQuery({
    queryKey: ['postDetail', postId],
    queryFn: () => fetchPostById(postId),
  });

  const post = postQuery.data ?? null;

  const likedQuery = useQuery({
    queryKey: ['postLiked', postId],
    queryFn: async () => {
      const map = await fetchLikedPostIds(myUid, [postId]);
      return Boolean(map[postId]);
    },
    enabled: Boolean(myUid),
  });

  const commentsQuery = useQuery({
    queryKey: ['postComments', postId],
    queryFn: () => fetchPostComments(postId),
    enabled: Boolean(post),
  });

  const followingAuthorQuery = useQuery({
    queryKey: ['isFollowing', myUid, post?.authorId],
    queryFn: () => isFollowingUser(myUid!, post!.authorId),
    enabled: Boolean(myUid && post && post.authorId !== myUid),
  });

  const followMutation = useMutation({
    mutationFn: async () => {
      if (!profile || !post || post.authorId === profile.id) return false;
      const target = await fetchUserPublicProfile(post.authorId);
      if (!target) throw new Error('Neighbour profile unavailable.');
      return toggleFollowUser({
        me: profile,
        target,
        currentlyFollowing: Boolean(followingAuthorQuery.data),
      });
    },
    onSuccess: (nextFollowing) => {
      if (!post || !myUid) return;
      queryClient.setQueryData(['isFollowing', myUid, post.authorId], nextFollowing);
      void queryClient.invalidateQueries({ queryKey: ['homeFeed', 'following'] });
    },
    onError: (err) => {
      Alert.alert('Follow failed', getFriendlyErrorMessage(err));
    },
  });

  const submitCommentMutation = useMutation({
    mutationFn: async () => {
      if (!profile || !post) {
        throw new Error('Sign in required to comment.');
      }
      const trimmed = commentText.trim();
      if (!trimmed) return;

      if (editingComment) {
        await editPostComment({
          postId: post.id,
          commentId: editingComment.id,
          body: trimmed,
        });
        return;
      }

      await addPostComment({
        postId: post.id,
        postAuthorId: post.authorId,
        author: profile,
        tokenBadges: claims?.badges,
        body: trimmed,
        parentCommentId: replyTarget?.id ?? null,
        parentCommentAuthorId: replyTarget?.authorId ?? null,
      });
    },
    onSuccess: () => {
      setCommentText('');
      setReplyTarget(null);
      setEditingComment(null);
      void queryClient.invalidateQueries({ queryKey: ['postComments', postId] });
    },
    onError: (err) => {
      Alert.alert('Could not save comment', getFriendlyErrorMessage(err));
    },
  });

  const deleteCommentMutation = useMutation({
    mutationFn: (comment: Comment) => deletePostComment(postId, comment.id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['postComments', postId] });
    },
    onError: (err) => {
      Alert.alert('Delete failed', getFriendlyErrorMessage(err));
    },
  });

  const threads = useMemo(
    () => buildCommentThreads(commentsQuery.data ?? []),
    [commentsQuery.data]
  );

  const openAuthorProfile = (authorId: string) => {
    if (myUid && authorId === myUid) {
      navigation.navigate('MainTabs', { screen: 'ProfileTab' });
    } else {
      navigation.navigate('UserProfile', { userId: authorId });
    }
  };

  if (postQuery.isLoading) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background, padding: spacing.lg }]}>
        <LoadingSkeleton count={2} />
      </View>
    );
  }

  if (postQuery.isError || !post) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background, padding: spacing.lg }]}>
        <ErrorState
          title="Post unavailable"
          body={getFriendlyErrorMessage(
            postQuery.error,
            'This post may have been deleted or belongs to a private group.'
          )}
          onRetry={() => void postQuery.refetch()}
        />
      </View>
    );
  }

  const isOwnPost = Boolean(myUid && post.authorId === myUid);
  const isLiked = Boolean(likedQuery.data);
  const isBookmarked = bookmarkedPostIds.has(post.id);
  const totalCommentCount = Math.max(
    post.engagement.commentCount,
    commentsQuery.data?.length ?? 0
  );

  const renderCommentItem = (comment: Comment, isReply: boolean) => {
    const isMine = Boolean(myUid && comment.authorId === myUid);
    return (
      <View
        key={comment.id}
        style={[
          styles.commentItem,
          isReply && {
            marginLeft: spacing.xl,
            paddingLeft: spacing.md,
            borderLeftWidth: 2,
            borderLeftColor: colors.border,
          },
        ]}
      >
        <View style={styles.commentHeader}>
          <Pressable
            onPress={() => openAuthorProfile(comment.authorId)}
            style={styles.commentAuthor}
          >
            <UserAvatar
              name={comment.authorSnapshot.displayName}
              uri={comment.authorSnapshot.avatarUrl}
              size="sm"
            />
            <View style={{ marginLeft: spacing.sm, flex: 1 }}>
              <View style={styles.nameRow}>
                <Text style={[typography.label, { color: colors.textPrimary, fontWeight: '600' }]}>
                  {comment.authorSnapshot.displayName}
                </Text>
                {comment.authorSnapshot.badges.verifiedResident ? (
                  <VerificationBadge kind="resident" compact />
                ) : null}
              </View>
              <Text style={[typography.caption, { color: colors.textSecondary }]}>
                {formatRelativeTime(comment.createdAt)}
                {comment.updatedAt > comment.createdAt + 1000 ? ' · Edited' : ''}
              </Text>
            </View>
          </Pressable>
        </View>

        <Text style={[typography.bodySmall, { color: colors.textPrimary, marginTop: spacing.xs }]}>
          {comment.body}
        </Text>

        <View style={[styles.commentActions, { marginTop: spacing.xs, gap: spacing.md }]}>
          <Pressable
            onPress={() => {
              setEditingComment(null);
              setReplyTarget(comment);
            }}
          >
            <Text style={[typography.caption, { color: colors.primary, fontWeight: '600' }]}>
              Reply
            </Text>
          </Pressable>

          {isMine ? (
            <>
              <Pressable
                onPress={() => {
                  setReplyTarget(null);
                  setEditingComment(comment);
                  setCommentText(comment.body);
                }}
              >
                <Text style={[typography.caption, { color: colors.textSecondary }]}>
                  Edit
                </Text>
              </Pressable>
              <Pressable onPress={() => setConfirmDeleteComment(comment)}>
                <Text style={[typography.caption, { color: colors.error }]}>Delete</Text>
              </Pressable>
            </>
          ) : (
            <Pressable
              onPress={() =>
                setReportTarget({
                  type: 'comment',
                  id: comment.id,
                  path: `nextdoor/data/posts/${post.id}/comments/${comment.id}`,
                  preview: comment.body,
                })
              }
              style={styles.flagBtn}
            >
              <Flag size={11} color={colors.textSecondary} />
              <Text style={[typography.caption, { color: colors.textSecondary, marginLeft: 3 }]}>
                Report
              </Text>
            </Pressable>
          )}
        </View>
      </View>
    );
  };

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: colors.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={84}
    >
      <ScrollView
        contentContainerStyle={{
          padding: spacing.lg,
          paddingBottom: spacing.xxxl,
          gap: spacing.lg,
        }}
      >
        {/* Main Post Card */}
        <View
          style={[
            styles.card,
            shadows.subtle,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderRadius: radii.card,
              padding: spacing.lg,
            },
          ]}
        >
          <View style={styles.postHeader}>
            <Pressable
              onPress={() => openAuthorProfile(post.authorId)}
              style={styles.authorLeft}
            >
              <UserAvatar
                name={post.authorSnapshot.displayName}
                uri={post.authorSnapshot.avatarUrl}
                size="md"
              />
              <View style={{ flex: 1, marginLeft: spacing.sm }}>
                <View style={styles.nameRow}>
                  <Text style={[typography.h3, { color: colors.textPrimary }]} numberOfLines={1}>
                    {post.authorSnapshot.displayName}
                  </Text>
                  {post.authorSnapshot.badges.verifiedResident ? (
                    <VerificationBadge kind="resident" compact />
                  ) : null}
                </View>
                <Text style={[typography.caption, { color: colors.textSecondary }]}>
                  {post.localitySnapshot.name} · {formatIndianDateTime(post.createdAt)}
                  {post.isEdited ? ' · Edited' : ''}
                </Text>
              </View>
            </Pressable>

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
              {!isOwnPost && myUid ? (
                <AppButton
                  title={followingAuthorQuery.data ? 'Following' : 'Follow'}
                  size="sm"
                  variant={followingAuthorQuery.data ? 'secondary' : 'outline'}
                  loading={followMutation.isPending}
                  onPress={() => followMutation.mutate()}
                />
              ) : null}
              <Pressable
                onPress={() => setActionsOpen(true)}
                style={styles.moreBtn}
                accessibilityLabel="Post actions"
              >
                <MoreHorizontal size={20} color={colors.textSecondary} />
              </Pressable>
            </View>
          </View>

          {(post.categoryTag ||
            post.type === 'question' ||
            post.type === 'announcement' ||
            post.type === 'recommendation' ||
            post.visibility === 'public') ? (
            <View style={[styles.tagRow, { marginTop: spacing.sm }]}>
              {post.type === 'question' ? <StatusPill label="Question" tone="brand" /> : null}
              {post.type === 'announcement' ? <StatusPill label="Announcement" tone="success" /> : null}
              {post.type === 'recommendation' ? <StatusPill label="Recommendation" tone="brand" /> : null}
              {post.categoryTag ? <StatusPill label={post.categoryTag} tone="neutral" /> : null}
              {post.visibility === 'public' ? <StatusPill label="All Goa" tone="neutral" /> : null}
            </View>
          ) : null}

          <Text
            selectable
            style={[typography.body, { color: colors.textPrimary, marginTop: spacing.md }]}
          >
            {post.body}
          </Text>

          {post.media.length > 0 ? (
            <View style={{ marginTop: spacing.md, gap: spacing.sm }}>
              {post.media.map((item, idx) => (
                <Pressable key={item.mediaId || item.objectKey || idx} onPress={() => setGalleryIndex(idx)}>
                  <Image
                    source={{ uri: item.url, cache: 'force-cache' }}
                    progressiveRenderingEnabled
                    style={[
                      styles.fullMedia,
                      {
                        borderRadius: radii.md,
                        backgroundColor: colors.surfaceMuted,
                      },
                    ]}
                    resizeMode="cover"
                  />
                </Pressable>
              ))}
            </View>
          ) : null}

          {/* Action Row */}
          <View
            style={[
              styles.actionBar,
              {
                borderTopColor: colors.border,
                marginTop: spacing.lg,
                paddingTop: spacing.md,
              },
            ]}
          >
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <Pressable
                onPress={() => toggleLike({ post, currentlyLiked: isLiked })}
                style={[
                  styles.pillBtn,
                  {
                    backgroundColor: isLiked ? colors.primaryLight : colors.surfaceMuted,
                    borderRadius: radii.pill,
                  },
                ]}
              >
                <Heart
                  size={16}
                  color={isLiked ? colors.primary : colors.textPrimary}
                  fill={isLiked ? colors.primary : 'transparent'}
                />
                <Text
                  style={[
                    typography.label,
                    { color: isLiked ? colors.primaryDark : colors.textPrimary, marginLeft: 6 },
                  ]}
                >
                  {post.engagement.likeCount}
                </Text>
              </Pressable>

              <View
                style={[
                  styles.pillBtn,
                  { backgroundColor: colors.surfaceMuted, borderRadius: radii.pill },
                ]}
              >
                <MessageCircle size={16} color={colors.textPrimary} />
                <Text style={[typography.label, { color: colors.textPrimary, marginLeft: 6 }]}>
                  {totalCommentCount}
                </Text>
              </View>
            </View>

            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <Pressable
                onPress={() => toggleBookmark({ post, currentlyBookmarked: isBookmarked })}
                style={[
                  styles.circleBtn,
                  { backgroundColor: isBookmarked ? colors.primaryLight : colors.surfaceMuted },
                ]}
              >
                <Bookmark
                  size={16}
                  color={isBookmarked ? colors.primary : colors.textPrimary}
                  fill={isBookmarked ? colors.primary : 'transparent'}
                />
              </Pressable>
              <Pressable
                onPress={() => void sharePost(post)}
                style={[styles.circleBtn, { backgroundColor: colors.surfaceMuted }]}
              >
                <Share2 size={16} color={colors.textPrimary} />
              </Pressable>
            </View>
          </View>
        </View>

        {/* Threaded Comments Section */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderRadius: radii.card,
              padding: spacing.lg,
              gap: spacing.md,
            },
          ]}
        >
          <Text style={[typography.h3, { color: colors.textPrimary }]}>
            Comments ({totalCommentCount})
          </Text>

          {commentsQuery.isLoading ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : commentsQuery.isError ? (
            <ErrorState
              body={getFriendlyErrorMessage(commentsQuery.error)}
              onRetry={() => void commentsQuery.refetch()}
            />
          ) : threads.length === 0 ? (
            <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
              No comments yet. Start the neighbourhood conversation below.
            </Text>
          ) : (
            <View style={{ gap: spacing.lg }}>
              {threads.map(({ parent, replies }) => (
                <View key={parent.id} style={{ gap: spacing.sm }}>
                  {renderCommentItem(parent, false)}
                  {replies.map((reply) => renderCommentItem(reply, true))}
                </View>
              ))}
            </View>
          )}
        </View>
      </ScrollView>

      {/* Sticky Comment / Reply Input */}
      <View
        style={[
          styles.composerFooter,
          {
            backgroundColor: colors.surface,
            borderTopColor: colors.border,
            paddingHorizontal: spacing.lg,
            paddingVertical: spacing.sm,
          },
        ]}
      >
        {(replyTarget || editingComment) ? (
          <View
            style={[
              styles.replyBanner,
              {
                backgroundColor: colors.primaryLight,
                borderRadius: radii.sm,
                paddingHorizontal: spacing.sm,
                paddingVertical: 5,
                marginBottom: spacing.xs,
              },
            ]}
          >
            <CornerDownRight size={13} color={colors.primaryDark} />
            <Text style={[typography.caption, { color: colors.primaryDark, flex: 1, marginLeft: 6 }]} numberOfLines={1}>
              {editingComment
                ? 'Editing your comment'
                : `Replying to ${replyTarget?.authorSnapshot.displayName}`}
            </Text>
            <Pressable
              onPress={() => {
                setReplyTarget(null);
                setEditingComment(null);
                if (editingComment) setCommentText('');
              }}
            >
              <X size={14} color={colors.primaryDark} />
            </Pressable>
          </View>
        ) : null}

        <View style={styles.inputRow}>
          <TextInput
            value={commentText}
            onChangeText={setCommentText}
            placeholder={replyTarget ? 'Write a reply...' : 'Add a helpful comment...'}
            placeholderTextColor={colors.textSecondary}
            multiline
            maxLength={CONTENT_LIMITS.COMMENT_BODY_MAX}
            style={[
              typography.bodySmall,
              styles.commentInput,
              {
                color: colors.textPrimary,
                backgroundColor: colors.surfaceMuted,
                borderRadius: radii.lg,
                paddingHorizontal: spacing.md,
                paddingVertical: spacing.sm,
              },
            ]}
          />
          <Pressable
            onPress={() => submitCommentMutation.mutate()}
            disabled={!commentText.trim() || submitCommentMutation.isPending}
            style={[
              styles.sendBtn,
              {
                backgroundColor:
                  commentText.trim() && !submitCommentMutation.isPending
                    ? colors.primary
                    : colors.border,
                marginLeft: spacing.sm,
              },
            ]}
            accessibilityLabel="Send comment"
          >
            {submitCommentMutation.isPending ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Send size={17} color="#FFFFFF" />
            )}
          </Pressable>
        </View>
      </View>

      <PostActionsSheet
        visible={actionsOpen}
        post={post}
        isOwnPost={isOwnPost}
        isBookmarked={isBookmarked}
        isFollowingAuthor={Boolean(followingAuthorQuery.data)}
        onClose={() => setActionsOpen(false)}
        onPressEdit={(p) => navigation.navigate('CreatePost', { editPostId: p.id })}
        onPressDelete={() => setConfirmDeletePost(true)}
        onPressToggleBookmark={(p) =>
          toggleBookmark({ post: p, currentlyBookmarked: isBookmarked })
        }
        onPressShare={(p) => void sharePost(p)}
        onPressViewAuthor={(p) => openAuthorProfile(p.authorId)}
        onPressToggleFollowAuthor={() => followMutation.mutate()}
        onPressReport={(p) =>
          setReportTarget({
            type: 'post',
            id: p.id,
            path: `nextdoor/data/posts/${p.id}`,
            preview: p.body,
          })
        }
      />

      <ConfirmDialog
        visible={confirmDeletePost}
        title="Delete this post?"
        body="This post and all its comments will be permanently removed."
        confirmLabel="Delete"
        destructive
        onCancel={() => setConfirmDeletePost(false)}
        onConfirm={() => {
          setConfirmDeletePost(false);
          void deletePost(post.id).then(() => navigation.goBack());
        }}
      />

      <ConfirmDialog
        visible={Boolean(confirmDeleteComment)}
        title="Delete comment?"
        body="Are you sure you want to remove this comment?"
        confirmLabel="Delete"
        destructive
        onCancel={() => setConfirmDeleteComment(null)}
        onConfirm={() => {
          const target = confirmDeleteComment;
          setConfirmDeleteComment(null);
          if (target) deleteCommentMutation.mutate(target);
        }}
      />

      <ContentReportModal
        visible={Boolean(reportTarget)}
        targetType={reportTarget?.type ?? 'post'}
        targetId={reportTarget?.id ?? ''}
        targetPath={reportTarget?.path ?? ''}
        targetPreview={reportTarget?.preview}
        onClose={() => setReportTarget(null)}
      />

      <MediaGalleryViewer
        visible={galleryIndex !== null}
        media={post.media}
        initialIndex={galleryIndex ?? 0}
        onClose={() => setGalleryIndex(null)}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  card: {
    borderWidth: 1,
  },
  postHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  authorLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  moreBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tagRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  fullMedia: {
    width: '100%',
    aspectRatio: 16 / 10,
  },
  actionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
  },
  pillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  circleBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  commentItem: {
    gap: 2,
  },
  commentHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  commentAuthor: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  commentActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  flagBtn: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  composerFooter: {
    borderTopWidth: 1,
  },
  replyBanner: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  commentInput: {
    flex: 1,
    minHeight: 40,
    maxHeight: 110,
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
