import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Home, MapPin, ShieldCheck } from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { APP_DISPLAY_NAME } from '../../../config/env';
import { AppButton, useTheme } from '../../../design-system';
import type { AuthStackParamList } from '../../../navigation/types';

export function WelcomeScreen(): React.JSX.Element {
  const { colors, radii, shadows, spacing, typography } = useTheme();
  const navigation = useNavigation<NativeStackNavigationProp<AuthStackParamList>>();

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: colors.background }]}>
      <View style={[styles.body, { padding: spacing.xl }]}>
        <View style={styles.brandBlock}>
          <View style={[styles.logoCircle, { backgroundColor: colors.primary }]}>
            <Home size={34} color={colors.onPrimary} strokeWidth={2.2} />
          </View>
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
        </View>
      </View>

      <View style={[styles.footer, { padding: spacing.xl, gap: spacing.md }]}>
        <AppButton
          title="Create an account"
          size="lg"
          fullWidth
          onPress={() => navigation.navigate('Register')}
        />
        <AppButton
          title="Sign in"
          variant="outline"
          size="lg"
          fullWidth
          onPress={() => navigation.navigate('Login')}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'space-between',
  },
  body: {
    flex: 1,
    justifyContent: 'center',
    gap: 28,
  },
  brandBlock: {
    alignItems: 'center',
  },
  logoCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trustCard: {
    borderWidth: 1,
  },
  trustRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  footer: {},
});
