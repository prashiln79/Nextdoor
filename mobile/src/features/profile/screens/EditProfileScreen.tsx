import React, { useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Camera, MapPin } from 'lucide-react-native';
import {
  CONTENT_LIMITS,
  type LocalitySnapshot,
} from "../../../shared";
import {
  AppButton,
  AppInput,
  LocalitySelector,
  UserAvatar,
  useSafeComposerLayout,
  useTheme,
} from '../../../design-system';
import { getFriendlyErrorMessage } from '../../../services/errorHandler';
import {
  pickSingleImageFromLibrary,
  uploadCompressedImageToR2,
} from '../../../services/mediaService';
import { useLocalityStore } from '../../../store/localityStore';
import { useAuth } from '../../auth/context/AuthContext';
import { updateOwnPublicProfile } from '../services/profileService';

export function EditProfileScreen(): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();
  const { composerPaddingBottom, keyboardBehavior, keyboardVerticalOffset } =
    useSafeComposerLayout(spacing.xxxl);
  const navigation = useNavigation();
  const { firebaseUser, profile, refreshProfile, guardAction } = useAuth();
  const followedLocalities = useLocalityStore((s) => s.followedLocalities);

  const [displayName, setDisplayName] = useState(profile?.displayName ?? '');
  const [bio, setBio] = useState(profile?.bio ?? '');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(profile?.avatarUrl ?? null);
  const [homeLocality, setHomeLocality] = useState<LocalitySnapshot | null>(
    profile?.homeLocalitySnapshot ?? null
  );
  const [pickerOpen, setPickerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadPercent, setUploadPercent] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleUploadAvatar = async () => {
    if (!guardAction('upload_media', 'EditProfile')) return;
    if (!firebaseUser) return;
    setErrorMsg(null);
    try {
      const picked = await pickSingleImageFromLibrary();
      if (!picked) return;
      setSaving(true);
      setUploadPercent(0);
      const res = await uploadCompressedImageToR2({
        localUri: picked.uri,
        scope: 'avatar',
        entityId: firebaseUser.uid,
        ownerId: firebaseUser.uid,
        maxWidth: 512,
        includeThumbnail: true,
        onProgress: (p) => setUploadPercent(Math.round(p * 100)),
      });
      setAvatarUrl(res.thumbUrl ?? res.url);
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setSaving(false);
      setUploadPercent(null);
    }
  };

  const handleSave = async () => {
    if (!firebaseUser || !homeLocality) return;
    if (displayName.trim().length < CONTENT_LIMITS.DISPLAY_NAME_MIN) {
      setErrorMsg('Display name must be at least 2 characters.');
      return;
    }
    setErrorMsg(null);
    setSaving(true);
    try {
      await updateOwnPublicProfile(firebaseUser.uid, {
        displayName,
        bio,
        avatarUrl,
        homeLocalityId: homeLocality.id,
        homeLocalitySnapshot: homeLocality,
      });
      await refreshProfile();
      navigation.goBack();
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setSaving(false);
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
        contentContainerStyle={{
          padding: spacing.lg,
          paddingBottom: composerPaddingBottom,
          gap: spacing.lg,
        }}
        keyboardShouldPersistTaps="handled"
      >
      <View style={styles.avatarWrap}>
        <Pressable onPress={handleUploadAvatar} disabled={saving}>
          <UserAvatar name={displayName || 'G'} uri={avatarUrl} size="xl" />
          <View
            style={[
              styles.camBadge,
              { backgroundColor: colors.primary, borderColor: colors.surface },
            ]}
          >
            <Camera size={14} color={colors.onPrimary} />
          </View>
        </Pressable>
      </View>

      <AppInput
        label="Display name"
        maxLength={CONTENT_LIMITS.DISPLAY_NAME_MAX}
        value={displayName}
        onChangeText={setDisplayName}
      />

      <AppInput
        label="Bio"
        multiline
        maxLength={CONTENT_LIMITS.BIO_MAX}
        value={bio}
        onChangeText={setBio}
        placeholder="Tell neighbours a little about yourself"
      />

      <View>
        <Text style={[typography.label, { color: colors.textPrimary, marginBottom: spacing.xs }]}>
          Home locality
        </Text>
        <Pressable
          onPress={() => setPickerOpen(true)}
          style={[
            styles.localityRow,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderRadius: radii.md,
              padding: spacing.md,
            },
          ]}
        >
          <MapPin size={18} color={colors.primary} />
          <Text style={[typography.body, { color: colors.textPrimary, marginLeft: spacing.sm, flex: 1 }]}>
            {homeLocality?.name ?? 'Choose locality'}
          </Text>
          <Text style={[typography.label, { color: colors.primary }]}>Change</Text>
        </Pressable>
      </View>

      {uploadPercent !== null ? (
        <Text style={[typography.caption, { color: colors.textSecondary, textAlign: 'center' }]}>
          Uploading avatar ({uploadPercent}%)...
        </Text>
      ) : null}

      {errorMsg ? (
        <Text style={[typography.bodySmall, { color: colors.error }]}>{errorMsg}</Text>
      ) : null}

      <AppButton title="Save changes" size="lg" fullWidth loading={saving} onPress={handleSave} />

      {homeLocality ? (
        <LocalitySelector
          visible={pickerOpen}
          onClose={() => setPickerOpen(false)}
          activeLocality={homeLocality}
          homeLocality={homeLocality}
          followedLocalities={followedLocalities}
          onSelectLocality={setHomeLocality}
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
  avatarWrap: {
    alignItems: 'center',
    paddingVertical: 8,
  },
  camBadge: {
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
  localityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
  },
});
