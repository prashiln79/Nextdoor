import React, { useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  CircleDot,
  Flag,
  MapPin,
  MessageCircle,
  Send,
  Share2,
  XCircle,
} from 'lucide-react-native';
import {
  formatIndianDateTime,
  formatRelativeTime,
  type Comment,
} from '../../../shared';
import {
  AppInput,
  CategoryImage,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  StatusPill,
  UserAvatar,
  VerificationBadge,
  useSafeComposerLayout,
  useTheme,
} from '../../../design-system';
import { CACHE_POLICIES } from '../../../cache/cachePolicies';
import type { RootStackParamList } from '../../../navigation/types';
import { getFriendlyErrorMessage } from '../../../services/errorHandler';
import { useAuth } from '../../auth/context/AuthContext';
import { MediaGalleryViewer } from '../../feed/components/MediaGalleryViewer';
import { resolveTokenSafeBadges } from '../../feed/services/feedHelpers';
import { ContentReportModal } from '../../moderation/ContentReportModal';
import {
  addCitizenReportComment,
  fetchCitizenReportById,
  fetchReportComments,
  fetchReportStatusTimeline,
  isSubscribedToReport,
  toggleSubscribeReport,
} from '../services/citizenReportService';
import {
  CITIZEN_REPORT_CATEGORY_LABELS,
  CITIZEN_REPORT_DISCLAIMER,
  CITIZEN_REPORT_LIFECYCLE_ORDER,
  CITIZEN_REPORT_STATUS_META,
  formatReportShareText,
} from '../services/reportHelpers';

export function CitizenReportDetailScreen(): React.JSX.Element {
  const { colors, radii, shadows, spacing, typography } = useTheme();
  const { composerPaddingBottom, keyboardBehavior, keyboardVerticalOffset } =
    useSafeComposerLayout(spacing.md);
  const route = useRoute<RouteProp<RootStackParamList, 'CitizenReportDetail'>>();
  const navigation = useNavigation();
  const { reportId } = route.params;
  const queryClient = useQueryClient();
  const { firebaseUser, profile, claims, guardAction } = useAuth();

  const [commentText, setCommentText] = useState('');
  const [galleryIndex, setGalleryIndex] = useState(0);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [flagOpen, setFlagOpen] = useState(false);

  const { data: report, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['citizenReportDetail', reportId],
    staleTime: CACHE_POLICIES.postDetail.staleTime,
    gcTime: CACHE_POLICIES.postDetail.gcTime,
    queryFn: () => fetchCitizenReportById(reportId),
  });

  const { data: timeline = [] } = useQuery({
    queryKey: ['citizenReportTimeline', reportId],
    staleTime: CACHE_POLICIES.comments.staleTime,
    queryFn: () => fetchReportStatusTimeline(reportId),
  });

  const { data: comments = [] } = useQuery({
    queryKey: ['citizenReportComments', reportId],
    staleTime: CACHE_POLICIES.comments.staleTime,
    gcTime: CACHE_POLICIES.comments.gcTime,
    queryFn: () => fetchReportComments(reportId),
  });

  const { data: subscribed = false } = useQuery({
    queryKey: ['citizenReportSubscribed', reportId, firebaseUser?.uid],
    enabled: Boolean(firebaseUser?.uid),
    queryFn: () => isSubscribedToReport(reportId, firebaseUser?.uid),
  });

  const subscribeMutation = useMutation({
    mutationFn: async () => {
      if (!firebaseUser) {
        throw new Error('Please sign in to subscribe to updates.');
      }
      return toggleSubscribeReport({
        reportId,
        userId: firebaseUser.uid,
        currentlySubscribed: subscribed,
      });
    },
    onSuccess: (next) => {
      queryClient.setQueryData(['citizenReportSubscribed', reportId, firebaseUser?.uid], next);
      queryClient.invalidateQueries({ queryKey: ['citizenReportDetail', reportId] });
      queryClient.invalidateQueries({ queryKey: ['citizenReports'] });
    },
    onError: (err) => {
      Alert.alert('Subscription error', getFriendlyErrorMessage(err));
    },
  });

  const commentMutation = useMutation({
    mutationFn: async () => {
      if (!firebaseUser || !profile) {
        throw new Error('Please sign in to post a comment.');
      }
      return addCitizenReportComment({
        reportId,
        authorId: firebaseUser.uid,
        authorSnapshot: {
          displayName: profile.displayName,
          avatarUrl: profile.avatarUrl,
          badges: profile.badges,
        },
        tokenBadges: resolveTokenSafeBadges(claims?.badges, profile.badges),
        body: commentText,
      });
    },
    onSuccess: (created) => {
      setCommentText('');
      queryClient.setQueryData<Comment[]>(['citizenReportComments', reportId], (prev) => [
        ...(prev ?? []),
        created,
      ]);
      queryClient.invalidateQueries({ queryKey: ['citizenReportDetail', reportId] });
    },
    onError: (err) => {
      Alert.alert('Comment failed', getFriendlyErrorMessage(err));
    },
  });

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

  if (!report) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background, padding: spacing.lg }]}>
        <EmptyState
          title="Citizen report not found"
          body="This report may have been removed by moderation."
          actionLabel="Back"
          onAction={() => navigation.goBack()}
        />
      </View>
    );
  }

  const statusMeta = CITIZEN_REPORT_STATUS_META[report.status];
  const currentStepIdx = CITIZEN_REPORT_LIFECYCLE_ORDER.indexOf(report.status);
  const isRejected = report.status === 'rejected';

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
        {/* Main Report Card */}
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
          <View style={styles.badgeRow}>
            <StatusPill label={statusMeta.label} tone={statusMeta.tone} />
            <StatusPill label={CITIZEN_REPORT_CATEGORY_LABELS[report.category]} tone="neutral" />
            <StatusPill label={report.localitySnapshot?.name || 'Goa'} tone="brand" />
          </View>

          <Text style={[typography.h1, { color: colors.textPrimary }]}>{report.title}</Text>

          {/* Reporter Identity */}
          <Pressable
            onPress={() => navigation.navigate('UserProfile', { userId: report.reporterId })}
            style={styles.rowCenter}
          >
            <UserAvatar
              name={report.reporterDisplay?.displayName || 'Neighbour'}
              uri={report.reporterDisplay?.avatarUrl ?? null}
              size="sm"
            />
            <View style={{ flex: 1, marginLeft: spacing.sm }}>
              <View style={styles.rowCenter}>
                <Text style={[typography.label, { color: colors.textPrimary }]}>
                  {report.reporterDisplay?.displayName || 'Neighbour'}
                </Text>
                {report.reporterDisplay?.isVerifiedResident ? (
                  <VerificationBadge kind="resident" label="Verified Resident" compact />
                ) : null}
              </View>
              <Text style={[typography.caption, { color: colors.textSecondary }]}>
                Reported {formatIndianDateTime(report.incidentAt)}
              </Text>
            </View>
          </Pressable>

          <Text style={[typography.body, { color: colors.textPrimary, lineHeight: 23 }]}>
            {report.description}
          </Text>

          {report.incidentCoords ? (
            <View
              style={[
                styles.coordsBadge,
                {
                  backgroundColor: colors.primaryLight,
                  borderRadius: radii.md,
                  padding: spacing.sm,
                },
              ]}
            >
              <MapPin size={15} color={colors.primaryDark} />
              <Text style={[typography.caption, { color: colors.primaryDark, marginLeft: 6 }]}>
                Civic landmark coordinates: {report.incidentCoords.lat.toFixed(4)},{' '}
                {report.incidentCoords.lng.toFixed(4)}
              </Text>
            </View>
          ) : null}

          {report.media.length > 0 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
              {report.media.map((m, idx) => (
                <Pressable
                  key={m.mediaId}
                  onPress={() => {
                    setGalleryIndex(idx);
                    setGalleryOpen(true);
                  }}
                >
                  <CategoryImage
                    uri={m.thumbUrl || m.url}
                    category={report.category}
                    accessibilityLabel={report.title}
                    recyclingKey={m.mediaId}
                    style={[styles.mediaThumb, { borderRadius: radii.md, backgroundColor: colors.surfaceMuted }]}
                  />
                </Pressable>
              ))}
            </ScrollView>
          ) : null}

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
              <AlertTriangle size={15} color={colors.warning} />
              <Text style={[typography.label, { color: colors.textPrimary, marginLeft: 6 }]}>
                Citizen Report Disclaimer
              </Text>
            </View>
            <Text style={[typography.caption, { color: colors.textSecondary, marginTop: 4 }]}>
              {CITIZEN_REPORT_DISCLAIMER}
            </Text>
          </View>

          <View style={[styles.actionsBar, { borderTopColor: colors.border, paddingTop: spacing.md }]}>
            <Pressable
              onPress={() => {
                if (!guardAction('follow_user', 'CitizenReportDetail')) return;
                subscribeMutation.mutate();
              }}
              style={[
                styles.actionPill,
                {
                  backgroundColor: subscribed ? colors.primaryLight : colors.surfaceMuted,
                  borderRadius: radii.pill,
                },
              ]}
            >
              <Bell size={15} color={subscribed ? colors.primaryDark : colors.textPrimary} />
              <Text
                style={[
                  typography.label,
                  { color: subscribed ? colors.primaryDark : colors.textPrimary, marginLeft: 6 },
                ]}
              >
                {subscribed ? 'Following' : 'Follow updates'} ({report.subscriberCount})
              </Text>
            </Pressable>

            <View
              style={[
                styles.actionPill,
                { backgroundColor: colors.surfaceMuted, borderRadius: radii.pill },
              ]}
            >
              <MessageCircle size={15} color={colors.textPrimary} />
              <Text style={[typography.label, { color: colors.textPrimary, marginLeft: 6 }]}>
                {comments.length}
              </Text>
            </View>

            <Pressable
              onPress={() =>
                Share.share({
                  message: formatReportShareText(report),
                  title: report.title,
                }).catch(() => undefined)
              }
              style={[
                styles.actionPill,
                { backgroundColor: colors.surfaceMuted, borderRadius: radii.pill },
              ]}
            >
              <Share2 size={15} color={colors.textPrimary} />
            </Pressable>

            <Pressable
              onPress={() => setFlagOpen(true)}
              style={[
                styles.actionPill,
                { backgroundColor: colors.surfaceMuted, borderRadius: radii.pill },
              ]}
            >
              <Flag size={15} color={colors.error} />
            </Pressable>
          </View>
        </View>

        {/* 7-Stage Lifecycle Tracker */}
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
            Issue Verification Lifecycle
          </Text>
          <Text style={[typography.caption, { color: colors.textSecondary }]}>
            {statusMeta.description} Only authorized Goa Connect moderators update verification and
            resolution statuses.
          </Text>

          {isRejected ? (
            <View
              style={[
                styles.rejectedBox,
                {
                  backgroundColor: colors.surfaceMuted,
                  borderColor: colors.error,
                  borderRadius: radii.md,
                  padding: spacing.md,
                },
              ]}
            >
              <View style={styles.rowCenter}>
                <XCircle size={18} color={colors.error} />
                <Text style={[typography.h3, { color: colors.error, marginLeft: spacing.sm }]}>
                  Report Rejected
                </Text>
              </View>
              {timeline[timeline.length - 1]?.note ? (
                <Text style={[typography.bodySmall, { color: colors.textPrimary, marginTop: 4 }]}>
                  {timeline[timeline.length - 1]?.note}
                </Text>
              ) : null}
            </View>
          ) : (
            <View style={{ gap: 10 }}>
              {CITIZEN_REPORT_LIFECYCLE_ORDER.map((stage, idx) => {
                const completed = currentStepIdx >= idx;
                const isCurrent = report.status === stage;
                const meta = CITIZEN_REPORT_STATUS_META[stage];
                return (
                  <View key={stage} style={styles.stepRow}>
                    {completed ? (
                      <CheckCircle2
                        size={18}
                        color={isCurrent ? colors.primary : colors.success}
                      />
                    ) : (
                      <CircleDot size={18} color={colors.border} />
                    )}
                    <View style={{ flex: 1, marginLeft: spacing.sm }}>
                      <Text
                        style={[
                          typography.label,
                          {
                            color: completed ? colors.textPrimary : colors.textSecondary,
                            fontWeight: isCurrent ? '700' : '500',
                          },
                        ]}
                      >
                        {idx + 1}. {meta.label}
                      </Text>
                    </View>
                  </View>
                );
              })}
            </View>
          )}

          {timeline.length > 0 ? (
            <View style={{ marginTop: spacing.sm, gap: 8 }}>
              <Text style={[typography.label, { color: colors.textSecondary }]}>Audit History</Text>
              {timeline.map((evt) => (
                <View
                  key={evt.id}
                  style={[
                    styles.historyRow,
                    { backgroundColor: colors.background, borderRadius: radii.sm, padding: spacing.sm },
                  ]}
                >
                  <Text style={[typography.caption, { color: colors.textPrimary, fontWeight: '600' }]}>
                    {CITIZEN_REPORT_STATUS_META[evt.toStatus].label} ·{' '}
                    {formatIndianDateTime(evt.createdAt)}
                  </Text>
                  <Text style={[typography.caption, { color: colors.textSecondary, marginTop: 2 }]}>
                    {evt.note} ({evt.actorRole})
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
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
            Updates & Community Notes ({comments.length})
          </Text>
          {comments.length === 0 ? (
            <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
              Add helpful context, landmarks, or follow-up updates for neighbours.
            </Text>
          ) : (
            comments.map((c) => (
              <View key={c.id} style={[styles.commentRow, { borderColor: colors.border }]}>
                <View style={styles.rowCenter}>
                  <UserAvatar
                    name={c.authorSnapshot?.displayName || 'Neighbour'}
                    uri={c.authorSnapshot?.avatarUrl ?? null}
                    size="sm"
                  />
                  <View style={{ marginLeft: spacing.sm }}>
                    <Text style={[typography.label, { color: colors.textPrimary }]}>
                      {c.authorSnapshot?.displayName || 'Neighbour'}
                    </Text>
                    <Text style={[typography.caption, { color: colors.textSecondary }]}>
                      {formatRelativeTime(c.createdAt)}
                    </Text>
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
        <View style={styles.composerRow}>
          <View style={{ flex: 1 }}>
            <AppInput
              placeholder="Share a neighbourhood update on this issue..."
              value={commentText}
              onChangeText={setCommentText}
              multiline
            />
          </View>
          <Pressable
            onPress={() => {
              if (!guardAction('comment', 'CitizenReportDetail')) return;
              if (!commentText.trim() || commentMutation.isPending) return;
              commentMutation.mutate();
            }}
            style={[styles.sendBtn, { backgroundColor: colors.primary }]}
          >
            <Send size={18} color={colors.onPrimary} />
          </Pressable>
        </View>
      </View>

      <MediaGalleryViewer
        visible={galleryOpen}
        media={report.media}
        category={report.category}
        initialIndex={galleryIndex}
        onClose={() => setGalleryOpen(false)}
      />

      <ContentReportModal
        visible={flagOpen}
        targetType="citizenReport"
        targetId={report.id}
        targetPath={`nextdoor/data/citizenReports/${report.id}`}
        targetPreview={report.title}
        onClose={() => setFlagOpen(false)}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  card: { borderWidth: 1 },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  rowCenter: { flexDirection: 'row', alignItems: 'center' },
  coordsBadge: { flexDirection: 'row', alignItems: 'center' },
  mediaThumb: { width: 168, height: 120 },
  disclaimerBox: { borderWidth: 1 },
  actionsBar: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, borderTopWidth: 1 },
  actionPill: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 8 },
  stepRow: { flexDirection: 'row', alignItems: 'center' },
  rejectedBox: { borderWidth: 1 },
  historyRow: {},
  commentRow: { borderTopWidth: 1, paddingTop: 10 },
  composerBar: { borderTopWidth: 1 },
  composerRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
});
