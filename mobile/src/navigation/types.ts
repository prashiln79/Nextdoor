import type { NavigatorScreenParams } from '@react-navigation/native';
import type { Group, Locality, LocalitySnapshot, PostType, RestrictedActionKind } from "../shared";
import type { AccountConflictInfo } from '../features/auth/services/accountUpgradeHelpers';

export type AuthStackParamList = {
  Welcome: undefined;
  Login: undefined;
  Register: undefined;
  ForgotPassword: undefined;
};

export type OnboardingStackParamList = {
  NameAndAvatar: undefined;
  SelectLocalityHierarchy: {
    displayName: string;
    bio: string;
    avatarUrl: string | null;
  };
  LocalityPrivacyAndFollow: {
    displayName: string;
    bio: string;
    avatarUrl: string | null;
    homeLocality: Locality;
    homeLocalitySnapshot: LocalitySnapshot;
    nearbySuggestions: Locality[];
  };
};

export type MainTabParamList = {
  HomeTab: undefined;
  NewsTab: undefined;
  ExploreTab: undefined;
  MarketplaceTab: undefined;
  ProfileTab: undefined;
};

export type RootStackParamList = {
  MainTabs: NavigatorScreenParams<MainTabParamList> | undefined;
  Search: undefined;
  Notifications: undefined;
  MessagesCenter: { inquiryId?: string; listingId?: string } | undefined;
  CreatePost: { initialType?: PostType; openPicker?: boolean; editPostId?: string } | undefined;
  CreateCitizenReport: undefined;
  PostDetail: { postId: string; commentId?: string };
  NewsDetail: { newsId: string };
  PublisherProfile: {
    publisherId: string;
    publisherName?: string;
    logoUrl?: string | null;
    isVerified?: boolean;
  };
  CitizenReportDetail: { reportId: string };
  UserProfile: { userId: string };
  EditProfile: undefined;
  VerificationRequest: undefined;
  SettingsAndPrivacy: undefined;
  ReportAppIssue: undefined;
  PrivacyPolicy: undefined;
  Groups: undefined;
  GroupDetail: { groupId: string; initialGroup?: Group };
  Events: undefined;
  Businesses: undefined;
  PublicAgencies: undefined;
  BusinessDetail: { businessId: string };
  MarketplaceListingDetail: { listingId: string; inquiryId?: string };
  AccountUpgrade:
    | {
        focusMode?: 'google' | 'email';
        sourceAction?: RestrictedActionKind;
        sourceScreen?: string;
        initialConflict?: AccountConflictInfo;
      }
    | undefined;
};

declare global {
  namespace ReactNavigation {
    interface RootParamList extends RootStackParamList {}
  }
}
