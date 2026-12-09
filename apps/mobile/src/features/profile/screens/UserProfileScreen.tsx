import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useRoute, type RouteProp } from '@react-navigation/native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  ProfileHeader,
  useTheme,
} from '../../../design-system';
import type { RootStackParamList } from '../../../navigation/types';
import { getFriendlyErrorMessage } from '../../../services/errorHandler';
import { useAuth } from '../../auth/context/AuthContext';
import {
  fetchUserPublicProfile,
  isFollowingUser,
  toggleFollowUser,
} from '../services/profileService';

export function UserProfileScreen(): React.JSX.Element {
  const { colors, spacing } = useTheme();
  const route = useRoute<RouteProp<RootStackParamList, 'UserProfile'>>();
  const queryClient = useQueryClient();
  const { profile: myProfile } = useAuth();
  const { userId } = route.params;

  const userQuery = useQuery({
    queryKey: ['userPublic', userId],
    queryFn: () => fetchUserPublicProfile(userId),
  });

  const followingQuery = useQuery({
    queryKey: ['isFollowing', myProfile?.id, userId],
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
      queryClient.invalidateQueries({ queryKey: ['userPublic', userId] });
      queryClient.invalidateQueries({
        queryKey: ['isFollowing', myProfile?.id, userId],
      });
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
      contentContainerStyle={{ paddingBottom: spacing.xxxl }}
    >
      <ProfileHeader
        user={userQuery.data}
        isSelf={isSelf}
        isFollowing={Boolean(followingQuery.data)}
        onPressPrimaryAction={
          isSelf ? undefined : () => followMutation.mutate()
        }
      />

      <View style={{ padding: spacing.lg }}>
        <EmptyState
          title="Public posts"
          body="Public posts from this neighbour appear here once Step 5 is connected."
        />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});
