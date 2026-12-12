import React, { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import type { ConfirmationResult } from '../../../config/authClient';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Controller, useForm } from 'react-hook-form';
import { Eye, EyeOff, Mail, Phone } from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { z } from 'zod';
import {
  AppButton,
  AppInput,
  CategoryChip,
  useTheme,
} from '../../../design-system';
import type { AuthStackParamList } from '../../../navigation/types';
import { getFriendlyErrorMessage } from '../../../services/errorHandler';
import { useAuth } from '../context/AuthContext';
import {
  confirmPhoneOtp,
  continueAsGuest,
  sendPhoneOtp,
  signInWithEmail,
  signInWithGoogleNative,
} from '../services/authService';

const emailLoginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

type EmailLoginValues = z.infer<typeof emailLoginSchema>;

export function LoginScreen(): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();
  const navigation = useNavigation<NativeStackNavigationProp<AuthStackParamList>>();
  const { guestConfig } = useAuth();

  const [mode, setMode] = useState<'email' | 'phone'>('email');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Phone OTP state
  const [phoneInput, setPhoneInput] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [otpConfirm, setOtpConfirm] =
    useState<ConfirmationResult | null>(null);

  const {
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<EmailLoginValues>({
    resolver: zodResolver(emailLoginSchema),
    defaultValues: { email: '', password: '' },
  });

  const onSubmitEmail = async (values: EmailLoginValues) => {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await signInWithEmail(values.email, values.password);
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await signInWithGoogleNative();
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleGuestEntry = async () => {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await continueAsGuest();
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendOtp = async () => {
    if (phoneInput.trim().length < 10) {
      setErrorMsg('Enter a 10-digit Indian mobile number or include +91.');
      return;
    }
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const confirmation = await sendPhoneOtp(phoneInput);
      setOtpConfirm(confirmation);
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async () => {
    if (!otpConfirm || otpInput.trim().length < 6) {
      setErrorMsg('Enter the 6-digit OTP sent to your phone.');
      return;
    }
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await confirmPhoneOtp(otpConfirm, otpInput);
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'android' ? 'height' : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: spacing.xl, gap: spacing.lg }}
        >
          <View>
            <Text style={[typography.h1, { color: colors.textPrimary }]}>Welcome back</Text>
            <Text style={[typography.bodySmall, { color: colors.textSecondary, marginTop: 4 }]}>
              Sign in to reconnect with your locality
            </Text>
          </View>

          <View style={styles.modeRow}>
            <CategoryChip
              label="Email"
              selected={mode === 'email'}
              onPress={() => {
                setMode('email');
                setErrorMsg(null);
              }}
            />
            <CategoryChip
              label="Phone OTP (+91)"
              selected={mode === 'phone'}
              onPress={() => {
                setMode('phone');
                setErrorMsg(null);
              }}
            />
          </View>

          {errorMsg ? (
            <View
              style={[
                styles.errorBox,
                {
                  backgroundColor: '#FDECEC',
                  borderColor: colors.error,
                  borderRadius: radii.md,
                  padding: spacing.md,
                },
              ]}
            >
              <Text style={[typography.bodySmall, { color: colors.error }]}>{errorMsg}</Text>
            </View>
          ) : null}

          {mode === 'email' ? (
            <View style={{ gap: spacing.md }}>
              <Controller
                control={control}
                name="email"
                render={({ field: { onChange, onBlur, value } }) => (
                  <AppInput
                    label="Email address"
                    placeholder="you@example.com"
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoComplete="email"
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
                    value={value}
                    onChangeText={onChange}
                    onBlur={onBlur}
                    errorText={errors.password?.message}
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
                )}
              />

              <Pressable onPress={() => navigation.navigate('ForgotPassword')}>
                <Text style={[typography.label, { color: colors.primary, alignSelf: 'flex-end' }]}>
                  Forgot password?
                </Text>
              </Pressable>

              <AppButton
                title="Sign in"
                size="lg"
                fullWidth
                loading={submitting}
                onPress={handleSubmit(onSubmitEmail)}
              />
            </View>
          ) : (
            <View style={{ gap: spacing.md }}>
              <AppInput
                label="Mobile number"
                placeholder="+91 98220 00000"
                keyboardType="phone-pad"
                leftSlot={<Phone size={18} color={colors.textSecondary} />}
                value={phoneInput}
                onChangeText={setPhoneInput}
                helperText="Phone sign-in verifies your number only; resident badge requires separate locality review."
              />

              {otpConfirm ? (
                <>
                  <AppInput
                    label="6-digit OTP"
                    placeholder="123456"
                    keyboardType="number-pad"
                    maxLength={6}
                    value={otpInput}
                    onChangeText={setOtpInput}
                  />
                  <AppButton
                    title="Verify OTP & Sign in"
                    size="lg"
                    fullWidth
                    loading={submitting}
                    onPress={handleVerifyOtp}
                  />
                </>
              ) : (
                <AppButton
                  title="Send OTP"
                  size="lg"
                  fullWidth
                  loading={submitting}
                  onPress={handleSendOtp}
                />
              )}
            </View>
          )}

          <View style={styles.dividerRow}>
            <View style={[styles.dividerLine, { backgroundColor: colors.border }]} />
            <Text style={[typography.caption, { color: colors.textSecondary, marginHorizontal: spacing.md }]}>
              OR
            </Text>
            <View style={[styles.dividerLine, { backgroundColor: colors.border }]} />
          </View>

          <AppButton
            title="Continue with Google"
            variant="outline"
            size="lg"
            fullWidth
            disabled={submitting}
            onPress={handleGoogleSignIn}
          />

          {guestConfig.guestAccessEnabled ? (
            <AppButton
              title="Continue as Guest"
              variant="ghost"
              size="md"
              fullWidth
              disabled={submitting}
              onPress={handleGuestEntry}
            />
          ) : null}

          <View style={styles.switchRow}>
            <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
              New to Goa Connect?{' '}
            </Text>
            <Pressable onPress={() => navigation.navigate('Register')}>
              <Text style={[typography.bodySmall, { color: colors.primary, fontWeight: '600' }]}>
                Create account
              </Text>
            </Pressable>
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
  modeRow: {
    flexDirection: 'row',
    gap: 8,
  },
  errorBox: {
    borderWidth: 1,
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dividerLine: {
    flex: 1,
    height: 1,
  },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: 8,
  },
});
