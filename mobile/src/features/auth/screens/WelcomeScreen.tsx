import React, { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Mail, MapPin, Rss, ShieldCheck, User } from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { APP_DISPLAY_NAME } from '../../../config/env';
import { useTheme } from '../../../design-system';
import type { AuthStackParamList } from '../../../navigation/types';
import { getFriendlyErrorMessage } from '../../../services/errorHandler';
import { GoogleGIcon } from '../components/GoogleGIcon';
import { useAuth } from '../context/AuthContext';
import { continueAsGuest, signInWithGoogleNative } from '../services/authService';

const PRIVACY_POLICY_URL =
  'https://prashiln79.github.io/Nextdoor/privacy-policy.html';

interface HighlightItem {
  key: string;
  title: string;
  description: string;
  icon: 'pin' | 'shield' | 'rss';
}

export function WelcomeScreen(): React.JSX.Element {
  const { colors, isDark, radii, spacing, typography } = useTheme();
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

  const openLegalUrl = (url: string) => {
    Linking.openURL(url).catch(() => undefined);
  };

  const highlights: HighlightItem[] = [
    {
      key: 'locality',
      title: 'Choose your locality',
      description: 'Find updates from any Goa taluka, town or village.',
      icon: 'pin',
    },
    {
      key: 'privacy',
      title: 'Your privacy, our priority',
      description:
        'Only your village or town name is shown publicly. We never share your street address.',
      icon: 'shield',
    },
    ...(guestConfig.guestAccessEnabled
      ? [
          {
            key: 'updates',
            title: 'Stay updated',
            description:
              'Get local news, events and community updates as a guest or registered user.',
            icon: 'rss' as const,
          },
        ]
      : []),
  ];

  const renderHighlightIcon = (kind: HighlightItem['icon']) => {
    const iconColor = colors.primary;
    switch (kind) {
      case 'pin':
        return <MapPin size={20} color={iconColor} strokeWidth={2.1} />;
      case 'shield':
        return <ShieldCheck size={20} color={iconColor} strokeWidth={2.1} />;
      case 'rss':
        return <Rss size={20} color={iconColor} strokeWidth={2.1} />;
    }
  };

  const isAnyBusy = busyMode !== null;

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: colors.surface }]}>
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingHorizontal: spacing.xl, paddingVertical: spacing.xxl },
        ]}
        bounces={false}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.body, { gap: spacing.xxxl }]}>
          <View style={styles.brandBlock}>
            <View
              style={[
                styles.logoWrapper,
                {
                  shadowColor: colors.primaryDark,
                  shadowOpacity: isDark ? 0.28 : 0.14,
                },
              ]}
            >
              <Image
                source={require('../../../../assets/icon.png')}
                style={styles.logoImage}
                accessibilityLabel="Goa Connect logo"
              />
            </View>

            <Text
              style={[
                typography.display,
                styles.brandTitle,
                { color: colors.textPrimary, marginTop: spacing.xl },
              ]}
            >
              {APP_DISPLAY_NAME}
            </Text>

            <Text
              style={[
                typography.body,
                styles.brandSubtitle,
                { color: colors.textSecondary, marginTop: spacing.sm },
              ]}
            >
              Everything happening around your village and neighbourhood, in one trusted place.
            </Text>
          </View>

          <View
            style={[
              styles.highlightCard,
              {
                backgroundColor: isDark ? colors.surfaceMuted : '#F7F9F7',
                borderRadius: 20,
                paddingHorizontal: spacing.lg,
                paddingVertical: spacing.xl,
                gap: spacing.xl,
              },
            ]}
          >
            {highlights.map((item) => (
              <View key={item.key} style={styles.highlightRow}>
                <View
                  style={[
                    styles.iconBadge,
                    { backgroundColor: colors.primaryLight },
                  ]}
                >
                  {renderHighlightIcon(item.icon)}
                </View>
                <View style={styles.highlightTextCol}>
                  <Text
                    style={[
                      typography.h3,
                      styles.highlightTitle,
                      { color: colors.textPrimary },
                    ]}
                  >
                    {item.title}
                  </Text>
                  <Text
                    style={[
                      typography.bodySmall,
                      styles.highlightDesc,
                      { color: colors.textSecondary },
                    ]}
                  >
                    {item.description}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        </View>

        <View style={[styles.footer, { marginTop: spacing.xxl, gap: spacing.md }]}>
          {errorMsg ? (
            <View
              style={[
                styles.errorBox,
                {
                  backgroundColor: isDark ? 'rgba(238, 96, 96, 0.14)' : '#FDECEC',
                  borderColor: colors.error,
                  borderRadius: radii.md,
                  paddingHorizontal: spacing.md,
                  paddingVertical: spacing.sm,
                },
              ]}
            >
              <Text
                style={[
                  typography.bodySmall,
                  { color: colors.error, textAlign: 'center' },
                ]}
              >
                {errorMsg}
              </Text>
            </View>
          ) : null}

          <View style={{ gap: spacing.md }}>
            <Pressable
              onPress={() => void handleContinueWithGoogle()}
              disabled={isAnyBusy}
              accessibilityRole="button"
              accessibilityLabel="Continue with Google"
              accessibilityState={{ disabled: isAnyBusy, busy: busyMode === 'google' }}
              style={({ pressed }) => [
                styles.ctaButton,
                {
                  backgroundColor: pressed ? colors.primaryDark : colors.primary,
                  borderRadius: radii.pill,
                  opacity: isAnyBusy && busyMode !== 'google' ? 0.55 : 1,
                },
              ]}
            >
              {busyMode === 'google' ? (
                <ActivityIndicator size="small" color={colors.onPrimary} />
              ) : (
                <View style={styles.ctaContent}>
                  <GoogleGIcon size={26} withBadge />
                  <Text
                    style={[
                      typography.button,
                      styles.ctaText,
                      { color: colors.onPrimary },
                    ]}
                  >
                    Continue with Google
                  </Text>
                </View>
              )}
            </Pressable>

            <Pressable
              onPress={() => navigation.navigate('Login')}
              disabled={isAnyBusy}
              accessibilityRole="button"
              accessibilityLabel="Continue with Email"
              accessibilityState={{ disabled: isAnyBusy }}
              style={({ pressed }) => [
                styles.ctaButton,
                styles.emailButton,
                {
                  backgroundColor: pressed ? colors.surfaceMuted : colors.surface,
                  borderColor: isDark ? colors.border : '#C8CFC9',
                  borderRadius: radii.pill,
                  opacity: isAnyBusy ? 0.55 : 1,
                },
              ]}
            >
              <View style={styles.ctaContent}>
                <Mail size={20} color={colors.textPrimary} strokeWidth={2} />
                <Text
                  style={[
                    typography.button,
                    styles.ctaText,
                    { color: colors.textPrimary },
                  ]}
                >
                  Continue with Email
                </Text>
              </View>
            </Pressable>

            {guestConfig.guestAccessEnabled ? (
              <Pressable
                onPress={() => void handleContinueAsGuest()}
                disabled={isAnyBusy}
                accessibilityRole="button"
                accessibilityLabel="Browse as Guest"
                accessibilityState={{ disabled: isAnyBusy, busy: busyMode === 'guest' }}
                style={({ pressed }) => [
                  styles.ctaButton,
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
                  <View style={styles.ctaContent}>
                    <User size={20} color={colors.primary} strokeWidth={2.1} />
                    <Text
                      style={[
                        typography.button,
                        styles.ctaText,
                        { color: colors.primary },
                      ]}
                    >
                      Browse as Guest
                    </Text>
                  </View>
                )}
              </Pressable>
            ) : null}
          </View>

          <Text
            style={[
              typography.caption,
              styles.legalText,
              { color: colors.textSecondary, marginTop: spacing.xs },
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
  logoWrapper: {
    borderRadius: 22,
    elevation: 4,
    shadowOffset: { width: 0, height: 6 },
    shadowRadius: 14,
  },
  logoImage: {
    width: 82,
    height: 82,
    borderRadius: 22,
  },
  brandTitle: {
    fontSize: 30,
    lineHeight: 36,
    fontWeight: '800',
    letterSpacing: -0.5,
    textAlign: 'center',
  },
  brandSubtitle: {
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
    maxWidth: 310,
  },
  highlightCard: {
    width: '100%',
  },
  highlightRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 14,
  },
  iconBadge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  highlightTextCol: {
    flex: 1,
  },
  highlightTitle: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '700',
  },
  highlightDesc: {
    fontSize: 13.5,
    lineHeight: 19,
    marginTop: 2,
  },
  footer: {
    width: '100%',
  },
  errorBox: {
    borderWidth: 1,
  },
  ctaButton: {
    minHeight: 54,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
  },
  emailButton: {
    borderWidth: 1,
  },
  ctaContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  ctaText: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '700',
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
