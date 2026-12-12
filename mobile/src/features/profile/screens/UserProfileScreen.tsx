import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRoute, type RouteProp } from '@react-navigation/native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ErrorState,
  LoadingSkeleton,
  ProfileHeader,
  useTheme,
} from '../../../design-system';
import type { RootStackParamList } from '../../../navigation/types';
import { invalidateOnFollowChanged } from '../../../cache/cacheInvalidation';
import { CACHE_POLICIES } from '../../../cache/cachePolicies';
import { queryKeys } from '../../../cache/queryKeys';
import { getFriendlyErrorMessage } from '../../../services/errorHandler';
import { useAuth } from '../../auth/context/AuthContext';
import { AuthorPostsSection } from '../../feed/components/AuthorPostsSection';
import { useUserPublicProfileQuery } from '../../feed/hooks/usePostFeed';
import {
  isFollowingUser,
  toggleFollowUser,
} from '../services/profileService';

export function UserProfileScreen(): React.JSX.Element {
  const { colors, spacing } = useTheme();
  const insets = useSafeAreaInsets();
  const route = useRoute<RouteProp<RootStackParamList, 'UserProfile'>>();
  const queryClient = useQueryClient();
  const { profile: myProfile, guardAction } = useAuth();
  const { userId } = route.params;

  const userQuery = useUserPublicProfileQuery(userId);

  const followingQuery = useQuery({
    queryKey: queryKeys.profiles.followingState(myProfile?.id, userId),
    staleTime: CACHE_POLICIES.profile.staleTime,
    queryFn: () => isFollowingUser(myProfile!.id, userId),
    enabled: Boolean(myProfile?.id) && myProfile?.id !== userId,
  });

  const followMutation = useMutation({
    mutationFn: async () => {
      if (!myProfile || !userQuery.data) return false;
      return toggleFollowUser({
        me: myProfile,
        target: userQuery.data,
        currentlyFollowing: Boolean(followingQuery.data),
      });
    },
    onSuccess: () => {
      if (myProfile) {
        invalidateOnFollowChanged(queryClient, myProfile.id, userId);
      }
    },
  });

  if (userQuery.isLoading) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background, padding: spacing.lg }]}>
        <LoadingSkeleton count={2} />
      </View>
    );
  }

  if (userQuery.error || !userQuery.data) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background, padding: spacing.lg }]}>
        <ErrorState
          body={getFriendlyErrorMessage(userQuery.error, 'Neighbour profile not found.')}
          onRetry={() => userQuery.refetch()}
        />
      </View>
    );
  }

  const isSelf = myProfile?.id === userQuery.data.id;

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={{ paddingBottom: insets.bottom + spacing.xxxl }}
    >
      <ProfileHeader
        user={userQuery.data}
        isSelf={isSelf}
        isFollowing={Boolean(followingQuery.data)}
        onPressPrimaryAction={
          isSelf
            ? undefined
            : () => {
                if (!guardAction('follow_user', 'UserProfile')) return;
                followMutation.mutate();
              }
        }
      />

      <View style={{ padding: spacing.lg }}>
        <AuthorPostsSection userId={userQuery.data.id} isSelf={isSelf} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});
