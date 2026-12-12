import React, { useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import {
  SUPPORTED_LANGUAGES,
  type NotificationPreferences,
  type SupportedLanguage,
} from '../../../shared';
import { NOTIFICATION_PREF_OPTIONS } from '../../notifications/services/notificationHelpers';
import {
  AppButton,
  AppInput,
  CategoryChip,
  ConfirmDialog,
  useSafeComposerLayout,
  useTheme,
} from '../../../design-system';
import { getFriendlyErrorMessage } from '../../../services/errorHandler';
import { useUiPrefsStore, type ThemePreference } from '../../../store/uiPrefsStore';
import { useAuth } from '../../auth/context/AuthContext';
import { deleteCurrentUserAccount } from '../../auth/services/authService';
import { updateOwnPrivateSettings } from '../services/profileService';

const LANGUAGE_LABELS: Record<SupportedLanguage, string> = {
  en: 'English',
  kok: 'Konkani (Preview)',
  mr: 'Marathi (Preview)',
  hi: 'Hindi (Preview)',
};

export function SettingsAndPrivacyScreen(): React.JSX.Element {
  const { colors, radii, shadows, spacing, typography } = useTheme();
  const { composerPaddingBottom, keyboardBehavior, keyboardVerticalOffset } =
    useSafeComposerLayout(spacing.xxxl);
  const navigation = useNavigation();
  const { firebaseUser, privateProfile, logout, refreshProfile } = useAuth();
  const themePreference = useUiPrefsStore((s) => s.themePreference);
  const setThemePreference = useUiPrefsStore((s) => s.setThemePreference);
  const language = useUiPrefsStore((s) => s.language);
  const setLanguage = useUiPrefsStore((s) => s.setLanguage);

  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [reauthPassword, setReauthPassword] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [savingNotifKey, setSavingNotifKey] = useState<string | null>(null);

  const handleToggleNotificationPref = async (
    key: keyof NotificationPreferences,
    nextVal: boolean
  ) => {
    if (!firebaseUser || !privateProfile) return;
    setErrorMsg(null);
    setSavingNotifKey(key);
    try {
      await updateOwnPrivateSettings(firebaseUser.uid, privateProfile, {
        notificationPrefs: {
          ...privateProfile.notificationPrefs,
          [key]: nextVal,
        },
      });
      await refreshProfile();
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setSavingNotifKey(null);
    }
  };

  const handleLanguageChange = async (next: SupportedLanguage) => {
    setLanguage(next);
    if (firebaseUser && privateProfile) {
      try {
        await updateOwnPrivateSettings(firebaseUser.uid, privateProfile, {
          preferredLanguage: next,
        });
        await refreshProfile();
      } catch {
        // Keep local language active even if offline
      }
    }
  };

  const handleDeleteAccount = async () => {
    setErrorMsg(null);
    setDeleting(true);
    try {
      await deleteCurrentUserAccount(reauthPassword || undefined);
      setConfirmDeleteOpen(false);
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
      setConfirmDeleteOpen(false);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: colors.background }]}
      behavior={keyboardBehavior}
      keyboardVerticalOffset={keyboardVerticalOffset}
    >
      <ScrollView
        style={styles.container}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          padding: spacing.lg,
          paddingBottom: composerPaddingBottom,
          gap: spacing.lg,
        }}
      >
      {/* Theme */}
      <View
        style={[
          styles.card,
          shadows.subtle,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
            borderRadius: radii.card,
            padding: spacing.lg,
            gap: spacing.md,
          },
        ]}
      >
        <Text style={[typography.h3, { color: colors.textPrimary }]}>Appearance</Text>
        <View style={styles.chipRow}>
          {(['light', 'dark', 'system'] as ThemePreference[]).map((opt) => (
            <CategoryChip
              key={opt}
              label={opt.charAt(0).toUpperCase() + opt.slice(1)}
              selected={themePreference === opt}
              onPress={() => setThemePreference(opt)}
            />
          ))}
        </View>
      </View>

      {/* Language */}
      <View
        style={[
          styles.card,
          shadows.subtle,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
            borderRadius: radii.card,
            padding: spacing.lg,
            gap: spacing.md,
          },
        ]}
      >
        <Text style={[typography.h3, { color: colors.textPrimary }]}>Language</Text>
        <View style={styles.chipRow}>
          {SUPPORTED_LANGUAGES.map((lang) => (
            <CategoryChip
              key={lang}
              label={LANGUAGE_LABELS[lang]}
              selected={language === lang}
              onPress={() => handleLanguageChange(lang)}
            />
          ))}
        </View>
      </View>

      {/* Notification Preferences */}
      <View
        style={[
          styles.card,
          shadows.subtle,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
            borderRadius: radii.card,
            padding: spacing.lg,
            gap: spacing.md,
          },
        ]}
      >
        <Text style={[typography.h3, { color: colors.textPrimary }]}>
          Notifications & Alerts
        </Text>
        <Text style={[typography.caption, { color: colors.textSecondary }]}>
          Control which push and inbox categories notify you. High-traffic posts are automatically
          throttled; emergency locality alerts use a dedicated priority channel.
        </Text>
        {privateProfile?.notificationPrefs
          ? NOTIFICATION_PREF_OPTIONS.map((opt) => (
              <View key={opt.key} style={styles.prefRow}>
                <View style={{ flex: 1, marginRight: spacing.md }}>
                  <Text style={[typography.label, { color: colors.textPrimary }]}>
                    {opt.title}
                  </Text>
                  <Text style={[typography.caption, { color: colors.textSecondary, marginTop: 2 }]}>
                    {opt.subtitle}
                  </Text>
                </View>
                <Switch
                  value={Boolean(privateProfile.notificationPrefs[opt.key])}
                  disabled={savingNotifKey === opt.key}
                  onValueChange={(val) => handleToggleNotificationPref(opt.key, val)}
                />
              </View>
            ))
          : null}
      </View>

      {/* Privacy & Account */}
      <View
        style={[
          styles.card,
          shadows.subtle,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
            borderRadius: radii.card,
            padding: spacing.lg,
            gap: spacing.md,
          },
        ]}
      >
        <Text style={[typography.h3, { color: colors.textPrimary }]}>Account & Privacy</Text>
        <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
          Your email, phone number, and verification proof are isolated in private storage and
          never shown on public profiles or posts.
        </Text>

        {firebaseUser?.email ? (
          <AppInput
            label="Password (only needed if deleting account)"
            placeholder="Enter password to confirm deletion"
            secureTextEntry
            value={reauthPassword}
            onChangeText={setReauthPassword}
          />
        ) : null}

        {errorMsg ? (
          <Text style={[typography.bodySmall, { color: colors.error }]}>{errorMsg}</Text>
        ) : null}

        <AppButton
          title="View Privacy Policy"
          variant="secondary"
          fullWidth
          onPress={() => navigation.navigate('PrivacyPolicy')}
        />
        <AppButton title="Sign out" variant="outline" fullWidth onPress={logout} />
        <AppButton
          title="Delete account"
          variant="destructive"
          fullWidth
          loading={deleting}
          onPress={() => setConfirmDeleteOpen(true)}
        />
      </View>

      <ConfirmDialog
        visible={confirmDeleteOpen}
        title="Delete your Goa Connect account?"
        body="This permanently removes your Firebase Auth login. If you recently signed in with email, enter your password above first."
        confirmLabel="Delete permanently"
        destructive
        onConfirm={handleDeleteAccount}
        onCancel={() => setConfirmDeleteOpen(false)}
      />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  card: {
    borderWidth: 1,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  prefRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
});
