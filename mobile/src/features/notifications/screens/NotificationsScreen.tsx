import React, { useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import {
  AlertTriangle,
  Bell,
  Calendar,
  CheckCheck,
  Heart,
  MapPin,
  MessageCircle,
  Newspaper,
  ShieldCheck,
  ShoppingBag,
  UserPlus,
} from 'lucide-react-native';
import {
  formatIndianDateTime,
  formatRelativeTime,
  type NotificationItem,
  type NotificationType,
} from '../../../shared';
import {
  AppButton,
  CategoryChip,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  StatusPill,
  useTheme,
} from '../../../design-system';
import { getFriendlyErrorMessage } from '../../../services/errorHandler';
import { useLocalityStore } from '../../../store/localityStore';
import { useAuth } from '../../auth/context/AuthContext';
import { getSeedLocalityAncestors } from '../../localities/services/localityService';
import {
  useNotificationActions,
  useNotificationsQuery,
} from '../hooks/useNotifications';
import {
  NOTIFICATION_TYPE_LABELS,
  resolveNotificationRoute,
} from '../services/notificationHelpers';
import {
  getPushPermissionStatus,
  requestContextualPushPermissionAndRegister,
} from '../services/notificationService';

function renderTypeIcon(type: NotificationType, color: string): React.ReactNode {
  switch (type) {
    case 'post_like':
      return <Heart size={18} color={color} />;
    case 'post_comment':
    case 'comment_reply':
      return <MessageCircle size={18} color={color} />;
    case 'new_follower':
      return <UserPlus size={18} color={color} />;
    case 'local_news':
      return <Newspaper size={18} color={color} />;
    case 'emergency_alert':
    case 'citizen_report_update':
      return <AlertTriangle size={18} color={color} />;
    case 'verification_update':
      return <ShieldCheck size={18} color={color} />;
    case 'marketplace_inquiry':
      return <ShoppingBag size={18} color={color} />;
    case 'event_reminder':
      return <Calendar size={18} color={color} />;
    case 'locality_post':
      return <MapPin size={18} color={color} />;
    default:
      return <Bell size={18} color={color} />;
  }
}

export function NotificationsScreen(): React.JSX.Element {
  const { colors, radii, shadows, spacing, typography } = useTheme();
  const navigation = useNavigation();
  const { firebaseUser, isGuest } = useAuth();
  const activeLocality = useLocalityStore((s) => s.activeLocality);
  const [filterMode, setFilterMode] = useState<'all' | 'unread'>('all');
  const [pushStatus, setPushStatus] = useState<'granted' | 'denied' | 'undetermined' | 'unavailable'>('granted');
  const [enablingPush, setEnablingPush] = useState(false);

  useEffect(() => {
    void getPushPermissionStatus().then(setPushStatus);
  }, []);

  const handleEnablePush = async () => {
    if (!firebaseUser?.uid || isGuest || enablingPush) return;
    setEnablingPush(true);
    try {
      const locs = Array.from(
        new Set([activeLocality.id, ...getSeedLocalityAncestors(activeLocality.id)])
      );
      const next = await requestContextualPushPermissionAndRegister(firebaseUser.uid, locs);
      setPushStatus(next);
    } finally {
      setEnablingPush(false);
    }
  };

  const query = useNotificationsQuery();
  const { markRead, markAllRead, markingAll, countUnread } = useNotificationActions();

  const allItems = query.data ?? [];
  const unreadCount = useMemo(() => countUnread(allItems), [allItems, countUnread]);
  const visibleItems = useMemo(
    () => (filterMode === 'unread' ? allItems.filter((item) => item.readAt === null) : allItems),
    [allItems, filterMode]
  );

  const handlePressItem = (item: NotificationItem) => {
    if (item.readAt === null) {
      markRead(item.id);
    }
    const route = resolveNotificationRoute(item);
    switch (route.screen) {
      case 'PostDetail':
        navigation.navigate('PostDetail', route.params);
        break;
      case 'NewsDetail':
        navigation.navigate('NewsDetail', route.params);
        break;
      case 'CitizenReportDetail':
        navigation.navigate('CitizenReportDetail', route.params);
        break;
      case 'UserProfile':
        navigation.navigate('UserProfile', route.params);
        break;
      case 'VerificationRequest':
        navigation.navigate('VerificationRequest');
        break;
      case 'MainTabs':
        navigation.navigate('MainTabs', route.params);
        break;
      case 'MarketplaceListingDetail':
        navigation.navigate('MarketplaceListingDetail', route.params);
        break;
      case 'Events':
        navigation.navigate('Events');
        break;
      case 'Notifications':
        break;
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {!isGuest && firebaseUser?.uid && (pushStatus === 'undetermined' || pushStatus === 'denied') ? (
        <View
          style={{
            backgroundColor: colors.primaryLight,
            borderBottomColor: colors.border,
            borderBottomWidth: StyleSheet.hairlineWidth,
            paddingHorizontal: spacing.lg,
            paddingVertical: spacing.sm,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: spacing.sm,
          }}
        >
          <Text style={[typography.caption, { color: colors.textPrimary, flex: 1 }]}>
            {pushStatus === 'denied'
              ? 'Push alerts are blocked in device settings. Enable them to receive Goa safety & reply alerts.'
              : 'Turn on push alerts for comments, safety warnings & Marketplace replies.'}
          </Text>
          {pushStatus === 'undetermined' ? (
            <AppButton
              title="Turn On"
              size="sm"
              loading={enablingPush}
              onPress={() => {
                void handleEnablePush();
              }}
            />
          ) : null}
        </View>
      ) : null}
      {/* Top Toolbar */}
      <View
        style={[
          styles.toolbar,
          {
            backgroundColor: colors.surface,
            borderBottomColor: colors.border,
            paddingHorizontal: spacing.lg,
            paddingVertical: spacing.sm,
          },
        ]}
      >
        <View style={styles.chipRow}>
          <CategoryChip
            label={`All (${allItems.length})`}
            selected={filterMode === 'all'}
            onPress={() => setFilterMode('all')}
          />
          <CategoryChip
            label={`Unread (${unreadCount})`}
            selected={filterMode === 'unread'}
            onPress={() => setFilterMode('unread')}
          />
        </View>
        {unreadCount > 0 ? (
          <AppButton
            title="Mark all read"
            size="sm"
            variant="secondary"
            loading={markingAll}
            leftIcon={<CheckCheck size={14} color={colors.primary} />}
            onPress={() => markAllRead(allItems)}
          />
        ) : null}
      </View>

      {query.isLoading ? (
        <View style={{ padding: spacing.lg, gap: spacing.md }}>
          <LoadingSkeleton count={3} />
        </View>
      ) : query.isError ? (
        <View style={{ padding: spacing.lg }}>
          <ErrorState
            title="Could not load notifications"
            body={getFriendlyErrorMessage(query.error)}
            onRetry={() => query.refetch()}
          />
        </View>
      ) : (
        <FlatList
          data={visibleItems}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ padding: spacing.lg, gap: spacing.sm, paddingBottom: 40 }}
          refreshControl={
            <RefreshControl
              refreshing={query.isRefetching}
              onRefresh={() => {
                void query.refetch();
              }}
              tintColor={colors.primary}
            />
          }
          renderItem={({ item }) => {
            const isEmergency = item.type === 'emergency_alert';
            const isRead = item.readAt !== null;
            const iconColor = isEmergency ? colors.error : colors.primary;
            return (
              <Pressable
                onPress={() => handlePressItem(item)}
                style={[
                  styles.card,
                  shadows.subtle,
                  {
                    backgroundColor: isRead ? colors.surface : colors.primaryLight,
                    borderColor: isEmergency ? colors.error : colors.border,
                    borderRadius: radii.card,
                    padding: spacing.md,
                  },
                ]}
              >
                <View
                  style={[
                    styles.iconWrap,
                    {
                      backgroundColor: isRead ? colors.surfaceMuted : colors.surface,
                    },
                  ]}
                >
                  {renderTypeIcon(item.type, iconColor)}
                </View>

                <View style={{ flex: 1, minWidth: 0, marginLeft: spacing.md }}>
                  <View style={styles.cardHeader}>
                    <StatusPill
                      label={NOTIFICATION_TYPE_LABELS[item.type]}
                      tone={isEmergency ? 'error' : isRead ? 'neutral' : 'brand'}
                    />
                    <Text
                      style={[
                        typography.caption,
                        { color: colors.textSecondary, flexShrink: 1 },
                      ]}
                      numberOfLines={1}
                    >
                      {formatRelativeTime(item.createdAt)} · {formatIndianDateTime(item.createdAt)}
                    </Text>
                  </View>
                  <Text
                    style={[
                      typography.h3,
                      {
                        color: colors.textPrimary,
                        fontWeight: isRead ? '500' : '700',
                        marginTop: 6,
                      },
                    ]}
                  >
                    {item.title}
                  </Text>
                  <Text
                    style={[typography.bodySmall, { color: colors.textSecondary, marginTop: 2 }]}
                    numberOfLines={2}
                  >
                    {item.body}
                  </Text>
                </View>

                {!isRead ? (
                  <View style={[styles.unreadDot, { backgroundColor: colors.primary }]} />
                ) : null}
              </Pressable>
            );
          }}
          ListEmptyComponent={
            <EmptyState
              title={filterMode === 'unread' ? 'All caught up!' : 'No notifications yet'}
              body={
                filterMode === 'unread'
                  ? 'You have read all your recent neighbourhood notifications.'
                  : 'Likes, comments, new followers, local news alerts, and citizen report updates will appear here.'
              }
              icon={<Bell size={24} color={colors.primary} />}
              actionLabel={filterMode === 'unread' ? 'Show all notifications' : undefined}
              onAction={filterMode === 'unread' ? () => setFilterMode('all') : undefined}
            />
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  toolbar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    borderBottomWidth: 1,
  },
  chipRow: { flexDirection: 'row', gap: 8 },
  card: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderWidth: 1,
    overflow: 'hidden',
  },
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  cardHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  unreadDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
    marginLeft: 8,
    marginTop: 6,
  },
});
