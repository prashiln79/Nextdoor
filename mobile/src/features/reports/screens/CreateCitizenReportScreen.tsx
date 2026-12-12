import React, { useState } from 'react';
import {
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../../../navigation/types';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Camera,
  CheckSquare,
  MapPin,
  Square,
  X,
} from 'lucide-react-native';
import {
  CITIZEN_REPORT_CATEGORIES,
  CONTENT_LIMITS,
  type CitizenReportCategory,
  type LocalitySnapshot,
} from '../../../shared';
import {
  AppButton,
  AppInput,
  CategoryChip,
  LocalitySelector,
  useSafeComposerLayout,
  useTheme,
} from '../../../design-system';
import { getFriendlyErrorMessage } from '../../../services/errorHandler';
import { pickMultipleImagesFromLibrary } from '../../../services/mediaService';
import { useLocalityStore } from '../../../store/localityStore';
import { useAuth } from '../../auth/context/AuthContext';
import { resolveTokenSafeBadges } from '../../feed/services/feedHelpers';
import { createCitizenReport } from '../services/citizenReportService';
import {
  CITIZEN_REPORT_CATEGORY_LABELS,
  CITIZEN_REPORT_DISCLAIMER,
  parseOptionalCoordinates,
} from '../services/reportHelpers';

export function CreateCitizenReportScreen(): React.JSX.Element {
  const { colors, radii, shadows, spacing, typography } = useTheme();
  const { bottomSafeInset, keyboardBehavior, keyboardVerticalOffset } =
    useSafeComposerLayout(spacing.lg);
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const queryClient = useQueryClient();
  const { firebaseUser, profile, claims, guardAction } = useAuth();

  const homeLocality = useLocalityStore((s) => s.homeLocality);
  const activeLocality = useLocalityStore((s) => s.activeLocality);
  const followedLocalities = useLocalityStore((s) => s.followedLocalities);
  const toggleFollowLocality = useLocalityStore((s) => s.toggleFollowLocality);

  const [category, setCategory] = useState<CitizenReportCategory>('road_damage');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [selectedLocality, setSelectedLocality] = useState<LocalitySnapshot>(activeLocality);
  const [localitySheetOpen, setLocalitySheetOpen] = useState(false);

  const [localImages, setLocalImages] = useState<string[]>([]);
  const [includeCoords, setIncludeCoords] = useState(false);
  const [latText, setLatText] = useState('15.4909');
  const [lngText, setLngText] = useState('73.8278');
  const [disclaimerAccepted, setDisclaimerAccepted] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [uploadProgressText, setUploadProgressText] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handlePickPhotos = async () => {
    if (!guardAction('upload_media', 'CreateCitizenReport')) return;
    try {
      const remaining = CONTENT_LIMITS.CITIZEN_REPORT_MEDIA_MAX - localImages.length;
      if (remaining <= 0) {
        Alert.alert(
          'Photo limit reached',
          `You can attach up to ${CONTENT_LIMITS.CITIZEN_REPORT_MEDIA_MAX} photos.`
        );
        return;
      }
      const picked = await pickMultipleImagesFromLibrary(remaining);
      if (picked.length > 0) {
        setLocalImages((prev) =>
          [...prev, ...picked.map((p) => p.uri)].slice(0, CONTENT_LIMITS.CITIZEN_REPORT_MEDIA_MAX)
        );
      }
    } catch (err) {
      Alert.alert('Photo selection error', getFriendlyErrorMessage(err));
    }
  };

  const handleSubmit = async () => {
    if (!guardAction('create_citizen_report', 'CreateCitizenReport')) return;
    if (!firebaseUser || !profile) {
      Alert.alert('Sign in required', 'Please sign in before submitting a citizen report.');
      return;
    }

    setErrorMsg(null);
    let approxCoords: { lat: number; lng: number } | null = null;
    try {
      approxCoords = parseOptionalCoordinates(includeCoords, latText, lngText);
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
      return;
    }

    if (!disclaimerAccepted) {
      setErrorMsg('Please confirm the citizen-reporting disclaimer before submitting.');
      return;
    }

    setSubmitting(true);
    setUploadProgressText(
      localImages.length > 0 ? `Uploading photo 1 of ${localImages.length}...` : 'Submitting...'
    );

    try {
      const created = await createCitizenReport({
        reporterId: firebaseUser.uid,
        reporterDisplay: {
          displayName: profile.displayName,
          avatarUrl: profile.avatarUrl,
          isVerifiedResident: resolveTokenSafeBadges(claims?.badges, profile.badges).verifiedResident,
        },
        reporterRole: claims?.role ?? profile.role,
        title,
        description,
        category,
        locality: selectedLocality,
        incidentCoords: approxCoords,
        disclaimerAccepted,
        localImageUris: localImages,
        onUploadProgress: (done, total) => {
          setUploadProgressText(done < total ? `Uploading photo ${done + 1} of ${total}...` : 'Saving report...');
        },
      });

      queryClient.invalidateQueries({ queryKey: ['citizenReports'] });
      navigation.replace('CitizenReportDetail', { reportId: created.id });
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setSubmitting(false);
      setUploadProgressText(null);
    }
  };

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: colors.background }]}
      behavior={keyboardBehavior}
      keyboardVerticalOffset={keyboardVerticalOffset}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          padding: spacing.lg,
          gap: spacing.lg,
          paddingBottom: 48 + bottomSafeInset,
        }}
      >
        <View
          style={[
            styles.card,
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
          <Text style={[typography.h3, { color: colors.textPrimary }]}>Issue Category</Text>
          <View style={styles.chipWrap}>
            {CITIZEN_REPORT_CATEGORIES.map((cat) => (
              <CategoryChip
                key={cat}
                label={CITIZEN_REPORT_CATEGORY_LABELS[cat]}
                selected={category === cat}
                onPress={() => setCategory(cat)}
              />
            ))}
          </View>
        </View>

        <View
          style={[
            styles.card,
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
          <AppInput
            label="Headline"
            placeholder="e.g., Large pothole near Mapusa Bus Stand entrance"
            value={title}
            onChangeText={setTitle}
            maxLength={CONTENT_LIMITS.CITIZEN_REPORT_TITLE_MAX}
          />
          <AppInput
            label="Details"
            placeholder="Describe the issue clearly, landmarks nearby, and since when it has been happening. Avoid sharing private residential addresses."
            value={description}
            onChangeText={setDescription}
            multiline
            maxLength={CONTENT_LIMITS.CITIZEN_REPORT_DESC_MAX}
          />

          <View style={styles.localityRow}>
            <View style={{ flex: 1 }}>
              <Text style={[typography.label, { color: colors.textSecondary }]}>
                Affected Locality
              </Text>
              <Text style={[typography.h3, { color: colors.textPrimary, marginTop: 2 }]}>
                {selectedLocality.name}
              </Text>
            </View>
              <AppButton
              title="Change"
              variant="secondary"
              size="sm"
              leftIcon={<MapPin size={14} color={colors.primary} />}
              onPress={() => setLocalitySheetOpen(true)}
            />
          </View>
        </View>

        {/* Photo Evidence */}
        <View
          style={[
            styles.card,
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
          <View style={styles.rowBetween}>
            <Text style={[typography.h3, { color: colors.textPrimary }]}>
              Photo Evidence ({localImages.length}/{CONTENT_LIMITS.CITIZEN_REPORT_MEDIA_MAX})
            </Text>
            <AppButton
              title="Add photos"
              variant="outline"
              size="sm"
              leftIcon={<Camera size={15} color={colors.primary} />}
              onPress={handlePickPhotos}
            />
          </View>
          {localImages.length > 0 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
              {localImages.map((uri, idx) => (
                <View key={`${uri}_${idx}`} style={styles.thumbWrap}>
                  <Image
                    source={{ uri }}
                    style={[styles.thumbImg, { borderRadius: radii.md }]}
                    resizeMode="cover"
                  />
                  <Pressable
                    onPress={() => setLocalImages((prev) => prev.filter((_, i) => i !== idx))}
                    style={[styles.removeThumb, { backgroundColor: colors.scrim }]}
                    accessibilityLabel="Remove photo"
                  >
                    <X size={14} color={colors.onPrimary} />
                  </Pressable>
                </View>
              ))}
            </ScrollView>
          ) : (
            <Text style={[typography.caption, { color: colors.textSecondary }]}>
              Optional clear photographs help moderators verify road, garbage, or utility issues faster.
            </Text>
          )}
        </View>

        {/* Optional Public Civic Map Pin */}
        <View
          style={[
            styles.card,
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
          <View style={styles.rowBetween}>
            <View style={{ flex: 1, marginRight: spacing.md }}>
              <Text style={[typography.h3, { color: colors.textPrimary }]}>
                Optional Public Civic Coordinates
              </Text>
              <Text style={[typography.caption, { color: colors.textSecondary, marginTop: 2 }]}>
                Attach approximate landmark coordinates only when appropriate. Never attach private
                home coordinates.
              </Text>
            </View>
            <Switch value={includeCoords} onValueChange={setIncludeCoords} />
          </View>

          {includeCoords ? (
            <View style={styles.coordsRow}>
              <View style={{ flex: 1 }}>
                <AppInput
                  label="Latitude"
                  keyboardType="numeric"
                  value={latText}
                  onChangeText={setLatText}
                />
              </View>
              <View style={{ flex: 1 }}>
                <AppInput
                  label="Longitude"
                  keyboardType="numeric"
                  value={lngText}
                  onChangeText={setLngText}
                />
              </View>
            </View>
          ) : null}
        </View>

        {/* Mandatory Disclaimer */}
        <Pressable
          onPress={() => setDisclaimerAccepted((v) => !v)}
          style={[
            styles.disclaimerCard,
            {
              backgroundColor: colors.surfaceMuted,
              borderColor: disclaimerAccepted ? colors.primary : colors.warning,
              borderRadius: radii.card,
              padding: spacing.lg,
            },
          ]}
        >
          <View style={styles.rowTop}>
            {disclaimerAccepted ? (
              <CheckSquare size={22} color={colors.primary} />
            ) : (
              <Square size={22} color={colors.warning} />
            )}
            <View style={{ flex: 1, marginLeft: spacing.sm }}>
              <View style={styles.rowCenter}>
                <AlertTriangle size={15} color={colors.warning} />
                <Text style={[typography.label, { color: colors.textPrimary, marginLeft: 6 }]}>
                  Civic Reporting Notice (Required)
                </Text>
              </View>
              <Text style={[typography.caption, { color: colors.textSecondary, marginTop: 4 }]}>
                {CITIZEN_REPORT_DISCLAIMER}
              </Text>
            </View>
          </View>
        </Pressable>

        {errorMsg ? (
          <Text style={[typography.bodySmall, { color: colors.error }]}>{errorMsg}</Text>
        ) : null}

        {uploadProgressText ? (
          <Text style={[typography.caption, { color: colors.primary, textAlign: 'center' }]}>
            {uploadProgressText}
          </Text>
        ) : null}

        <AppButton
          title={submitting ? 'Submitting report...' : 'Submit Citizen Report'}
          variant="primary"
          size="lg"
          fullWidth
          loading={submitting}
          onPress={handleSubmit}
        />
      </ScrollView>

      <LocalitySelector
        visible={localitySheetOpen}
        onClose={() => setLocalitySheetOpen(false)}
        activeLocality={selectedLocality}
        homeLocality={homeLocality}
        followedLocalities={followedLocalities}
        onSelectLocality={(loc) => {
          setSelectedLocality(loc);
          setLocalitySheetOpen(false);
        }}
        onToggleFollowLocality={toggleFollowLocality}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  card: { borderWidth: 1 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  localityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 6,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  rowTop: { flexDirection: 'row', alignItems: 'flex-start' },
  rowCenter: { flexDirection: 'row', alignItems: 'center' },
  thumbWrap: { position: 'relative' },
  thumbImg: { width: 96, height: 96 },
  removeThumb: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  coordsRow: { flexDirection: 'row', gap: 12 },
  disclaimerCard: { borderWidth: 1 },
});
