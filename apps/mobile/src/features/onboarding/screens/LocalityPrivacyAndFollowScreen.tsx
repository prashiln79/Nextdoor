import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRoute, type RouteProp } from '@react-navigation/native';
import { Lock, ShieldCheck } from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Locality } from '@goa-connect/shared';
import {
  AppButton,
  CategoryChip,
  useTheme,
} from '../../../design-system';
import type { OnboardingStackParamList } from '../../../navigation/types';
import { getFriendlyErrorMessage } from '../../../services/errorHandler';
import { useAuth } from '../../auth/context/AuthContext';
import { ensureUserDocuments } from '../../auth/services/authService';
import {
  buildSnapshotFromHierarchy,
  followLocalityForUser,
} from '../../localities/services/localityService';
import { updateOwnPublicProfile } from '../../profile/services/profileService';

export function LocalityPrivacyAndFollowScreen(): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();
  const route =
    useRoute<RouteProp<OnboardingStackParamList, 'LocalityPrivacyAndFollow'>>();
  const { firebaseUser, refreshProfile } = useAuth();

  const {
    displayName,
    bio,
    avatarUrl,
    homeLocality,
    homeLocalitySnapshot,
    nearbySuggestions,
  } = route.params;

  const [selectedExtras, setSelectedExtras] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const toggleExtra = (id: string) => {
    setSelectedExtras((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleFinish = async () => {
    if (!firebaseUser) return;
    setErrorMsg(null);
    setSaving(true);
    try {
      // Ensure base user documents exist even if initial auth session bootstrap ran while offline/restricted.
      await ensureUserDocuments(firebaseUser);
      await updateOwnPublicProfile(firebaseUser.uid, {
        displayName,
        bio,
        avatarUrl,
        homeLocalityId: homeLocality.id,
        homeLocalitySnapshot,
      });

      await followLocalityForUser(
        firebaseUser.uid,
        homeLocality,
        homeLocalitySnapshot
      );

      const extrasToFollow: Locality[] = nearbySuggestions.filter((item) =>
        selectedExtras.includes(item.id)
      );
      await Promise.all(
        extrasToFollow.map((loc) =>
          followLocalityForUser(
            firebaseUser.uid,
            loc,
            buildSnapshotFromHierarchy(loc, [homeLocality, ...nearbySuggestions])
          )
        )
      );

      await refreshProfile();
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={{ padding: spacing.xl, gap: spacing.lg }}>
        <Text style={[typography.label, { color: colors.primary }]}>STEP 3 OF 3</Text>

        <View>
          <Text style={[typography.h1, { color: colors.textPrimary }]}>
            Your locality & privacy
          </Text>
          <Text style={[typography.bodySmall, { color: colors.textSecondary, marginTop: 4 }]}>
            Home locality set to {homeLocalitySnapshot.name}
          </Text>
        </View>

        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderRadius: radii.card,
              padding: spacing.lg,
              gap: spacing.md,
            },
          ]}
        >
          <View style={styles.infoRow}>
            <Lock size={19} color={colors.primary} />
            <Text style={[typography.bodySmall, { color: colors.textPrimary, flex: 1 }]}>
              Only your village, city, or ward name ({homeLocalitySnapshot.name}) is shown on posts.
              Your residential street address and GPS coordinates are never displayed.
            </Text>
          </View>
          <View style={styles.infoRow}>
            <ShieldCheck size={19} color={colors.primary} />
            <Text style={[typography.bodySmall, { color: colors.textPrimary, flex: 1 }]}>
              Want a Verified Resident badge? You can request optional moderator review inside Profile
              anytime — phone sign-in alone never claims residency.
            </Text>
          </View>
        </View>

        {nearbySuggestions.length > 0 ? (
          <View>
            <Text style={[typography.h3, { color: colors.textPrimary }]}>
              Follow nearby localities (optional)
            </Text>
            <Text style={[typography.caption, { color: colors.textSecondary, marginTop: 2 }]}>
              Stay updated on surrounding villages in {homeLocalitySnapshot.talukaName || 'Goa'}
            </Text>
            <View style={[styles.chipWrap, { marginTop: spacing.md }]}>
              {nearbySuggestions.map((loc) => (
                <CategoryChip
                  key={loc.id}
                  label={loc.name}
                  selected={selectedExtras.includes(loc.id)}
                  onPress={() => toggleExtra(loc.id)}
                />
              ))}
            </View>
          </View>
        ) : null}

        {errorMsg ? (
          <Text style={[typography.bodySmall, { color: colors.error }]}>{errorMsg}</Text>
        ) : null}

        <AppButton
          title="Enter Goa Connect"
          size="lg"
          fullWidth
          loading={saving}
          onPress={handleFinish}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  card: {
    borderWidth: 1,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
});
