import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Linking,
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
  CategoryImage,
  CachedVideoPoster,
  ConfirmDialog,
  ErrorState,
  LoadingSkeleton,
  StatusPill,
  UserAvatar,
  VerificationBadge,
  computeClampedAspectRatio,
  useSafeComposerLayout,
  useTheme,
} from '../../../design-system';
import type { RootStackParamList } from '../../../navigation/types';
import { getFriendlyErrorMessage } from '../../../services/errorHandler';
import {
  appendOptimisticComment,
  invalidateOnCommentChanged,
  invalidateOnFollowChanged,
} from '../../../cache/cacheInvalidation';
import { CACHE_POLICIES } from '../../../cache/cachePolicies';
import {
  enqueueOfflineComment,
  enqueueOfflineFollow,
  useOutboxStore,
} from '../../../cache/offlineOutbox';
import {
  isLikelyNetworkOutageError,
  type OutboxItem,
} from '../../../cache/outboxCore';
import { queryKeys } from '../../../cache/queryKeys';
import { useUiPrefsStore } from '../../../store/uiPrefsStore';
import { useEngagementStore, usePostEngagement } from '../../../store/engagementStore';
import { useAuth } from '../../auth/context/AuthContext';
import { resolveTokenSafeBadges } from '../services/feedHelpers';
import { ContentReportModal } from '../../moderation/ContentReportModal';
import {
  fetchUserPublicProfile,
  isFollowingUser,
  toggleFollowUser,
} from '../../profile/services/profileService';
import { MediaGalleryViewer } from '../components/MediaGalleryViewer';
import { PostActionsSheet } from '../components/PostActionsSheet';
import {
  usePostCommentsQuery,
  usePostDetailQuery,
  usePostEngagementActions,
  useUserBookmarksSet,
} from '../hooks/usePostFeed';
import { buildCommentThreads } from '../services/feedHelpers';
import {
  addPostComment,
  deletePostComment,
  editPostComment,
  fetchLikedPostIds,
} from '../services/postService';

export function PostDetailScreen(): React.JSX.Element {
  const { colors, radii, shadows, spacing, typography } = useTheme();
  const { composerPaddingBottom, keyboardBehavior, keyboardVerticalOffset } =
    useSafeComposerLayout(spacing.sm);
  const navigation = useNavigation();
  const route = useRoute<RouteProp<RootStackParamList, 'PostDetail'>>();
  const queryClient = useQueryClient();
  const { firebaseUser, profile, claims, guardAction } = useAuth();
  const myUid = firebaseUser?.uid ?? profile?.id ?? null;
  const { postId } = route.params;
  const storeEng = usePostEngagement(postId);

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

  const outboxItems = useOutboxStore((s) => s.items);
  const pendingCommentIds = useMemo(
    () =>
      new Set(
        outboxItems
          .filter(
            (i): i is Extract<OutboxItem, { type: 'add_comment' }> =>
              i.type === 'add_comment' && i.payload.postId === postId
          )
          .map((i) => i.payload.clientCommentId)
      ),
    [outboxItems, postId]
  );

  const postQuery = usePostDetailQuery(postId);
  const post = postQuery.data ?? null;

  const likedQuery = useQuery({
    queryKey: queryKeys.posts.likeState(myUid, postId),
    staleTime: CACHE_POLICIES.postDetail.staleTime,
    queryFn: async () => {
      const map = await fetchLikedPostIds(myUid, [postId]);
      return Boolean(map[postId]);
    },
    enabled: Boolean(myUid),
  });

  const commentsQuery = usePostCommentsQuery(postId, Boolean(post));

  const followingAuthorQuery = useQuery({
    queryKey: queryKeys.profiles.followingState(myUid, post?.authorId ?? ''),
    staleTime: CACHE_POLICIES.profile.staleTime,
    queryFn: () => isFollowingUser(myUid!, post!.authorId),
    enabled: Boolean(myUid && post && post.authorId !== myUid && !post.publisherIdentity),
  });

  const followMutation = useMutation({
    mutationFn: async () => {
      if (!profile || !post || post.authorId === profile.id || post.publisherIdentity) return false;
      const desiredFollowing = !followingAuthorQuery.data;
      const target = await fetchUserPublicProfile(post.authorId);
      if (!target) throw new Error('Neighbour profile unavailable.');

      if (useUiPrefsStore.getState().isOffline) {
        await enqueueOfflineFollow(profile.id, {
          me: profile,
          target,
          desiredFollowing,
        });
        return desiredFollowing;
      }

      try {
        return await toggleFollowUser({
          me: profile,
          target,
          desiredFollowing,
        });
      } catch (err) {
        if (isLikelyNetworkOutageError(err)) {
          await enqueueOfflineFollow(profile.id, {
            me: profile,
            target,
            desiredFollowing,
          });
          return desiredFollowing;
        }
        throw err;
      }
    },
    onSuccess: (nextFollowing) => {
      if (!post || !myUid) return;
      queryClient.setQueryData(
        queryKeys.profiles.followingState(myUid, post.authorId),
        nextFollowing
      );
      invalidateOnFollowChanged(queryClient, myUid, post.authorId);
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

      const clientCommentId = `cmt_${profile.id.slice(0, 8)}_${Date.now()}_${Math.random()
        .toString(36)
        .slice(2, 7)}`;

      const queueOffline = async () => {
        const now = Date.now();
        await enqueueOfflineComment(profile.id, {
          clientCommentId,
          postId: post.id,
          postAuthorId: post.authorId,
          author: profile,
          tokenBadges: claims?.badges,
          body: trimmed,
          parentCommentId: replyTarget?.id ?? null,
          parentCommentAuthorId: replyTarget?.authorId ?? null,
        });
        appendOptimisticComment(queryClient, post.id, {
          id: clientCommentId,
          authorId: profile.id,
          authorSnapshot: {
            displayName: profile.displayName.slice(0, 50),
            avatarUrl: profile.avatarUrl ?? null,
            badges: resolveTokenSafeBadges(claims?.badges, profile.badges),
          },
          parentCommentId: replyTarget?.id ?? null,
          body: trimmed,
          replyCount: 0,
          moderationStatus: 'active',
          createdAt: now,
          updatedAt: now,
        });
      };

      if (useUiPrefsStore.getState().isOffline) {
        await queueOffline();
        return;
      }

      try {
        const created = await addPostComment({
          clientCommentId,
          postId: post.id,
          postAuthorId: post.authorId,
          author: profile,
          tokenBadges: claims?.badges,
          body: trimmed,
          parentCommentId: replyTarget?.id ?? null,
          parentCommentAuthorId: replyTarget?.authorId ?? null,
        });
        appendOptimisticComment(queryClient, post.id, created);
      } catch (err) {
        if (isLikelyNetworkOutageError(err)) {
          await queueOffline();
          return;
        }
        throw err;
      }
    },
    onSuccess: () => {
      const wasEditing = Boolean(editingComment);
      setCommentText('');
      setReplyTarget(null);
      setEditingComment(null);
      if (!wasEditing) {
        useEngagementStore.getState().updateCommentCount(postId, 1, 'delta', {
          likeCount: post?.engagement.likeCount ?? 0,
          commentCount: post?.engagement.commentCount ?? 0,
        });
      }
      if (!useUiPrefsStore.getState().isOffline) {
        invalidateOnCommentChanged(queryClient, postId);
      }
    },
    onError: (err) => {
      Alert.alert('Could not save comment', getFriendlyErrorMessage(err));
    },
  });

  const deleteCommentMutation = useMutation({
    mutationFn: (comment: Comment) => deletePostComment(postId, comment.id),
    onSuccess: () => {
      useEngagementStore.getState().updateCommentCount(postId, -1, 'delta', {
        likeCount: post?.engagement.likeCount ?? 0,
        commentCount: post?.engagement.commentCount ?? 0,
      });
      invalidateOnCommentChanged(queryClient, postId, -1);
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

  const isOwnPost = Boolean(myUid && post.authorId === myUid && !post.publisherIdentity);
  const isLiked = storeEng?.isLikedByMe ?? Boolean(likedQuery.data);
  const isBookmarked = storeEng?.isBookmarkedByMe ?? bookmarkedPostIds.has(post.id);
  const resolvedLikeCount = storeEng?.likeCount ?? post.engagement.likeCount;
  const totalCommentCount = Math.max(
    storeEng?.commentCount ?? post.engagement.commentCount,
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
              name={comment.authorSnapshot?.displayName || 'Neighbour'}
              uri={comment.authorSnapshot?.avatarUrl ?? null}
              size="sm"
            />
            <View style={{ marginLeft: spacing.sm, flex: 1 }}>
              <View style={styles.nameRow}>
                <Text style={[typography.label, { color: colors.textPrimary, fontWeight: '600' }]}>
                  {comment.authorSnapshot?.displayName || 'Neighbour'}
                </Text>
                {comment.authorSnapshot?.badges?.verifiedResident ? (
                  <VerificationBadge kind="resident" compact />
                ) : null}
              </View>
              <Text style={[typography.caption, { color: colors.textSecondary }]}>
                {pendingCommentIds.has(comment.id)
                  ? 'Pending sync'
                  : formatRelativeTime(comment.createdAt)}
                {!pendingCommentIds.has(comment.id) &&
                comment.updatedAt > comment.createdAt + 1000
                  ? ' · Edited'
                  : ''}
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
              if (!guardAction('comment', 'PostDetail')) return;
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
      behavior={keyboardBehavior}
      keyboardVerticalOffset={keyboardVerticalOffset}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          padding: spacing.lg,
          paddingBottom: spacing.xl,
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
              disabled={Boolean(post.publisherIdentity)}
              style={styles.authorLeft}
            >
              <UserAvatar
                name={post.authorSnapshot?.displayName || 'Neighbour'}
                uri={post.authorSnapshot?.avatarUrl ?? null}
                size="md"
              />
              <View style={{ flex: 1, marginLeft: spacing.sm }}>
                <View style={styles.nameRow}>
                  <Text style={[typography.h3, { color: colors.textPrimary }]} numberOfLines={1}>
                    {post.authorSnapshot?.displayName || 'Neighbour'}
                  </Text>
                  {post.authorSnapshot?.badges?.verifiedResident ? (
                    <VerificationBadge kind="resident" compact />
                  ) : null}
                  {post.publisherIdentity ? (
                    <StatusPill label={post.publisherIdentity.kind === 'goa_connect_official' ? 'Official' : post.publisherIdentity.kind === 'government_institution' ? 'Authorized government' : post.publisherIdentity.kind === 'verified_organization' ? 'Verified organization' : 'Authorized community account'} tone="success" />
                  ) : null}
                </View>
                <Text style={[typography.caption, { color: colors.textSecondary }]}>
                  {post.localitySnapshot?.name || 'Goa'} · {formatIndianDateTime(post.createdAt)}
                  {post.isEdited ? ' · Edited' : ''}
                </Text>
              </View>
            </Pressable>

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
              {!isOwnPost && myUid && !post.publisherIdentity ? (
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

          {post.externalLinks?.map((link) => (
            <Pressable key={link} accessibilityRole="link" onPress={() => void Linking.openURL(link)} style={{ marginTop: spacing.xs }}>
              <Text style={[typography.caption, { color: colors.primary }]}>{link}</Text>
            </Pressable>
          ))}

          {(post.categoryTag ||
            post.type === 'question' ||
            post.type === 'announcement' ||
            post.type === 'recommendation' ||
            post.visibility === 'public') ? (
            <View style={[styles.tagRow, { marginTop: spacing.sm }]}>
              {post.type === 'question' ? <StatusPill label="Question" tone="brand" /> : null}
              {post.type === 'announcement' ? <StatusPill label="Announcement" tone="success" /> : null}
              {post.type === 'recommendation' ? <StatusPill label="Recommendation" tone="brand" /> : null}
              {post.categoryTag ? <StatusPill label={post.categoryTag.replace(/_/g, ' ')} tone="neutral" /> : null}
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
              {post.media.map((item, idx) =>
                item.type === 'video' ? (
                  <CachedVideoPoster
                    key={item.mediaId || item.objectKey || idx}
                    thumbnailUri={item.thumbUrl ?? item.url}
                    category={post.categoryTag ?? 'image'}
                    durationSec={item.durationSec}
                    aspectRatio={computeClampedAspectRatio(item.width, item.height, 16 / 9)}
                    onPressPlay={() => setGalleryIndex(idx)}
                  />
                ) : (
                  <Pressable key={item.mediaId || item.objectKey || idx} onPress={() => setGalleryIndex(idx)}>
                    <CategoryImage
                      uri={item.url}
                      category={post.categoryTag ?? 'image'}
                      recyclingKey={item.mediaId || item.objectKey}
                      aspectRatio={computeClampedAspectRatio(item.width, item.height, 16 / 10)}
                      style={[
                        styles.fullMedia,
                        {
                          borderRadius: radii.md,
                          backgroundColor: colors.surfaceMuted,
                        },
                      ]}
                    />
                  </Pressable>
                )
              )}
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
                  {resolvedLikeCount}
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
            paddingTop: spacing.sm,
            paddingBottom: composerPaddingBottom,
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
            onPress={() => {
              if (!guardAction('comment', 'PostDetail')) return;
              submitCommentMutation.mutate();
            }}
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
        onPressToggleFollowAuthor={() => {
          if (!guardAction('follow_user', 'PostDetail')) return;
          followMutation.mutate();
        }}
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
        category={post.categoryTag ?? 'image'}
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
