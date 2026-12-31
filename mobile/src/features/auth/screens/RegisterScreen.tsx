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
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Controller, useForm } from 'react-hook-form';
import { Mail, User } from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { z } from 'zod';
import { CONTENT_LIMITS } from "../../../shared";
import { AppButton, AppInput, useTheme } from '../../../design-system';
import type { AuthStackParamList } from '../../../navigation/types';
import { getFriendlyErrorMessage } from '../../../services/errorHandler';
import { registerWithEmail } from '../services/authService';

const registerSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(CONTENT_LIMITS.DISPLAY_NAME_MIN, 'Name must be at least 2 characters')
    .max(CONTENT_LIMITS.DISPLAY_NAME_MAX, 'Name must be 50 characters or fewer'),
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

type RegisterValues = z.infer<typeof registerSchema>;

export function RegisterScreen(): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();
  const navigation = useNavigation<NativeStackNavigationProp<AuthStackParamList>>();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const {
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: { displayName: '', email: '', password: '' },
  });

  const onSubmit = async (values: RegisterValues) => {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await registerWithEmail(values.displayName, values.email, values.password);
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView
      edges={['bottom', 'left', 'right']}
      style={[styles.root, { backgroundColor: colors.background }]}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'android' ? 'height' : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: spacing.xl, gap: spacing.lg }}
        >
          <View>
            <Text style={[typography.h1, { color: colors.textPrimary }]}>
              Join your neighbourhood
            </Text>
            <Text style={[typography.bodySmall, { color: colors.textSecondary, marginTop: 4 }]}>
              Create your account, then select your Goa locality.
            </Text>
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

          <View style={{ gap: spacing.md }}>
            <Controller
              control={control}
              name="displayName"
              render={({ field: { onChange, onBlur, value } }) => (
                <AppInput
                  label="Full name"
                  placeholder="e.g. Rohan Naik"
                  leftSlot={<User size={18} color={colors.textSecondary} />}
                  value={value}
                  onChangeText={onChange}
                  onBlur={onBlur}
                  errorText={errors.displayName?.message}
                />
              )}
            />

            <Controller
              control={control}
              name="email"
              render={({ field: { onChange, onBlur, value } }) => (
                <AppInput
                  label="Email address"
                  placeholder="you@example.com"
                  keyboardType="email-address"
                  autoCapitalize="none"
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
                  placeholder="Minimum 6 characters"
                  secureTextEntry
                  value={value}
                  onChangeText={onChange}
                  onBlur={onBlur}
                  errorText={errors.password?.message}
                />
              )}
            />
          </View>

          <AppButton
            title="Create account"
            size="lg"
            fullWidth
            loading={submitting}
            onPress={handleSubmit(onSubmit)}
          />

          <View style={styles.switchRow}>
            <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
              Already have an account?{' '}
            </Text>
            <Pressable onPress={() => navigation.navigate('Login')}>
              <Text style={[typography.bodySmall, { color: colors.primary, fontWeight: '600' }]}>
                Sign in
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
  errorBox: {
    borderWidth: 1,
  },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'center',
  },
});
