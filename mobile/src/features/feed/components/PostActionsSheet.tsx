import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Bookmark,
  Edit3,
  Flag,
  Share2,
  Trash2,
  UserCheck,
  UserPlus,
  UserRound,
  X,
} from 'lucide-react-native';
import type { Post } from "../../../shared";
import { useTheme } from '../../../design-system';

export interface PostActionsSheetProps {
  visible: boolean;
  post: Post | null;
  isOwnPost: boolean;
  isBookmarked: boolean;
  isFollowingAuthor?: boolean;
  onClose: () => void;
  onPressEdit: (post: Post) => void;
  onPressDelete: (post: Post) => void;
  onPressToggleBookmark: (post: Post) => void;
  onPressShare: (post: Post) => void;
  onPressViewAuthor: (post: Post) => void;
  onPressToggleFollowAuthor?: (post: Post) => void;
  onPressReport: (post: Post) => void;
}

interface ActionRowProps {
  icon: React.ReactNode;
  label: string;
  onPress: () => void;
  destructive?: boolean;
}

function SheetActionRow({
  icon,
  label,
  onPress,
  destructive = false,
}: ActionRowProps): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.actionRow,
        {
          backgroundColor: pressed ? colors.surfaceMuted : 'transparent',
          borderRadius: radii.md,
          paddingHorizontal: spacing.md,
          paddingVertical: spacing.md,
        },
      ]}
    >
      <View style={styles.iconWrap}>{icon}</View>
      <Text
        style={[
          typography.body,
          {
            color: destructive ? colors.error : colors.textPrimary,
            fontWeight: '500',
          },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function PostActionsSheet({
  visible,
  post,
  isOwnPost,
  isBookmarked,
  isFollowingAuthor,
  onClose,
  onPressEdit,
  onPressDelete,
  onPressToggleBookmark,
  onPressShare,
  onPressViewAuthor,
  onPressToggleFollowAuthor,
  onPressReport,
}: PostActionsSheetProps): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();

  if (!post) {
    return <View />;
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={[styles.backdrop, { backgroundColor: colors.scrim }]} onPress={onClose}>
        <Pressable
          onPress={(e) => e.stopPropagation()}
          style={[
            styles.sheet,
            {
              backgroundColor: colors.surface,
              borderTopLeftRadius: radii.sheet,
              borderTopRightRadius: radii.sheet,
              padding: spacing.lg,
              paddingBottom: insets.bottom + spacing.xxl,
            },
          ]}
        >
          <View style={[styles.header, { borderBottomColor: colors.border, paddingBottom: spacing.sm }]}>
            <Text style={[typography.h3, { color: colors.textPrimary }]} numberOfLines={1}>
              Post by {post.authorSnapshot?.displayName || 'Neighbour'}
            </Text>
            <Pressable onPress={onClose} style={styles.closeBtn} accessibilityLabel="Close options">
              <X size={20} color={colors.textSecondary} />
            </Pressable>
          </View>

          <View style={{ marginTop: spacing.sm }}>
            {isOwnPost ? (
              <>
                <SheetActionRow
                  icon={<Edit3 size={19} color={colors.textPrimary} />}
                  label="Edit post"
                  onPress={() => {
                    onClose();
                    onPressEdit(post);
                  }}
                />
                <SheetActionRow
                  icon={<Trash2 size={19} color={colors.error} />}
                  label="Delete post"
                  destructive
                  onPress={() => {
                    onClose();
                    onPressDelete(post);
                  }}
                />
              </>
            ) : (
              <>
                {!post.publisherIdentity ? <SheetActionRow
                  icon={<UserRound size={19} color={colors.textPrimary} />}
                  label={`View ${post.authorSnapshot?.displayName || 'Neighbour'}'s profile`}
                  onPress={() => { onClose(); onPressViewAuthor(post); }}
                /> : null}
                {!post.publisherIdentity && onPressToggleFollowAuthor ? (
                  <SheetActionRow
                    icon={
                      isFollowingAuthor ? (
                        <UserCheck size={19} color={colors.primary} />
                      ) : (
                        <UserPlus size={19} color={colors.textPrimary} />
                      )
                    }
                    label={
                      isFollowingAuthor
                        ? `Unfollow ${post.authorSnapshot?.displayName || 'Neighbour'}`
                        : `Follow ${post.authorSnapshot?.displayName || 'Neighbour'}`
                    }
                    onPress={() => {
                      onClose();
                      onPressToggleFollowAuthor(post);
                    }}
                  />
                ) : null}
              </>
            )}

            <SheetActionRow
              icon={<Bookmark size={19} color={isBookmarked ? colors.primary : colors.textPrimary} />}
              label={isBookmarked ? 'Remove from bookmarks' : 'Save bookmark'}
              onPress={() => {
                onClose();
                onPressToggleBookmark(post);
              }}
            />

            <SheetActionRow
              icon={<Share2 size={19} color={colors.textPrimary} />}
              label="Share post"
              onPress={() => {
                onClose();
                onPressShare(post);
              }}
            />

            {!isOwnPost ? (
              <SheetActionRow
                icon={<Flag size={19} color={colors.error} />}
                label="Report inappropriate content"
                destructive
                onPress={() => {
                  onClose();
                  onPressReport(post);
                }}
              />
            ) : null}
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
    width: '100%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
  },
  closeBtn: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconWrap: {
    width: 30,
    alignItems: 'flex-start',
  },
});
