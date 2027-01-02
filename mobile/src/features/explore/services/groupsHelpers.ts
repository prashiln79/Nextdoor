import type { Group } from '../../../shared';

export type GroupsTab = 'discover' | 'my_groups' | 'all';

export interface GroupSearchAndTabOptions {
  tab: GroupsTab;
  query: string;
  currentUserId: string | null;
  joinedIds: ReadonlySet<string>;
  pendingIds?: ReadonlySet<string>;
}

export function isGroupVisibleToUser(
  group: Group,
  currentUserId: string | null,
  joinedIds: ReadonlySet<string>,
  options?: { allowPrivatePreviews?: boolean }
): boolean {
  if (group.status !== 'active') return false;
  if (group.visibility === 'public') return true;
  if (options?.allowPrivatePreviews) return true;
  if (!currentUserId) return false;
  return group.createdBy === currentUserId || joinedIds.has(group.id);
}

export function filterGroupsForView(
  groups: readonly Group[],
  options: GroupSearchAndTabOptions & { allowPrivatePreviews?: boolean }
): Group[] {
  const needle = options.query.trim().toLowerCase();
  const pendingIds = options.pendingIds ?? new Set<string>();

  return groups.filter((group) => {
    if (
      !isGroupVisibleToUser(group, options.currentUserId, options.joinedIds, {
        allowPrivatePreviews: options.allowPrivatePreviews,
      })
    ) {
      return false;
    }

    const isCreator = Boolean(options.currentUserId && group.createdBy === options.currentUserId);
    const isJoined = isCreator || options.joinedIds.has(group.id);
    const isPending = pendingIds.has(group.id);

    if (options.tab === 'my_groups' && !isJoined && !isPending) {
      return false;
    }
    if (options.tab === 'discover' && isJoined) {
      return false;
    }

    if (needle) {
      const hay = [
        group.name,
        group.description ?? '',
        group.category ?? '',
        group.localitySnapshot?.name ?? '',
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(needle)) return false;
    }

    return true;
  });
}

export function getMembershipBadgeState(
  group: Group,
  currentUserId: string | null,
  joinedIds: ReadonlySet<string>,
  pendingIds?: ReadonlySet<string>
): 'creator' | 'joined' | 'pending' | 'request' | 'join' {
  if (currentUserId && group.createdBy === currentUserId) return 'creator';
  if (joinedIds.has(group.id)) return 'joined';
  if (pendingIds?.has(group.id)) return 'pending';
  if (group.visibility === 'private') return 'request';
  return 'join';
}

export function computeDisplayMemberCount(params: {
  storedCount: number | undefined;
  readableMembersCount: number | null;
  isCreator: boolean;
}): number {
  if (params.readableMembersCount !== null) {
    return Math.max(params.readableMembersCount, params.isCreator ? 1 : 0);
  }
  return Math.max(params.storedCount ?? 1, 1);
}
