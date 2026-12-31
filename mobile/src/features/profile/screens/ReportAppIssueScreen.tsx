import React, { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bug, CheckCircle2, MessageSquareText } from 'lucide-react-native';
import {
  AppButton,
  AppInput,
  CategoryChip,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  StatusPill,
  useTheme,
} from '../../../design-system';
import { formatRelativeTime } from '../../../shared';
import { getFriendlyErrorMessage } from '../../../services/errorHandler';
import { useAuth } from '../../auth/context/AuthContext';
import {
  APP_ISSUE_CATEGORIES,
  APP_ISSUE_STATUS_META,
  fetchMyAppIssues,
  submitAppIssue,
  type AppIssue,
  type AppIssueCategory,
} from '../services/appIssueService';

export function ReportAppIssueScreen(): React.JSX.Element {
  const { colors, isDark, radii, shadows, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { firebaseUser, profile, isGuest, guardAction } = useAuth();

  const [category, setCategory] = useState<AppIssueCategory>('bug');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const userId = firebaseUser?.uid ?? '';
  const queryKey = ['myAppIssues', userId] as const;

  const issuesQuery = useQuery({
    queryKey,
    queryFn: () => fetchMyAppIssues(userId),
    enabled: Boolean(userId) && !isGuest,
    staleTime: 60_000,
  });

  const submitMutation = useMutation({
    mutationFn: async () => {
      if (!guardAction('report_content', 'ReportAppIssue')) {
        throw new Error('Please sign in to report an app issue.');
      }
      if (!userId) {
        throw new Error('Please sign in to report an app issue.');
      }
      return submitAppIssue({
        userId,
        userName: profile?.displayName || firebaseUser?.displayName || 'Resident',
        userEmail: firebaseUser?.email ?? null,
        localityName: profile?.homeLocalitySnapshot?.name ?? null,
        category,
        title,
        description,
      });
    },
    onSuccess: (created) => {
      setTitle('');
      setDescription('');
      setErrorMsg(null);
      setSuccessMsg('Issue submitted! Our team will review it and reply right here.');
      queryClient.setQueryData<AppIssue[]>(queryKey, (prev) => [
        created,
        ...(prev ?? []),
      ]);
    },
    onError: (err) => {
      setSuccessMsg(null);
      setErrorMsg(getFriendlyErrorMessage(err));
    },
  });

  const handleSubmit = () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    const trimmedTitle = title.trim();
    const trimmedDesc = description.trim();
    if (trimmedTitle.length < 4) {
      setErrorMsg('Please enter a short summary (at least 4 characters).');
      return;
    }
    if (trimmedDesc.length < 10) {
      setErrorMsg('Please describe what happened (at least 10 characters).');
      return;
    }
    submitMutation.mutate();
  };

  return (
    <KeyboardAvoidingView
      style={[styles.root, { backgroundColor: colors.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          padding: spacing.lg,
          paddingBottom: insets.bottom + spacing.xxxl,
          gap: spacing.lg,
        }}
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
          <View style={styles.headerRow}>
            <View style={[styles.iconCircle, { backgroundColor: colors.primaryLight }]}>
              <Bug size={20} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[typography.h2, { color: colors.textPrimary }]}>
                Report an App Issue
              </Text>
              <Text style={[typography.caption, { color: colors.textSecondary, marginTop: 2 }]}>
                Tell us about a bug, crash, or suggestion. Admin replies appear below.
              </Text>
            </View>
          </View>

          <View style={{ gap: spacing.xs }}>
            <Text style={[typography.label, { color: colors.textPrimary }]}>Category</Text>
            <View style={styles.chipWrap}>
              {APP_ISSUE_CATEGORIES.map((item) => (
                <CategoryChip
                  key={item.value}
                  label={item.label}
                  selected={category === item.value}
                  onPress={() => setCategory(item.value)}
                />
              ))}
            </View>
          </View>

          <AppInput
            label="Issue summary"
            placeholder="e.g. Notifications not opening news article"
            value={title}
            maxLength={120}
            onChangeText={(text) => {
              setTitle(text);
              if (errorMsg) setErrorMsg(null);
            }}
          />

          <AppInput
            label="Details"
            placeholder="What happened, and which screen were you on?"
            multiline
            value={description}
            maxLength={2000}
            onChangeText={(text) => {
              setDescription(text);
              if (errorMsg) setErrorMsg(null);
            }}
            helperText="Device platform and app version are attached automatically."
          />

          {errorMsg ? (
            <View
              style={[
                styles.banner,
                {
                  backgroundColor: isDark ? 'rgba(238,96,96,0.14)' : '#FDECEC',
                  borderColor: colors.error,
                  borderRadius: radii.md,
                  padding: spacing.md,
                },
              ]}
            >
              <Text style={[typography.bodySmall, { color: colors.error }]}>{errorMsg}</Text>
            </View>
          ) : null}

          {successMsg ? (
            <View
              style={[
                styles.banner,
                styles.successRow,
                {
                  backgroundColor: colors.primaryLight,
                  borderColor: colors.primary,
                  borderRadius: radii.md,
                  padding: spacing.md,
                },
              ]}
            >
              <CheckCircle2 size={18} color={colors.primary} />
              <Text style={[typography.bodySmall, { color: colors.primaryDark, flex: 1 }]}>
                {successMsg}
              </Text>
            </View>
          ) : null}

          <AppButton
            title={submitMutation.isPending ? 'Submitting...' : 'Submit Issue'}
            size="lg"
            fullWidth
            loading={submitMutation.isPending}
            onPress={handleSubmit}
          />
        </View>

        {/* User's submitted issues & admin replies */}
        <View style={{ gap: spacing.sm }}>
          <View style={styles.sectionHeader}>
            <Text style={[typography.h3, { color: colors.textPrimary }]}>
              My Submitted Issues
            </Text>
            {issuesQuery.data && issuesQuery.data.length > 0 ? (
              <Pressable onPress={() => void issuesQuery.refetch()} hitSlop={8}>
                <Text style={[typography.caption, { color: colors.primary, fontWeight: '600' }]}>
                  Refresh
                </Text>
              </Pressable>
            ) : null}
          </View>

          {isGuest ? (
            <EmptyState
              title="Sign in to track your reports"
              body="Signed-in accounts can report app issues and receive replies from the Goa Connect team."
            />
          ) : issuesQuery.isLoading ? (
            <LoadingSkeleton count={2} />
          ) : issuesQuery.isError ? (
            <ErrorState
              body="Could not load your submitted issues right now."
              onRetry={() => void issuesQuery.refetch()}
            />
          ) : (issuesQuery.data?.length ?? 0) === 0 ? (
            <EmptyState
              title="No issues reported yet"
              body="Issues you submit will show up here with live status and admin replies."
              icon={<Bug size={22} color={colors.primary} />}
            />
          ) : (
            <View style={{ gap: spacing.sm }}>
              {issuesQuery.data?.map((issue) => {
                const statusMeta = APP_ISSUE_STATUS_META[issue.status] ?? APP_ISSUE_STATUS_META.open;
                const categoryLabel =
                  APP_ISSUE_CATEGORIES.find((c) => c.value === issue.category)?.label ??
                  issue.category;
                return (
                  <View
                    key={issue.id}
                    style={[
                      styles.issueCard,
                      shadows.subtle,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                        borderRadius: radii.card,
                        padding: spacing.md,
                        gap: spacing.xs,
                      },
                    ]}
                  >
                    <View style={styles.rowBetween}>
                      <Text
                        style={[typography.caption, { color: colors.textSecondary }]}
                        numberOfLines={1}
                      >
                        {categoryLabel} · {formatRelativeTime(issue.createdAt)}
                      </Text>
                      <StatusPill label={statusMeta.label} tone={statusMeta.tone} />
                    </View>

                    <Text style={[typography.h3, { color: colors.textPrimary }]}>
                      {issue.title}
                    </Text>

                    <Text
                      style={[typography.bodySmall, { color: colors.textSecondary }]}
                    >
                      {issue.description}
                    </Text>

                    {issue.adminReply ? (
                      <View
                        style={[
                          styles.replyBox,
                          {
                            backgroundColor: colors.primaryLight,
                            borderRadius: radii.md,
                            padding: spacing.md,
                            marginTop: spacing.xs,
                            gap: 4,
                          },
                        ]}
                      >
                        <View style={styles.replyHeader}>
                          <MessageSquareText size={14} color={colors.primaryDark} />
                          <Text
                            style={[
                              typography.caption,
                              { color: colors.primaryDark, fontWeight: '700' },
                            ]}
                          >
                            Admin Reply
                            {issue.adminRepliedAt
                              ? ` · ${formatRelativeTime(issue.adminRepliedAt)}`
                              : ''}
                          </Text>
                        </View>
                        <Text
                          style={[
                            typography.bodySmall,
                            { color: isDark ? colors.textPrimary : colors.primaryDark },
                          ]}
                        >
                          {issue.adminReply}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  card: {
    borderWidth: 1,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  banner: {
    borderWidth: 1,
  },
  successRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  issueCard: {
    borderWidth: 1,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  replyBox: {},
  replyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
});
