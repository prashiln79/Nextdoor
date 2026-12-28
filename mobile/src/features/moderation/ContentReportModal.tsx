import React, { useState } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Flag, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  CONTENT_LIMITS,
  CONTENT_REPORT_REASONS,
  type ContentReportReason,
  type ContentReportTargetType,
} from "../../shared";
import { AppButton, AppInput, useTheme } from '../../design-system';
import { getFriendlyErrorMessage } from '../../services/errorHandler';
import { useAuth } from '../auth/context/AuthContext';
import { enforceGuestReportRateLimit } from '../auth/services/guestAccessService';
import { submitContentReport } from '../feed/services/postService';

const REASON_LABELS: Record<ContentReportReason, string> = {
  spam: 'Spam or advertising',
  harassment: 'Harassment or personal attack',
  misinformation: 'False or misleading info',
  hate_speech: 'Hate speech or discrimination',
  privacy_violation: 'Shares private info / address',
  inappropriate_media: 'Inappropriate photo or content',
  scam_or_fraud: 'Scam or suspicious activity',
  other: 'Other concern',
};

export interface ContentReportModalProps {
  visible: boolean;
  targetType: ContentReportTargetType;
  targetId: string;
  targetPath: string;
  targetPreview?: string;
  onClose: () => void;
  onSubmitted?: () => void;
}

export function ContentReportModal({
  visible,
  targetType,
  targetId,
  targetPath,
  targetPreview,
  onClose,
  onSubmitted,
}: ContentReportModalProps): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const { firebaseUser, isGuest, guestConfig, guardAction } = useAuth();
  const [reason, setReason] = useState<ContentReportReason>('spam');
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleClose = () => {
    if (submitting) return;
    setDetails('');
    setReason('spam');
    onClose();
  };

  const handleSubmit = async () => {
    if (!firebaseUser?.uid) {
      Alert.alert('Sign in required', 'Please sign in before reporting content.');
      return;
    }
    if (!guardAction('report_content', 'ContentReportModal')) {
      onClose();
      return;
    }

    setSubmitting(true);
    try {
      const rate = await enforceGuestReportRateLimit({
        uid: firebaseUser.uid,
        isGuest,
        config: guestConfig,
      });
      if (!rate.allowed) {
        Alert.alert('Reporting rate limit', rate.message ?? 'Hourly guest reporting limit reached.');
        return;
      }

      await submitContentReport({
        reporterId: firebaseUser.uid,
        targetType,
        targetId,
        targetPath,
        reason,
        details: details.trim(),
      });
      setDetails('');
      setReason('spam');
      onClose();
      onSubmitted?.();
      Alert.alert(
        'Report submitted',
        'Thank you for helping keep your Goa Connect neighbourhood safe. Moderators will review this report.'
      );
    } catch (err) {
      Alert.alert('Could not submit report', getFriendlyErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={handleClose}>
      <Pressable
        style={[styles.backdrop, { backgroundColor: colors.scrim }]}
        onPress={handleClose}
      >
        <Pressable
          onPress={(e) => e.stopPropagation()}
          style={[
            styles.sheet,
            {
              backgroundColor: colors.surface,
              borderTopLeftRadius: radii.sheet,
              borderTopRightRadius: radii.sheet,
              padding: spacing.xl,
              paddingBottom: Math.max(insets.bottom, spacing.lg) + spacing.md,
            },
          ]}
        >
          <View style={styles.header}>
            <View style={styles.titleRow}>
              <Flag size={18} color={colors.error} />
              <Text style={[typography.h2, { color: colors.textPrimary, marginLeft: spacing.sm }]}>
                Report {targetType === 'comment' ? 'comment' : 'content'}
              </Text>
            </View>
            <Pressable
              onPress={handleClose}
              accessibilityLabel="Close report modal"
              style={styles.closeBtn}
            >
              <X size={20} color={colors.textSecondary} />
            </Pressable>
          </View>

          {targetPreview ? (
            <View
              style={[
                styles.previewBox,
                {
                  backgroundColor: colors.surfaceMuted,
                  borderRadius: radii.md,
                  padding: spacing.md,
                  marginTop: spacing.md,
                },
              ]}
            >
              <Text style={[typography.caption, { color: colors.textSecondary }]} numberOfLines={2}>
                "{targetPreview}"
              </Text>
            </View>
          ) : null}

          <ScrollView style={{ maxHeight: 360, marginTop: spacing.md }}>
            <Text style={[typography.label, { color: colors.textPrimary, marginBottom: spacing.sm }]}>
              Why are you reporting this?
            </Text>
            <View style={{ gap: spacing.xs }}>
              {CONTENT_REPORT_REASONS.map((item) => {
                const selected = item === reason;
                return (
                  <Pressable
                    key={item}
                    onPress={() => setReason(item)}
                    style={[
                      styles.reasonRow,
                      {
                        borderColor: selected ? colors.primary : colors.border,
                        backgroundColor: selected ? colors.primaryLight : colors.surface,
                        borderRadius: radii.md,
                        paddingHorizontal: spacing.md,
                        paddingVertical: spacing.sm,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        typography.bodySmall,
                        {
                          color: selected ? colors.primaryDark : colors.textPrimary,
                          fontWeight: selected ? '600' : '400',
                        },
                      ]}
                    >
                      {REASON_LABELS[item]}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <AppInput
              label="Additional details (optional)"
              placeholder="Share context for our moderators..."
              multiline
              maxLength={CONTENT_LIMITS.CONTENT_REPORT_DETAILS_MAX}
              value={details}
              onChangeText={setDetails}
              containerStyle={{ marginTop: spacing.md }}
            />
          </ScrollView>

          <View style={[styles.actions, { marginTop: spacing.lg, gap: spacing.sm }]}>
            <AppButton
              title="Cancel"
              variant="secondary"
              onPress={handleClose}
              disabled={submitting}
              style={{ flex: 1 }}
            />
            <AppButton
              title="Submit report"
              variant="destructive"
              onPress={() => void handleSubmit()}
              loading={submitting}
              style={{ flex: 1 }}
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
    maxHeight: '88%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  closeBtn: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewBox: {
    borderWidth: 0,
  },
  reasonRow: {
    borderWidth: 1,
  },
  actions: {
    flexDirection: 'row',
  },
});
