import React, { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Controller, useForm } from 'react-hook-form';
import { AlertCircle, Eye, EyeOff, Lock, Mail, User } from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { z } from 'zod';
import {
  AppButton,
  AppInput,
  useTheme,
} from '../../../design-system';
import type { AuthStackParamList } from '../../../navigation/types';
import { getFriendlyErrorMessage } from '../../../services/errorHandler';
import { GoogleGIcon } from '../components/GoogleGIcon';
import { useAuth } from '../context/AuthContext';
import {
  continueAsGuest,
  signInWithEmail,
  signInWithGoogleNative,
} from '../services/authService';

const PRIVACY_POLICY_URL =
  'https://prashiln79.github.io/Nextdoor/privacy-policy.html';

const emailLoginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

type EmailLoginValues = z.infer<typeof emailLoginSchema>;

export function LoginScreen(): React.JSX.Element {
  const { colors, isDark, radii, spacing, typography } = useTheme();
  const navigation = useNavigation<NativeStackNavigationProp<AuthStackParamList>>();
  const { guestConfig } = useAuth();

  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busyMode, setBusyMode] = useState<'email' | 'google' | 'guest' | null>(null);

  const {
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<EmailLoginValues>({
    resolver: zodResolver(emailLoginSchema),
    defaultValues: { email: '', password: '' },
  });

  const isAnyBusy = busyMode !== null;

  const onSubmitEmail = async (values: EmailLoginValues) => {
    setErrorMsg(null);
    setBusyMode('email');
    try {
      await signInWithEmail(values.email, values.password);
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setBusyMode(null);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setBusyMode('google');
    try {
      await signInWithGoogleNative();
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setBusyMode(null);
    }
  };

  const handleGuestEntry = async () => {
    setErrorMsg(null);
    setBusyMode('guest');
    try {
      await continueAsGuest();
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setBusyMode(null);
    }
  };

  const openLegalUrl = (url: string) => {
    Linking.openURL(url).catch(() => undefined);
  };

  return (
    <SafeAreaView
      edges={['bottom', 'left', 'right']}
      style={[styles.root, { backgroundColor: colors.surface }]}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}
      >
        <ScrollView
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingHorizontal: spacing.xl, paddingVertical: spacing.lg },
          ]}
        >
          <View>
            <View style={styles.headerBlock}>
              <View style={styles.brandRow}>
                <Image
                  source={require('../../../../assets/icon.png')}
                  style={styles.miniLogo}
                  accessibilityLabel="Goa Connect logo"
                />
                <Text
                  style={[
                    typography.label,
                    { color: colors.primary, fontWeight: '700', letterSpacing: 0.2 },
                  ]}
                >
                  Goa Connect
                </Text>
              </View>

              <Text
                style={[
                  typography.display,
                  styles.title,
                  { color: colors.textPrimary, marginTop: spacing.md },
                ]}
              >
                Welcome back
              </Text>
              <Text
                style={[
                  typography.bodySmall,
                  { color: colors.textSecondary, marginTop: 4 },
                ]}
              >
                Sign in with your email to reconnect with your village and neighbourhood.
              </Text>
            </View>

            {errorMsg ? (
              <View
                style={[
                  styles.errorBox,
                  {
                    backgroundColor: isDark ? 'rgba(238, 96, 96, 0.14)' : '#FDECEC',
                    borderColor: colors.error,
                    borderRadius: radii.md,
                    padding: spacing.md,
                    marginTop: spacing.lg,
                  },
                ]}
              >
                <AlertCircle size={18} color={colors.error} />
                <Text
                  style={[
                    typography.bodySmall,
                    { color: colors.error, flex: 1 },
                  ]}
                >
                  {errorMsg}
                </Text>
              </View>
            ) : null}

            <View
              style={[
                styles.formCard,
                {
                  backgroundColor: isDark ? colors.surfaceMuted : '#F7F9F7',
                  borderRadius: 20,
                  padding: spacing.lg,
                  marginTop: spacing.xl,
                  gap: spacing.md,
                },
              ]}
            >
              <Controller
                control={control}
                name="email"
                render={({ field: { onChange, onBlur, value } }) => (
                  <AppInput
                    label="Email address"
                    placeholder="you@example.com"
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="email"
                    returnKeyType="next"
                    leftSlot={<Mail size={18} color={colors.textSecondary} />}
                    value={value}
                    onChangeText={onChange}
                    onBlur={onBlur}
                    errorText={errors.email?.message}
                  />
                )}
              />

              <Controller
                control={control}
                name="password"
                render={({ field: { onChange, onBlur, value } }) => (
                  <AppInput
                    label="Password"
                    placeholder="Enter your password"
                    secureTextEntry={!showPassword}
                    autoCapitalize="none"
                    autoComplete="password"
                    returnKeyType="done"
                    onSubmitEditing={() => {
                      void handleSubmit(onSubmitEmail)();
                    }}
                    leftSlot={<Lock size={18} color={colors.textSecondary} />}
                    value={value}
                    onChangeText={onChange}
                    onBlur={onBlur}
                    errorText={errors.password?.message}
                    rightSlot={
                      <Pressable
                        onPress={() => setShowPassword((prev) => !prev)}
                        hitSlop={8}
                        accessibilityRole="button"
                        accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? (
                          <EyeOff size={18} color={colors.textSecondary} />
                        ) : (
                          <Eye size={18} color={colors.textSecondary} />
                        )}
                      </Pressable>
                    }
                  />
                )}
              />

              <Pressable
                onPress={() => navigation.navigate('ForgotPassword')}
                hitSlop={8}
                style={styles.forgotLink}
              >
                <Text
                  style={[
                    typography.label,
                    { color: colors.primary, fontWeight: '600' },
                  ]}
                >
                  Forgot password?
                </Text>
              </Pressable>

              <AppButton
                title="Sign in"
                size="lg"
                fullWidth
                loading={busyMode === 'email'}
                disabled={isAnyBusy && busyMode !== 'email'}
                onPress={handleSubmit(onSubmitEmail)}
                style={{ minHeight: 52 }}
              />
            </View>

            <View style={[styles.dividerRow, { marginVertical: spacing.xl }]}>
              <View style={[styles.dividerLine, { backgroundColor: colors.border }]} />
              <Text
                style={[
                  typography.caption,
                  { color: colors.textSecondary, marginHorizontal: spacing.md },
                ]}
              >
                OR
              </Text>
              <View style={[styles.dividerLine, { backgroundColor: colors.border }]} />
            </View>

            <View style={{ gap: spacing.md }}>
              <Pressable
                onPress={() => void handleGoogleSignIn()}
                disabled={isAnyBusy}
                accessibilityRole="button"
                accessibilityLabel="Continue with Google"
                accessibilityState={{ disabled: isAnyBusy, busy: busyMode === 'google' }}
                style={({ pressed }) => [
                  styles.socialButton,
                  {
                    backgroundColor: pressed ? colors.surfaceMuted : colors.surface,
                    borderColor: isDark ? colors.border : '#C8CFC9',
                    borderRadius: radii.pill,
                    opacity: isAnyBusy && busyMode !== 'google' ? 0.55 : 1,
                  },
                ]}
              >
                {busyMode === 'google' ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : (
                  <View style={styles.socialContent}>
                    <GoogleGIcon size={20} withBadge={false} />
                    <Text
                      style={[
                        typography.button,
                        { color: colors.textPrimary, fontWeight: '700' },
                      ]}
                    >
                      Continue with Google
                    </Text>
                  </View>
                )}
              </Pressable>

              {guestConfig.guestAccessEnabled ? (
                <Pressable
                  onPress={() => void handleGuestEntry()}
                  disabled={isAnyBusy}
                  accessibilityRole="button"
                  accessibilityLabel="Browse as Guest"
                  accessibilityState={{ disabled: isAnyBusy, busy: busyMode === 'guest' }}
                  style={({ pressed }) => [
                    styles.guestButton,
                    {
                      backgroundColor: pressed
                        ? isDark
                          ? '#1E432D'
                          : '#D7ECDE'
                        : colors.primaryLight,
                      borderRadius: radii.pill,
                      opacity: isAnyBusy && busyMode !== 'guest' ? 0.55 : 1,
                    },
                  ]}
                >
                  {busyMode === 'guest' ? (
                    <ActivityIndicator size="small" color={colors.primary} />
                  ) : (
                    <View style={styles.socialContent}>
                      <User size={18} color={colors.primary} strokeWidth={2.1} />
                      <Text
                        style={[
                          typography.button,
                          { color: colors.primary, fontWeight: '700' },
                        ]}
                      >
                        Browse as Guest
                      </Text>
                    </View>
                  )}
                </Pressable>
              ) : null}
            </View>
          </View>

          <View style={[styles.bottomArea, { marginTop: spacing.xxl, gap: spacing.sm }]}>
            <View style={styles.switchRow}>
              <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
                New to Goa Connect?{' '}
              </Text>
              <Pressable onPress={() => navigation.navigate('Register')} hitSlop={8}>
                <Text
                  style={[
                    typography.bodySmall,
                    { color: colors.primary, fontWeight: '700' },
                  ]}
                >
                  Create account
                </Text>
              </Pressable>
            </View>

            <Text
              style={[
                typography.caption,
                styles.legalText,
                { color: colors.textSecondary },
              ]}
            >
              By continuing, you agree to our{' '}
              <Text
                style={[styles.legalLink, { color: colors.primary }]}
                onPress={() => openLegalUrl(PRIVACY_POLICY_URL)}
              >
                Terms of Service
              </Text>{' '}
              and{' '}
              <Text
                style={[styles.legalLink, { color: colors.primary }]}
                onPress={() => openLegalUrl(PRIVACY_POLICY_URL)}
              >
                Privacy Policy
              </Text>
              .
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'space-between',
  },
  headerBlock: {
    alignItems: 'flex-start',
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  miniLogo: {
    width: 28,
    height: 28,
    borderRadius: 8,
  },
  title: {
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
  },
  formCard: {
    width: '100%',
  },
  forgotLink: {
    alignSelf: 'flex-end',
    marginTop: -2,
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dividerLine: {
    flex: 1,
    height: 1,
  },
  socialButton: {
    minHeight: 52,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
  },
  guestButton: {
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
  },
  socialContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  bottomArea: {
    alignItems: 'center',
  },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'center',
  },
  legalText: {
    fontSize: 12.5,
    lineHeight: 19,
    textAlign: 'center',
    paddingHorizontal: 12,
  },
  legalLink: {
    textDecorationLine: 'underline',
    fontWeight: '600',
  },
});
