import type {
  NotificationItem,
  NotificationPreferences,
  NotificationType,
} from '../../../shared';

export interface NotificationPrefOption {
  key: keyof NotificationPreferences;
  title: string;
  subtitle: string;
}

export const NOTIFICATION_PREF_OPTIONS: readonly NotificationPrefOption[] = [
  {
    key: 'pushEnabled',
    title: 'Push notifications (Master toggle)',
    subtitle: 'Enable Android push notifications for subscribed community activity',
  },
  {
    key: 'emergencyAlerts',
    title: 'Local Emergency Alerts (Priority)',
    subtitle: 'High-priority civic and public-safety alerts for your Goa localities',
  },
  {
    key: 'localNews',
    title: 'Verified Local News',
    subtitle: 'Important verified local and Goa-wide stories (throttled digest)',
  },
  {
    key: 'citizenReportUpdates',
    title: 'Citizen Report Status Updates',
    subtitle: 'When reports you filed or follow move from Submitted to Verified or Resolved',
  },
  {
    key: 'localityPosts',
    title: 'Followed Locality Highlights',
    subtitle: 'Throttled highlights from your home and followed villages/talukas',
  },
  {
    key: 'postComments',
    title: 'Comments on your posts',
    subtitle: 'When a neighbour replies to a post you shared',
  },
  {
    key: 'commentReplies',
    title: 'Replies to your comments',
    subtitle: 'Direct replies in community discussions',
  },
  {
    key: 'postLikes',
    title: 'Post likes',
    subtitle: 'Appreciation on your posts',
  },
  {
    key: 'newFollowers',
    title: 'New followers',
    subtitle: 'When neighbours follow your public profile',
  },
  {
    key: 'eventReminders',
    title: 'Event reminders (Phase 2)',
    subtitle: 'Reminders for RSVPed local events',
  },
  {
    key: 'groupActivity',
    title: 'Group activity (Phase 2)',
    subtitle: 'Updates from groups you join',
  },
  {
    key: 'marketplaceInquiries',
    title: 'Marketplace messages & enquiries',
    subtitle: 'Direct messages about items you buy or sell in Goa',
  },
];

export const NOTIFICATION_TYPE_LABELS: Record<NotificationType, string> = {
  post_like: 'Post Like',
  post_comment: 'New Comment',
  comment_reply: 'Comment Reply',
  new_follower: 'New Follower',
  locality_post: 'Locality Highlight',
  local_news: 'Local News',
  emergency_alert: 'Emergency Alert',
  citizen_report_update: 'Citizen Report Update',
  verification_update: 'Account Verification',
  event_reminder: 'Event Reminder',
  group_activity: 'Group Activity',
  marketplace_inquiry: 'Marketplace Message',
};

export type NotificationRouteTarget =
  | { screen: 'PostDetail'; params: { postId: string; commentId?: string } }
  | { screen: 'NewsDetail'; params: { newsId: string } }
  | { screen: 'CitizenReportDetail'; params: { reportId: string } }
  | { screen: 'UserProfile'; params: { userId: string } }
  | { screen: 'MarketplaceListingDetail'; params: { listingId: string } }
  | { screen: 'Events' }
  | { screen: 'VerificationRequest' }
  | { screen: 'MainTabs'; params: { screen: 'ExploreTab' } }
  | { screen: 'Notifications' };

export function resolveNotificationRoute(
  item: Pick<NotificationItem, 'type' | 'targetType' | 'targetId' | 'commentId'>
): NotificationRouteTarget {
  switch (item.targetType) {
    case 'post':
      return item.targetId
        ? {
            screen: 'PostDetail',
            params: {
              postId: item.targetId,
              ...(item.commentId ? { commentId: item.commentId } : {}),
            },
          }
        : { screen: 'Notifications' };
    case 'news':
      return item.targetId
        ? { screen: 'NewsDetail', params: { newsId: item.targetId } }
        : { screen: 'Notifications' };
    case 'citizenReport':
      return item.targetId
        ? { screen: 'CitizenReportDetail', params: { reportId: item.targetId } }
        : { screen: 'Notifications' };
    case 'user':
      return item.targetId
        ? { screen: 'UserProfile', params: { userId: item.targetId } }
        : { screen: 'Notifications' };
    case 'marketplace':
      return item.targetId
        ? { screen: 'MarketplaceListingDetail', params: { listingId: item.targetId } }
        : { screen: 'Notifications' };
    case 'event':
      return { screen: 'Events' };
    case 'verification':
      return { screen: 'VerificationRequest' };
    case 'alert':
      return { screen: 'MainTabs', params: { screen: 'ExploreTab' } };
    default:
      if (item.type === 'emergency_alert') {
        return { screen: 'MainTabs', params: { screen: 'ExploreTab' } };
      }
      if (item.type === 'event_reminder') {
        return { screen: 'Events' };
      }
      return { screen: 'Notifications' };
  }
}

export function parseDeepLinkDataToRoute(
  rawData: Record<string, unknown> | undefined
): NotificationRouteTarget {
  if (!rawData) return { screen: 'Notifications' };
  const targetType = typeof rawData.targetType === 'string' ? rawData.targetType : '';
  const targetId = typeof rawData.targetId === 'string' ? rawData.targetId : '';
  const commentId = typeof rawData.commentId === 'string' ? rawData.commentId : undefined;
  const type = (
    typeof rawData.type === 'string' ? rawData.type : 'locality_post'
  ) as NotificationType;

  if (targetType && targetId) {
    return resolveNotificationRoute({
      type,
      targetType: targetType as NotificationItem['targetType'],
      targetId,
      ...(commentId ? { commentId } : {}),
    });
  }

  const url = typeof rawData.url === 'string' ? rawData.url : '';
  if (url) {
    const [pathOnly, queryString] = url.split('?');
    const clean = (pathOnly ?? '')
      .replace(/^goaconnect:\/\//, '')
      .replace(/^https?:\/\/[^/]+\//, '');
    const parts = clean.split('/').filter(Boolean);
    const parsedCommentId = queryString
      ? new URLSearchParams(queryString).get('commentId') || undefined
      : undefined;
    if (parts[0] === 'posts' && parts[1]) {
      return {
        screen: 'PostDetail',
        params: {
          postId: parts[1],
          ...(parsedCommentId ? { commentId: parsedCommentId } : {}),
        },
      };
    }
    if (parts[0] === 'news' && parts[1]) {
      return { screen: 'NewsDetail', params: { newsId: parts[1] } };
    }
    if (parts[0] === 'reports' && parts[1]) {
      return { screen: 'CitizenReportDetail', params: { reportId: parts[1] } };
    }
    if (parts[0] === 'marketplace' && parts[1] === 'listing' && parts[2]) {
      return { screen: 'MarketplaceListingDetail', params: { listingId: parts[2] } };
    }
    if (parts[0] === 'events') {
      return { screen: 'Events' };
    }
    if (parts[0] === 'users' && parts[1]) {
      return { screen: 'UserProfile', params: { userId: parts[1] } };
    }
  }

  return { screen: 'Notifications' };
}

export function countUnreadNotifications(
  items: readonly Pick<NotificationItem, 'readAt'>[]
): number {
  let count = 0;
  for (const item of items) {
    if (item.readAt === null) count += 1;
  }
  return count;
}
