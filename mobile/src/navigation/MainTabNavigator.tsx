import React, { useEffect, useState } from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { useNavigation } from '@react-navigation/native';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { invalidateOnLocalityChanged } from '../cache/cacheInvalidation';
import {
  getCachedFeatureFlags,
  refreshRemoteConfigFlags,
  type AppFeatureFlags,
} from '../config/remoteConfig';
import {
  AppHeader,
  BottomTabBar,
  ConfirmDialog,
  CreateActionSheet,
  LocalitySelector,
  type CreateActionKind,
} from '../design-system';
import { ExploreScreen } from '../features/explore/ExploreScreen';
import { useAuth } from '../features/auth/context/AuthContext';
import { HomeScreen } from '../features/feed/HomeScreen';
import { MarketplaceScreen } from '../features/marketplace/MarketplaceScreen';
import { NewsScreen } from '../features/news/NewsScreen';
import { ProfileScreen } from '../features/profile/ProfileScreen';
import { useUnreadNotificationsCount } from '../features/notifications/hooks/useNotifications';
import { useLocalityStore } from '../store/localityStore';
import type { MainTabParamList } from './types';

const Tab = createBottomTabNavigator<MainTabParamList>();

export function MainTabNavigator(): React.JSX.Element {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const queryClient = useQueryClient();
  const { profile } = useAuth();

  const homeLocality = useLocalityStore((s) => s.homeLocality);
  const unreadNotificationsCount = useUnreadNotificationsCount();
  const activeLocality = useLocalityStore((s) => s.activeLocality);
  const followedLocalities = useLocalityStore((s) => s.followedLocalities);
  const setActiveLocality = useLocalityStore((s) => s.setActiveLocality);
  const toggleFollowLocality = useLocalityStore((s) => s.toggleFollowLocality);

  const [localitySheetOpen, setLocalitySheetOpen] = useState(false);
  const [createSheetOpen, setCreateSheetOpen] = useState(false);
  const [phase2NoticeVisible, setPhase2NoticeVisible] = useState(false);
  const [featureFlags, setFeatureFlags] = useState<AppFeatureFlags>(() =>
    getCachedFeatureFlags()
  );

  useEffect(() => {
    refreshRemoteConfigFlags()
      .then((flags) => setFeatureFlags(flags))
      .catch(() => undefined);
  }, []);

  const handleCreateAction = (kind: CreateActionKind) => {
    switch (kind) {
      case 'post':
        navigation.navigate('CreatePost', { initialType: 'text' });
        break;
      case 'question':
        navigation.navigate('CreatePost', { initialType: 'question' });
        break;
      case 'photo':
        navigation.navigate('CreatePost', { initialType: 'photo', openPicker: true });
        break;
      case 'issue':
        navigation.navigate('CreateCitizenReport');
        break;
      case 'event':
        if (!featureFlags.eventsEnabled) {
          setPhase2NoticeVisible(true);
        }
        break;
    }
  };

  return (
    <>
      <Tab.Navigator
        initialRouteName="HomeTab"
        screenOptions={{
          header: () => (
            <AppHeader
              localityName={activeLocality.name}
              unreadNotificationsCount={unreadNotificationsCount}
              userName={profile?.displayName ?? 'Neighbour'}
              userAvatarUrl={profile?.avatarUrl ?? null}
              onPressLocality={() => setLocalitySheetOpen(true)}
              onPressSearch={() => navigation.navigate('Search')}
              onPressNotifications={() => navigation.navigate('Notifications')}
              onPressAvatar={() =>
                navigation.navigate('MainTabs', { screen: 'ProfileTab' })
              }
            />
          ),
        }}
        tabBar={(props) => (
          <BottomTabBar
            {...props}
            onPressCreate={() => setCreateSheetOpen(true)}
          />
        )}
      >
        <Tab.Screen
          name="HomeTab"
          options={{ tabBarLabel: t('tabs.home') }}
        >
          {() => <HomeScreen onOpenCreate={() => setCreateSheetOpen(true)} />}
        </Tab.Screen>
        <Tab.Screen
          name="NewsTab"
          component={NewsScreen}
          options={{ tabBarLabel: t('tabs.news') }}
        />
        <Tab.Screen
          name="ExploreTab"
          options={{ tabBarLabel: t('tabs.explore') }}
        >
          {() => (
            <ExploreScreen
              onOpenLocalityPicker={() => setLocalitySheetOpen(true)}
            />
          )}
        </Tab.Screen>
        <Tab.Screen
          name="MarketplaceTab"
          options={{ tabBarLabel: t('tabs.marketplace') }}
        >
          {() => (
            <MarketplaceScreen
              marketplaceEnabled={featureFlags.marketplaceEnabled}
            />
          )}
        </Tab.Screen>
        <Tab.Screen
          name="ProfileTab"
          component={ProfileScreen}
          options={{ tabBarLabel: t('tabs.profile') }}
        />
      </Tab.Navigator>

      <LocalitySelector
        visible={localitySheetOpen}
        onClose={() => setLocalitySheetOpen(false)}
        activeLocality={activeLocality}
        homeLocality={homeLocality}
        followedLocalities={followedLocalities}
        onSelectLocality={(loc) => {
          setActiveLocality(loc);
          invalidateOnLocalityChanged(queryClient, loc.id);
        }}
        onToggleFollowLocality={(loc) => {
          toggleFollowLocality(loc);
          invalidateOnLocalityChanged(queryClient, loc.id);
        }}
      />

      <CreateActionSheet
        visible={createSheetOpen}
        localityName={activeLocality.name}
        eventsEnabled={featureFlags.eventsEnabled}
        onClose={() => setCreateSheetOpen(false)}
        onSelectAction={handleCreateAction}
      />

      <ConfirmDialog
        visible={phase2NoticeVisible}
        title="Events launch in Phase 2"
        body="Event creation and RSVPs are scheduled for Phase 2 once community posting and civic reports are live."
        confirmLabel="Got it"
        cancelLabel="Close"
        onConfirm={() => setPhase2NoticeVisible(false)}
        onCancel={() => setPhase2NoticeVisible(false)}
      />
    </>
  );
}
