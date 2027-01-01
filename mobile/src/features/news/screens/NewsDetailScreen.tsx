import React, { useEffect, useMemo, useState } from 'react';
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
  View,
} from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Bookmark,
  ExternalLink,
  Flag,
  Heart,
  History,
  MessageCircle,
  Send,
  Share2,
  Trash2,
} from 'lucide-react-native';
import {
  buildYouTubeThumbnailUrl,
  extractYouTubeVideoId,
  formatIndianDateTime,
  formatRelativeTime,
  resolveYouTubeWatchUrl,
  type Comment,
} from '../../../shared';
import {
  AppButton,
  AppInput,
  CachedVideoPoster,
  CategoryImage,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  InAppYouTubePlayer,
  LoadingSkeleton,
  NewsGraphicCard,
  StatusPill,
  UserAvatar,
  VerificationBadge,
  YouTubeIcon,
  useSafeComposerLayout,
  useTheme,
} from '../../../design-system';
import { CACHE_POLICIES } from '../../../cache/cachePolicies';
import { useEngagementStore, usePostEngagement } from '../../../store/engagementStore';
import { enqueueOfflineNewsComment } from '../../../cache/offlineOutbox';
import { runWithOfflineQueue } from '../../../cache/offlineSyncService';
import type { RootStackParamList } from '../../../navigation/types';
import { getFriendlyErrorMessage } from '../../../services/errorHandler';
import { useAuth } from '../../auth/context/AuthContext';
import { resolveTokenSafeBadges } from '../../feed/services/feedHelpers';
import { ContentReportModal } from '../../moderation/ContentReportModal';
import {
  useFollowedPublishersQuery,
  useNewsBookmarkIds,
  useNewsEngagementActions,
} from '../hooks/useNewsFeed';
import {
  NEWS_CATEGORY_LABELS,
  NEWS_LABEL_META,
  NEWS_SOURCE_TYPE_LABELS,
} from '../services/newsHelpers';
import {
  addNewsComment,
  deleteNewsComment,
  fetchLikedNewsIds,
  fetchNewsById,
  fetchNewsComments,
  fetchNewsCorrections,
} from '../services/newsService';

export function NewsDetailScreen(): React.JSX.Element {
  const { colors, radii, shadows, spacing, typography } = useTheme();
  const { composerPaddingBottom, keyboardBehavior, keyboardVerticalOffset } =
    useSafeComposerLayout(spacing.md);
  const route = useRoute<RouteProp<RootStackParamList, 'NewsDetail'>>();
  const navigation = useNavigation();
  const { newsId } = route.params;
  const queryClient = useQueryClient();
  const { firebaseUser, profile, claims, guardAction } = useAuth();

  const [commentText, setCommentText] = useState('');
  const [replyTo, setReplyTo] = useState<Comment | null>(null);
  const [confirmDeleteComment, setConfirmDeleteComment] = useState<Comment | null>(null);
  const [reportVisible, setReportVisible] = useState(false);
  const [heroImageFailed, setHeroImageFailed] = useState(false);
  const [playingInlineVideo, setPlayingInlineVideo] = useState(false);

  useEffect(() => {
    setHeroImageFailed(false);
    setPlayingInlineVideo(false);
  }, [newsId]);

  const { data: article, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['newsDetail', newsId],
    staleTime: CACHE_POLICIES.postDetail.staleTime,
    gcTime: CACHE_POLICIES.postDetail.gcTime,
    queryFn: () => fetchNewsById(newsId),
  });

  const { data: likedFromQuery = false } = useQuery({
    queryKey: ['newsLiked', newsId],
    staleTime: CACHE_POLICIES.postDetail.staleTime,
    enabled: Boolean(firebaseUser?.uid),
    queryFn: async () => {
      const res = await fetchLikedNewsIds(firebaseUser?.uid, [newsId]);
      return Boolean(res[newsId]);
    },
  });

  const { data: corrections = [] } = useQuery({
    queryKey: ['newsCorrections', newsId],
    staleTime: CACHE_POLICIES.news.staleTime,
    queryFn: () => fetchNewsCorrections(newsId),
  });

  const { data: comments = [] } = useQuery({
    queryKey: ['newsComments', newsId],
    staleTime: CACHE_POLICIES.comments.staleTime,
    gcTime: CACHE_POLICIES.comments.gcTime,
    queryFn: () => fetchNewsComments(newsId),
  });

  const { data: followedPublisherIds = [] } = useFollowedPublishersQuery();
  const bookmarkMap = useNewsBookmarkIds();
  const storeEng = usePostEngagement(newsId);
  const liked = storeEng?.isLikedByMe ?? likedFromQuery;
  const bookmarked = storeEng?.isBookmarkedByMe ?? Boolean(bookmarkMap[newsId]);

  const {
    toggleLike,
    toggleBookmark,
    toggleFollowPublisher,
    followPublisherPending,
    handleShareNews,
  } = useNewsEngagementActions();

  const commentMutation = useMutation({
    mutationFn: async () => {
      if (!firebaseUser || !profile) {
        throw new Error('Please sign in to post a comment.');
      }
      const now = Date.now();
      const clientCommentId = `ncmt_${firebaseUser.uid.slice(0, 8)}_${now}`;
      const body = replyTo
        ? `@${replyTo.authorSnapshot?.displayName || 'Neighbour'} ${commentText.trim()}`
        : commentText.trim();
      const tokenBadges = resolveTokenSafeBadges(claims?.badges, profile.badges);
      const authorSnapshot = {
        displayName: profile.displayName,
        avatarUrl: profile.avatarUrl,
        badges: tokenBadges,
      };
      const parentCommentId = replyTo?.id ?? null;

      const optimistic: Comment = {
        id: clientCommentId,
        authorId: firebaseUser.uid,
        authorSnapshot,
        body,
        parentCommentId,
        replyCount: 0,
        moderationStatus: 'active',
        createdAt: now,
        updatedAt: now,
      };
      const outcome = await runWithOfflineQueue({
        remote: () =>
          addNewsComment({
            clientCommentId,
            newsId,
            authorId: firebaseUser.uid,
            authorSnapshot,
            tokenBadges,
            body,
            parentCommentId,
          }),
        optimisticValue: optimistic,
        enqueue: (meta) =>
          enqueueOfflineNewsComment(
            firebaseUser.uid,
            {
              clientCommentId,
              newsId,
              authorId: firebaseUser.uid,
              authorSnapshot,
              tokenBadges,
              body,
              parentCommentId,
            },
            meta
          ),
        itemLabel: 'Your comment',
      });
      return { created: outcome.value, queued: outcome.queued };
    },
    onSuccess: ({ created, queued }) => {
      setCommentText('');
      setReplyTo(null);
      queryClient.setQueryData<Comment[]>(['newsComments', newsId], (prev) => [
        ...(prev ?? []),
        created,
      ]);
      queryClient.setQueryData(['newsDetail', newsId], (prev: any) =>
        prev
          ? { ...prev, commentCount: (typeof prev.commentCount === 'number' ? prev.commentCount : 0) + 1 }
          : prev
      );
      useEngagementStore.getState().updateCommentCount(newsId, 1, 'delta', {
        likeCount: article?.engagement?.likeCount ?? 0,
        commentCount: Math.max(comments.length, article?.engagement?.commentCount ?? 0),
      });
      if (queued) return;
      queryClient.invalidateQueries({ queryKey: ['newsDetail', newsId] });
      queryClient.invalidateQueries({ queryKey: ['newsFeed'] });
    },
    onError: (err) => {
      Alert.alert('Comment failed', getFriendlyErrorMessage(err));
    },
  });

  const deleteCommentMutation = useMutation({
    mutationFn: (commentId: string) => deleteNewsComment(newsId, commentId),
    onMutate: async (commentId) => {
      const prevComments = queryClient.getQueryData<Comment[]>(['newsComments', newsId]) ?? [];
      queryClient.setQueryData<Comment[]>(['newsComments', newsId], (old = []) =>
        old.filter((c) => c.id !== commentId)
      );
      useEngagementStore.getState().updateCommentCount(newsId, -1, 'delta', {
        likeCount: article?.engagement?.likeCount ?? 0,
        commentCount: Math.max(prevComments.length, article?.engagement?.commentCount ?? 0),
      });
      return { prevComments };
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['newsDetail', newsId] });
      void queryClient.invalidateQueries({ queryKey: ['newsFeed'] });
    },
    onError: (err, _commentId, ctx) => {
      if (ctx?.prevComments) {
        queryClient.setQueryData(['newsComments', newsId], ctx.prevComments);
      }
      useEngagementStore.getState().updateCommentCount(newsId, 1, 'delta', {
        likeCount: article?.engagement?.likeCount ?? 0,
        commentCount: ctx?.prevComments?.length ?? 0,
      });
      Alert.alert('Delete failed', getFriendlyErrorMessage(err));
    },
  });

  const isFollowingPublisher = useMemo(
    () =>
      Boolean(article?.publisherId && followedPublisherIds.includes(article.publisherId)),
    [article, followedPublisherIds]
  );

  const handleOpenOriginal = async () => {
    const resolved = resolveYouTubeWatchUrl(article?.sourceUrl);
    if (!resolved) {
      Alert.alert('Source link unavailable', 'This update was published directly without an external URL.');
      return;
    }
    try {
      await Linking.openURL(resolved);
    } catch {
      Alert.alert('Cannot open link', 'Unable to launch the YouTube video or publisher website.');
    }
  };

  if (isLoading) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background, padding: spacing.lg }]}>
        <LoadingSkeleton count={3} />
      </View>
    );
  }

  if (isError) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background, padding: spacing.lg }]}>
        <ErrorState body={getFriendlyErrorMessage(error)} onRetry={() => refetch()} />
      </View>
    );
  }

  if (!article) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background, padding: spacing.lg }]}>
        <EmptyState
          title="News story unavailable"
          body="This news item may have been removed by editorial moderators."
          actionLabel="Go back"
          onAction={() => navigation.goBack()}
        />
      </View>
    );
  }

  const labelMeta = NEWS_LABEL_META[article.label];
  const ytVideoId = extractYouTubeVideoId(article.sourceUrl);
  const ytPosterUri =
    article.thumbnailUrl && /^https?:\/\//i.test(article.thumbnailUrl.trim())
      ? article.thumbnailUrl
      : ytVideoId
        ? buildYouTubeThumbnailUrl(ytVideoId)
        : null;

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: colors.background }]}
      behavior={keyboardBehavior}
      keyboardVerticalOffset={keyboardVerticalOffset}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing.xl }}
      >
        <View
          style={[
            styles.card,
            shadows.subtle,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderRadius: radii.card,
              padding: spacing.lg,
              gap: spacing.md,
            },
          ]}
        >
          {/* Verification Label & Category */}
          <View style={styles.badgeRow}>
            <StatusPill label={labelMeta.title} tone={labelMeta.tone} />
            {ytVideoId ? (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 5,
                  paddingHorizontal: 9,
                  paddingVertical: 4,
                  borderRadius: 999,
                  backgroundColor: '#FEF2F2',
                  borderWidth: 1,
                  borderColor: '#FECACA',
                }}
              >
                <YouTubeIcon size={14} />
                <Text style={[typography.caption, { color: '#B91C1C', fontWeight: '700' }]}>
                  YouTube Video
                </Text>
              </View>
            ) : null}
            <StatusPill label={NEWS_CATEGORY_LABELS[article.category]} tone="neutral" />
            <StatusPill label={article.localitySnapshot?.name || 'Goa'} tone="brand" />
          </View>

          {labelMeta.requiresEditorialDisclaimer ? (
            <View
              style={[
                styles.disclaimerBox,
                {
                  backgroundColor: colors.surfaceMuted,
                  borderColor: colors.warning,
                  borderRadius: radii.md,
                  padding: spacing.md,
                },
              ]}
            >
              <View style={styles.rowCenter}>
                <AlertTriangle size={16} color={colors.warning} />
                <Text style={[typography.label, { color: colors.textPrimary, marginLeft: spacing.xs }]}>
                  Unverified citizen submission notice
                </Text>
              </View>
              <Text style={[typography.caption, { color: colors.textSecondary, marginTop: 4 }]}>
                {labelMeta.explanation} It must not be treated as confirmed journalism.
              </Text>
            </View>
          ) : null}

          {/* Headline & Permitted Excerpt */}
          <Text style={[typography.h1, { color: colors.textPrimary }]}>{article.headline}</Text>

          {ytVideoId ? (
            playingInlineVideo ? (
              <InAppYouTubePlayer
                videoId={ytVideoId}
                title={article.headline}
                autoplay
              />
            ) : (
              <CachedVideoPoster
                thumbnailUri={ytPosterUri}
                category={article.category}
                aspectRatio={16 / 9}
                recyclingKey={article.id}
                isYouTube
                onPressPlay={() => setPlayingInlineVideo(true)}
              />
            )
          ) : article.thumbnailUrl && /^https?:\/\//i.test(article.thumbnailUrl.trim()) && !heroImageFailed ? (
            <CategoryImage
              uri={article.thumbnailUrl}
              category={article.category}
              accessibilityLabel={article.headline}
              recyclingKey={article.id}
              style={[styles.heroImage, { borderRadius: radii.md }]}
              onError={() => setHeroImageFailed(true)}
            />
          ) : (
            <NewsGraphicCard
              article={article}
              style={[styles.heroImage, { borderRadius: radii.md }]}
            />
          )}

          <Text style={[typography.body, { color: colors.textPrimary, lineHeight: 24 }]}>
            {article.excerpt}
          </Text>

          {/* Publisher Attribution Box */}
          <View
            style={[
              styles.publisherBox,
              {
                backgroundColor: colors.background,
                borderColor: colors.border,
                borderRadius: radii.md,
                padding: spacing.md,
                gap: spacing.sm,
              },
            ]}
          >
            <View style={styles.publisherTop}>
              <Pressable
                style={{ flex: 1, flexDirection: 'row', alignItems: 'center' }}
                disabled={
                  !article.publisherId ||
                  article.publisherId === 'editorial' ||
                  article.publisherId === 'pub_manual_discovery'
                }
                onPress={() =>
                  article.publisherId
                    ? navigation.navigate('PublisherProfile', {
                        publisherId: article.publisherId,
                        publisherName: article.publisherSnapshot?.name || article.sourceName || 'Goa Connect',
                        logoUrl: article.publisherSnapshot?.logoUrl ?? null,
                        isVerified: Boolean(article.publisherSnapshot?.isVerified),
                      })
                    : undefined
                }
              >
                <UserAvatar
                  name={article.publisherSnapshot?.name || article.sourceName || 'Goa Connect'}
                  uri={article.publisherSnapshot?.logoUrl ?? null}
                  size="md"
                />
                <View style={{ flex: 1, marginLeft: spacing.sm }}>
                  <View style={styles.rowCenter}>
                    <Text style={[typography.h3, { color: colors.textPrimary, flexShrink: 1 }]}>
                      {article.publisherSnapshot?.name || article.sourceName || 'Goa Connect'}
                    </Text>
                    {article.publisherSnapshot?.isVerified ? (
                      <VerificationBadge kind="publisher" compact />
                    ) : null}
                  </View>
                  <Text style={[typography.caption, { color: colors.textSecondary }]}>
                    {NEWS_SOURCE_TYPE_LABELS[article.sourceType]}
                  </Text>
                </View>
              </Pressable>
              {article.publisherId ? (
                <AppButton
                  title={isFollowingPublisher ? 'Following' : 'Follow'}
                  size="sm"
                  variant={isFollowingPublisher ? 'secondary' : 'primary'}
                  loading={followPublisherPending}
                  onPress={() =>
                    toggleFollowPublisher({
                      publisherId: article.publisherId!,
                      publisherName: article.publisherSnapshot.name,
                      currentlyFollowing: isFollowingPublisher,
                    })
                  }
                />
              ) : null}
            </View>

            <Text style={[typography.caption, { color: colors.textSecondary }]}>
              Published by source: {formatIndianDateTime(article.sourcePublishedAt)} · Listed in Goa
              Connect: {formatIndianDateTime(article.ingestedAt)}
            </Text>

            {article.sourceUrl ? (
              <AppButton
                title={
                  ytVideoId
                    ? `Watch Video on YouTube · ${article.publisherSnapshot?.name || article.sourceName || 'Goa Connect'}`
                    : `Read full article on ${article.publisherSnapshot?.name || article.sourceName || 'Goa Connect'}`
                }
                variant="outline"
                fullWidth
                onPress={handleOpenOriginal}
                leftIcon={<ExternalLink size={16} color={colors.primary} />}
              />
            ) : null}
          </View>

          {/* Action Bar */}
          <View style={[styles.actionsBar, { borderTopColor: colors.border, paddingTop: spacing.md }]}>
            <Pressable
              onPress={() => toggleLike({ article, currentlyLiked: liked })}
              style={[
                styles.actionPill,
                { backgroundColor: liked ? colors.primaryLight : colors.surfaceMuted, borderRadius: radii.pill },
              ]}
            >
              <Heart
                size={16}
                color={liked ? colors.primary : colors.textPrimary}
                fill={liked ? colors.primary : 'transparent'}
              />
              <Text style={[typography.label, { color: colors.textPrimary, marginLeft: 6 }]}>
                {storeEng?.likeCount ?? article.engagement.likeCount}
              </Text>
            </Pressable>

            <View
              style={[
                styles.actionPill,
                { backgroundColor: colors.surfaceMuted, borderRadius: radii.pill },
              ]}
            >
              <MessageCircle size={16} color={colors.textPrimary} />
              <Text style={[typography.label, { color: colors.textPrimary, marginLeft: 6 }]}>
                {Math.max(storeEng?.commentCount ?? 0, comments.length)}
              </Text>
            </View>

            <Pressable
              onPress={() => toggleBookmark({ article, currentlyBookmarked: bookmarked })}
              style={[
                styles.actionPill,
                {
                  backgroundColor: bookmarked ? colors.primaryLight : colors.surfaceMuted,
                  borderRadius: radii.pill,
                },
              ]}
            >
              <Bookmark
                size={16}
                color={bookmarked ? colors.primary : colors.textPrimary}
                fill={bookmarked ? colors.primary : 'transparent'}
              />
              <Text style={[typography.label, { color: colors.textPrimary, marginLeft: 6 }]}>
                {bookmarked ? 'Saved' : 'Save'}
              </Text>
            </Pressable>

            <Pressable
              onPress={() => handleShareNews(article)}
              style={[
                styles.actionPill,
                { backgroundColor: colors.surfaceMuted, borderRadius: radii.pill },
              ]}
            >
              <Share2 size={16} color={colors.textPrimary} />
            </Pressable>

            <Pressable
              onPress={() => setReportVisible(true)}
              style={[
                styles.actionPill,
                { backgroundColor: colors.surfaceMuted, borderRadius: radii.pill },
              ]}
            >
              <Flag size={16} color={colors.error} />
            </Pressable>
          </View>
        </View>

        {/* Correction History */}
        <View
          style={[
            styles.card,
            shadows.subtle,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderRadius: radii.card,
              padding: spacing.lg,
              gap: spacing.sm,
            },
          ]}
        >
          <View style={styles.rowCenter}>
            <History size={18} color={colors.primary} />
            <Text style={[typography.h3, { color: colors.textPrimary, marginLeft: spacing.sm }]}>
              Correction & Editorial History ({corrections.length})
            </Text>
          </View>
          {corrections.length === 0 ? (
            <Text style={[typography.caption, { color: colors.textSecondary }]}>
              No post-publication corrections have been issued for this story. You can flag errors
              using the report icon above.
            </Text>
          ) : (
            corrections.map((corr) => (
              <View
                key={corr.id}
                style={[
                  styles.correctionRow,
                  {
                    backgroundColor: colors.background,
                    borderColor: colors.border,
                    borderRadius: radii.md,
                    padding: spacing.md,
                  },
                ]}
              >
                <Text style={[typography.label, { color: colors.warning }]}>
                  Corrected {formatIndianDateTime(corr.correctedAt)}
                </Text>
                <Text style={[typography.bodySmall, { color: colors.textPrimary, marginTop: 4 }]}>
                  {corr.summary}
                </Text>
                {corr.previousHeadline && corr.previousHeadline !== article.headline ? (
                  <Text style={[typography.caption, { color: colors.textSecondary, marginTop: 4 }]}>
                    Previous headline: "{corr.previousHeadline}"
                  </Text>
                ) : null}
              </View>
            ))
          )}
        </View>

        {/* Comments */}
        <View
          style={[
            styles.card,
            shadows.subtle,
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
            Neighbourhood Discussion ({comments.length})
          </Text>

          {comments.length === 0 ? (
            <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
              Be the first neighbour in {article.localitySnapshot?.name || 'Goa'} to comment.
            </Text>
          ) : (
            comments.map((c) => (
              <View
                key={c.id}
                style={[
                  styles.commentRow,
                  {
                    borderColor: colors.border,
                    marginLeft: c.parentCommentId ? spacing.xl : 0,
                  },
                ]}
              >
                <View style={styles.rowCenter}>
                  <UserAvatar
                    name={c.authorSnapshot?.displayName || 'Neighbour'}
                    uri={c.authorSnapshot?.avatarUrl ?? null}
                    size="sm"
                  />
                  <View style={{ flex: 1, marginLeft: spacing.sm }}>
                    <Text style={[typography.label, { color: colors.textPrimary }]}>
                      {c.authorSnapshot?.displayName || 'Neighbour'}
                    </Text>
                    <Text style={[typography.caption, { color: colors.textSecondary }]}>
                      {formatRelativeTime(c.createdAt)}
                    </Text>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                    {firebaseUser?.uid && c.authorId === firebaseUser.uid ? (
                      <Pressable
                        onPress={() => setConfirmDeleteComment(c)}
                        disabled={deleteCommentMutation.isPending}
                        hitSlop={8}
                        accessibilityRole="button"
                        accessibilityLabel="Delete comment"
                      >
                        <Trash2 size={15} color={colors.error} />
                      </Pressable>
                    ) : null}
                    <Pressable
                      onPress={() => {
                        if (!guardAction('comment', 'NewsDetail')) return;
                        setReplyTo(c);
                      }}
                    >
                      <Text style={[typography.caption, { color: colors.primary }]}>Reply</Text>
                    </Pressable>
                  </View>
                </View>
                <Text style={[typography.bodySmall, { color: colors.textPrimary, marginTop: 6 }]}>
                  {c.body}
                </Text>
              </View>
            ))
          )}
        </View>
      </ScrollView>

      {/* Bottom Comment Bar */}
      <View
        style={[
          styles.composerBar,
          {
            backgroundColor: colors.surface,
            borderTopColor: colors.border,
            paddingHorizontal: spacing.md,
            paddingTop: spacing.md,
            paddingBottom: composerPaddingBottom,
          },
        ]}
      >
        {replyTo ? (
          <View style={styles.replyBanner}>
            <Text style={[typography.caption, { color: colors.textSecondary }]}>
              Replying to {replyTo.authorSnapshot?.displayName || 'Neighbour'}
            </Text>
            <Pressable onPress={() => setReplyTo(null)}>
              <Text style={[typography.caption, { color: colors.error }]}>Cancel</Text>
            </Pressable>
          </View>
        ) : null}
        <View style={styles.composerRow}>
          <View style={{ flex: 1 }}>
            <AppInput
              placeholder="Add a local perspective..."
              value={commentText}
              onChangeText={setCommentText}
              editable={!commentMutation.isPending}
              multiline
            />
          </View>
          <Pressable
            onPress={() => {
              if (!guardAction('comment', 'NewsDetail')) return;
              if (!commentText.trim() || commentMutation.isPending) return;
              commentMutation.mutate();
            }}
            disabled={!commentText.trim() || commentMutation.isPending}
            style={[
              styles.sendBtn,
              {
                backgroundColor:
                  commentText.trim() && !commentMutation.isPending
                    ? colors.primary
                    : colors.surfaceMuted,
                opacity: commentMutation.isPending ? 0.8 : 1,
              },
            ]}
            accessibilityLabel="Post comment"
            accessibilityState={{
              disabled: !commentText.trim() || commentMutation.isPending,
              busy: commentMutation.isPending,
            }}
          >
            {commentMutation.isPending ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : (
              <Send
                size={18}
                color={commentText.trim() ? colors.onPrimary : colors.textSecondary}
              />
            )}
          </Pressable>
        </View>
      </View>

      <ConfirmDialog
        visible={Boolean(confirmDeleteComment)}
        title="Delete comment?"
        body="This will remove your comment from this news story."
        confirmLabel="Delete"
        destructive
        onCancel={() => setConfirmDeleteComment(null)}
        onConfirm={() => {
          const target = confirmDeleteComment;
          setConfirmDeleteComment(null);
          if (target) deleteCommentMutation.mutate(target.id);
        }}
      />

      <ContentReportModal
        visible={reportVisible}
        targetType="news"
        targetId={article.id}
        targetPath={`nextdoor/data/news/${article.id}`}
        targetPreview={article.headline}
        onClose={() => setReportVisible(false)}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  card: { borderWidth: 1 },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  rowCenter: { flexDirection: 'row', alignItems: 'center' },
  disclaimerBox: { borderWidth: 1 },
  heroImage: { width: '100%', aspectRatio: 16 / 9 },
  publisherBox: { borderWidth: 1 },
  publisherTop: { flexDirection: 'row', alignItems: 'center' },
  actionsBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    borderTopWidth: 1,
  },
  actionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  correctionRow: { borderWidth: 1 },
  commentRow: {
    borderTopWidth: 1,
    paddingTop: 10,
  },
  composerBar: {
    borderTopWidth: 1,
  },
  replyBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  composerRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
});
