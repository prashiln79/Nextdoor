import React from 'react';
import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ShieldCheck } from 'lucide-react-native';
import { AppButton, useTheme } from '../../../design-system';

const ONLINE_PRIVACY_POLICY_URL =
  'https://prashiln79.github.io/Nextdoor/privacy-policy.html';
const CHILD_SAFETY_STANDARDS_URL =
  'https://prashiln79.github.io/Nextdoor/child-safety-standards.html';

const SECTIONS: Array<{ title: string; body: string }> = [
  {
    title: '1. Neighbourhood Privacy First',
    body: 'Goa Connect only shows your selected locality name (village, town, or ward) on public posts and profiles. Your residential street address, email address, and phone number are never shown publicly.',
  },
  {
    title: '2. What Information We Store',
    body: 'Public profile details (display name, handle, optional bio/avatar, locality name), community posts/comments/reports you choose to share, private contact settings (stored under isolated private records), and optional verification proof files accessible only to moderators/admins.',
  },
  {
    title: '3. Permissions & Photo Picker',
    body: 'Broad media gallery and audio permissions are disabled. Attaching photos uses Android’s Photo Picker for only the images you pick. Coarse location and push notifications are strictly optional.',
  },
  {
    title: '4. Citizen Civic Reports Disclaimer',
    body: 'Reporting a civic issue creates a community visibility record and helps neighbours track updates. Submitting a report does not constitute official government receipt or acceptance.',
  },
  {
    title: '5. Account & Data Deletion',
    body: 'You can delete your account directly from Settings & Privacy or request deletion online via our Privacy & Account Deletion page. Contact prashiln79@gmail.com for privacy inquiries.',
  },
];

export function PrivacyPolicyScreen(): React.JSX.Element {
  const { colors, radii, shadows, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={{
        padding: spacing.lg,
        paddingBottom: insets.bottom + spacing.xxxl,
        gap: spacing.md,
      }}
    >
      <View
        style={[
          styles.heroCard,
          shadows.subtle,
          {
            backgroundColor: colors.primaryLight,
            borderColor: colors.border,
            borderRadius: radii.card,
            padding: spacing.lg,
          },
        ]}
      >
        <View style={styles.heroHeader}>
          <ShieldCheck size={22} color={colors.primaryDark} />
          <Text style={[typography.h2, { color: colors.primaryDark, marginLeft: spacing.sm }]}>
            Goa Connect Privacy Policy
          </Text>
        </View>
        <Text style={[typography.bodySmall, { color: colors.textPrimary, marginTop: spacing.xs }]}>
          Package: com.goaconnect.app · Developer: Prashil Wadkar (Goa, India) · Effective Dec 2026
        </Text>
      </View>

      {SECTIONS.map((sec) => (
        <View
          key={sec.title}
          style={[
            styles.card,
            shadows.subtle,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderRadius: radii.card,
              padding: spacing.lg,
              gap: spacing.xs,
            },
          ]}
        >
          <Text style={[typography.h3, { color: colors.textPrimary }]}>{sec.title}</Text>
          <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
            {sec.body}
          </Text>
        </View>
      ))}

      <AppButton
        title="Open Full Policy on Web"
        variant="outline"
        fullWidth
        onPress={() => void Linking.openURL(ONLINE_PRIVACY_POLICY_URL)}
      />
      <AppButton
        title="Child Safety Standards (CSAE)"
        variant="secondary"
        fullWidth
        onPress={() => void Linking.openURL(CHILD_SAFETY_STANDARDS_URL)}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  heroCard: {
    borderWidth: 1,
  },
  heroHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  card: {
    borderWidth: 1,
  },
});
