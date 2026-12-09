import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  AlertTriangle,
  Calendar,
  Camera,
  HelpCircle,
  SquarePen,
  X,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../ThemeContext';
import { StatusPill } from './CategoryChip';

export type CreateActionKind = 'post' | 'question' | 'issue' | 'photo' | 'event';

export interface CreateActionSheetProps {
  visible: boolean;
  localityName: string;
  eventsEnabled: boolean;
  onClose: () => void;
  onSelectAction: (action: CreateActionKind) => void;
}

export function CreateActionSheet({
  visible,
  localityName,
  eventsEnabled,
  onClose,
  onSelectAction,
}: CreateActionSheetProps): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();

  const items: Array<{
    kind: CreateActionKind;
    title: string;
    subtitle: string;
    icon: typeof SquarePen;
    badge?: string;
  }> = [
    {
      kind: 'post',
      title: 'Create a post',
      subtitle: 'Share an update or neighbourhood recommendation',
      icon: SquarePen,
    },
    {
      kind: 'question',
      title: 'Ask a question',
      subtitle: 'Get helpful local answers from nearby residents',
      icon: HelpCircle,
    },
    {
      kind: 'issue',
      title: 'Report a local issue',
      subtitle: 'Flag road, water, power, or garbage concerns',
      icon: AlertTriangle,
    },
    {
      kind: 'photo',
      title: 'Share a photo',
      subtitle: 'Post photographs from your village or ward',
      icon: Camera,
    },
    {
      kind: 'event',
      title: 'Create an event',
      subtitle: 'Host a community gathering or workshop',
      icon: Calendar,
      badge: eventsEnabled ? undefined : 'Phase 2',
    },
  ];

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={[styles.overlay, { backgroundColor: colors.scrim }]} onPress={onClose}>
        <Pressable
          style={[
            styles.sheet,
            {
              backgroundColor: colors.surface,
              borderTopLeftRadius: radii.sheet,
              borderTopRightRadius: radii.sheet,
              padding: spacing.lg,
              paddingBottom: Math.max(insets.bottom, spacing.lg) + spacing.sm,
            },
          ]}
          onPress={(e) => e.stopPropagation()}
        >
          <View style={styles.header}>
            <View>
              <Text style={[typography.h2, { color: colors.textPrimary }]}>
                Share with your neighbourhood
              </Text>
              <Text style={[typography.caption, { color: colors.textSecondary, marginTop: 2 }]}>
                Posting in {localityName}
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close create options"
              style={[styles.closeBtn, { backgroundColor: colors.surfaceMuted }]}
            >
              <X size={18} color={colors.textPrimary} />
            </Pressable>
          </View>

          <View style={{ marginTop: spacing.md, gap: spacing.xs }}>
            {items.map((item) => {
              const Icon = item.icon;
              return (
                <Pressable
                  key={item.kind}
                  onPress={() => {
                    onClose();
                    onSelectAction(item.kind);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={item.title}
                  style={({ pressed }) => [
                    styles.actionRow,
                    {
                      backgroundColor: pressed ? colors.surfaceMuted : colors.surface,
                      borderRadius: radii.md,
                      padding: spacing.md,
                    },
                  ]}
                >
                  <View style={[styles.iconBox, { backgroundColor: colors.primaryLight }]}>
                    <Icon size={20} color={colors.primary} strokeWidth={1.85} />
                  </View>
                  <View style={{ flex: 1, marginLeft: spacing.md }}>
                    <View style={styles.titleRow}>
                      <Text style={[typography.h3, { color: colors.textPrimary }]}>
                        {item.title}
                      </Text>
                      {item.badge ? (
                        <View style={{ marginLeft: spacing.sm }}>
                          <StatusPill label={item.badge} tone="neutral" />
                        </View>
                      ) : null}
                    </View>
                    <Text style={[typography.caption, { color: colors.textSecondary, marginTop: 2 }]}>
                      {item.subtitle}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    width: '100%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconBox: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
});
