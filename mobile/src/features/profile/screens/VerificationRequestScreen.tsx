import React, { useState } from 'react';
import { Image, KeyboardAvoidingView, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileCheck2, ShieldCheck, Upload } from 'lucide-react-native';
import { formatIndianDate, type VerificationType } from "../../../shared";
import {
  AppButton,
  AppInput,
  CategoryChip,
  StatusPill,
  useSafeComposerLayout,
  useTheme,
} from '../../../design-system';
import { getFriendlyErrorMessage } from '../../../services/errorHandler';
import { pickSingleImageFromLibrary } from '../../../services/mediaService';
import { useAuth } from '../../auth/context/AuthContext';
import {
  fetchMyVerificationRequests,
  submitVerificationRequest,
} from '../services/profileService';

export function VerificationRequestScreen(): React.JSX.Element {
  const { colors, radii, shadows, spacing, typography } = useTheme();
  const { composerPaddingBottom, keyboardBehavior, keyboardVerticalOffset } =
    useSafeComposerLayout(spacing.xxxl);
  const navigation = useNavigation();
  const queryClient = useQueryClient();
  const { firebaseUser, profile, isGuest, guardAction } = useAuth();

  const [type, setType] = useState<VerificationType>('resident');
  const [proofUri, setProofUri] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const requestsQuery = useQuery({
    queryKey: ['myVerificationRequests', firebaseUser?.uid],
    queryFn: () => fetchMyVerificationRequests(firebaseUser!.uid),
    enabled: Boolean(firebaseUser?.uid),
  });

  const handlePickProof = async () => {
    if (!guardAction('upload_media', 'VerificationRequest')) return;
    setErrorMsg(null);
    const picked = await pickSingleImageFromLibrary();
    if (picked) setProofUri(picked.uri);
  };

  const handleSubmit = async () => {
    if (!guardAction('verify_resident', 'VerificationRequest')) return;
    if (!firebaseUser || !profile?.homeLocalityId) {
      setErrorMsg('Please ensure your home locality is selected first.');
      return;
    }
    if (!proofUri) {
      setErrorMsg('Please attach a photo of your locality proof document.');
      return;
    }
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await submitVerificationRequest({
        userId: firebaseUser.uid,
        type,
        localityId: profile.homeLocalityId,
        localImageUri: proofUri,
        notes,
      });
      setProofUri(null);
      setNotes('');
      await queryClient.invalidateQueries({
        queryKey: ['myVerificationRequests', firebaseUser.uid],
      });
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setSubmitting(false);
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
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          padding: spacing.lg,
          paddingBottom: composerPaddingBottom,
          gap: spacing.lg,
        }}
      >
      {isGuest ? (
        <View
          style={[
            styles.card,
            shadows.subtle,
            {
              backgroundColor: colors.primaryLight,
              borderColor: colors.primary,
              borderRadius: radii.card,
              padding: spacing.lg,
              gap: spacing.md,
            },
          ]}
        >
          <Text style={[typography.h3, { color: colors.primaryDark }]}>
            Registration Required to Verify Neighbourhood
          </Text>
          <Text style={[typography.bodySmall, { color: colors.primaryDark }]}>
            Create an account to verify your neighbourhood. Note that email or Google linking alone does not grant Verified Resident status.
          </Text>
          <AppButton
            title="Upgrade Account Now"
            fullWidth
            onPress={() =>
              navigation.navigate('AccountUpgrade', {
                focusMode: 'google',
                sourceAction: 'verify_resident',
                sourceScreen: 'VerificationRequest',
              })
            }
          />
        </View>
      ) : null}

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
        <View style={styles.titleRow}>
          <ShieldCheck size={22} color={colors.primary} />
          <Text style={[typography.h2, { color: colors.textPrimary, marginLeft: spacing.sm }]}>
            Verify your badge
          </Text>
        </View>
        <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
          Proof files are stored in a private object bucket with short-lived signed access
          only for authorised reviewers. Your residential address is never made public.
        </Text>

        <View style={styles.chipRow}>
          <CategoryChip
            label="Verified Resident"
            selected={type === 'resident'}
            onPress={() => setType('resident')}
          />
          <CategoryChip
            label="Local Journalist / Publisher"
            selected={type === 'publisher'}
            onPress={() => setType('publisher')}
          />
        </View>

        <AppButton
          title={proofUri ? 'Change proof photo' : 'Select proof document photo'}
          variant="outline"
          leftIcon={<Upload size={16} color={colors.primary} />}
          onPress={handlePickProof}
        />

        {proofUri ? (
          <Image
            source={{ uri: proofUri }}
            style={[styles.preview, { borderRadius: radii.md }]}
            resizeMode="cover"
          />
        ) : null}

        <AppInput
          label="Notes for reviewer (optional)"
          placeholder="e.g. Utility bill or press accreditation details"
          multiline
          maxLength={500}
          value={notes}
          onChangeText={setNotes}
        />

        {errorMsg ? (
          <Text style={[typography.bodySmall, { color: colors.error }]}>{errorMsg}</Text>
        ) : null}

        <AppButton
          title="Submit for review"
          size="lg"
          fullWidth
          loading={submitting}
          onPress={handleSubmit}
        />
      </View>

      {(requestsQuery.data?.length ?? 0) > 0 ? (
        <View style={{ gap: spacing.sm }}>
          <Text style={[typography.h3, { color: colors.textPrimary }]}>Your submissions</Text>
          {requestsQuery.data?.map((req) => (
            <View
              key={req.id}
              style={[
                styles.card,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  borderRadius: radii.md,
                  padding: spacing.md,
                },
              ]}
            >
              <View style={styles.rowBetween}>
                <View style={styles.titleRow}>
                  <FileCheck2 size={16} color={colors.primary} />
                  <Text style={[typography.h3, { color: colors.textPrimary, marginLeft: 6 }]}>
                    {req.type === 'publisher' ? 'Publisher' : 'Resident'} review
                  </Text>
                </View>
                <StatusPill
                  label={req.status}
                  tone={
                    req.status === 'approved'
                      ? 'success'
                      : req.status === 'rejected'
                        ? 'error'
                        : 'warning'
                  }
                />
              </View>
              <Text style={[typography.caption, { color: colors.textSecondary, marginTop: 4 }]}>
                Submitted {formatIndianDate(req.createdAt)}
                {req.rejectionReason ? ` · Reason: ${req.rejectionReason}` : ''}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  card: {
    borderWidth: 1,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  preview: {
    width: '100%',
    height: 160,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
});
