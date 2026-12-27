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
  requestContextualPushPermissionAndRegister,
  syncNotificationPreferencesWithWorker,
} from '../../notifications/services/notificationService';
import { getSeedLocalityAncestors } from '../../localities/services/localityService';
import { useLocalityStore } from '../../../store/localityStore';
import {
  AppButton,
  AppInput,
  CategoryChip,
  ConfirmDialog,
  StatusPill,
  useSafeComposerLayout,
  useTheme,
} from '../../../design-system';
import { getFriendlyErrorMessage } from '../../../services/errorHandler';
import { useUiPrefsStore, type ThemePreference } from '../../../store/uiPrefsStore';
import { useAuth } from '../../auth/context/AuthContext';
import {
  deleteCurrentUserAccount,
  getGuestDepartureSummary,
} from '../../auth/services/authService';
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
  const {
    firebaseUser,
    privateProfile,
    accountState,
    isGuest,
    linkedProviders,
    logout,
    refreshProfile,
  } = useAuth();
  const themePreference = useUiPrefsStore((s) => s.themePreference);
  const setThemePreference = useUiPrefsStore((s) => s.setThemePreference);
  const activeLocality = useLocalityStore((s) => s.activeLocality);
  const language = useUiPrefsStore((s) => s.language);
  const setLanguage = useUiPrefsStore((s) => s.setLanguage);

  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [confirmGuestSignOutOpen, setConfirmGuestSignOutOpen] = useState(false);
  const [guestLeaveBody, setGuestLeaveBody] = useState('');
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
    const nextPrefs: NotificationPreferences = {
      ...privateProfile.notificationPrefs,
      [key]: nextVal,
    };
    try {
      await updateOwnPrivateSettings(firebaseUser.uid, privateProfile, {
        notificationPrefs: nextPrefs,
      });
      void syncNotificationPreferencesWithWorker(nextPrefs);
      if (nextVal && (key === 'pushEnabled' || nextPrefs.pushEnabled)) {
        const locs = Array.from(
          new Set([activeLocality.id, ...getSeedLocalityAncestors(activeLocality.id)])
        );
        const perm = await requestContextualPushPermissionAndRegister(firebaseUser.uid, locs);
        if (perm === 'denied') {
          setErrorMsg('Push notifications are disabled in system settings for Goa Connect.');
        }
      }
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

  const handleRequestSignOut = async () => {
    if (!isGuest || !firebaseUser?.uid) {
      await logout();
      return;
    }
    const summary = await getGuestDepartureSummary(firebaseUser.uid);
    const unsyncedText =
      summary.unsyncedCount > 0
        ? ` and ${summary.unsyncedCount} unsynced offline item(s)`
        : '';
    setGuestLeaveBody(
      `You are browsing as a Guest with ${summary.followedCount} saved locality preference(s)${unsyncedText}. Signing out permanently abandons this anonymous session. Cancel to upgrade and keep your data, or abandon anyway.`
    );
    setConfirmGuestSignOutOpen(true);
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
      {/* Account Upgrade & Status */}
      <View
        style={[
          styles.card,
          shadows.subtle,
          {
            backgroundColor: colors.surface,
            borderColor: isGuest ? colors.primary : colors.border,
            borderRadius: radii.card,
            padding: spacing.lg,
            gap: spacing.sm,
          },
        ]}
      >
        <View style={styles.prefRow}>
          <Text style={[typography.h3, { color: colors.textPrimary }]}>Account &amp; Linking</Text>
          <StatusPill
            label={accountState.replace(/_/g, ' ')}
            tone={
              accountState === 'VERIFIED_MEMBER' || accountState === 'REGISTERED'
                ? 'success'
                : accountState === 'SUSPENDED'
                  ? 'error'
                  : 'warning'
            }
          />
        </View>
        <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
          {isGuest
            ? 'Guest mode active. Link Google or Email + Password without losing your UID or locality choices.'
            : `Linked providers: ${linkedProviders.join(', ') || 'Registered'}`}
        </Text>
        <AppButton
          title={isGuest ? 'Upgrade Guest Account' : 'Account Status & Linked Logins'}
          variant={isGuest ? 'primary' : 'secondary'}
          fullWidth
          onPress={() => navigation.navigate('AccountUpgrade')}
        />
      </View>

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
        <AppButton
          title="Sign out"
          variant="outline"
          fullWidth
          onPress={() => void handleRequestSignOut()}
        />
        <AppButton
          title={isGuest ? 'Abandon Guest Account' : 'Delete account'}
          variant="destructive"
          fullWidth
          loading={deleting}
          onPress={() => setConfirmDeleteOpen(true)}
        />
      </View>

      <ConfirmDialog
        visible={confirmGuestSignOutOpen}
        title="Abandon guest session?"
        body={guestLeaveBody}
        confirmLabel="Abandon & Sign Out"
        cancelLabel="Cancel & Keep Session"
        destructive
        onConfirm={() => {
          setConfirmGuestSignOutOpen(false);
          void logout();
        }}
        onCancel={() => setConfirmGuestSignOutOpen(false)}
      />

      <ConfirmDialog
        visible={confirmDeleteOpen}
        title={isGuest ? 'Abandon and delete guest session?' : 'Delete your Goa Connect account?'}
        body={
          isGuest
            ? 'This deletes your anonymous guest account and local session data. Upgrade your account first if you want to keep your preferences.'
            : 'This permanently removes your Firebase Auth login. If you recently signed in with email, enter your password above first.'
        }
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
