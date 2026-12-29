import React, { useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Compass, MapPin, ShieldCheck } from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { APP_DISPLAY_NAME } from '../../../config/env';
import { AppButton, useTheme } from '../../../design-system';
import type { AuthStackParamList } from '../../../navigation/types';
import { getFriendlyErrorMessage } from '../../../services/errorHandler';
import { useAuth } from '../context/AuthContext';
import { continueAsGuest, signInWithGoogleNative } from '../services/authService';

export function WelcomeScreen(): React.JSX.Element {
  const { colors, radii, shadows, spacing, typography } = useTheme();
  const navigation = useNavigation<NativeStackNavigationProp<AuthStackParamList>>();
  const { guestConfig } = useAuth();

  const [busyMode, setBusyMode] = useState<'guest' | 'google' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleContinueAsGuest = async () => {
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

  const handleContinueWithGoogle = async () => {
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

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={[styles.scrollContent, { padding: spacing.xl, gap: spacing.xl }]}
        bounces={false}
      >
        <View style={[styles.body, { gap: spacing.xl }]}>
          <View style={styles.brandBlock}>
            <Image
              source={require('../../../../assets/icon.png')}
              style={styles.logoImage}
              accessibilityLabel="Goa Connect logo"
            />
            <Text style={[typography.display, { color: colors.textPrimary, marginTop: spacing.lg }]}>
              {APP_DISPLAY_NAME}
            </Text>
            <Text
              style={[
                typography.body,
                {
                  color: colors.textSecondary,
                  textAlign: 'center',
                  marginTop: spacing.sm,
                  maxWidth: 310,
                },
              ]}
            >
              Everything happening around your village and neighbourhood, in one trusted place.
            </Text>
          </View>

          <View
            style={[
              styles.trustCard,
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
            <View style={styles.trustRow}>
              <MapPin size={19} color={colors.primary} />
              <Text style={[typography.bodySmall, { color: colors.textPrimary, flex: 1 }]}>
                Choose your Goa locality manually — browse other talukas and villages anytime.
              </Text>
            </View>
            <View style={styles.trustRow}>
              <ShieldCheck size={19} color={colors.primary} />
              <Text style={[typography.bodySmall, { color: colors.textPrimary, flex: 1 }]}>
                Only your village or town name is displayed publicly — never your street address.
              </Text>
            </View>
            {guestConfig.guestAccessEnabled ? (
              <View style={styles.trustRow}>
                <Compass size={19} color={colors.primary} />
                <Text style={[typography.bodySmall, { color: colors.textPrimary, flex: 1 }]}>
                  Explore feeds and Goa news immediately as a Guest — register later without losing your preferences.
                </Text>
              </View>
            ) : null}
          </View>
        </View>

        <View style={[styles.footer, { gap: spacing.sm }]}>
          {errorMsg ? (
            <Text style={[typography.bodySmall, { color: colors.error, textAlign: 'center' }]}>
              {errorMsg}
            </Text>
          ) : null}

          <AppButton
            title="Continue with Google"
            size="lg"
            fullWidth
            loading={busyMode === 'google'}
            disabled={busyMode !== null && busyMode !== 'google'}
            onPress={() => void handleContinueWithGoogle()}
          />
          <AppButton
            title="Continue with Email"
            variant="secondary"
            size="lg"
            fullWidth
            disabled={busyMode !== null}
            onPress={() => navigation.navigate('Login')}
          />

          {guestConfig.guestAccessEnabled ? (
            <Pressable
              onPress={() => void handleContinueAsGuest()}
              disabled={busyMode !== null}
              accessibilityRole="button"
              accessibilityLabel="Browse as Guest"
              style={({ pressed }) => [
                styles.guestLink,
                { opacity: busyMode !== null && busyMode !== 'guest' ? 0.5 : pressed ? 0.65 : 1 },
              ]}
            >
              {busyMode === 'guest' ? (
                <ActivityIndicator size="small" color={colors.textSecondary} />
              ) : (
                <Text
                  style={[
                    typography.label,
                    { color: colors.textSecondary, textAlign: 'center', textDecorationLine: 'underline' },
                  ]}
                >
                  Browse as Guest
                </Text>
              )}
            </Pressable>
          ) : null}
        </View>
      </ScrollView>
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
  body: {
    flex: 1,
    justifyContent: 'center',
  },
  brandBlock: {
    alignItems: 'center',
  },
  logoImage: {
    width: 80,
    height: 80,
    borderRadius: 20,
  },
  trustCard: {
    borderWidth: 1,
  },
  trustRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  footer: {},
  guestLink: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
  },
});
