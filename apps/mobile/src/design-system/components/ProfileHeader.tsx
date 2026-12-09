import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { MapPin } from 'lucide-react-native';
import type { UserPublic } from '@goa-connect/shared';
import { useTheme } from '../ThemeContext';
import { AppButton } from './AppButton';
import { UserAvatar } from './UserAvatar';
import { VerificationBadge } from './VerificationBadge';

export interface ProfileHeaderProps {
  user: Pick<
    UserPublic,
    | 'displayName'
    | 'handle'
    | 'avatarUrl'
    | 'bio'
    | 'homeLocalitySnapshot'
    | 'badges'
    | 'followerCount'
    | 'followingCount'
    | 'postCount'
  >;
  isSelf?: boolean;
  isFollowing?: boolean;
  onPressPrimaryAction?: () => void;
  onPressFollowers?: () => void;
  onPressFollowing?: () => void;
}

export function ProfileHeader({
  user,
  isSelf = false,
  isFollowing = false,
  onPressPrimaryAction,
  onPressFollowers,
  onPressFollowing,
}: ProfileHeaderProps): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();

  const localityText = user.homeLocalitySnapshot
    ? [user.homeLocalitySnapshot.name, user.homeLocalitySnapshot.districtName]
        .filter(Boolean)
        .join(', ')
    : 'Goa';

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: colors.surface,
          borderBottomColor: colors.border,
          padding: spacing.lg,
        },
      ]}
    >
      <View style={styles.topRow}>
        <UserAvatar name={user.displayName} uri={user.avatarUrl} size="xl" />
        <View style={{ flex: 1, marginLeft: spacing.lg }}>
          <View style={styles.nameRow}>
            <Text style={[typography.h2, { color: colors.textPrimary, flexShrink: 1 }]}>
              {user.displayName}
            </Text>
            {user.badges.verifiedResident ? (
              <VerificationBadge kind="resident" compact />
            ) : null}
          </View>
          <Text style={[typography.caption, { color: colors.textSecondary, marginTop: 2 }]}>
            @{user.handle}
          </Text>
          <View style={[styles.localityRow, { marginTop: spacing.xs }]}>
            <MapPin size={14} color={colors.primary} />
            <Text style={[typography.label, { color: colors.primaryDark, marginLeft: 4 }]}>
              {localityText}
            </Text>
          </View>
        </View>
      </View>

      {user.badges.verifiedResident || user.badges.verifiedPublisher ? (
        <View style={[styles.badgeRow, { marginTop: spacing.md, gap: spacing.xs }]}>
          {user.badges.verifiedResident ? (
            <VerificationBadge kind="resident" compact={false} />
          ) : null}
          {user.badges.verifiedPublisher ? (
            <VerificationBadge kind="publisher" compact={false} />
          ) : null}
        </View>
      ) : null}

      {user.bio ? (
        <Text style={[typography.bodySmall, { color: colors.textPrimary, marginTop: spacing.md }]}>
          {user.bio}
        </Text>
      ) : null}

      <View
        style={[
          styles.statsRow,
          {
            marginTop: spacing.lg,
            backgroundColor: colors.background,
            borderRadius: radii.md,
            paddingVertical: spacing.sm,
          },
        ]}
      >
        <View style={styles.statCell}>
          <Text style={[typography.h3, { color: colors.textPrimary }]}>{user.postCount}</Text>
          <Text style={[typography.caption, { color: colors.textSecondary }]}>Posts</Text>
        </View>
        <View style={styles.statCell}>
          <Text
            onPress={onPressFollowers}
            style={[typography.h3, { color: colors.textPrimary }]}
          >
            {user.followerCount}
          </Text>
          <Text style={[typography.caption, { color: colors.textSecondary }]}>Followers</Text>
        </View>
        <View style={styles.statCell}>
          <Text
            onPress={onPressFollowing}
            style={[typography.h3, { color: colors.textPrimary }]}
          >
            {user.followingCount}
          </Text>
          <Text style={[typography.caption, { color: colors.textSecondary }]}>Following</Text>
        </View>
      </View>

      {onPressPrimaryAction ? (
        <View style={{ marginTop: spacing.md }}>
          <AppButton
            title={isSelf ? 'Edit profile' : isFollowing ? 'Following' : 'Follow'}
            variant={isSelf || isFollowing ? 'secondary' : 'primary'}
            fullWidth
            onPress={onPressPrimaryAction}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderBottomWidth: 1,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  localityRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  statsRow: {
    flexDirection: 'row',
  },
  statCell: {
    flex: 1,
    alignItems: 'center',
  },
});
