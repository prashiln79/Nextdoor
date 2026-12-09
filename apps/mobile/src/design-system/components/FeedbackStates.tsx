import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { AlertCircle, Inbox, WifiOff } from 'lucide-react-native';
import { useTheme } from '../ThemeContext';
import { AppButton } from './AppButton';

export function EmptyState({
  title,
  body,
  actionLabel,
  onAction,
  icon,
}: {
  title: string;
  body: string;
  actionLabel?: string;
  onAction?: () => void;
  icon?: React.ReactNode;
}): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();

  return (
    <View
      style={[
        styles.stateContainer,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
          borderRadius: radii.card,
          padding: spacing.xxl,
        },
      ]}
    >
      <View
        style={[
          styles.iconCircle,
          { backgroundColor: colors.primaryLight, marginBottom: spacing.md },
        ]}
      >
        {icon ?? <Inbox size={24} color={colors.primary} strokeWidth={1.75} />}
      </View>
      <Text style={[typography.h3, { color: colors.textPrimary, textAlign: 'center' }]}>
        {title}
      </Text>
      <Text
        style={[
          typography.bodySmall,
          { color: colors.textSecondary, textAlign: 'center', marginTop: spacing.xs },
        ]}
      >
        {body}
      </Text>
      {actionLabel && onAction ? (
        <View style={{ marginTop: spacing.lg }}>
          <AppButton title={actionLabel} onPress={onAction} size="sm" />
        </View>
      ) : null}
    </View>
  );
}

export function ErrorState({
  title = 'Something went wrong',
  body,
  retryLabel = 'Try again',
  onRetry,
}: {
  title?: string;
  body: string;
  retryLabel?: string;
  onRetry?: () => void;
}): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();

  return (
    <View
      style={[
        styles.stateContainer,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
          borderRadius: radii.card,
          padding: spacing.xxl,
        },
      ]}
    >
      <View
        style={[
          styles.iconCircle,
          { backgroundColor: '#FDECEC', marginBottom: spacing.md },
        ]}
      >
        <AlertCircle size={24} color={colors.error} strokeWidth={1.75} />
      </View>
      <Text style={[typography.h3, { color: colors.textPrimary, textAlign: 'center' }]}>
        {title}
      </Text>
      <Text
        style={[
          typography.bodySmall,
          { color: colors.textSecondary, textAlign: 'center', marginTop: spacing.xs },
        ]}
      >
        {body}
      </Text>
      {onRetry ? (
        <View style={{ marginTop: spacing.lg }}>
          <AppButton title={retryLabel} onPress={onRetry} variant="outline" size="sm" />
        </View>
      ) : null}
    </View>
  );
}

export function OfflineBanner({ message }: { message: string }): React.JSX.Element {
  const { colors, spacing, typography } = useTheme();
  return (
    <View
      accessibilityRole="alert"
      style={[
        styles.offlineBanner,
        {
          backgroundColor: '#FDF5E6',
          borderBottomColor: colors.border,
          paddingHorizontal: spacing.lg,
          paddingVertical: spacing.sm,
        },
      ]}
    >
      <WifiOff size={15} color="#8F5F0E" strokeWidth={2} />
      <Text style={[typography.caption, { color: '#8F5F0E', marginLeft: spacing.sm, flex: 1 }]}>
        {message}
      </Text>
    </View>
  );
}

export function LoadingSkeleton({ count = 3 }: { count?: number }): React.JSX.Element {
  const { colors, radii, spacing } = useTheme();
  return (
    <View style={{ gap: spacing.md }}>
      {Array.from({ length: count }).map((_, index) => (
        <View
          key={index}
          style={[
            styles.skeletonCard,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderRadius: radii.card,
              padding: spacing.lg,
            },
          ]}
        >
          <View style={styles.skeletonHeader}>
            <View style={[styles.skeletonAvatar, { backgroundColor: colors.surfaceMuted }]} />
            <View style={{ flex: 1, marginLeft: spacing.md, gap: 6 }}>
              <View style={[styles.skeletonLine, { width: '48%', backgroundColor: colors.surfaceMuted }]} />
              <View style={[styles.skeletonLine, { width: '30%', height: 10, backgroundColor: colors.surfaceMuted }]} />
            </View>
          </View>
          <View style={[styles.skeletonLine, { width: '94%', marginTop: spacing.md, backgroundColor: colors.surfaceMuted }]} />
          <View style={[styles.skeletonLine, { width: '78%', marginTop: spacing.sm, backgroundColor: colors.surfaceMuted }]} />
          <View style={[styles.skeletonMedia, { marginTop: spacing.md, borderRadius: radii.md, backgroundColor: colors.surfaceMuted }]} />
        </View>
      ))}
    </View>
  );
}

export function ConfirmDialog({
  visible,
  title,
  body,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  onConfirm,
  onCancel,
}: {
  visible: boolean;
  title: string;
  body: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <Pressable style={[styles.dialogOverlay, { backgroundColor: colors.scrim }]} onPress={onCancel}>
        <Pressable
          style={[
            styles.dialogCard,
            {
              backgroundColor: colors.surface,
              borderRadius: radii.lg,
              padding: spacing.xl,
            },
          ]}
          onPress={(e) => e.stopPropagation()}
        >
          <Text style={[typography.h2, { color: colors.textPrimary }]}>{title}</Text>
          <Text style={[typography.bodySmall, { color: colors.textSecondary, marginTop: spacing.sm }]}>
            {body}
          </Text>
          <View style={[styles.dialogActions, { marginTop: spacing.xl, gap: spacing.sm }]}>
            <AppButton title={cancelLabel} variant="secondary" size="sm" onPress={onCancel} />
            <AppButton
              title={confirmLabel}
              variant={destructive ? 'destructive' : 'primary'}
              size="sm"
              onPress={onConfirm}
            />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  stateContainer: {
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
  },
  skeletonCard: {
    borderWidth: 1,
  },
  skeletonHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  skeletonAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
  },
  skeletonLine: {
    height: 12,
    borderRadius: 6,
  },
  skeletonMedia: {
    height: 140,
    width: '100%',
  },
  dialogOverlay: {
    flex: 1,
    justifyContent: 'center',
    padding: 24,
  },
  dialogCard: {
    width: '100%',
  },
  dialogActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
});
