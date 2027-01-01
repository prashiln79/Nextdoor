import React, { useState } from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { useNavigation } from '@react-navigation/native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { invalidateOnLocalityChanged } from '../cache/cacheInvalidation';
import { useFeatureFlags } from '../config/useFeatureFlags';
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
import { trackGuestActivityIfApplicable } from '../features/auth/services/guestAccessService';
import { HomeScreen } from '../features/feed/HomeScreen';
import { MarketplaceScreen } from '../features/marketplace/MarketplaceScreen';
import { fetchMarketplaceInquiriesMobile } from '../features/marketplace/services/marketplaceService';
import { NewsScreen } from '../features/news/NewsScreen';
import { ProfileScreen } from '../features/profile/ProfileScreen';
import { useUnreadNotificationsCount } from '../features/notifications/hooks/useNotifications';
import { useLocalityStore } from '../store/localityStore';
import { useMessagesReadStore } from '../store/messagesReadStore';
import type { MainTabParamList } from './types';

const Tab = createBottomTabNavigator<MainTabParamList>();

export function MainTabNavigator(): React.JSX.Element {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const queryClient = useQueryClient();
  const { profile, accountState, isGuest, guestConfig, guardAction } = useAuth();

  const homeLocality = useLocalityStore((s) => s.homeLocality);
  const unreadNotificationsCount = useUnreadNotificationsCount();
  const inquiriesQuery = useQuery({
    queryKey: ['marketplaceInquiries', profile?.id ?? 'guest'],
    enabled: Boolean(profile?.id) && !isGuest,
    staleTime: 60_000,
    queryFn: () => fetchMarketplaceInquiriesMobile(profile!.id),
  });
  const seenByInquiryId = useMessagesReadStore((s) => s.seenByInquiryId);
  const unreadMessagesCount = (inquiriesQuery.data ?? []).filter((inq) => {
    if (inq.status !== 'open') return false;
    const lastActivity = inq.updatedAt ?? inq.createdAt ?? 0;
    const lastSeen = seenByInquiryId[inq.id] ?? 0;
    return lastActivity > lastSeen;
  }).length;
  const activeLocality = useLocalityStore((s) => s.activeLocality);
  const followedLocalities = useLocalityStore((s) => s.followedLocalities);
  const setActiveLocality = useLocalityStore((s) => s.setActiveLocality);
  const toggleFollowLocality = useLocalityStore((s) => s.toggleFollowLocality);

  const [localitySheetOpen, setLocalitySheetOpen] = useState(false);
  const [createSheetOpen, setCreateSheetOpen] = useState(false);
  const [phase2NoticeVisible, setPhase2NoticeVisible] = useState(false);
  const featureFlags = useFeatureFlags();

  const handleCreateAction = (kind: CreateActionKind) => {
    switch (kind) {
      case 'post':
        if (!guardAction('create_post', 'MainTabs')) return;
        navigation.navigate('CreatePost', { initialType: 'text' });
        break;
      case 'question':
        if (!guardAction('create_post', 'MainTabs')) return;
        navigation.navigate('CreatePost', { initialType: 'question' });
        break;
      case 'photo':
        if (!guardAction('upload_media', 'MainTabs')) return;
        navigation.navigate('CreatePost', { initialType: 'photo', openPicker: true });
        break;
      case 'issue':
        if (!guardAction('create_citizen_report', 'MainTabs')) return;
        navigation.navigate('CreateCitizenReport');
        break;
      case 'event':
        if (featureFlags.eventsEnabled) {
          navigation.navigate('Events');
          return;
        }
        if (!guardAction('create_event_or_group', 'MainTabs')) return;
        setPhase2NoticeVisible(true);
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
              unreadMessagesCount={unreadMessagesCount}
              userName={profile?.displayName ?? 'Neighbour'}
              userAvatarUrl={profile?.avatarUrl ?? null}
              onPressLocality={() => setLocalitySheetOpen(true)}
              onPressSearch={() => navigation.navigate('Search')}
              onPressMessages={() => navigation.navigate('MessagesCenter')}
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
          if (!guardAction('select_locality', 'LocalitySelector')) return;
          setActiveLocality(loc);
          trackGuestActivityIfApplicable({
            accountState,
            activityType: 'select_locality',
            localityId: loc.id,
          });
          invalidateOnLocalityChanged(queryClient, loc.id);
        }}
        onToggleFollowLocality={(loc) => {
          if (!guardAction('follow_locality', 'LocalitySelector')) return;
          const alreadyFollowed = followedLocalities.some((f) => f.id === loc.id);
          if (isGuest && !alreadyFollowed && followedLocalities.length >= guestConfig.maxGuestFollowedLocalities) {
            guardAction('join_locality', 'LocalitySelector');
            return;
          }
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
