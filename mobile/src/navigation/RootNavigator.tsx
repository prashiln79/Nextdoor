import React, { useCallback } from 'react';
import { ActivityIndicator, Platform, Pressable, View } from 'react-native';
import { ArrowLeft } from 'lucide-react-native';
import {
  DefaultTheme,
  NavigationContainer,
  useNavigationContainerRef,
  type Theme as NavigationTheme,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useTheme } from '../design-system';
import { useAuth } from '../features/auth/context/AuthContext';
import { AccountUpgradePromptModal } from '../features/auth/components/AccountUpgradePromptModal';
import {
  ForgotPasswordScreen,
  SuspendedAccountScreen,
} from '../features/auth/screens/ForgotPasswordScreen';
import { LoginScreen } from '../features/auth/screens/LoginScreen';
import { RegisterScreen } from '../features/auth/screens/RegisterScreen';
import { WelcomeScreen } from '../features/auth/screens/WelcomeScreen';
import { CreatePostScreen } from '../features/feed/screens/CreatePostScreen';
import { PostDetailScreen } from '../features/feed/screens/PostDetailScreen';
import { LocalityPrivacyAndFollowScreen } from '../features/onboarding/screens/LocalityPrivacyAndFollowScreen';
import { NameAndAvatarScreen } from '../features/onboarding/screens/NameAndAvatarScreen';
import { SelectLocalityHierarchyScreen } from '../features/onboarding/screens/SelectLocalityHierarchyScreen';
import { NewsDetailScreen } from '../features/news/screens/NewsDetailScreen';
import { PublisherProfileScreen } from '../features/news/screens/PublisherProfileScreen';
import { useFcmNotificationWiring } from '../features/notifications/hooks/useNotifications';
import { NotificationsScreen } from '../features/notifications/screens/NotificationsScreen';
import type { NotificationRouteTarget } from '../features/notifications/services/notificationHelpers';
import { CitizenReportDetailScreen } from '../features/reports/screens/CitizenReportDetailScreen';
import { CreateCitizenReportScreen } from '../features/reports/screens/CreateCitizenReportScreen';
import { BusinessesScreen } from '../features/explore/screens/BusinessesScreen';
import { BusinessDetailScreen } from '../features/explore/screens/BusinessDetailScreen';
import { EventsScreen } from '../features/explore/screens/EventsScreen';
import { GroupsScreen } from '../features/explore/screens/GroupsScreen';
import { GroupDetailScreen } from '../features/explore/screens/GroupDetailScreen';
import { PublicAgenciesScreen } from '../features/explore/screens/PublicAgenciesScreen';
import { MarketplaceListingDetailScreen } from '../features/marketplace/screens/MarketplaceListingDetailScreen';
import { MessagesCenterScreen } from '../features/marketplace/screens/MessagesCenterScreen';
import { SearchScreen } from '../features/search/SearchScreen';
import { AccountUpgradeScreen } from '../features/profile/screens/AccountUpgradeScreen';
import { EditProfileScreen } from '../features/profile/screens/EditProfileScreen';
import { PrivacyPolicyScreen } from '../features/profile/screens/PrivacyPolicyScreen';
import { ReportAppIssueScreen } from '../features/profile/screens/ReportAppIssueScreen';
import { SettingsAndPrivacyScreen } from '../features/profile/screens/SettingsAndPrivacyScreen';
import { UserProfileScreen } from '../features/profile/screens/UserProfileScreen';
import { VerificationRequestScreen } from '../features/profile/screens/VerificationRequestScreen';
import { APP_LINKING_CONFIG } from './linking';
import { MainTabNavigator } from './MainTabNavigator';
import type {
  AuthStackParamList,
  OnboardingStackParamList,
  RootStackParamList,
} from './types';

const AuthStack = createNativeStackNavigator<AuthStackParamList>();
const OnboardingStack = createNativeStackNavigator<OnboardingStackParamList>();
const RootStack = createNativeStackNavigator<RootStackParamList>();

function AuthNavigator(): React.JSX.Element {
  const { colors } = useTheme();
  return (
    <AuthStack.Navigator
      screenOptions={{
        headerStyle: { backgroundColor: colors.surface },
        headerTintColor: colors.textPrimary,
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      <AuthStack.Screen
        name="Welcome"
        component={WelcomeScreen}
        options={{ headerShown: false }}
      />
      <AuthStack.Screen name="Login" component={LoginScreen} options={{ title: 'Sign in' }} />
      <AuthStack.Screen
        name="Register"
        component={RegisterScreen}
        options={{ title: 'Create account' }}
      />
      <AuthStack.Screen
        name="ForgotPassword"
        component={ForgotPasswordScreen}
        options={{ title: 'Reset password' }}
      />
    </AuthStack.Navigator>
  );
}

function OnboardingNavigator(): React.JSX.Element {
  const { colors } = useTheme();
  return (
    <OnboardingStack.Navigator
      screenOptions={{
        headerStyle: { backgroundColor: colors.surface },
        headerTintColor: colors.textPrimary,
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      <OnboardingStack.Screen
        name="NameAndAvatar"
        component={NameAndAvatarScreen}
        options={{ title: 'Your Profile' }}
      />
      <OnboardingStack.Screen
        name="SelectLocalityHierarchy"
        component={SelectLocalityHierarchyScreen}
        options={{ title: 'Home Locality' }}
      />
      <OnboardingStack.Screen
        name="LocalityPrivacyAndFollow"
        component={LocalityPrivacyAndFollowScreen}
        options={{ title: 'Privacy & Follow' }}
      />
    </OnboardingStack.Navigator>
  );
}

export function RootNavigator(): React.JSX.Element {
  const { isDark, colors } = useTheme();
  const { status, logout } = useAuth();
  const navigationRef = useNavigationContainerRef<RootStackParamList>();

  const handleNotificationNavigation = useCallback(
    (target: NotificationRouteTarget) => {
      if (!navigationRef.isReady()) return;
      switch (target.screen) {
        case 'PostDetail':
          navigationRef.navigate('PostDetail', target.params);
          break;
        case 'NewsDetail':
          navigationRef.navigate('NewsDetail', target.params);
          break;
        case 'CitizenReportDetail':
          navigationRef.navigate('CitizenReportDetail', target.params);
          break;
        case 'UserProfile':
          navigationRef.navigate('UserProfile', target.params);
          break;
        case 'VerificationRequest':
          navigationRef.navigate('VerificationRequest');
          break;
        case 'MainTabs':
          navigationRef.navigate('MainTabs', target.params);
          break;
        case 'MarketplaceListingDetail':
          navigationRef.navigate('MarketplaceListingDetail', target.params);
          break;
        case 'Events':
          navigationRef.navigate('Events');
          break;
        case 'Notifications':
          navigationRef.navigate('Notifications');
          break;
      }
    },
    [navigationRef]
  );

  useFcmNotificationWiring(handleNotificationNavigation);

  const navTheme: NavigationTheme = {
    ...DefaultTheme,
    dark: isDark,
    colors: {
      ...DefaultTheme.colors,
      primary: colors.primary,
      background: colors.background,
      card: colors.surface,
      text: colors.textPrimary,
      border: colors.border,
      notification: colors.error,
    },
  };

  if (status === 'initializing') {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: colors.background,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <NavigationContainer
      ref={navigationRef}
      theme={navTheme}
      linking={status === 'authenticated' ? APP_LINKING_CONFIG : undefined}
    >
      {status === 'unauthenticated' ? (
        <AuthNavigator />
      ) : status === 'needs_onboarding' ? (
        <OnboardingNavigator />
      ) : status === 'suspended' ? (
        <SuspendedAccountScreen onSignOut={logout} />
      ) : (
        <RootStack.Navigator
          screenOptions={({ navigation }) => ({
            headerStyle: { backgroundColor: colors.surface },
            headerTintColor: colors.textPrimary,
            headerShadowVisible: false,
            headerBackVisible: false,
            headerLeft: () => (
              <Pressable
                onPress={() =>
                  navigation.canGoBack()
                    ? navigation.goBack()
                    : navigation.navigate('MainTabs')
                }
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Back"
                style={{
                  width: 40,
                  height: 40,
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginLeft: Platform.OS === 'web' ? 8 : -4,
                  marginRight: 6,
                }}
              >
                <ArrowLeft size={22} color={colors.textPrimary} />
              </Pressable>
            ),
            contentStyle: { backgroundColor: colors.background },
          })}
        >
          <RootStack.Screen
            name="MainTabs"
            component={MainTabNavigator}
            options={{ headerShown: false }}
          />
          <RootStack.Screen name="Search" component={SearchScreen} options={{ title: 'Search' }} />
          <RootStack.Screen name="Groups" component={GroupsScreen} options={{ title: 'Neighbourhood Groups' }} />
          <RootStack.Screen name="GroupDetail" component={GroupDetailScreen} options={{ title: 'Group Details' }} />
          <RootStack.Screen name="Events" component={EventsScreen} options={{ title: 'Local Events' }} />
          <RootStack.Screen name="Businesses" component={BusinessesScreen} options={{ title: 'Local Faves' }} />
          <RootStack.Screen name="PublicAgencies" component={PublicAgenciesScreen} options={{ title: 'Public Agencies' }} />
          <RootStack.Screen name="BusinessDetail" component={BusinessDetailScreen} options={{ title: 'Business Details' }} />
          <RootStack.Screen
            name="MarketplaceListingDetail"
            component={MarketplaceListingDetailScreen}
            options={{ title: 'Listing Details' }}
          />
          <RootStack.Screen
            name="Notifications"
            component={NotificationsScreen}
            options={{ title: 'Notifications' }}
          />
          <RootStack.Screen
            name="MessagesCenter"
            component={MessagesCenterScreen}
            options={{ title: 'Messages Center' }}
          />
          <RootStack.Screen
            name="CreatePost"
            component={CreatePostScreen}
            options={{ title: 'Create post', presentation: 'modal' }}
          />
          <RootStack.Screen
            name="CreateCitizenReport"
            component={CreateCitizenReportScreen}
            options={{ title: 'Report local issue', presentation: 'modal' }}
          />
          <RootStack.Screen
            name="PostDetail"
            component={PostDetailScreen}
            options={{ title: 'Post' }}
          />
          <RootStack.Screen
            name="NewsDetail"
            component={NewsDetailScreen}
            options={{ title: 'Local News' }}
          />
          <RootStack.Screen
            name="PublisherProfile"
            component={PublisherProfileScreen}
            options={{ title: 'Publisher Profile' }}
          />
          <RootStack.Screen
            name="CitizenReportDetail"
            component={CitizenReportDetailScreen}
            options={{ title: 'Citizen Report' }}
          />
          <RootStack.Screen
            name="UserProfile"
            component={UserProfileScreen}
            options={{ title: 'Neighbour Profile' }}
          />
          <RootStack.Screen
            name="EditProfile"
            component={EditProfileScreen}
            options={{ title: 'Edit profile' }}
          />
          <RootStack.Screen
            name="VerificationRequest"
            component={VerificationRequestScreen}
            options={{ title: 'Resident Verification' }}
          />
          <RootStack.Screen
            name="SettingsAndPrivacy"
            component={SettingsAndPrivacyScreen}
            options={{ title: 'Settings & Privacy' }}
          />
          <RootStack.Screen
            name="ReportAppIssue"
            component={ReportAppIssueScreen}
            options={{ title: 'Report App Issue' }}
          />
          <RootStack.Screen
            name="PrivacyPolicy"
            component={PrivacyPolicyScreen}
            options={{ title: 'Privacy Policy' }}
          />
          <RootStack.Screen
            name="AccountUpgrade"
            component={AccountUpgradeScreen}
            options={{ title: 'Account & Upgrade' }}
          />
        </RootStack.Navigator>
      )}
      {status === 'authenticated' ? <AccountUpgradePromptModal /> : null}
    </NavigationContainer>
  );
}
