import React from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Bell, ChevronDown, MessageSquare, Search } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../ThemeContext';
import { hitSlop } from '../tokens';
import { UserAvatar } from './UserAvatar';

export interface AppHeaderProps {
  localityName: string;
  onPressLocality: () => void;
  onPressSearch: () => void;
  onPressNotifications: () => void;
  onPressMessages?: () => void;
  onPressAvatar: () => void;
  unreadNotificationsCount?: number;
  unreadMessagesCount?: number;
  userName?: string;
  userAvatarUrl?: string | null;
}

export function AppHeader({
  localityName,
  onPressLocality,
  onPressSearch,
  onPressNotifications,
  onPressMessages,
  onPressAvatar,
  unreadNotificationsCount = 0,
  unreadMessagesCount = 0,
  userName = 'Neighbour',
  userAvatarUrl = null,
}: AppHeaderProps): React.JSX.Element {
  const { colors, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: colors.surface,
          borderBottomColor: colors.border,
          paddingTop: insets.top + spacing.sm,
          paddingBottom: spacing.sm,
          paddingHorizontal: spacing.lg,
        },
      ]}
    >
      <Pressable
        onPress={onPressLocality}
        accessibilityRole="button"
        accessibilityLabel={`Current locality ${localityName}. Tap to switch locality`}
        style={styles.localityBtn}
      >
        <Image
          source={require('../../../assets/icon.png')}
          style={styles.brandIcon}
          accessibilityIgnoresInvertColors
        />
        <Text
          style={[
            typography.h3,
            { color: colors.textPrimary, marginLeft: spacing.sm, maxWidth: 165 },
          ]}
          numberOfLines={1}
        >
          {localityName}
        </Text>
        <ChevronDown
          size={18}
          color={colors.textSecondary}
          strokeWidth={2}
          style={{ marginLeft: 3 }}
        />
      </Pressable>

      <View style={[styles.rightActions, { gap: spacing.md }]}>
        <Pressable
          onPress={onPressSearch}
          hitSlop={hitSlop}
          accessibilityRole="button"
          accessibilityLabel="Search"
          style={styles.iconBtn}
        >
          <Search size={21} color={colors.textPrimary} strokeWidth={1.75} />
        </Pressable>

        {onPressMessages ? (
          <Pressable
            onPress={onPressMessages}
            hitSlop={hitSlop}
            accessibilityRole="button"
            accessibilityLabel="Messages Center"
            style={styles.iconBtn}
          >
            <MessageSquare size={20} color={colors.textPrimary} strokeWidth={1.75} />
            {unreadMessagesCount > 0 ? (
              <View style={[styles.badgeDot, { backgroundColor: colors.primary }]}>
                <Text style={styles.badgeText}>
                  {unreadMessagesCount > 9 ? '9+' : unreadMessagesCount}
                </Text>
              </View>
            ) : null}
          </Pressable>
        ) : null}

        <Pressable
          onPress={onPressNotifications}
          hitSlop={hitSlop}
          accessibilityRole="button"
          accessibilityLabel="Notifications"
          style={styles.iconBtn}
        >
          <Bell size={21} color={colors.textPrimary} strokeWidth={1.75} />
          {unreadNotificationsCount > 0 ? (
            <View style={[styles.badgeDot, { backgroundColor: colors.error }]}>
              <Text style={styles.badgeText}>
                {unreadNotificationsCount > 9 ? '9+' : unreadNotificationsCount}
              </Text>
            </View>
          ) : null}
        </Pressable>

        <Pressable
          onPress={onPressAvatar}
          hitSlop={hitSlop}
          accessibilityRole="button"
          accessibilityLabel="Profile"
        >
          <UserAvatar name={userName} uri={userAvatarUrl} size="sm" />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
  },
  localityBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    minHeight: 36,
  },
  brandIcon: {
    width: 28,
    height: 28,
    borderRadius: 8,
  },
  rightActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeDot: {
    position: 'absolute',
    top: 2,
    right: 1,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
  },
});
