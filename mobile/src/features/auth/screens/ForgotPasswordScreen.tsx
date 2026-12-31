import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';
import { SafeAreaView } from 'react-native-safe-area-context';
import { z } from 'zod';
import { AppButton, AppInput, useTheme } from '../../../design-system';
import { getFriendlyErrorMessage } from '../../../services/errorHandler';
import { requestPasswordReset } from '../services/authService';

const resetSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
});

export function ForgotPasswordScreen(): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();
  const [sent, setSent] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const {
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<{ email: string }>({
    resolver: zodResolver(resetSchema),
    defaultValues: { email: '' },
  });

  const onSubmit = async (values: { email: string }) => {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await requestPasswordReset(values.email);
      setSent(true);
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView
      edges={['bottom', 'left', 'right']}
      style={[styles.root, { backgroundColor: colors.background, padding: spacing.xl }]}
    >
      <Text style={[typography.h1, { color: colors.textPrimary }]}>Reset password</Text>
      <Text style={[typography.bodySmall, { color: colors.textSecondary, marginTop: 4 }]}>
        We will send a password reset link to your email address.
      </Text>

      {sent ? (
        <View
          style={[
            styles.noticeBox,
            {
              backgroundColor: colors.primaryLight,
              borderRadius: radii.md,
              padding: spacing.lg,
              marginTop: spacing.xl,
            },
          ]}
        >
          <Text style={[typography.body, { color: colors.primaryDark }]}>
            Password reset email sent. Check your inbox and return to Sign in.
          </Text>
        </View>
      ) : (
        <View style={{ marginTop: spacing.xl, gap: spacing.md }}>
          {errorMsg ? (
            <Text style={[typography.bodySmall, { color: colors.error }]}>{errorMsg}</Text>
          ) : null}

          <Controller
            control={control}
            name="email"
            render={({ field: { onChange, onBlur, value } }) => (
              <AppInput
                label="Email address"
                placeholder="you@example.com"
                keyboardType="email-address"
                autoCapitalize="none"
                value={value}
                onChangeText={onChange}
                onBlur={onBlur}
                errorText={errors.email?.message}
              />
            )}
          />

          <AppButton
            title="Send reset link"
            size="lg"
            fullWidth
            loading={submitting}
            onPress={handleSubmit(onSubmit)}
          />
        </View>
      )}
    </SafeAreaView>
  );
}

export function SuspendedAccountScreen({
  onSignOut,
}: {
  onSignOut: () => void;
}): React.JSX.Element {
  const { colors, spacing, typography } = useTheme();
  return (
    <SafeAreaView
      style={[
        styles.root,
        { backgroundColor: colors.background, padding: spacing.xl, justifyContent: 'center' },
      ]}
    >
      <Text style={[typography.h1, { color: colors.error }]}>Account suspended</Text>
      <Text style={[typography.body, { color: colors.textSecondary, marginTop: spacing.sm }]}>
        Your Goa Connect account is currently suspended under community moderation policy.
      </Text>
      <View style={{ marginTop: spacing.xl }}>
        <AppButton title="Sign out" variant="outline" fullWidth onPress={onSignOut} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  noticeBox: {},
});
