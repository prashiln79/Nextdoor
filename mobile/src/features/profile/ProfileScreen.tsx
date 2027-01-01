import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { useQuery } from '@tanstack/react-query';
import {
  Bookmark,
  Bug,
  ChevronRight,
  Settings,
  ShieldCheck,
  UserPlus,
} from 'lucide-react-native';
import {
  CategoryChip,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  ProfileHeader,
  StatusPill,
  useTheme,
} from '../../design-system';
import { CACHE_POLICIES } from '../../cache/cachePolicies';
import { queryKeys } from '../../cache/queryKeys';
import { useLocalityStore } from '../../store/localityStore';
import { useAuth } from '../auth/context/AuthContext';
import { AuthorPostsSection } from '../feed/components/AuthorPostsSection';
import { fetchUserBookmarks } from './services/profileService';

type ProfileTab = 'posts' | 'reports' | 'bookmarks';

export function ProfileScreen(): React.JSX.Element {
  const { colors, radii, shadows, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const { firebaseUser, profile, privateProfile, accountState, isGuest, guardAction } = useAuth();
  const followedLocalities = useLocalityStore((s) => s.followedLocalities);
  const [activeTab, setActiveTab] = useState<ProfileTab>('posts');

  const bookmarksQuery = useQuery({
    queryKey: queryKeys.profiles.bookmarks(firebaseUser?.uid),
    staleTime: CACHE_POLICIES.bookmarks.staleTime,
    gcTime: CACHE_POLICIES.bookmarks.gcTime,
    queryFn: () => fetchUserBookmarks(firebaseUser!.uid),
    enabled: Boolean(firebaseUser?.uid) && activeTab === 'bookmarks',
  });

  if (!profile) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background, padding: spacing.lg }]}>
        <LoadingSkeleton count={2} />
      </View>
    );
  }

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={{ paddingBottom: insets.bottom + spacing.xxxl + 64 }}
    >
      <ProfileHeader
        isSelf
        user={profile}
        onPressPrimaryAction={() => navigation.navigate('EditProfile')}
      />

      <View style={{ padding: spacing.lg, gap: spacing.md }}>
        {/* Account Upgrade / Email Verification Prompt Card */}
        {isGuest || accountState === 'EMAIL_UNVERIFIED' ? (
          <Pressable
            onPress={() => navigation.navigate('AccountUpgrade')}
            style={[
              styles.menuCard,
              shadows.subtle,
              {
                backgroundColor: colors.primaryLight,
                borderColor: colors.primary,
                borderRadius: radii.card,
                padding: spacing.lg,
              },
            ]}
          >
            <View style={[styles.iconBox, { backgroundColor: colors.surface }]}>
              <UserPlus size={20} color={colors.primaryDark} />
            </View>
            <View style={{ flex: 1, marginLeft: spacing.md }}>
              <View style={styles.rowBetween}>
                <Text style={[typography.h3, { color: colors.primaryDark }]}>
                  {isGuest ? 'Upgrade Guest Account' : 'Verify Your Email'}
                </Text>
                <StatusPill
                  label={isGuest ? 'GUEST' : 'UNVERIFIED'}
                  tone="warning"
                />
              </View>
              <Text style={[typography.caption, { color: colors.primaryDark, marginTop: 2 }]}>
                {isGuest
                  ? 'Link Google or Email to keep your UID, locality preferences, and activity'
                  : 'Confirm your email link to complete account verification'}
              </Text>
            </View>
            <ChevronRight size={18} color={colors.primaryDark} />
          </Pressable>
        ) : null}

        {/* Verification & Settings quick cards */}
        <Pressable
          onPress={() => {
            if (!guardAction('verify_resident', 'Profile')) return;
            navigation.navigate('VerificationRequest');
          }}
          style={[
            styles.menuCard,
            shadows.subtle,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderRadius: radii.card,
              padding: spacing.lg,
            },
          ]}
        >
          <View style={[styles.iconBox, { backgroundColor: colors.primaryLight }]}>
            <ShieldCheck size={20} color={colors.primary} />
          </View>
          <View style={{ flex: 1, marginLeft: spacing.md }}>
            <View style={styles.rowBetween}>
              <Text style={[typography.h3, { color: colors.textPrimary }]}>
                Resident Verification
              </Text>
              <StatusPill
                label={
                  profile.badges?.verifiedResident
                    ? 'Verified'
                    : privateProfile?.verificationStatus === 'pending'
                      ? 'Pending'
                      : 'Optional'
                }
                tone={
                  profile.badges?.verifiedResident
                    ? 'success'
                    : privateProfile?.verificationStatus === 'pending'
                      ? 'warning'
                      : 'neutral'
                }
              />
            </View>
            <Text style={[typography.caption, { color: colors.textSecondary, marginTop: 2 }]}>
              Submit private locality proof for moderator review (address stays hidden)
            </Text>
          </View>
          <ChevronRight size={18} color={colors.textSecondary} />
        </Pressable>

        <Pressable
          onPress={() => navigation.navigate('SettingsAndPrivacy')}
          style={[
            styles.menuCard,
            shadows.subtle,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderRadius: radii.card,
              padding: spacing.lg,
            },
          ]}
        >
          <View style={[styles.iconBox, { backgroundColor: colors.surfaceMuted }]}>
            <Settings size={20} color={colors.textPrimary} />
          </View>
          <View style={{ flex: 1, marginLeft: spacing.md }}>
            <Text style={[typography.h3, { color: colors.textPrimary }]}>
              Settings & Privacy
            </Text>
            <Text style={[typography.caption, { color: colors.textSecondary, marginTop: 2 }]}>
              Appearance, language, followed localities ({followedLocalities.length}), account
            </Text>
          </View>
          <ChevronRight size={18} color={colors.textSecondary} />
        </Pressable>

        <Pressable
          onPress={() => {
            if (!guardAction('report_content', 'Profile')) return;
            navigation.navigate('ReportAppIssue');
          }}
          style={[
            styles.menuCard,
            shadows.subtle,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderRadius: radii.card,
              padding: spacing.lg,
            },
          ]}
        >
          <View style={[styles.iconBox, { backgroundColor: colors.surfaceMuted }]}>
            <Bug size={20} color={colors.textPrimary} />
          </View>
          <View style={{ flex: 1, marginLeft: spacing.md }}>
            <Text style={[typography.h3, { color: colors.textPrimary }]}>
              Report an App Issue
            </Text>
            <Text style={[typography.caption, { color: colors.textSecondary, marginTop: 2 }]}>
              Send bugs, crashes, or feedback &amp; view admin replies
            </Text>
          </View>
          <ChevronRight size={18} color={colors.textSecondary} />
        </Pressable>

        {/* Sub-tabs */}
        <View style={styles.tabRow}>
          <CategoryChip
            label="My Posts"
            selected={activeTab === 'posts'}
            onPress={() => setActiveTab('posts')}
          />
          <CategoryChip
            label="My Reports"
            selected={activeTab === 'reports'}
            onPress={() => setActiveTab('reports')}
          />
          <CategoryChip
            label="Bookmarks"
            selected={activeTab === 'bookmarks'}
            onPress={() => setActiveTab('bookmarks')}
          />
        </View>

        {activeTab === 'posts' ? (
          <AuthorPostsSection userId={profile.id} isSelf />
        ) : activeTab === 'bookmarks' ? (
          bookmarksQuery.isLoading ? (
            <LoadingSkeleton count={2} />
          ) : bookmarksQuery.isError ? (
            <ErrorState
              body="Could not load your saved bookmarks right now."
              onRetry={() => void bookmarksQuery.refetch()}
            />
          ) : (bookmarksQuery.data?.length ?? 0) === 0 ? (
            <EmptyState
              title="No saved bookmarks"
              body="Bookmark helpful posts and local news stories to revisit them here."
              icon={<Bookmark size={22} color={colors.primary} />}
            />
          ) : (
            <View style={{ gap: spacing.sm }}>
              {bookmarksQuery.data?.map((bm) => (
                <Pressable
                  key={bm.id}
                  onPress={() =>
                    bm.targetType === 'news'
                      ? navigation.navigate('NewsDetail', { newsId: bm.targetId })
                      : navigation.navigate('PostDetail', { postId: bm.targetId })
                  }
                  style={[
                    styles.bookmarkCard,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                      borderRadius: radii.md,
                      padding: spacing.md,
                    },
                  ]}
                >
                  <Text style={[typography.h3, { color: colors.textPrimary }]} numberOfLines={2}>
                    {bm.titleSnapshot || 'Saved item'}
                  </Text>
                  <Text style={[typography.caption, { color: colors.textSecondary, marginTop: 4 }]}>
                    {bm.targetType.toUpperCase()} · {bm.localityName}
                  </Text>
                </Pressable>
              ))}
            </View>
          )
        ) : (
          <EmptyState
            title="No citizen reports yet"
            body="Local civic issues you submit will appear here with live status updates in Step 6."
          />
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  menuCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
  },
  iconBox: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  tabRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  bookmarkCard: {
    borderWidth: 1,
  },
});
