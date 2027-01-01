import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2, Users, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CACHE_POLICIES } from '../../../cache/cachePolicies';
import {
  enqueueOfflineCreateGroup,
  enqueueOfflineDeleteGroup,
} from '../../../cache/offlineOutbox';
import { runWithOfflineQueue } from '../../../cache/offlineSyncService';
import type { Group } from '../../../shared';
import { useFeatureFlags } from '../../../config/useFeatureFlags';
import {
  AppButton,
  AppInput,
  CategoryChip,
  EmptyState,
  LoadingSkeleton,
  StatusPill,
  useTheme,
} from '../../../design-system';
import { getFriendlyErrorMessage } from '../../../services/errorHandler';
import { useLocalityStore } from '../../../store/localityStore';
import { useAuth } from '../../auth/context/AuthContext';
import { getSeedLocalityAncestors } from '../../localities/services/localityService';
import {
  createGroupMobile,
  deleteGroupMobile,
  fetchGroupsForLocality,
  isGroupMemberMobile,
  joinGroupMobile,
  leaveGroupMobile,
} from '../services/exploreService';

const GROUP_CATEGORIES = [
  'community',
  'civic',
  'safety',
  'gardening',
  'sports',
  'parents',
  'culture',
] as const;

export function GroupsScreen(): React.JSX.Element {
  const { colors, radii, shadows, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const flags = useFeatureFlags();
  const { firebaseUser, isGuest, guardAction } = useAuth();
  const activeLocality = useLocalityStore((s) => s.activeLocality);
  const ancestors = getSeedLocalityAncestors(activeLocality.id);

  const [manualRefreshing, setManualRefreshing] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [groupName, setGroupName] = useState('');
  const [groupCategory, setGroupCategory] = useState<string>('community');
  const [groupVisibility, setGroupVisibility] = useState<'public' | 'private'>('public');
  const [groupDescription, setGroupDescription] = useState('');
  const [joinedIds, setJoinedIds] = useState<Set<string>>(new Set());
  const [joiningId, setJoiningId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const groupsQuery = useQuery({
    queryKey: ['groups', activeLocality.id],
    enabled: flags.groupsEnabled,
    staleTime: CACHE_POLICIES.feed.staleTime,
    queryFn: () => fetchGroupsForLocality(activeLocality.id, ancestors),
  });

  useEffect(() => {
    let cancelled = false;
    const uid = firebaseUser?.uid;
    const list = groupsQuery.data ?? [];
    if (!uid || isGuest || list.length === 0) {
      setJoinedIds(new Set());
      return;
    }
    void Promise.all(
      list.map(async (g) => ((await isGroupMemberMobile(g.id, uid)) ? g.id : null))
    ).then((ids) => {
      if (!cancelled) {
        setJoinedIds(new Set(ids.filter((id): id is string => Boolean(id))));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [firebaseUser?.uid, groupsQuery.data, isGuest]);

  const handleRefresh = useCallback(async () => {
    setManualRefreshing(true);
    try {
      await groupsQuery.refetch();
    } finally {
      setManualRefreshing(false);
    }
  }, [groupsQuery]);

  const openCreateModal = useCallback(() => {
    if (!guardAction('create_event_or_group', 'Groups')) return;
    setFormError(null);
    setCreateOpen(true);
  }, [guardAction]);

  const handleCreateGroup = useCallback(async () => {
    if (!firebaseUser?.uid || isGuest) {
      setFormError('Sign in with a registered account to create a group.');
      return;
    }
    const trimmedName = groupName.trim();
    if (trimmedName.length < 2) {
      setFormError('Enter a group name (at least 2 characters).');
      return;
    }
    setFormError(null);
    setCreating(true);
    const now = Date.now();
    const clientGroupId = `grp_${firebaseUser.uid.slice(0, 8)}_${now}`;
    const localitySnapshot = {
      id: activeLocality.id,
      name: activeLocality.name,
      level: activeLocality.level,
    };
    const optimisticGroup: Group = {
      id: clientGroupId,
      name: trimmedName,
      description: groupDescription.trim(),
      coverUrl: null,
      localityId: localitySnapshot.id,
      localityAncestors: Array.from(new Set([...ancestors.filter(Boolean), localitySnapshot.id])).slice(0, 6),
      localitySnapshot,
      visibility: groupVisibility,
      category: groupCategory,
      memberCount: 1,
      status: 'active',
      createdBy: firebaseUser.uid,
      createdAt: now,
      updatedAt: now,
    };
    try {
      const cleanAncestors = Array.from(
        new Set([...ancestors.filter(Boolean), localitySnapshot.id])
      ).slice(0, 6);
      const { value: created, queued } = await runWithOfflineQueue({
        remote: () =>
          createGroupMobile({
            clientGroupId,
            name: trimmedName,
            description: groupDescription,
            category: groupCategory,
            visibility: groupVisibility,
            locality: localitySnapshot,
            ancestors,
            createdBy: firebaseUser.uid,
          }),
        optimisticValue: optimisticGroup,
        enqueue: (meta) =>
          enqueueOfflineCreateGroup(
            firebaseUser.uid,
            {
              clientGroupId,
              name: trimmedName,
              description: groupDescription.trim(),
              category: groupCategory,
              visibility: groupVisibility,
              locality: localitySnapshot,
              ancestors: cleanAncestors,
              createdBy: firebaseUser.uid,
            },
            meta
          ),
        itemLabel: 'Your group',
      });
      setGroupName('');
      setGroupDescription('');
      setGroupCategory('community');
      setGroupVisibility('public');
      setCreateOpen(false);
      setJoinedIds((prev) => new Set(prev).add(created.id));
      queryClient.setQueryData<Group[]>(['groups', activeLocality.id], (old = []) => [
        created,
        ...old.filter((g) => g.id !== created.id),
      ]);
      if (!queued) {
        await queryClient.invalidateQueries({ queryKey: ['groups'] });
      }
    } catch (err) {
      setFormError(getFriendlyErrorMessage(err, 'Could not create group. Please try again.'));
    } finally {
      setCreating(false);
    }
  }, [
    activeLocality.id,
    activeLocality.level,
    activeLocality.name,
    ancestors,
    firebaseUser?.uid,
    groupCategory,
    groupDescription,
    groupName,
    groupVisibility,
    isGuest,
    queryClient,
  ]);

  const handleDeleteGroup = useCallback(
    (group: Group) => {
      const uid = firebaseUser?.uid;
      if (!uid || isGuest || group.createdBy !== uid) return;
      Alert.alert(
        'Delete group?',
        `Are you sure you want to delete "${group.name}"?`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Delete',
            style: 'destructive',
            onPress: () => {
              void (async () => {
                setDeletingId(group.id);
                const prevGroups = groupsQuery.data ?? [];
                queryClient.setQueryData<Group[]>(['groups', activeLocality.id], (old = []) =>
                  old.filter((g) => g.id !== group.id)
                );
                try {
                  const { queued } = await runWithOfflineQueue({
                    remote: () => deleteGroupMobile(group.id),
                    optimisticValue: undefined,
                    enqueue: (meta) => enqueueOfflineDeleteGroup(uid, { groupId: group.id }, meta),
                    itemLabel: 'Group deletion',
                  });
                  if (!queued) {
                    await queryClient.invalidateQueries({ queryKey: ['groups'] });
                  }
                } catch (err) {
                  queryClient.setQueryData(['groups', activeLocality.id], prevGroups);
                  Alert.alert('Could not delete group', getFriendlyErrorMessage(err));
                } finally {
                  setDeletingId(null);
                }
              })();
            },
          },
        ]
      );
    },
    [activeLocality.id, firebaseUser?.uid, groupsQuery.data, isGuest, queryClient]
  );

  const handleToggleJoin = useCallback(
    async (groupId: string) => {
      if (!guardAction('create_event_or_group', 'Groups')) return;
      const uid = firebaseUser?.uid;
      if (!uid || isGuest) return;
      const wasJoined = joinedIds.has(groupId);
      const prevGroups = groupsQuery.data ?? [];
      setJoiningId(groupId);
      setJoinedIds((prev) => {
        const next = new Set(prev);
        if (wasJoined) next.delete(groupId);
        else next.add(groupId);
        return next;
      });
      queryClient.setQueryData(['groups', activeLocality.id], (old: typeof prevGroups = []) =>
        old.map((g) =>
          g.id === groupId
            ? { ...g, memberCount: Math.max(1, (g.memberCount ?? 1) + (wasJoined ? -1 : 1)) }
            : g
        )
      );
      try {
        if (wasJoined) {
          await leaveGroupMobile(groupId, uid);
        } else {
          await joinGroupMobile(groupId, uid);
        }
      } catch (err) {
        setJoinedIds((prev) => {
          const next = new Set(prev);
          if (wasJoined) next.add(groupId);
          else next.delete(groupId);
          return next;
        });
        queryClient.setQueryData(['groups', activeLocality.id], prevGroups);
        Alert.alert('Could not update membership', getFriendlyErrorMessage(err));
      } finally {
        setJoiningId(null);
      }
    },
    [activeLocality.id, firebaseUser?.uid, groupsQuery.data, guardAction, isGuest, joinedIds, queryClient]
  );

  if (!flags.groupsEnabled) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background, padding: spacing.lg, justifyContent: 'center' }]}>
        <EmptyState
          title="Neighbourhood Groups (Phase 2)"
          body="This module is currently disabled in featureFlags. Enable groupsEnabled in Admin Settings or Remote Config to unlock it."
          icon={<Users size={24} color={colors.primary} />}
        />
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={{
          padding: spacing.lg,
          gap: spacing.md,
          paddingBottom: Math.max(insets.bottom, spacing.lg) + spacing.xxl,
        }}
        refreshControl={
          <RefreshControl
            refreshing={manualRefreshing}
            onRefresh={() => {
              void handleRefresh();
            }}
            tintColor={colors.primary}
          />
        }
      >
        <View style={styles.headerRow}>
          <Text style={[typography.h2, { color: colors.textPrimary, flex: 1 }]}>
            Groups in {activeLocality.name}
          </Text>
          <AppButton
            title="Create Group"
            size="sm"
            variant="primary"
            leftIcon={<Plus size={15} color={colors.onPrimary} />}
            onPress={openCreateModal}
          />
        </View>

        {groupsQuery.isLoading ? (
          <LoadingSkeleton count={3} />
        ) : (groupsQuery.data?.length ?? 0) === 0 ? (
          <EmptyState
            title={`No active groups in ${activeLocality.name} yet`}
            body="Start the first public or private neighbourhood group for your village, ward, or taluka."
            icon={<Users size={24} color={colors.primary} />}
            actionLabel="Create first group"
            onAction={openCreateModal}
          />
        ) : (
          groupsQuery.data!.map((group) => {
            const isJoined = joinedIds.has(group.id);
            return (
              <View
                key={group.id}
                style={[
                  styles.card,
                  shadows.subtle,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                    borderRadius: radii.card,
                    padding: spacing.lg,
                    gap: spacing.xs,
                  },
                ]}
              >
                <View style={styles.rowBetween}>
                  <Text style={[typography.h3, { color: colors.textPrimary, flex: 1 }]}>
                    {group.name}
                  </Text>
                  <StatusPill label={group.category} tone="brand" />
                </View>
                {group.description ? (
                  <Text style={[typography.bodySmall, { color: colors.textSecondary, marginTop: 2 }]}>
                    {group.description}
                  </Text>
                ) : null}
                <View style={[styles.rowBetween, { marginTop: spacing.sm }]}>
                  <Text style={[typography.caption, { color: colors.textSecondary, flex: 1 }]}>
                    {group.localitySnapshot?.name || 'Goa'} · {group.visibility} · {group.memberCount ?? 1} {(group.memberCount ?? 1) === 1 ? 'member' : 'members'}
                  </Text>
                  <View style={styles.cardActions}>
                    {firebaseUser?.uid && group.createdBy === firebaseUser.uid ? (
                      <Pressable
                        onPress={() => handleDeleteGroup(group)}
                        disabled={deletingId === group.id}
                        hitSlop={8}
                        accessibilityRole="button"
                        accessibilityLabel={`Delete ${group.name}`}
                        style={[
                          styles.deleteIconBtn,
                          {
                            borderColor: colors.border,
                            backgroundColor: colors.surfaceMuted,
                            borderRadius: radii.sm,
                            opacity: deletingId === group.id ? 0.5 : 1,
                          },
                        ]}
                      >
                        <Trash2 size={15} color={colors.error} />
                      </Pressable>
                    ) : null}
                    <AppButton
                      title={isJoined ? 'Joined · Leave' : 'Join'}
                      size="sm"
                      variant={isJoined ? 'outline' : 'secondary'}
                      loading={joiningId === group.id}
                      disabled={joiningId !== null && joiningId !== group.id}
                      onPress={() => void handleToggleJoin(group.id)}
                    />
                  </View>
                </View>
              </View>
            );
          })
        )}
      </ScrollView>

      <Modal
        visible={createOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setCreateOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => {
              if (!creating) setCreateOpen(false);
            }}
            accessibilityLabel="Dismiss create group modal"
          />
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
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
              <View
                style={[
                  styles.sheetHandle,
                  { backgroundColor: colors.border },
                ]}
              />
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
                  <Text style={[typography.h3, { color: colors.textPrimary }]}>
                    Create Neighbourhood Group
                  </Text>
                  <Text style={[typography.caption, { color: colors.textSecondary, marginTop: 2 }]}>
                    Connect neighbours in {activeLocality.name}
                  </Text>
                </View>
                <Pressable
                  onPress={() => setCreateOpen(false)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Close create group modal"
                  style={[
                    styles.closeIconBtn,
                    { backgroundColor: colors.surfaceMuted, borderRadius: radii.pill },
                  ]}
                >
                  <X size={18} color={colors.textSecondary} />
                </Pressable>
              </View>

              <ScrollView
                style={styles.modalScroll}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ gap: spacing.md, paddingBottom: spacing.md }}
              >
                <AppInput
                  label="Group name"
                  placeholder={`e.g. ${activeLocality.name} Residents`}
                  value={groupName}
                  onChangeText={setGroupName}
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
                        selected={groupCategory === cat}
                        onPress={() => setGroupCategory(cat)}
                      />
                    ))}
                  </ScrollView>
                </View>

                <View style={{ gap: 6 }}>
                  <Text style={[typography.label, { color: colors.textPrimary }]}>Visibility</Text>
                  <View style={styles.visibilityRow}>
                    <CategoryChip
                      label="Public"
                      selected={groupVisibility === 'public'}
                      onPress={() => setGroupVisibility('public')}
                    />
                    <CategoryChip
                      label="Private"
                      selected={groupVisibility === 'private'}
                      onPress={() => setGroupVisibility('private')}
                    />
                  </View>
                </View>

                <AppInput
                  label="Purpose & guidelines"
                  placeholder="What is this group about?"
                  value={groupDescription}
                  onChangeText={setGroupDescription}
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
                    paddingBottom: Math.max(insets.bottom, spacing.md),
                  },
                ]}
              >
                {formError ? (
                  <Text style={[typography.caption, { color: colors.error, marginBottom: spacing.xs }]}>
                    {formError}
                  </Text>
                ) : null}

                <View style={styles.modalActions}>
                  <View style={{ flex: 1 }}>
                    <AppButton
                      title="Cancel"
                      variant="outline"
                      fullWidth
                      disabled={creating}
                      onPress={() => setCreateOpen(false)}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <AppButton
                      title="Create Group"
                      variant="primary"
                      fullWidth
                      loading={creating}
                      onPress={() => void handleCreateGroup()}
                    />
                  </View>
                </View>
              </View>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  card: { borderWidth: 1 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'flex-end',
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
    justifyContent: 'space-between',
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  closeIconBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  deleteIconBtn: {
    width: 36,
    height: 36,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  visibilityRow: {
    flexDirection: 'row',
    gap: 8,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
});
