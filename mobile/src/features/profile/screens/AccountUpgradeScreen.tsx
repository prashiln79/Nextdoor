import React, { useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  Mail,
  ShieldCheck,
  UserCheck,
} from 'lucide-react-native';
import { Pressable } from 'react-native';
import { z } from 'zod';
import { CONTENT_LIMITS, type AuthAccountState } from '../../../shared';
import {
  AppButton,
  AppInput,
  StatusPill,
  useSafeComposerLayout,
  useTheme,
} from '../../../design-system';
import type { RootStackParamList } from '../../../navigation/types';
import { getFriendlyErrorMessage } from '../../../services/errorHandler';
import { useAuth } from '../../auth/context/AuthContext';
import type { AccountConflictInfo } from '../../auth/services/accountUpgradeHelpers';
import {
  linkCurrentUserWithEmail,
  linkCurrentUserWithGoogle,
  refreshEmailVerificationStatus,
  requestPasswordReset,
  resolveConflictAndSwitchAccount,
  sendVerificationEmailToCurrentUser,
} from '../../auth/services/authService';
import { trackPromptShownAndConverted } from '../../auth/services/guestAccessService';

const linkEmailSchema = z.object({
  displayName: z
    .string()
    .trim()
    .max(CONTENT_LIMITS.DISPLAY_NAME_MAX, 'Name must be 50 characters or fewer')
    .optional(),
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

const ACCOUNT_STATE_META: Record<
  AuthAccountState,
  { label: string; tone: 'neutral' | 'warning' | 'success' | 'error'; summary: string }
> = {
  GUEST: {
    label: 'GUEST',
    tone: 'warning',
    summary:
      'Guest session active. Link Google or Email + Password to keep your UID, locality preferences, and data permanently.',
  },
  EMAIL_UNVERIFIED: {
    label: 'EMAIL UNVERIFIED',
    tone: 'warning',
    summary:
      'Email linked cleanly! Please verify your inbox link and refresh status to complete email verification.',
  },
  REGISTERED: {
    label: 'REGISTERED',
    tone: 'success',
    summary:
      'Account secured and UID preserved. Note: neighbourhood verification remains a separate optional review.',
  },
  VERIFIED_MEMBER: {
    label: 'VERIFIED MEMBER',
    tone: 'success',
    summary: 'Verified neighbourhood resident badge active.',
  },
  SUSPENDED: {
    label: 'SUSPENDED',
    tone: 'error',
    summary: 'This account is suspended under community moderation policy.',
  },
};

export function AccountUpgradeScreen(): React.JSX.Element {
  const { colors, radii, shadows, spacing, typography } = useTheme();
  const { composerPaddingBottom, keyboardBehavior, keyboardVerticalOffset } =
    useSafeComposerLayout(spacing.xxxl);
  const route = useRoute<RouteProp<RootStackParamList, 'AccountUpgrade'>>();
  const navigation = useNavigation();
  const {
    firebaseUser,
    profile,
    accountState,
    emailVerified,
    linkedProviders,
    prepareForAccountSwitch,
    refreshProfile,
  } = useAuth();

  const initialName =
    profile?.displayName && profile.displayName !== 'Guest Neighbour'
      ? profile.displayName
      : '';

  const [displayName, setDisplayName] = useState(initialName);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [conflict, setConflict] = useState<AccountConflictInfo | null>(
    route.params?.initialConflict ?? null
  );
  const [conflictPassword, setConflictPassword] = useState('');
  const [migrateLocalities, setMigrateLocalities] = useState(true);
  const [migratePrefs, setMigratePrefs] = useState(true);

  const stateMeta = ACCOUNT_STATE_META[accountState];
  const hasGoogleLinked = linkedProviders.includes('google.com');
  const hasEmailLinked = linkedProviders.includes('password');

  const handleLinkGoogle = async () => {
    setErrorMsg(null);
    setStatusMessage(null);
    setBusyAction('google');
    try {
      const res = await linkCurrentUserWithGoogle();
      if (res.status === 'cancelled') {
        setStatusMessage('Google sign-in was cancelled. Your current session was left unchanged.');
        return;
      }
      if (res.status === 'conflict') {
        setConflict(res.conflict);
        return;
      }
      if (route.params?.sourceAction) {
        trackPromptShownAndConverted({
          action: route.params.sourceAction,
          sourceScreen: route.params.sourceScreen ?? 'AccountUpgrade',
          accountState,
          method: 'google',
          converted: true,
        });
      }
      await refreshProfile();
      setStatusMessage(
        `Google account linked while preserving UID ${res.uid.slice(0, 8)}...`
      );
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleLinkEmail = async () => {
    setErrorMsg(null);
    setStatusMessage(null);
    const parsed = linkEmailSchema.safeParse({
      displayName: displayName.trim() || undefined,
      email: email.trim(),
      password,
    });
    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0]?.message ?? 'Please enter valid credentials.');
      return;
    }

    setBusyAction('email');
    try {
      const res = await linkCurrentUserWithEmail({
        displayName: parsed.data.displayName,
        email: parsed.data.email,
        password: parsed.data.password,
      });
      if (res.status === 'conflict') {
        setConflict(res.conflict);
        return;
      }
      if (res.status === 'linked') {
        if (route.params?.sourceAction) {
          trackPromptShownAndConverted({
            action: route.params.sourceAction,
            sourceScreen: route.params.sourceScreen ?? 'AccountUpgrade',
            accountState,
            method: 'email',
            converted: true,
          });
        }
        await refreshProfile();
        setPassword('');
        setStatusMessage(
          res.verificationEmailSent
            ? 'Email linked cleanly (same UID kept). Verification email sent to your inbox.'
            : 'Email linked cleanly (same UID kept). Tap "Send Verification Email" if you need another link.'
        );
      }
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleSendVerification = async () => {
    setErrorMsg(null);
    setStatusMessage(null);
    setBusyAction('send_verify');
    try {
      await sendVerificationEmailToCurrentUser();
      setStatusMessage('Verification email sent. Check your inbox, then tap Refresh Verification.');
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleRefreshVerification = async () => {
    setErrorMsg(null);
    setStatusMessage(null);
    setBusyAction('refresh_verify');
    try {
      const res = await refreshEmailVerificationStatus();
      await refreshProfile();
      setStatusMessage(
        res.emailVerified
          ? 'Email address is verified!'
          : 'Email is not verified yet. Open the verification link in your inbox and try again.'
      );
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleSwitchWithMigration = async () => {
    if (!conflict) return;
    if (conflict.provider === 'password' && conflictPassword.length < 6) {
      setErrorMsg('Enter the password for your existing account to switch safely.');
      return;
    }
    setErrorMsg(null);
    setStatusMessage(null);
    setBusyAction('conflict_switch');
    try {
      await resolveConflictAndSwitchAccount({
        conflict,
        password: conflictPassword || undefined,
        migrateLocalityPreferences: migrateLocalities,
        migrateAppPreferences: migratePrefs,
        onBeforeSwitch: prepareForAccountSwitch,
      });
      setConflict(null);
      setConflictPassword('');
      await refreshProfile();
      Alert.alert(
        'Signed into existing account',
        migrateLocalities
          ? 'Switched safely to your existing account and merged compatible guest preferences.'
          : 'Switched safely to your existing account.'
      );
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleSendConflictReset = async () => {
    if (!conflict?.email) return;
    setErrorMsg(null);
    setBusyAction('conflict_reset');
    try {
      await requestPasswordReset(conflict.email);
      setStatusMessage(`Password reset email sent to ${conflict.email}.`);
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setBusyAction(null);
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
        {/* Account State & Preserved Data Overview */}
        <View
          style={[
            styles.card,
            shadows.subtle,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderRadius: radii.card,
              padding: spacing.lg,
              gap: spacing.sm,
            },
          ]}
        >
          <View style={styles.rowBetween}>
            <Text style={[typography.h3, { color: colors.textPrimary }]}>Account Status</Text>
            <StatusPill label={stateMeta.label} tone={stateMeta.tone} />
          </View>

          <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
            {stateMeta.summary}
          </Text>

          <View style={[styles.metaGrid, { backgroundColor: colors.surfaceMuted, borderRadius: radii.md, padding: spacing.md }]}>
            <Text style={[typography.caption, { color: colors.textSecondary }]}>
              UID: {firebaseUser?.uid ? `${firebaseUser.uid.slice(0, 12)}…` : 'None'}
            </Text>
            <Text style={[typography.caption, { color: colors.textSecondary }]}>
              Providers: {linkedProviders.length > 0 ? linkedProviders.join(', ') : 'Anonymous Guest'}
            </Text>
            {firebaseUser?.email ? (
              <Text style={[typography.caption, { color: colors.textSecondary }]}>
                Email: {firebaseUser.email} ({emailVerified ? 'Verified' : 'Unverified'})
              </Text>
            ) : null}
            <Text style={[typography.caption, { color: colors.textSecondary }]}>
              Home Locality: {profile?.homeLocalitySnapshot?.name ?? 'Goa'}
            </Text>
          </View>

          <View style={[styles.noticeRow, { backgroundColor: colors.primaryLight, borderRadius: radii.md, padding: spacing.sm }]}>
            <ShieldCheck size={16} color={colors.primaryDark} />
            <Text style={[typography.caption, { color: colors.primaryDark, flex: 1, marginLeft: 8 }]}>
              Linking Google or Email never replaces residency review — Verified Member badges require admin locality verification.
            </Text>
          </View>
        </View>

        {statusMessage ? (
          <View
            style={[
              styles.bannerBox,
              {
                backgroundColor: colors.primaryLight,
                borderColor: colors.primary,
                borderRadius: radii.md,
                padding: spacing.md,
              },
            ]}
          >
            <CheckCircle2 size={18} color={colors.primaryDark} />
            <Text style={[typography.bodySmall, { color: colors.primaryDark, flex: 1, marginLeft: 8 }]}>
              {statusMessage}
            </Text>
          </View>
        ) : null}

        {errorMsg ? (
          <View
            style={[
              styles.bannerBox,
              {
                backgroundColor: '#FDECEC',
                borderColor: colors.error,
                borderRadius: radii.md,
                padding: spacing.md,
              },
            ]}
          >
            <AlertTriangle size={18} color={colors.error} />
            <Text style={[typography.bodySmall, { color: colors.error, flex: 1, marginLeft: 8 }]}>
              {errorMsg}
            </Text>
          </View>
        ) : null}

        {/* Explicit Conflict Recovery & Safe Preference Migration */}
        {conflict ? (
          <View
            style={[
              styles.card,
              shadows.subtle,
              {
                backgroundColor: '#FFFBEB',
                borderColor: colors.warning,
                borderRadius: radii.card,
                padding: spacing.lg,
                gap: spacing.md,
              },
            ]}
          >
            <View style={styles.rowBetween}>
              <Text style={[typography.h3, { color: colors.textPrimary }]}>
                Account Already Exists
              </Text>
              <StatusPill label="SAFE RECOVERY" tone="warning" />
            </View>

            <Text style={[typography.bodySmall, { color: colors.textPrimary }]}>
              {conflict.email
                ? `The credential for ${conflict.email} already belongs to an existing Goa Connect account.`
                : 'This sign-in credential already belongs to an existing Goa Connect account.'}{' '}
              To protect both accounts, nothing has been overwritten or deleted.
            </Text>

            {conflict.unsyncedOutboxCount > 0 ? (
              <Text style={[typography.caption, { color: colors.error }]}>
                Warning: You have {conflict.unsyncedOutboxCount} unsynced offline item(s) in this guest session.
              </Text>
            ) : null}

            <View style={styles.prefRow}>
              <Text style={[typography.bodySmall, { color: colors.textPrimary, flex: 1, marginRight: 8 }]}>
                Import guest locality ({conflict.guestHomeLocality?.name ?? 'Goa'} &amp; {conflict.guestFollowedLocalities.length} followed)
              </Text>
              <Switch value={migrateLocalities} onValueChange={setMigrateLocalities} />
            </View>

            <View style={styles.prefRow}>
              <Text style={[typography.bodySmall, { color: colors.textPrimary, flex: 1, marginRight: 8 }]}>
                Import notification &amp; language preferences
              </Text>
              <Switch value={migratePrefs} onValueChange={setMigratePrefs} />
            </View>

            {conflict.provider === 'password' ? (
              <AppInput
                label={`Password for ${conflict.email ?? 'existing account'}`}
                placeholder="Enter existing account password"
                secureTextEntry
                value={conflictPassword}
                onChangeText={setConflictPassword}
              />
            ) : null}

            <View style={{ gap: spacing.sm }}>
              <AppButton
                title="Switch & Migrate Safe Preferences"
                variant="primary"
                fullWidth
                loading={busyAction === 'conflict_switch'}
                onPress={() => void handleSwitchWithMigration()}
              />
              {conflict.provider === 'password' && conflict.email ? (
                <AppButton
                  title="Forgot Password? Send Reset Email"
                  variant="secondary"
                  fullWidth
                  loading={busyAction === 'conflict_reset'}
                  onPress={() => void handleSendConflictReset()}
                />
              ) : null}
              <AppButton
                title="Cancel & Stay in Current Session"
                variant="outline"
                fullWidth
                disabled={Boolean(busyAction)}
                onPress={() => setConflict(null)}
              />
            </View>
          </View>
        ) : null}

        {/* Link Google Card */}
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
          <View style={styles.rowBetween}>
            <Text style={[typography.h3, { color: colors.textPrimary }]}>Google Account</Text>
            <StatusPill
              label={hasGoogleLinked ? 'LINKED' : 'NOT LINKED'}
              tone={hasGoogleLinked ? 'success' : 'neutral'}
            />
          </View>
          <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
            {hasGoogleLinked
              ? 'Google is linked to this Firebase UID.'
              : 'Link Google with linkWithCredential() while preserving your current UID, locality choices, and activity.'}
          </Text>
          {!hasGoogleLinked ? (
            <AppButton
              title="Link Google Account"
              variant="outline"
              fullWidth
              loading={busyAction === 'google'}
              disabled={Boolean(busyAction && busyAction !== 'google')}
              onPress={() => void handleLinkGoogle()}
            />
          ) : null}
        </View>

        {/* Link Email & Password Card */}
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
          <View style={styles.rowBetween}>
            <Text style={[typography.h3, { color: colors.textPrimary }]}>Email &amp; Password</Text>
            <StatusPill
              label={hasEmailLinked ? 'LINKED' : 'NOT LINKED'}
              tone={hasEmailLinked ? 'success' : 'neutral'}
            />
          </View>

          {!hasEmailLinked ? (
            <>
              <AppInput
                label="Display name"
                placeholder="e.g. Rohan Naik"
                value={displayName}
                onChangeText={setDisplayName}
                maxLength={CONTENT_LIMITS.DISPLAY_NAME_MAX}
              />
              <AppInput
                label="Email address"
                placeholder="you@example.com"
                keyboardType="email-address"
                autoCapitalize="none"
                leftSlot={<Mail size={18} color={colors.textSecondary} />}
                value={email}
                onChangeText={setEmail}
              />
              <AppInput
                label="Create password"
                placeholder="Minimum 6 characters"
                secureTextEntry={!showPassword}
                value={password}
                onChangeText={setPassword}
                rightSlot={
                  <Pressable onPress={() => setShowPassword((prev) => !prev)}>
                    {showPassword ? (
                      <EyeOff size={18} color={colors.textSecondary} />
                    ) : (
                      <Eye size={18} color={colors.textSecondary} />
                    )}
                  </Pressable>
                }
              />
              <AppButton
                title="Link Email & Password"
                fullWidth
                loading={busyAction === 'email'}
                disabled={Boolean(busyAction && busyAction !== 'email')}
                onPress={() => void handleLinkEmail()}
              />
            </>
          ) : (
            <View style={{ gap: spacing.sm }}>
              <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
                {emailVerified
                  ? `Your email (${firebaseUser?.email ?? ''}) is verified.`
                  : `Verify ${firebaseUser?.email ?? 'your email'} to mark your account status as registered & verified by email.`}
              </Text>
              {!emailVerified ? (
                <>
                  <AppButton
                    title="Send Verification Email"
                    variant="secondary"
                    fullWidth
                    loading={busyAction === 'send_verify'}
                    onPress={() => void handleSendVerification()}
                  />
                  <AppButton
                    title="I've Verified — Refresh Status"
                    variant="outline"
                    fullWidth
                    loading={busyAction === 'refresh_verify'}
                    onPress={() => void handleRefreshVerification()}
                  />
                </>
              ) : null}
            </View>
          )}
        </View>

        {/* Independent Neighbourhood Verification Link */}
        {accountState !== 'GUEST' && accountState !== 'VERIFIED_MEMBER' ? (
          <AppButton
            title="Optional: Request Neighbourhood Verification"
            variant="secondary"
            fullWidth
            leftIcon={<UserCheck size={17} color={colors.primaryDark} />}
            onPress={() => navigation.navigate('VerificationRequest')}
          />
        ) : null}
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
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  metaGrid: {
    gap: 4,
  },
  noticeRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  bannerBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
  },
  prefRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
});
