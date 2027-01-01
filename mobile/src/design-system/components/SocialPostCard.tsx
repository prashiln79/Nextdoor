import React, { useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  Bookmark,
  Heart,
  MessageCircle,
  MoreHorizontal,
  Share2,
} from 'lucide-react-native';
import { extractYouTubeVideoId, formatRelativeTime, type Post } from "../../shared";
import { usePostEngagement } from '../../store/engagementStore';
import { useTheme } from '../ThemeContext';
import { hitSlop } from '../tokens';
import {
  CachedVideoPoster,
  computeClampedAspectRatio,
} from './CachedImage';
import { CategoryImage } from './CategoryImage';
import { StatusPill } from './CategoryChip';
import { UserAvatar } from './UserAvatar';
import { VerificationBadge } from './VerificationBadge';
import { YouTubeIcon } from './YouTubeIcon';

export interface SocialPostCardProps {
  post: Post;
  liked?: boolean;
  bookmarked?: boolean;
  syncState?: 'pending' | 'failed';
  syncError?: string | null;
  onPressRetrySync?: () => void;
  onPressDiscardSync?: () => void;
  onPressCard?: () => void;
  onPressAuthor?: () => void;
  onPressMedia?: (index: number) => void;
  onPressLike?: () => void;
  onPressComment?: () => void;
  onPressShare?: () => void;
  onPressBookmark?: () => void;
  onPressMore?: () => void;
}

export function SocialPostCard({
  post,
  liked = false,
  bookmarked = false,
  syncState,
  syncError,
  onPressRetrySync,
  onPressDiscardSync,
  onPressCard,
  onPressAuthor,
  onPressMedia,
  onPressLike,
  onPressComment,
  onPressShare,
  onPressBookmark,
  onPressMore,
}: SocialPostCardProps): React.JSX.Element {
  const { colors, radii, shadows, spacing, typography } = useTheme();
  const [expanded, setExpanded] = useState(false);
  const storeEng = usePostEngagement(post.id);
  const resolvedLiked = storeEng?.isLikedByMe ?? liked;
  const resolvedBookmarked = storeEng?.isBookmarkedByMe ?? bookmarked;
  const resolvedLikeCount = storeEng?.likeCount ?? post.engagement.likeCount;
  const resolvedCommentCount = storeEng?.commentCount ?? post.engagement.commentCount;

  const isLongBody = post.body.length > 210 || post.body.includes('\n\n');
  const buildWordSafeExcerpt = (raw: string, maxLen = 210): string => {
    const cleaned = raw.replace(/\s+/g, ' ').trim();
    if (cleaned.length <= maxLen) return cleaned;
    const slice = cleaned.slice(0, maxLen);
    const lastSpace = slice.lastIndexOf(' ');
    return `${(lastSpace > 140 ? slice.slice(0, lastSpace) : slice).replace(/[,:;.\s]+$/, '')}…`;
  };
  const { heading: postHeading, summaryText } = (() => {
    const raw = post.body.trim();
    const sepIdx = raw.indexOf('\n\n');
    if (sepIdx > 0) {
      const firstLine = raw.slice(0, sepIdx).trim();
      const rest = raw.slice(sepIdx + 2).trim();
      if (firstLine && rest && firstLine.length <= 140) {
        return { heading: firstLine, summaryText: rest };
      }
    }
    return { heading: null as string | null, summaryText: raw };
  })();
  const displayedBody =
    !expanded && isLongBody ? buildWordSafeExcerpt(summaryText, 210) : summaryText;

  const isOfficialOrAnnouncement = post.type === 'announcement';
  const showVerifiedResident = Boolean(post.authorSnapshot?.badges?.verifiedResident);
  const isYouTube = Boolean(
    post.externalLinks?.some((link) => Boolean(extractYouTubeVideoId(link)))
  );

  return (
    <Pressable
      onPress={onPressCard}
      style={[
        styles.card,
        shadows.subtle,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
          borderRadius: radii.card,
          padding: spacing.lg,
        },
      ]}
    >
      {/* Header */}
      <View style={styles.header}>
        <Pressable
          onPress={onPressAuthor}
          disabled={Boolean(post.publisherIdentity) || !onPressAuthor}
          style={styles.authorArea}
          accessibilityRole={onPressAuthor && !post.publisherIdentity ? 'button' : 'text'}
          accessibilityLabel={`View profile of ${post.authorSnapshot?.displayName || 'Neighbour'}`}
        >
          <UserAvatar
            name={post.authorSnapshot?.displayName || 'Neighbour'}
            uri={post.authorSnapshot?.avatarUrl ?? null}
            size="md"
          />
          <View style={{ flex: 1, marginLeft: spacing.sm }}>
            <View style={styles.nameRow}>
              <Text
                style={[typography.h3, { color: colors.textPrimary, fontWeight: '600', flexShrink: 1 }]}
                numberOfLines={1}
              >
                {post.authorSnapshot?.displayName || 'Neighbour'}
              </Text>
              {showVerifiedResident ? <VerificationBadge kind="resident" compact /> : null}
              {post.publisherIdentity ? (
                <StatusPill
                  label={post.publisherIdentity.kind === 'goa_connect_official' ? 'Official' : post.publisherIdentity.kind === 'government_institution' ? 'Authorized government' : post.publisherIdentity.kind === 'verified_organization' ? 'Verified organization' : 'Authorized community account'}
                  tone="success"
                />
              ) : null}
            </View>
            <Text style={[typography.caption, { color: colors.textSecondary }]} numberOfLines={1}>
              {post.localitySnapshot?.name || 'Goa'} · {formatRelativeTime(post.createdAt)}
              {post.isEdited ? ' · Edited' : ''}
            </Text>
          </View>
        </Pressable>

        {onPressMore ? (
          <Pressable
            onPress={onPressMore}
            hitSlop={hitSlop}
            accessibilityRole="button"
            accessibilityLabel="More post actions"
            style={styles.moreBtn}
          >
            <MoreHorizontal size={19} color={colors.textSecondary} />
          </Pressable>
        ) : null}
      </View>

      {/* Optional sync/type/category badges */}
      {(syncState || isYouTube || post.categoryTag || post.type === 'question' || isOfficialOrAnnouncement) ? (
        <View style={[styles.tagRow, { marginTop: spacing.sm }]}>
          {syncState === 'pending' ? (
            <StatusPill label="Pending sync (offline)" tone="warning" />
          ) : syncState === 'failed' ? (
            <StatusPill label="Sync failed" tone="error" />
          ) : null}
          {isYouTube ? (
            <View style={styles.youtubeBadge}>
              <YouTubeIcon size={13} />
              <Text style={[typography.caption, styles.youtubeBadgeText]}>YouTube</Text>
            </View>
          ) : null}
          {post.type === 'question' ? (
            <StatusPill label="Question" tone="brand" />
          ) : isOfficialOrAnnouncement ? (
            <StatusPill label="Announcement" tone="success" />
          ) : post.type === 'recommendation' ? (
            <StatusPill label="Recommendation" tone="brand" />
          ) : null}
          {post.categoryTag ? (
            <StatusPill label={post.categoryTag.replace(/_/g, ' ')} tone="neutral" />
          ) : null}
        </View>
      ) : null}

      {syncState === 'failed' ? (
        <View
          style={[
            styles.syncErrorBar,
            {
              backgroundColor: colors.surfaceMuted,
              borderColor: colors.error,
              borderRadius: radii.sm,
              padding: spacing.sm,
              marginTop: spacing.sm,
            },
          ]}
        >
          <Text style={[typography.caption, { color: colors.error, flex: 1 }]}>
            {syncError || 'Could not publish while offline/reconnecting.'}
          </Text>
          {onPressRetrySync ? (
            <Pressable onPress={onPressRetrySync} style={{ marginLeft: spacing.sm }}>
              <Text style={[typography.label, { color: colors.primary }]}>Retry</Text>
            </Pressable>
          ) : null}
          {onPressDiscardSync ? (
            <Pressable onPress={onPressDiscardSync} style={{ marginLeft: spacing.sm }}>
              <Text style={[typography.label, { color: colors.error }]}>Discard</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {/* Heading (when article/editorial has headline + body) */}
      {postHeading ? (
        <Text
          style={[
            typography.h2,
            { color: colors.textPrimary, marginTop: spacing.sm },
          ]}
          numberOfLines={3}
        >
          {postHeading}
        </Text>
      ) : null}

      {/* Summary / Body */}
      <Text
        style={[
          {
            fontSize: 16,
            lineHeight: 25,
            fontWeight: '400',
            color: colors.textPrimary,
            marginTop: postHeading ? spacing.xs : spacing.sm,
          },
        ]}
      >
        {displayedBody}
      </Text>

      {!expanded && isLongBody ? (
        <Pressable
          onPress={() => (onPressCard ? onPressCard() : setExpanded(true))}
          hitSlop={hitSlop}
          accessibilityRole="button"
          accessibilityLabel="Read full article"
          style={{ alignSelf: 'flex-start', marginTop: spacing.xs, paddingVertical: 4 }}
        >
          <Text style={{ fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.primary }}>
            Read full article →
          </Text>
        </Pressable>
      ) : null}

      {post.externalLinks?.map((link) => (
        <Pressable
          key={link}
          accessibilityRole="link"
          accessibilityLabel={`Open link ${link}`}
          onPress={(event) => { event.stopPropagation(); void Linking.openURL(link); }}
          style={{ marginTop: spacing.xs, alignSelf: 'flex-start' }}
        >
          <Text style={[typography.caption, { color: colors.primary }]} numberOfLines={1}>{link}</Text>
        </Pressable>
      ))}

      {/* Media Preview (thumbnail-first via expo-image; video loads poster only in feed) */}
      {post.media.length === 1 && post.media[0] ? (
        post.media[0].type === 'video' ? (
          <View style={{ marginTop: spacing.md }}>
            <CachedVideoPoster
              thumbnailUri={post.media[0].thumbUrl ?? post.media[0].url}
              category={post.categoryTag ?? 'image'}
              durationSec={post.media[0].durationSec}
              aspectRatio={computeClampedAspectRatio(
                post.media[0].width,
                post.media[0].height,
                16 / 9
              )}
              recyclingKey={post.media[0].mediaId || post.id}
              isYouTube={isYouTube}
              onPressPlay={() => (onPressMedia ? onPressMedia(0) : onPressCard?.())}
            />
          </View>
        ) : (
          <Pressable
            onPress={() => (onPressMedia ? onPressMedia(0) : onPressCard?.())}
            accessibilityRole="button"
            accessibilityLabel="View attached photo"
          >
            <CategoryImage
              uri={post.media[0].thumbUrl ?? post.media[0].url}
              category={post.categoryTag ?? 'image'}
              accessibilityLabel="Post attachment"
              recyclingKey={post.media[0].mediaId || post.id}
              aspectRatio={computeClampedAspectRatio(
                post.media[0].width,
                post.media[0].height,
                16 / 10
              )}
              style={[
                styles.singleMedia,
                {
                  marginTop: spacing.md,
                  borderRadius: radii.md,
                  backgroundColor: colors.surfaceMuted,
                },
              ]}
            />
          </Pressable>
        )
      ) : post.media.length > 1 ? (
        <View style={[styles.multiGrid, { marginTop: spacing.md, gap: spacing.xs }]}>
          {post.media.slice(0, 2).map((item, idx) => (
            <Pressable
              key={item.mediaId || item.objectKey || idx}
              style={styles.gridCell}
              onPress={() => (onPressMedia ? onPressMedia(idx) : onPressCard?.())}
              accessibilityRole="button"
              accessibilityLabel={`View photo ${idx + 1} of ${post.media.length}`}
            >
              <CategoryImage
                uri={item.thumbUrl ?? item.url}
                category={post.categoryTag ?? 'image'}
                accessibilityLabel={`Post image ${idx + 1}`}
                recyclingKey={item.mediaId || item.objectKey || `${post.id}_${idx}`}
                style={[
                  styles.gridImage,
                  { borderRadius: radii.md, backgroundColor: colors.surfaceMuted },
                ]}
              />
              {idx === 1 && post.media.length > 2 ? (
                <View style={[styles.morePhotosBadge, { borderRadius: radii.md }]}>
                  <Text style={[typography.h3, { color: '#FFFFFF' }]}>
                    +{post.media.length - 2}
                  </Text>
                </View>
              ) : null}
            </Pressable>
          ))}
        </View>
      ) : null}

      {/* Compact Interaction Footer */}
      <View
        style={[
          styles.footer,
          { borderTopColor: colors.border, marginTop: spacing.md, paddingTop: spacing.sm },
        ]}
      >
        <View style={[styles.leftFooter, { gap: spacing.sm }]}>
          <Pressable
            onPress={onPressLike}
            hitSlop={hitSlop}
            accessibilityRole="button"
            accessibilityLabel={resolvedLiked ? 'Unlike post' : 'Like post'}
            style={[
              styles.pillAction,
              {
                backgroundColor: resolvedLiked ? colors.primaryLight : colors.surfaceMuted,
                borderRadius: radii.pill,
              },
            ]}
          >
            <Heart
              size={16}
              color={resolvedLiked ? colors.primary : colors.textPrimary}
              fill={resolvedLiked ? colors.primary : 'transparent'}
              strokeWidth={1.85}
            />
            <Text
              style={[
                typography.label,
                {
                  color: resolvedLiked ? colors.primaryDark : colors.textPrimary,
                  marginLeft: 5,
                },
              ]}
            >
              {resolvedLikeCount}
            </Text>
          </Pressable>

          <Pressable
            onPress={onPressComment}
            hitSlop={hitSlop}
            accessibilityRole="button"
            accessibilityLabel="Comments"
            style={[
              styles.pillAction,
              { backgroundColor: colors.surfaceMuted, borderRadius: radii.pill },
            ]}
          >
            <MessageCircle size={16} color={colors.textPrimary} strokeWidth={1.85} />
            <Text style={[typography.label, { color: colors.textPrimary, marginLeft: 5 }]}>
              {resolvedCommentCount}
            </Text>
          </Pressable>
        </View>

        <View style={[styles.rightFooter, { gap: spacing.sm }]}>
          <Pressable
            onPress={onPressBookmark}
            hitSlop={hitSlop}
            accessibilityRole="button"
            accessibilityLabel={resolvedBookmarked ? 'Remove bookmark' : 'Bookmark post'}
            style={[
              styles.circleAction,
              { backgroundColor: resolvedBookmarked ? colors.primaryLight : colors.surfaceMuted },
            ]}
          >
            <Bookmark
              size={16}
              color={resolvedBookmarked ? colors.primary : colors.textPrimary}
              fill={resolvedBookmarked ? colors.primary : 'transparent'}
              strokeWidth={1.85}
            />
          </Pressable>

          <Pressable
            onPress={onPressShare}
            hitSlop={hitSlop}
            accessibilityRole="button"
            accessibilityLabel="Share post"
            style={[styles.circleAction, { backgroundColor: colors.surfaceMuted }]}
          >
            <Share2 size={16} color={colors.textPrimary} strokeWidth={1.85} />
          </Pressable>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  authorArea: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  moreBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tagRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  syncErrorBar: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
  },
  singleMedia: {
    width: '100%',
    aspectRatio: 16 / 10,
  },
  multiGrid: {
    flexDirection: 'row',
  },
  gridCell: {
    flex: 1,
    position: 'relative',
  },
  gridImage: {
    width: '100%',
    aspectRatio: 1,
  },
  morePhotosBadge: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  leftFooter: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  rightFooter: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  pillAction: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 40,
  },
  circleAction: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  youtubeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  youtubeBadgeText: {
    color: '#B91C1C',
    fontWeight: '700',
  },
});
