import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Flag,
  Globe,
  ImagePlus,
  Lock,
  MapPin,
  Pencil,
  Send,
  Share2,
  Shield,
  Trash2,
  UserCheck,
  UserMinus,
  Users,
  X,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CACHE_POLICIES } from '../../../cache/cachePolicies';
import { enqueueOfflineDeleteGroup } from '../../../cache/offlineOutbox';
import { runWithOfflineQueue } from '../../../cache/offlineSyncService';
import type { Group, Post } from '../../../shared';
import {
  AppButton,
  AppInput,
  CategoryChip,
  ConfirmDialog,
  EmptyState,
  LoadingSkeleton,
  SocialPostCard,
  StatusPill,
  useTheme,
} from '../../../design-system';
import { getFriendlyErrorMessage } from '../../../services/errorHandler';
import {
  pickMultipleImagesFromLibrary,
  type PickedImageAsset,
} from '../../../services/mediaService';
import { useEngagementStore } from '../../../store/engagementStore';
import { useAuth } from '../../auth/context/AuthContext';
import {
  togglePostBookmark,
  togglePostLike,
} from '../../feed/services/postService';
import type { RootStackParamList } from '../../../navigation/types';
import {
  createGroupTextPostMobile,
  deleteGroupMobile,
  fetchGroupByIdMobile,
  fetchGroupMembersMobile,
  fetchGroupPostsMobile,
  fetchPendingGroupMembersMobile,
  isGroupMemberMobile,
  joinGroupMobile,
  leaveGroupMobile,
  removeGroupMemberMobile,
  reportGroupMobile,
  updateGroupMemberRoleMobile,
  updateGroupMemberStatusMobile,
  updateGroupMobile,
  type GroupMemberRecord,
  type GroupReportReason,
} from '../services/exploreService';
import { computeDisplayMemberCount } from '../services/groupsHelpers';

const GROUP_CATEGORIES = [
  'community',
  'civic',
  'safety',
  'gardening',
  'sports',
  'parents',
  'culture',
] as const;

const REPORT_REASONS: ReadonlyArray<{ value: GroupReportReason; label: string }> = [
  { value: 'spam', label: 'Spam or scams' },
  { value: 'harassment', label: 'Harassment' },
  { value: 'hate_speech', label: 'Hate speech' },
  { value: 'misinformation', label: 'Misleading info' },
  { value: 'inappropriate_media', label: 'Inappropriate content' },
  { value: 'other', label: 'Other' },
];

type DetailTab = 'posts' | 'members' | 'requests';
type DetailRoute = RouteProp<RootStackParamList, 'GroupDetail'>;
type NavProp = NativeStackNavigationProp<RootStackParamList>;

export function GroupDetailScreen(): React.JSX.Element {
  const { colors, radii, shadows, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NavProp>();
  const route = useRoute<DetailRoute>();
  const queryClient = useQueryClient();
  const { firebaseUser, profile, claims, isGuest, guardAction } = useAuth();
  const { groupId, initialGroup } = route.params;
  const uid = firebaseUser?.uid ?? null;

  const engagementByPostId = useEngagementStore((s) => s.entities);
  const setEngagement = useEngagementStore((s) => s.setEngagement);
  const optimisticLike = useEngagementStore((s) => s.optimisticLike);
  const optimisticUnlike = useEngagementStore((s) => s.optimisticUnlike);
  const setBookmarkState = useEngagementStore((s) => s.setBookmark);

  const [activeTab, setActiveTab] = useState<DetailTab>('posts');
  const [postsLimit, setPostsLimit] = useState(15);
  const [manualRefreshing, setManualRefreshing] = useState(false);
  const [joining, setJoining] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  // Post composer state
  const [postBody, setPostBody] = useState('');
  const [pickedImages, setPickedImages] = useState<PickedImageAsset[]>([]);
  const [posting, setPosting] = useState(false);
  const [postError, setPostError] = useState<string | null>(null);

  // Member management state
  const [memberToRemove, setMemberToRemove] = useState<GroupMemberRecord | null>(null);
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);

  // Edit group modal state
  const [editOpen, setEditOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editCategory, setEditCategory] = useState<string>('community');
  const [editVisibility, setEditVisibility] = useState<'public' | 'private'>('public');
  const [editDescription, setEditDescription] = useState('');
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const editScrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  // Report modal state
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState<GroupReportReason>('spam');
  const [reportDetails, setReportDetails] = useState('');
  const [reporting, setReporting] = useState(false);
  const [reportSubmitted, setReportSubmitted] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);

  useEffect(() => {
    if (!editOpen && !reportOpen) {
      setKeyboardHeight(0);
      return;
    }
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, (e) => {
      setKeyboardHeight(e.endCoordinates?.height ?? 0);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [editOpen, reportOpen]);

  const groupQuery = useQuery({
    queryKey: ['group', groupId],
    staleTime: CACHE_POLICIES.feed.staleTime,
    initialData: initialGroup,
    queryFn: () => fetchGroupByIdMobile(groupId),
  });

  const group = groupQuery.data ?? initialGroup ?? null;
  const isCreator = Boolean(uid && group && group.createdBy === uid);

  const membershipQuery = useQuery({
    queryKey: ['groupMembership', groupId, uid ?? 'anon'],
    enabled: Boolean(uid && !isGuest),
    staleTime: CACHE_POLICIES.feed.staleTime,
    queryFn: () => isGroupMemberMobile(groupId, uid!),
  });

  const isMember = isCreator || Boolean(membershipQuery.data);
  const canViewPrivateContent = Boolean(
    group && (group.visibility === 'public' || isMember)
  );

  // Under Firestore rules, members subcollection is readable by members & moderators/admins.
  const membersQuery = useQuery({
    queryKey: ['groupMembers', groupId, uid ?? 'anon'],
    enabled: Boolean(uid && !isGuest && isMember),
    staleTime: CACHE_POLICIES.feed.staleTime,
    queryFn: () => fetchGroupMembersMobile(groupId),
  });

  const pendingQuery = useQuery({
    queryKey: ['groupPendingMembers', groupId, uid ?? 'anon'],
    enabled: Boolean(uid && !isGuest && isCreator),
    staleTime: CACHE_POLICIES.feed.staleTime,
    queryFn: () => fetchPendingGroupMembersMobile(groupId),
  });

  const postsQuery = useQuery({
    queryKey: ['groupPosts', groupId, postsLimit],
    enabled: Boolean(canViewPrivateContent),
    staleTime: CACHE_POLICIES.feed.staleTime,
    queryFn: () => fetchGroupPostsMobile(groupId, postsLimit),
  });

  const members: GroupMemberRecord[] = membersQuery.data ?? [];
  const pendingMembers: GroupMemberRecord[] = pendingQuery.data ?? [];
  const posts: Post[] = postsQuery.data ?? [];
  const isGroupAdmin =
    isCreator || members.some((m) => m.userId === uid && m.role === 'group_admin');

  const displayMemberCount = computeDisplayMemberCount({
    storedCount: group?.memberCount,
    readableMembersCount: isMember && membersQuery.isSuccess ? members.length : null,
    isCreator,
  });

  const handleRefresh = useCallback(async () => {
    setManualRefreshing(true);
    setStatusError(null);
    try {
      await Promise.all([
        groupQuery.refetch(),
        uid && !isGuest ? membershipQuery.refetch() : Promise.resolve(),
        canViewPrivateContent ? postsQuery.refetch() : Promise.resolve(),
        uid && !isGuest && isMember ? membersQuery.refetch() : Promise.resolve(),
        uid && !isGuest && isCreator ? pendingQuery.refetch() : Promise.resolve(),
      ]);
    } finally {
      setManualRefreshing(false);
    }
  }, [
    canViewPrivateContent,
    groupQuery,
    isCreator,
    isGuest,
    isMember,
    membershipQuery,
    membersQuery,
    pendingQuery,
    postsQuery,
    uid,
  ]);

  const handleShareGroup = useCallback(async () => {
    if (!group) return;
    try {
      await Share.share({
        title: group.name,
        message: `Join "${group.name}" on Goa Connect (${group.localitySnapshot?.name || 'Goa'})`,
      });
    } catch {
      // ignore user cancel
    }
  }, [group]);

  const handleToggleMembership = useCallback(async () => {
    if (!group || !guardAction('create_event_or_group', 'GroupDetail')) return;
    if (!uid || isGuest || joining || isCreator) return;

    const wasMember = Boolean(membershipQuery.data);
    setJoining(true);
    setStatusError(null);
    queryClient.setQueryData<boolean>(['groupMembership', groupId, uid], !wasMember);

    try {
      const result = wasMember
        ? await leaveGroupMobile(groupId, uid)
        : await joinGroupMobile(groupId, uid);

      const nextCount = result.memberCount;
      const nextStatus = wasMember ? 'none' : (result as { status?: 'active' | 'pending' }).status ?? 'active';
      const isNowActive = nextStatus === 'active';
      queryClient.setQueryData<boolean>(['groupMembership', groupId, uid], isNowActive);
      queryClient.setQueryData<Group | null>(['group', groupId], (prev) =>
        prev ? { ...prev, memberCount: nextCount } : prev
      );
      queryClient.setQueriesData<Group[]>({ queryKey: ['groups'] }, (prev) =>
        prev
          ? prev.map((g) =>
              g.id === groupId
                ? { ...g, memberCount: nextCount, membershipStatus: nextStatus }
                : g
            )
          : prev
      );

      if (isNowActive) {
        void membersQuery.refetch();
      } else {
        queryClient.setQueryData<GroupMemberRecord[]>(['groupMembers', groupId, uid], []);
      }
    } catch (err) {
      queryClient.setQueryData<boolean>(['groupMembership', groupId, uid], wasMember);
      setStatusError(getFriendlyErrorMessage(err));
    } finally {
      setJoining(false);
    }
  }, [
    group,
    groupId,
    guardAction,
    isCreator,
    isGuest,
    joining,
    membersQuery,
    membershipQuery.data,
    queryClient,
    uid,
  ]);

  const handlePickImages = useCallback(async () => {
    setPostError(null);
    try {
      const assets = await pickMultipleImagesFromLibrary(
        Math.max(1, 4 - pickedImages.length)
      );
      if (assets.length > 0) {
        setPickedImages((prev) => [...prev, ...assets].slice(0, 4));
      }
    } catch (err) {
      setPostError(getFriendlyErrorMessage(err));
    }
  }, [pickedImages.length]);

  const handleCreatePost = useCallback(async () => {
    if (!group || !profile || !uid || isGuest || !isMember) return;
    const trimmed = postBody.trim();
    if (!trimmed && pickedImages.length === 0) {
      setPostError('Write something or attach an image to post.');
      return;
    }
    setPostError(null);
    setPosting(true);
    try {
      const created = await createGroupTextPostMobile({
        group,
        author: profile,
        tokenBadges: claims?.badges ?? null,
        body: trimmed,
        localImages: pickedImages,
      });
      setPostBody('');
      setPickedImages([]);
      queryClient.setQueryData<Post[]>(['groupPosts', groupId, postsLimit], (prev = []) => [
        created,
        ...prev,
      ]);
      setEngagement(created.id, {
        likeCount: 0,
        commentCount: 0,
        isLikedByMe: false,
        isBookmarkedByMe: false,
        syncStatus: 'synced',
      });
    } catch (err) {
      setPostError(getFriendlyErrorMessage(err));
    } finally {
      setPosting(false);
    }
  }, [claims?.badges, group, groupId, isGuest, isMember, pickedImages, postBody, postsLimit, profile, queryClient, setEngagement, uid]);

  const handleLikePost = useCallback(
    async (post: Post) => {
      if (!guardAction('like', 'GroupDetail') || !uid || isGuest) return;
      const current = engagementByPostId[post.id];
      const wasLiked = Boolean(current?.isLikedByMe);
      const baseLikes = current?.likeCount ?? post.engagement?.likeCount ?? 0;
      if (wasLiked) {
        optimisticUnlike(post.id, { likeCount: baseLikes });
      } else {
        optimisticLike(post.id, { likeCount: baseLikes });
      }
      try {
        await togglePostLike({
          postId: post.id,
          userId: uid,
          postAuthorId: post.authorId,
          actorName: profile?.displayName || 'Neighbour',
          actorAvatarUrl: profile?.avatarUrl ?? null,
          desiredLiked: !wasLiked,
        });
      } catch (err) {
        setEngagement(post.id, {
          likeCount: baseLikes,
          isLikedByMe: wasLiked,
          syncStatus: 'error',
        });
        setStatusError(getFriendlyErrorMessage(err));
      }
    },
    [engagementByPostId, guardAction, isGuest, optimisticLike, optimisticUnlike, profile?.avatarUrl, profile?.displayName, setEngagement, uid]
  );

  const handleBookmarkPost = useCallback(
    async (post: Post) => {
      if (!guardAction('bookmark', 'GroupDetail') || !uid || isGuest) return;
      const current = engagementByPostId[post.id];
      const wasBookmarked = Boolean(current?.isBookmarkedByMe);
      setBookmarkState(post.id, !wasBookmarked);
      try {
        const saved = await togglePostBookmark({ post, userId: uid });
        setBookmarkState(post.id, saved);
      } catch {
        setBookmarkState(post.id, wasBookmarked);
      }
    },
    [engagementByPostId, guardAction, isGuest, setBookmarkState, uid]
  );

  const handleRequestDecision = useCallback(
    async (member: GroupMemberRecord, decision: 'active' | 'rejected') => {
      if (!isGroupAdmin || busyMemberId) return;
      setBusyMemberId(member.userId);
      setStatusError(null);
      try {
        const { memberCount } = await updateGroupMemberStatusMobile(groupId, member.userId, decision);
        queryClient.setQueryData<Group | null>(['group', groupId], (prev) =>
          prev ? { ...prev, memberCount } : prev
        );
        queryClient.setQueriesData<Group[]>({ queryKey: ['groups'] }, (prev) =>
          prev ? prev.map((g) => (g.id === groupId ? { ...g, memberCount } : g)) : prev
        );
        await Promise.all([pendingQuery.refetch(), membersQuery.refetch()]);
      } catch (err) {
        setStatusError(getFriendlyErrorMessage(err));
      } finally {
        setBusyMemberId(null);
      }
    },
    [busyMemberId, groupId, isGroupAdmin, membersQuery, pendingQuery]
  );

  const handleToggleMemberRole = useCallback(
    async (member: GroupMemberRecord) => {
      if (!isGroupAdmin || busyMemberId || member.userId === group?.createdBy) return;
      const nextRole = member.role === 'group_admin' ? 'member' : 'group_admin';
      setBusyMemberId(member.userId);
      setStatusError(null);
      try {
        await updateGroupMemberRoleMobile(groupId, member.userId, nextRole);
        await membersQuery.refetch();
      } catch (err) {
        setStatusError(getFriendlyErrorMessage(err));
      } finally {
        setBusyMemberId(null);
      }
    },
    [busyMemberId, group?.createdBy, groupId, isGroupAdmin, membersQuery]
  );

  const confirmRemoveMember = useCallback(async () => {
    if (!memberToRemove || !isGroupAdmin) return;
    const target = memberToRemove;
    setMemberToRemove(null);
    setBusyMemberId(target.userId);
    setStatusError(null);
    try {
      const { memberCount } = await removeGroupMemberMobile(groupId, target.userId);
      queryClient.setQueryData<Group | null>(['group', groupId], (prev) =>
        prev ? { ...prev, memberCount } : prev
      );
      queryClient.setQueriesData<Group[]>({ queryKey: ['groups'] }, (prev) =>
        prev ? prev.map((g) => (g.id === groupId ? { ...g, memberCount } : g)) : prev
      );
      await membersQuery.refetch();
    } catch (err) {
      setStatusError(getFriendlyErrorMessage(err));
    } finally {
      setBusyMemberId(null);
    }
  }, [groupId, isGroupAdmin, memberToRemove, membersQuery]);

  const handleSubmitReport = useCallback(async () => {
    if (!group || !uid || isGuest || reporting) return;
    setReporting(true);
    setReportError(null);
    try {
      await reportGroupMobile({
        groupId: group.id,
        reporterId: uid,
        reason: reportReason,
        details: reportDetails,
      });
      setReportSubmitted(true);
      setReportDetails('');
    } catch (err) {
      setReportError(getFriendlyErrorMessage(err));
    } finally {
      setReporting(false);
    }
  }, [group, isGuest, reportDetails, reportReason, reporting, uid]);

  const openEditModal = useCallback(() => {
    if (!group || !isCreator) return;
    setEditError(null);
    setEditName(group.name);
    setEditCategory(group.category || 'community');
    setEditVisibility(group.visibility === 'private' ? 'private' : 'public');
    setEditDescription(group.description ?? '');
    setEditOpen(true);
  }, [group, isCreator]);

  const handleSaveEdit = useCallback(async () => {
    if (!group || !isCreator || saving) return;
    const trimmedName = editName.trim();
    if (trimmedName.length < 2) {
      setEditError('Enter a group name (at least 2 characters).');
      return;
    }
    setEditError(null);
    setSaving(true);
    try {
      const { updatedAt } = await updateGroupMobile(group.id, {
        name: trimmedName,
        description: editDescription.trim(),
        category: editCategory,
        visibility: editVisibility,
      });
      const updated: Group = {
        ...group,
        name: trimmedName,
        description: editDescription.trim(),
        category: editCategory,
        visibility: editVisibility,
        updatedAt,
      };
      queryClient.setQueryData<Group | null>(['group', group.id], updated);
      queryClient.setQueriesData<Group[]>({ queryKey: ['groups'] }, (prev) =>
        prev ? prev.map((g) => (g.id === group.id ? updated : g)) : prev
      );
      setEditOpen(false);
    } catch (err) {
      setEditError(getFriendlyErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }, [editCategory, editDescription, editName, editVisibility, group, isCreator, queryClient, saving]);

  const confirmDelete = useCallback(async () => {
    if (!group || !uid || !isCreator || deleting) return;
    setDeleteDialogOpen(false);
    setDeleting(true);
    setStatusError(null);
    try {
      queryClient.setQueriesData<Group[]>({ queryKey: ['groups'] }, (prev) =>
        prev ? prev.filter((g) => g.id !== group.id) : prev
      );
      queryClient.setQueryData<Group | null>(['group', group.id], null);
      const { queued } = await runWithOfflineQueue({
        remote: () => deleteGroupMobile(group.id),
        optimisticValue: undefined,
        enqueue: (meta) => enqueueOfflineDeleteGroup(uid, { groupId: group.id }, meta),
        itemLabel: 'Group deletion',
      });
      if (!queued) {
        await queryClient.invalidateQueries({ queryKey: ['groups'] });
      }
      navigation.goBack();
    } catch (err) {
      void queryClient.invalidateQueries({ queryKey: ['groups'] });
      void groupQuery.refetch();
      setStatusError(getFriendlyErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  }, [deleting, group, groupQuery, isCreator, navigation, queryClient, uid]);

  if (groupQuery.isLoading && !group) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background, padding: spacing.lg }]}>
        <LoadingSkeleton count={3} />
      </View>
    );
  }

  if (!group) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background, padding: spacing.lg }]}>
        <EmptyState
          title="Group not found"
          body="This group may have been deleted or you don't have access to view it."
          icon={<Users size={24} color={colors.primary} />}
          actionLabel="Back to Groups"
          onAction={() => navigation.goBack()}
        />
      </View>
    );
  }

  const footerPadBottom =
    keyboardHeight > 0
      ? spacing.sm
      : Platform.OS === 'android'
        ? Math.max(insets.bottom, 24) + spacing.md
        : Math.max(insets.bottom, spacing.md) + spacing.xs;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          padding: spacing.lg,
          gap: spacing.md,
          paddingBottom: Math.max(insets.bottom, spacing.lg) + spacing.xxl,
        }}
        refreshControl={
          <RefreshControl
            refreshing={manualRefreshing}
            onRefresh={() => void handleRefresh()}
            tintColor={colors.primary}
          />
        }
      >
        {/* Identity & Info Card */}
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
          <View style={styles.rowBetween}>
            <StatusPill
              label={group.category.charAt(0).toUpperCase() + group.category.slice(1)}
              tone="brand"
            />
            <View style={styles.utilityRow}>
              <View style={styles.visibilityBadge}>
                {group.visibility === 'private' ? (
                  <Lock size={13} color={colors.textSecondary} />
                ) : (
                  <Globe size={13} color={colors.textSecondary} />
                )}
                <Text style={[typography.caption, { color: colors.textSecondary }]}>
                  {group.visibility === 'private' ? 'Private' : 'Public'}
                </Text>
              </View>
              <Pressable
                onPress={() => void handleShareGroup()}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Share group"
              >
                <Share2 size={16} color={colors.textSecondary} />
              </Pressable>
              {!isCreator && !isGuest ? (
                <Pressable
                  onPress={() => {
                    setReportSubmitted(false);
                    setReportError(null);
                    setReportOpen(true);
                  }}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Report group"
                >
                  <Flag size={16} color={colors.textSecondary} />
                </Pressable>
              ) : null}
            </View>
          </View>

          <Text style={[typography.h2, { color: colors.textPrimary, marginTop: 2 }]}>
            {group.name}
          </Text>

          <View style={styles.metaRow}>
            <MapPin size={14} color={colors.textSecondary} />
            <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
              {group.localitySnapshot?.name || 'Goa'}
            </Text>
            <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>·</Text>
            <Users size={14} color={colors.textSecondary} />
            <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
              {displayMemberCount} {displayMemberCount === 1 ? 'member' : 'members'}
            </Text>
          </View>

          <Text style={[typography.body, { color: colors.textPrimary }]}>
            {group.description?.trim()
              ? group.description
              : 'No description or guidelines have been added yet.'}
          </Text>

          {statusError ? (
            <Text style={[typography.caption, { color: colors.error }]}>{statusError}</Text>
          ) : null}

          <View style={[styles.actionsRow, { marginTop: spacing.xs }]}>
            {isCreator ? (
              <>
                <View style={{ flex: 1 }}>
                  <AppButton
                    title="Edit Group"
                    variant="outline"
                    fullWidth
                    leftIcon={<Pencil size={15} color={colors.textPrimary} />}
                    onPress={openEditModal}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <AppButton
                    title="Delete"
                    variant="outline"
                    fullWidth
                    loading={deleting}
                    leftIcon={<Trash2 size={15} color={colors.error} />}
                    onPress={() => setDeleteDialogOpen(true)}
                  />
                </View>
              </>
            ) : (
              <View style={{ flex: 1 }}>
                <AppButton
                  title={isMember ? 'Leave Group' : group.visibility === 'private' ? 'Request to Join' : 'Join Group'}
                  variant={isMember ? 'outline' : 'primary'}
                  fullWidth
                  loading={joining}
                  leftIcon={
                    isMember ? (
                      <UserMinus size={15} color={colors.textPrimary} />
                    ) : (
                      <UserCheck size={15} color={colors.onPrimary} />
                    )
                  }
                  onPress={() => void handleToggleMembership()}
                />
              </View>
            )}
          </View>
        </View>

        {/* Detail Tabs */}
        <View style={styles.tabsRow}>
          <CategoryChip
            label={`Posts (${posts.length})`}
            selected={activeTab === 'posts'}
            onPress={() => setActiveTab('posts')}
          />
          <CategoryChip
            label={`Members (${displayMemberCount})`}
            selected={activeTab === 'members'}
            onPress={() => setActiveTab('members')}
          />
          {isGroupAdmin ? (
            <CategoryChip
              label={`Requests (${pendingMembers.length})`}
              selected={activeTab === 'requests'}
              onPress={() => setActiveTab('requests')}
            />
          ) : null}
        </View>

        {/* Tab Content: Posts */}
        {activeTab === 'posts' ? (
          <View style={{ gap: spacing.md }}>
            {isMember && !isGuest ? (
              <View
                style={[
                  styles.card,
                  shadows.subtle,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                    borderRadius: radii.card,
                    padding: spacing.md,
                    gap: spacing.sm,
                  },
                ]}
              >
                <AppInput
                  placeholder={`Share an update with ${group.name}...`}
                  value={postBody}
                  onChangeText={setPostBody}
                  multiline
                  numberOfLines={2}
                  maxLength={2000}
                />
                {pickedImages.length > 0 ? (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                    {pickedImages.map((img, idx) => (
                      <View key={`${img.uri}_${idx}`} style={styles.thumbWrap}>
                        <Image source={{ uri: img.uri }} style={[styles.thumb, { borderRadius: radii.sm }]} />
                        <Pressable
                          onPress={() => setPickedImages((prev) => prev.filter((_, i) => i !== idx))}
                          style={styles.thumbRemove}
                          accessibilityLabel="Remove image"
                        >
                          <X size={12} color="#fff" />
                        </Pressable>
                      </View>
                    ))}
                  </ScrollView>
                ) : null}
                {postError ? (
                  <Text style={[typography.caption, { color: colors.error }]}>{postError}</Text>
                ) : null}
                <View style={styles.rowBetween}>
                  <Pressable
                    onPress={() => void handlePickImages()}
                    disabled={posting || pickedImages.length >= 4}
                    style={styles.mediaBtn}
                    accessibilityRole="button"
                    accessibilityLabel="Attach images"
                  >
                    <ImagePlus size={18} color={colors.primary} />
                    <Text style={[typography.label, { color: colors.primary }]}>
                      Photo ({pickedImages.length}/4)
                    </Text>
                  </Pressable>
                  <AppButton
                    title={posting ? 'Posting…' : 'Post'}
                    size="sm"
                    variant="primary"
                    loading={posting}
                    disabled={posting || (!postBody.trim() && pickedImages.length === 0)}
                    leftIcon={<Send size={14} color={colors.onPrimary} />}
                    onPress={() => void handleCreatePost()}
                  />
                </View>
              </View>
            ) : !canViewPrivateContent ? (
              <EmptyState
                title="Private group"
                body="Only approved members can view and publish posts in this group."
                icon={<Lock size={24} color={colors.primary} />}
              />
            ) : null}

            {canViewPrivateContent ? (
              postsQuery.isError && posts.length === 0 ? (
                <EmptyState
                  title="Could not load posts"
                  body="Pull down to retry."
                  icon={<Users size={24} color={colors.primary} />}
                  actionLabel="Retry"
                  onAction={() => void postsQuery.refetch()}
                />
              ) : postsQuery.isLoading ? (
                <LoadingSkeleton count={2} />
              ) : posts.length === 0 ? (
                <EmptyState
                  title="No posts in this group yet"
                  body={
                    isMember
                      ? 'Start the first discussion with your neighbours.'
                      : 'Join this group to start a discussion.'
                  }
                  icon={<Users size={24} color={colors.primary} />}
                />
              ) : (
                <>
                  {posts.map((post) => {
                    const eng = engagementByPostId[post.id];
                    const mergedPost: Post = eng
                      ? {
                          ...post,
                          engagement: {
                            ...post.engagement,
                            likeCount: eng.likeCount,
                            commentCount: eng.commentCount,
                          },
                        }
                      : post;
                    return (
                      <SocialPostCard
                        key={post.id}
                        post={mergedPost}
                        liked={Boolean(eng?.isLikedByMe)}
                        bookmarked={Boolean(eng?.isBookmarkedByMe)}
                        onPressCard={() => navigation.navigate('PostDetail', { postId: post.id })}
                        onPressComment={() => navigation.navigate('PostDetail', { postId: post.id })}
                        onPressLike={() => void handleLikePost(mergedPost)}
                        onPressBookmark={() => void handleBookmarkPost(mergedPost)}
                      />
                    );
                  })}
                  {posts.length >= postsLimit ? (
                    <AppButton
                      title="Load more posts"
                      variant="outline"
                      fullWidth
                      onPress={() => setPostsLimit((prev) => prev + 15)}
                    />
                  ) : null}
                </>
              )
            ) : null}
          </View>
        ) : null}

        {/* Tab Content: Members */}
        {activeTab === 'members' ? (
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
            {!isMember ? (
              <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
                Join this group to view the member list.
              </Text>
            ) : membersQuery.isLoading ? (
              <LoadingSkeleton count={2} />
            ) : members.length === 0 ? (
              <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
                No active member records found yet.
              </Text>
            ) : (
              <View style={{ gap: spacing.xs }}>
                {members.map((member) => {
                  const isSelf = Boolean(uid && member.userId === uid);
                  const isOwnerRow = member.userId === group.createdBy;
                  const roleLabel = isOwnerRow
                    ? 'Creator'
                    : member.role === 'group_admin'
                      ? 'Admin'
                      : 'Member';
                  return (
                    <View
                      key={member.userId}
                      style={[
                        styles.memberRow,
                        { borderBottomColor: colors.border, paddingVertical: spacing.xs },
                      ]}
                    >
                      <View
                        style={[
                          styles.memberAvatar,
                          { backgroundColor: colors.primaryLight, borderRadius: radii.pill },
                        ]}
                      >
                        <Users size={14} color={colors.primary} />
                      </View>
                      <Text
                        style={[typography.bodySmall, { color: colors.textPrimary, flex: 1 }]}
                        numberOfLines={1}
                      >
                        {isSelf ? 'You' : `Neighbour · ${member.userId.slice(0, 6)}`}
                      </Text>
                      <StatusPill
                        label={roleLabel}
                        tone={roleLabel === 'Member' ? 'neutral' : 'brand'}
                      />
                      {isGroupAdmin && !isOwnerRow && !isSelf ? (
                        <View style={styles.memberActions}>
                          <Pressable
                            onPress={() => void handleToggleMemberRole(member)}
                            disabled={busyMemberId === member.userId}
                            hitSlop={6}
                            accessibilityLabel={
                              member.role === 'group_admin' ? 'Demote to member' : 'Make admin'
                            }
                          >
                            <Shield
                              size={16}
                              color={
                                member.role === 'group_admin'
                                  ? colors.primary
                                  : colors.textSecondary
                              }
                            />
                          </Pressable>
                          <Pressable
                            onPress={() => setMemberToRemove(member)}
                            disabled={busyMemberId === member.userId}
                            hitSlop={6}
                            accessibilityLabel="Remove member"
                          >
                            <Trash2 size={16} color={colors.error} />
                          </Pressable>
                        </View>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        ) : null}

        {/* Tab Content: Requests (Creator/Admin only) */}
        {activeTab === 'requests' && isGroupAdmin ? (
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
            {pendingQuery.isLoading ? (
              <LoadingSkeleton count={2} />
            ) : pendingMembers.length === 0 ? (
              <EmptyState
                title="No pending requests"
                body="Private group membership requests will appear here for approval."
                icon={<UserCheck size={22} color={colors.primary} />}
              />
            ) : (
              pendingMembers.map((member) => (
                <View
                  key={member.userId}
                  style={[
                    styles.memberRow,
                    { borderBottomColor: colors.border, paddingVertical: spacing.sm },
                  ]}
                >
                  <Text
                    style={[typography.bodySmall, { color: colors.textPrimary, flex: 1 }]}
                    numberOfLines={1}
                  >
                    Neighbour · {member.userId.slice(0, 6)}
                  </Text>
                  <AppButton
                    title="Reject"
                    size="sm"
                    variant="outline"
                    disabled={busyMemberId === member.userId}
                    onPress={() => void handleRequestDecision(member, 'rejected')}
                  />
                  <AppButton
                    title="Approve"
                    size="sm"
                    variant="primary"
                    loading={busyMemberId === member.userId}
                    disabled={busyMemberId === member.userId}
                    onPress={() => void handleRequestDecision(member, 'active')}
                  />
                </View>
              ))
            )}
          </View>
        ) : null}
      </ScrollView>

      {/* Creator Edit Modal */}
      <Modal
        visible={editOpen}
        animationType="slide"
        transparent
        onRequestClose={() => {
          if (!saving) setEditOpen(false);
        }}
      >
        <View
          style={[
            styles.modalBackdrop,
            Platform.OS === 'android' && keyboardHeight > 0
              ? { paddingBottom: keyboardHeight }
              : null,
          ]}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => {
              if (!saving) setEditOpen(false);
            }}
            accessibilityLabel="Dismiss edit group modal"
          />
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={styles.keyboardWrap}
          >
            <View
              style={[
                styles.modalSheet,
                shadows.floating,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  borderTopLeftRadius: radii.sheet,
                  borderTopRightRadius: radii.sheet,
                  paddingHorizontal: spacing.lg,
                  paddingTop: spacing.sm,
                },
              ]}
            >
              <View style={[styles.sheetHandle, { backgroundColor: colors.border }]} />
              <View
                style={[
                  styles.sheetHeader,
                  {
                    borderBottomColor: colors.border,
                    paddingBottom: spacing.sm,
                    marginBottom: spacing.md,
                  },
                ]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[typography.h3, { color: colors.textPrimary }]}>Edit Group</Text>
                  <Text style={[typography.caption, { color: colors.textSecondary, marginTop: 2 }]}>
                    {group.localitySnapshot?.name || 'Goa'}
                  </Text>
                </View>
                <Pressable
                  onPress={() => setEditOpen(false)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Close edit group modal"
                  style={[
                    styles.closeIconBtn,
                    { backgroundColor: colors.surfaceMuted, borderRadius: radii.pill },
                  ]}
                >
                  <X size={18} color={colors.textSecondary} />
                </Pressable>
              </View>

              <ScrollView
                ref={editScrollRef}
                style={styles.modalScroll}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ gap: spacing.md, paddingBottom: spacing.md }}
              >
                <AppInput
                  label="Group name"
                  value={editName}
                  onChangeText={setEditName}
                  maxLength={100}
                />

                <View style={{ gap: 6 }}>
                  <Text style={[typography.label, { color: colors.textPrimary }]}>Category</Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ gap: spacing.xs }}
                  >
                    {GROUP_CATEGORIES.map((cat) => (
                      <CategoryChip
                        key={cat}
                        label={cat.charAt(0).toUpperCase() + cat.slice(1)}
                        selected={editCategory === cat}
                        onPress={() => setEditCategory(cat)}
                      />
                    ))}
                  </ScrollView>
                </View>

                <View style={{ gap: 6 }}>
                  <Text style={[typography.label, { color: colors.textPrimary }]}>Visibility</Text>
                  <View style={styles.visibilityRow}>
                    <CategoryChip
                      label="Public"
                      selected={editVisibility === 'public'}
                      onPress={() => setEditVisibility('public')}
                    />
                    <CategoryChip
                      label="Private"
                      selected={editVisibility === 'private'}
                      onPress={() => setEditVisibility('private')}
                    />
                  </View>
                </View>

                <AppInput
                  label="Purpose & guidelines"
                  value={editDescription}
                  onChangeText={setEditDescription}
                  onFocus={() => {
                    setTimeout(() => {
                      editScrollRef.current?.scrollToEnd({ animated: true });
                    }, 180);
                  }}
                  multiline
                  numberOfLines={3}
                  maxLength={1000}
                />
              </ScrollView>

              <View
                style={[
                  styles.modalFooter,
                  {
                    borderTopColor: colors.border,
                    backgroundColor: colors.surface,
                    paddingTop: spacing.sm,
                    paddingBottom: footerPadBottom,
                  },
                ]}
              >
                {editError ? (
                  <Text style={[typography.caption, { color: colors.error, marginBottom: spacing.xs }]}>
                    {editError}
                  </Text>
                ) : null}
                <View style={styles.actionsRow}>
                  <View style={{ flex: 1 }}>
                    <AppButton
                      title="Cancel"
                      variant="outline"
                      fullWidth
                      disabled={saving}
                      onPress={() => setEditOpen(false)}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <AppButton
                      title="Save Changes"
                      variant="primary"
                      fullWidth
                      loading={saving}
                      onPress={() => void handleSaveEdit()}
                    />
                  </View>
                </View>
              </View>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>

      {/* Report Group Modal */}
      <Modal
        visible={reportOpen}
        animationType="slide"
        transparent
        onRequestClose={() => {
          if (!reporting) setReportOpen(false);
        }}
      >
        <View
          style={[
            styles.modalBackdrop,
            Platform.OS === 'android' && keyboardHeight > 0
              ? { paddingBottom: keyboardHeight }
              : null,
          ]}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => {
              if (!reporting) setReportOpen(false);
            }}
          />
          <View
            style={[
              styles.modalSheet,
              shadows.floating,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                borderTopLeftRadius: radii.sheet,
                borderTopRightRadius: radii.sheet,
                paddingHorizontal: spacing.lg,
                paddingTop: spacing.sm,
              },
            ]}
          >
            <View style={[styles.sheetHandle, { backgroundColor: colors.border }]} />
            <View style={[styles.sheetHeader, { borderBottomColor: colors.border, paddingBottom: spacing.sm, marginBottom: spacing.md }]}>
              <Text style={[typography.h3, { color: colors.textPrimary, flex: 1 }]}>
                Report Group
              </Text>
              <Pressable onPress={() => setReportOpen(false)} hitSlop={8}>
                <X size={18} color={colors.textSecondary} />
              </Pressable>
            </View>

            {reportSubmitted ? (
              <View style={{ paddingVertical: spacing.lg, gap: spacing.sm }}>
                <Text style={[typography.h3, { color: colors.primary }]}>Report submitted</Text>
                <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
                  Thank you for helping keep Goa Connect safe. Our moderation team will review this group.
                </Text>
                <AppButton title="Done" variant="primary" fullWidth onPress={() => setReportOpen(false)} />
              </View>
            ) : (
              <>
                <View style={{ gap: spacing.md, paddingBottom: spacing.md }}>
                  <View style={styles.tabsRow}>
                    {REPORT_REASONS.map((r) => (
                      <CategoryChip
                        key={r.value}
                        label={r.label}
                        selected={reportReason === r.value}
                        onPress={() => setReportReason(r.value)}
                      />
                    ))}
                  </View>
                  <AppInput
                    label="Details (optional)"
                    placeholder="Add context for moderators..."
                    value={reportDetails}
                    onChangeText={setReportDetails}
                    multiline
                    numberOfLines={3}
                    maxLength={500}
                  />
                  {reportError ? (
                    <Text style={[typography.caption, { color: colors.error }]}>{reportError}</Text>
                  ) : null}
                </View>
                <View
                  style={[
                    styles.modalFooter,
                    {
                      borderTopColor: colors.border,
                      backgroundColor: colors.surface,
                      paddingTop: spacing.sm,
                      paddingBottom: footerPadBottom,
                    },
                  ]}
                >
                  <View style={styles.actionsRow}>
                    <View style={{ flex: 1 }}>
                      <AppButton title="Cancel" variant="outline" fullWidth disabled={reporting} onPress={() => setReportOpen(false)} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <AppButton title="Submit Report" variant="primary" fullWidth loading={reporting} onPress={() => void handleSubmitReport()} />
                    </View>
                  </View>
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>

      <ConfirmDialog
        visible={deleteDialogOpen}
        title="Delete group?"
        body={`Permanently delete "${group.name}"? This cannot be undone.`}
        confirmLabel="Delete"
        destructive
        onCancel={() => setDeleteDialogOpen(false)}
        onConfirm={() => void confirmDelete()}
      />

      <ConfirmDialog
        visible={Boolean(memberToRemove)}
        title="Remove member?"
        body={
          memberToRemove
            ? `Remove Neighbour · ${memberToRemove.userId.slice(0, 6)} from "${group.name}"?`
            : ''
        }
        confirmLabel="Remove"
        destructive
        onCancel={() => setMemberToRemove(null)}
        onConfirm={() => void confirmRemoveMember()}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  card: { borderWidth: StyleSheet.hairlineWidth },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  utilityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  visibilityBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  tabsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  mediaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
  },
  thumbWrap: {
    position: 'relative',
  },
  thumb: {
    width: 68,
    height: 68,
  },
  thumbRemove: {
    position: 'absolute',
    top: 2,
    right: 2,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: 'rgba(15, 23, 42, 0.7)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  memberActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginLeft: 4,
  },
  memberAvatar: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(15, 23, 42, 0.48)',
  },
  keyboardWrap: {
    width: '100%',
    maxHeight: '90%',
  },
  modalSheet: {
    maxHeight: '100%',
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
  },
  modalScroll: {
    flexShrink: 1,
  },
  modalFooter: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  sheetHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 12,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  closeIconBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  visibilityRow: {
    flexDirection: 'row',
    gap: 8,
  },
});
