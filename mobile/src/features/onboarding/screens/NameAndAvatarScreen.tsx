import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Camera } from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CONTENT_LIMITS } from "../../../shared";
import {
  AppButton,
  AppInput,
  UserAvatar,
  useTheme,
} from '../../../design-system';
import type { OnboardingStackParamList } from '../../../navigation/types';
import { getFriendlyErrorMessage } from '../../../services/errorHandler';
import {
  pickSingleImageFromLibrary,
  uploadCompressedImageToR2,
} from '../../../services/mediaService';
import { useAuth } from '../../auth/context/AuthContext';

export function NameAndAvatarScreen(): React.JSX.Element {
  const { colors, spacing, typography } = useTheme();
  const navigation =
    useNavigation<NativeStackNavigationProp<OnboardingStackParamList>>();
  const { firebaseUser, profile } = useAuth();

  const [displayName, setDisplayName] = useState(profile?.displayName ?? '');
  const [bio, setBio] = useState(profile?.bio ?? '');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(profile?.avatarUrl ?? null);
  const [uploading, setUploading] = useState(false);
  const [uploadPercent, setUploadPercent] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handlePickAvatar = async () => {
    if (!firebaseUser) return;
    setErrorMsg(null);
    try {
      const picked = await pickSingleImageFromLibrary();
      if (!picked) return;
      setUploading(true);
      setUploadPercent(0);
      const uploaded = await uploadCompressedImageToR2({
        localUri: picked.uri,
        scope: 'avatar',
        entityId: firebaseUser.uid,
        ownerId: firebaseUser.uid,
        maxWidth: 512,
        includeThumbnail: true,
        onProgress: (p) => setUploadPercent(Math.round(p * 100)),
      });
      setAvatarUrl(uploaded.thumbUrl ?? uploaded.url);
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setUploading(false);
    }
  };

  const handleContinue = () => {
    const trimmed = displayName.trim();
    if (trimmed.length < CONTENT_LIMITS.DISPLAY_NAME_MIN) {
      setErrorMsg('Please enter at least 2 characters for your name.');
      return;
    }
    navigation.navigate('SelectLocalityHierarchy', {
      displayName: trimmed.slice(0, CONTENT_LIMITS.DISPLAY_NAME_MAX),
      bio: bio.trim().slice(0, CONTENT_LIMITS.BIO_MAX),
      avatarUrl,
    });
  };

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: colors.background }]}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: spacing.xl, gap: spacing.lg }}
      >
        <Text style={[typography.label, { color: colors.primary }]}>STEP 1 OF 3</Text>
        <View>
          <Text style={[typography.h1, { color: colors.textPrimary }]}>
            Introduce yourself
          </Text>
          <Text style={[typography.bodySmall, { color: colors.textSecondary, marginTop: 4 }]}>
            Neighbours see your name and optional photo on posts and comments.
          </Text>
        </View>

        <View style={styles.avatarBlock}>
          <Pressable
            onPress={handlePickAvatar}
            disabled={uploading}
            accessibilityRole="button"
            accessibilityLabel="Add profile photo"
            style={styles.avatarTap}
          >
            <UserAvatar name={displayName || 'G'} uri={avatarUrl} size="xl" />
            <View
              style={[
                styles.cameraBadge,
                { backgroundColor: colors.primary, borderColor: colors.surface },
              ]}
            >
              <Camera size={14} color={colors.onPrimary} />
            </View>
          </Pressable>
          <Text style={[typography.caption, { color: colors.textSecondary, marginTop: spacing.xs }]}>
            {uploading
              ? `Compressing & uploading photo (${uploadPercent}%)...`
              : 'Tap to add photo (optional)'}
          </Text>
        </View>

        <AppInput
          label="Full name"
          placeholder="Your name"
          maxLength={CONTENT_LIMITS.DISPLAY_NAME_MAX}
          value={displayName}
          onChangeText={setDisplayName}
        />

        <AppInput
          label="Short bio (optional)"
          placeholder="e.g. Teacher living near Mapusa market"
          multiline
          maxLength={CONTENT_LIMITS.BIO_MAX}
          value={bio}
          onChangeText={setBio}
        />

        {errorMsg ? (
          <Text style={[typography.bodySmall, { color: colors.error }]}>{errorMsg}</Text>
        ) : null}

        <AppButton
          title="Next: Choose locality"
          size="lg"
          fullWidth
          disabled={uploading}
          onPress={handleContinue}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  avatarBlock: {
    alignItems: 'center',
    paddingVertical: 8,
  },
  avatarTap: {
    position: 'relative',
  },
  cameraBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
