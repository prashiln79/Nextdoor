import type { LinkingOptions } from '@react-navigation/native';
import type { RootStackParamList } from './types';

export const APP_LINKING_CONFIG: LinkingOptions<RootStackParamList> = {
  prefixes: ['goaconnect://', 'https://goaconnect.app'],
  config: {
    screens: {
      MainTabs: {
        screens: {
          HomeTab: 'home',
          NewsTab: 'news',
          ExploreTab: 'explore',
          MarketplaceTab: 'marketplace',
          ProfileTab: 'profile',
        },
      },
      Notifications: 'notifications',
      MessagesCenter: 'messages',
      Search: 'search',
      PostDetail: 'posts/:postId',
      NewsDetail: 'news/:newsId',
      CitizenReportDetail: 'reports/:reportId',
      BusinessDetail: 'local-faves/:businessId',
      PublicAgencies: 'public-agencies',
      Events: 'events',
      Groups: 'groups',
      MarketplaceListingDetail: 'marketplace/listing/:listingId',
      UserProfile: 'users/:userId',
      CreatePost: 'create/post',
      CreateCitizenReport: 'create/report',
      PrivacyPolicy: 'privacy-policy',
    },
  },
};
