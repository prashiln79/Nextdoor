import React, { useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { ChevronDown, ChevronUp } from 'lucide-react-native';
import { useNavigation } from '@react-navigation/native';
import {
  SUPPORTED_LANGUAGES,
  type NotificationPreferences,
  type SupportedLanguage,
} from '../../../shared';
import { NOTIFICATION_PREF_OPTIONS } from '../../notifications/services/notificationHelpers';
import {
  getPushPermissionStatus,
  obtainExpoPushTokenSafe,
  requestContextualPushPermissionAndRegister,
  sendTestPushViaWorker,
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
  kok: 'Konkani (Soon)',
  mr: 'Marathi (Soon)',
  hi: 'Hindi (Soon)',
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
  const [notificationsExpanded, setNotificationsExpanded] = useState(false);
  const [diagRunning, setDiagRunning] = useState(false);
  const [diagResult, setDiagResult] = useState<string | null>(null);

  const handleRunPushDiagnostic = async (sendTest: boolean) => {
    setDiagRunning(true);
    setDiagResult(null);
    try {
      const perm = await getPushPermissionStatus();
      const expoToken = await obtainExpoPushTokenSafe();
      const lines = [
        `Permission: ${perm}`,
        `Token: ${expoToken ? `${expoToken.slice(0, 32)}…` : 'Missing (check google-services.json / EAS projectId / real device)'}`,
      ];
      if (sendTest && expoToken) {
        const res = await sendTestPushViaWorker(expoToken);
        if (res.ok) {
          lines.push(`Test Push: Sent! Ticket ${res.ticket?.id ?? 'ok'}`);
        } else {
          lines.push(`Test Push Error: ${res.error || 'Unknown Expo error'}`);
        }
      } else if (sendTest && !expoToken) {
        lines.push('Test Push skipped: no Expo push token obtained.');
      }
      setDiagResult(lines.join('\n'));
    } catch (err) {
      setDiagResult(err instanceof Error ? err.message : 'Diagnostic failed.');
    } finally {
      setDiagRunning(false);
    }
  };

  const handleToggleNotificationPref = async (
    key: keyof NotificationPreferences,
    nextVal: boolean
  ) => {
    if (!firebaseUser || !privateProfile || isGuest) return;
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
      if (nextVal && key === 'pushEnabled') {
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
    if (next !== 'en') return;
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
          {(
            [
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
              { value: 'system', label: 'Auto' },
            ] as { value: ThemePreference; label: string }[]
          ).map((opt) => (
            <CategoryChip
              key={opt.value}
              label={opt.label}
              selected={themePreference === opt.value}
              onPress={() => setThemePreference(opt.value)}
            />
          ))}
        </View>
        {themePreference === 'system' ? (
          <Text style={[typography.caption, { color: colors.textSecondary }]}>
            Follows your device light/dark mode automatically.
          </Text>
        ) : null}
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
            <View key={lang} style={{ opacity: lang === 'en' ? 1 : 0.45 }}>
              <CategoryChip
                label={LANGUAGE_LABELS[lang]}
                selected={language === lang || (lang === 'en' && language !== 'en')}
                onPress={() => handleLanguageChange(lang)}
              />
            </View>
          ))}
        </View>
        <Text style={[typography.caption, { color: colors.textSecondary }]}>
          Konkani, Marathi, and Hindi translations are coming soon.
        </Text>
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
            gap: notificationsExpanded ? spacing.md : 0,
          },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: notificationsExpanded }}
          onPress={() => setNotificationsExpanded((prev) => !prev)}
          style={styles.prefRow}
        >
          <View style={{ flex: 1, marginRight: spacing.md }}>
            <Text style={[typography.h3, { color: colors.textPrimary }]}>
              Notifications & Alerts
            </Text>
            <Text style={[typography.caption, { color: colors.textSecondary, marginTop: 2 }]}>
              {isGuest
                ? 'Link Google or Email to customize push notifications'
                : privateProfile?.notificationPrefs?.pushEnabled === false
                  ? 'Push notifications paused'
                  : `${NOTIFICATION_PREF_OPTIONS.filter((opt) => {
                      const raw = privateProfile?.notificationPrefs?.[opt.key];
                      return opt.key === 'marketplaceInquiries' ? raw !== false : Boolean(raw);
                    }).length} of ${NOTIFICATION_PREF_OPTIONS.length} enabled`}
            </Text>
          </View>
          {notificationsExpanded ? (
            <ChevronUp size={20} color={colors.textSecondary} />
          ) : (
            <ChevronDown size={20} color={colors.textSecondary} />
          )}
        </Pressable>
        {notificationsExpanded ? (
          <>
            <Text style={[typography.caption, { color: colors.textSecondary }]}>
              {isGuest
                ? 'Link Google or Email to customize push notification preferences.'
                : 'Control which push and inbox categories notify you. High-traffic posts are automatically throttled; emergency locality alerts use a dedicated priority channel.'}
            </Text>
            {!isGuest && privateProfile?.notificationPrefs
              ? NOTIFICATION_PREF_OPTIONS.map((opt) => {
                  const masterEnabled = privateProfile.notificationPrefs.pushEnabled !== false;
                  const isChild = opt.key !== 'pushEnabled';
                  const effectiveDisabled =
                    savingNotifKey === opt.key || (isChild && !masterEnabled);
                  const rawValue = privateProfile.notificationPrefs[opt.key];
                  const switchValue =
                    opt.key === 'marketplaceInquiries'
                      ? rawValue !== false
                      : Boolean(rawValue);
                  return (
                    <View
                      key={opt.key}
                      style={[styles.prefRow, isChild && !masterEnabled ? { opacity: 0.5 } : null]}
                    >
                      <View style={{ flex: 1, marginRight: spacing.md }}>
                        <Text style={[typography.label, { color: colors.textPrimary }]}>
                          {opt.title}
                        </Text>
                        <Text
                          style={[typography.caption, { color: colors.textSecondary, marginTop: 2 }]}
                        >
                          {opt.subtitle}
                        </Text>
                      </View>
                      <Switch
                        value={isChild && !masterEnabled ? false : switchValue}
                        disabled={effectiveDisabled}
                        onValueChange={(val) => handleToggleNotificationPref(opt.key, val)}
                      />
                    </View>
                  );
                })
              : null}
            {!isGuest ? (
              <View
                style={{
                  borderTopWidth: 1,
                  borderTopColor: colors.border,
                  paddingTop: spacing.md,
                  gap: spacing.sm,
                }}
              >
                <Text style={[typography.label, { color: colors.textPrimary }]}>
                  Push Diagnostics
                </Text>
                <View style={{ flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' }}>
                  <AppButton
                    title="Check Status"
                    variant="outline"
                    loading={diagRunning}
                    onPress={() => void handleRunPushDiagnostic(false)}
                  />
                  <AppButton
                    title="Send Test Push"
                    variant="secondary"
                    loading={diagRunning}
                    onPress={() => void handleRunPushDiagnostic(true)}
                  />
                </View>
                {diagResult ? (
                  <Text
                    style={[
                      typography.caption,
                      {
                        color: diagResult.includes('Error') || diagResult.includes('Missing')
                          ? colors.error
                          : colors.textSecondary,
                      },
                    ]}
                  >
                    {diagResult}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </>
        ) : null}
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
