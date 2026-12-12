import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Mail, ShieldCheck, UserPlus, X } from 'lucide-react-native';
import { AppButton, useTheme } from '../../../design-system';
import { getFriendlyErrorMessage } from '../../../services/errorHandler';
import { useAuth } from '../context/AuthContext';
import { linkCurrentUserWithGoogle } from '../services/authService';
import { trackPromptShownAndConverted } from '../services/guestAccessService';

export function AccountUpgradePromptModal(): React.JSX.Element {
  const { colors, radii, shadows, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const {
    accountState,
    upgradePrompt,
    dismissUpgradePrompt,
    refreshProfile,
  } = useAuth();

  const [linkingGoogle, setLinkingGoogle] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!upgradePrompt?.visible) {
    return <></>;
  }

  const handleClose = () => {
    if (linkingGoogle) return;
    setErrorMsg(null);
    dismissUpgradePrompt();
  };

  const handleContinueWithGoogle = async () => {
    setErrorMsg(null);
    setLinkingGoogle(true);
    try {
      const res = await linkCurrentUserWithGoogle();
      if (res.status === 'cancelled') {
        return;
      }
      if (res.status === 'conflict') {
        dismissUpgradePrompt();
        navigation.navigate('AccountUpgrade', {
          focusMode: 'google',
          sourceAction: upgradePrompt.action,
          sourceScreen: upgradePrompt.sourceScreen,
          initialConflict: res.conflict,
        });
        return;
      }
      trackPromptShownAndConverted({
        action: upgradePrompt.action,
        sourceScreen: upgradePrompt.sourceScreen,
        accountState,
        method: 'google',
        converted: true,
      });
      await refreshProfile();
      dismissUpgradePrompt();
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setLinkingGoogle(false);
    }
  };

  const handleContinueWithEmail = () => {
    const action = upgradePrompt.action;
    const sourceScreen = upgradePrompt.sourceScreen;
    dismissUpgradePrompt();
    navigation.navigate('AccountUpgrade', {
      focusMode: 'email',
      sourceAction: action,
      sourceScreen,
    });
  };

  return (
    <Modal
      visible={upgradePrompt.visible}
      transparent
      animationType="fade"
      onRequestClose={handleClose}
    >
      <Pressable
        style={[styles.backdrop, { backgroundColor: colors.scrim }]}
        onPress={handleClose}
      >
        <Pressable
          style={[
            styles.sheet,
            shadows.floating,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderTopLeftRadius: radii.sheet,
              borderTopRightRadius: radii.sheet,
              paddingHorizontal: spacing.lg,
              paddingTop: spacing.lg,
              paddingBottom: insets.bottom + spacing.xl,
              gap: spacing.md,
            },
          ]}
          onPress={(e) => e.stopPropagation()}
        >
          <View style={styles.headerRow}>
            <View style={[styles.iconBadge, { backgroundColor: colors.primaryLight }]}>
              <UserPlus size={20} color={colors.primaryDark} />
            </View>
            <Pressable
              onPress={handleClose}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Close upgrade prompt"
            >
              <X size={20} color={colors.textSecondary} />
            </Pressable>
          </View>

          <Text style={[typography.h2, { color: colors.textPrimary }]}>
            {upgradePrompt.title}
          </Text>
          <Text style={[typography.body, { color: colors.textSecondary }]}>
            {upgradePrompt.message}
          </Text>

          <View
            style={[
              styles.preserveBanner,
              {
                backgroundColor: colors.primaryLight,
                borderRadius: radii.md,
                padding: spacing.md,
              },
            ]}
          >
            <ShieldCheck size={17} color={colors.primaryDark} />
            <Text style={[typography.caption, { color: colors.primaryDark, flex: 1, marginLeft: 8 }]}>
              Your Goa locality choices and saved preferences stay intact when you upgrade your guest session.
            </Text>
          </View>

          {errorMsg ? (
            <Text style={[typography.bodySmall, { color: colors.error }]}>{errorMsg}</Text>
          ) : null}

          <View style={{ gap: spacing.sm, marginTop: spacing.xs }}>
            <AppButton
              title="Continue with Google"
              size="lg"
              fullWidth
              loading={linkingGoogle}
              onPress={() => void handleContinueWithGoogle()}
            />
            <AppButton
              title="Add Email & Password"
              variant="secondary"
              size="lg"
              fullWidth
              disabled={linkingGoogle}
              leftIcon={<Mail size={17} color={colors.primaryDark} />}
              onPress={handleContinueWithEmail}
            />
            <AppButton
              title="Not now"
              variant="outline"
              size="md"
              fullWidth
              disabled={linkingGoogle}
              onPress={handleClose}
            />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopWidth: 1,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  iconBadge: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  preserveBanner: {
    flexDirection: 'row',
    alignItems: 'center',
  },
});
