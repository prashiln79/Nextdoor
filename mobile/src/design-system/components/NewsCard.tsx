import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  Bookmark,
  ExternalLink,
  Heart,
  MessageCircle,
  Share2,
} from 'lucide-react-native';
import {
  buildYouTubeThumbnailUrl,
  extractYouTubeVideoId,
  formatRelativeTime,
  type NewsItem,
  type NewsLabel,
} from "../../shared";
import { useTheme } from '../ThemeContext';
import { hitSlop } from '../tokens';
import { CachedVideoPoster } from './CachedImage';
import { CategoryImage } from './CategoryImage';
import { NewsGraphicCard } from './NewsGraphicCard';
import { StatusPill, type StatusTone } from './CategoryChip';
import { UserAvatar } from './UserAvatar';
import { VerificationBadge } from './VerificationBadge';
import { YouTubeIcon } from './YouTubeIcon';
import { getCategoryFallbackIcon } from '../categoryImageFallback';
import { formatNewsCategoryLabel } from '../../features/news/services/newsHelpers';

const LABEL_CONFIG: Record<NewsLabel, { text: string; tone: StatusTone }> = {
  verified_news: { text: 'Verified News', tone: 'success' },
  official_update: { text: 'Official Update', tone: 'brand' },
  global_advisory: { text: 'Global Advisory', tone: 'error' },
  citizen_report: { text: 'Citizen Report', tone: 'warning' },
  under_review: { text: 'Under Review', tone: 'warning' },
  sponsored: { text: 'Sponsored Content', tone: 'neutral' },
};

export interface NewsCardProps {
  article: NewsItem;
  variant?: 'list' | 'carousel';
  liked?: boolean;
  bookmarked?: boolean;
  onPressCard?: () => void;
  onPressReadOriginal?: () => void;
  onPressLike?: () => void;
  onPressComment?: () => void;
  onPressShare?: () => void;
  onPressBookmark?: () => void;
}

export function NewsCard({
  article,
  variant = 'list',
  liked = false,
  bookmarked = false,
  onPressCard,
  onPressReadOriginal,
  onPressLike,
  onPressComment,
  onPressShare,
  onPressBookmark,
}: NewsCardProps): React.JSX.Element {
  const { colors, radii, shadows, spacing, typography } = useTheme();
  const labelMeta = LABEL_CONFIG[article.label];
  const isCarousel = variant === 'carousel';
  const ytVideoId = extractYouTubeVideoId(article.sourceUrl);
  const isYouTube = Boolean(ytVideoId);
  const imageUri =
    getHttpImageUri(article.thumbnailUrl) ??
    (ytVideoId ? buildYouTubeThumbnailUrl(ytVideoId) : null);
  const imageKey = `${article.id}:${imageUri ?? ''}`;
  const [failedImageKey, setFailedImageKey] = useState<string | null>(null);
  const hasImage = Boolean(imageUri) && failedImageKey !== imageKey;
  const CategoryIcon = getCategoryFallbackIcon(article.category);

  return (
    <Pressable
      onPress={onPressCard}
      style={[
        styles.card,
        shadows.subtle,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
          borderRadius: radii.lg,
          width: isCarousel ? 304 : '100%',
        },
      ]}
    >
      {/* Publisher & Timestamp Row */}
      <View style={{ padding: spacing.md, paddingBottom: spacing.sm }}>
        <View style={styles.publisherRow}>
          <UserAvatar
            name={article.publisherSnapshot.name}
            uri={article.publisherSnapshot.logoUrl}
            size="sm"
          />
          <View style={{ flex: 1, marginLeft: spacing.sm }}>
            <View style={styles.nameRow}>
              <Text
                style={[typography.label, { color: colors.textPrimary, fontWeight: '600', flexShrink: 1 }]}
                numberOfLines={1}
              >
                {article.publisherSnapshot.name}
              </Text>
              {article.publisherSnapshot.isVerified ? (
                <VerificationBadge kind="publisher" compact />
              ) : null}
            </View>
            <View style={styles.metadataRow}>
              {isYouTube ? (
                <YouTubeIcon size={14} />
              ) : !hasImage ? (
                <CategoryIcon size={12} color={colors.primary} strokeWidth={1.8} />
              ) : null}
              <Text
                style={[typography.caption, { color: colors.textSecondary, flexShrink: 1 }]}
                numberOfLines={1}
              >
                {isYouTube ? 'YouTube Video' : formatNewsCategoryLabel(article.category, article.categoryLabel)} · {article.localitySnapshot.name} · {formatRelativeTime(article.sourcePublishedAt)}
              </Text>
            </View>
          </View>
          <StatusPill label={labelMeta.text} tone={labelMeta.tone} />
        </View>

        <Text
          style={[
            typography.h3,
            { color: colors.textPrimary, marginTop: spacing.sm },
          ]}
          numberOfLines={2}
        >
          {article.headline}
        </Text>
      </View>

      {/* Edge-to-edge Video Poster, Thumbnail, or Generated Broadcast Graphic */}
      {isYouTube ? (
        <CachedVideoPoster
          thumbnailUri={imageUri}
          category={article.category}
          aspectRatio={16 / 9}
          recyclingKey={article.id}
          isYouTube
          onPressPlay={() => (onPressReadOriginal ?? onPressCard)?.()}
        />
      ) : hasImage ? (
        <CategoryImage
          uri={imageUri}
          category={article.category}
          accessibilityLabel={article.headline}
          recyclingKey={article.id}
          style={styles.thumbnail}
          onError={() => setFailedImageKey(imageKey)}
        />
      ) : (
        <NewsGraphicCard article={article} style={styles.thumbnail} />
      )}

      {/* Excerpt & Attribution Footer */}
      <View style={{ padding: spacing.md }}>
        {!isCarousel || !hasImage ? (
          <Text
            style={[typography.bodySmall, { color: colors.textSecondary, marginBottom: spacing.sm }]}
            numberOfLines={3}
          >
            {article.excerpt}
          </Text>
        ) : null}

        {onPressReadOriginal ? (
          <Pressable
            onPress={onPressReadOriginal}
            style={[
              styles.sourceLinkBtn,
              {
                backgroundColor: colors.background,
                borderColor: colors.border,
                borderRadius: radii.md,
                paddingHorizontal: spacing.md,
                paddingVertical: spacing.sm,
                marginBottom: spacing.md,
              },
            ]}
          >
            <View style={styles.sourceLeft}>
              {isYouTube ? <YouTubeIcon size={14} /> : null}
              <Text
                style={[typography.caption, { color: colors.textSecondary, flexShrink: 1 }]}
                numberOfLines={1}
              >
                Source: {article.sourceName}
              </Text>
            </View>
            <View style={styles.readOriginalRight}>
              <Text style={[typography.label, { color: colors.primary, marginRight: 4 }]}>
                {isYouTube ? 'Watch video' : 'Read article'}
              </Text>
              <ExternalLink size={13} color={colors.primary} />
            </View>
          </Pressable>
        ) : null}

        <View style={styles.footer}>
          <View style={[styles.leftFooter, { gap: spacing.sm }]}>
            <Pressable
              onPress={onPressLike}
              hitSlop={hitSlop}
              style={[
                styles.pillAction,
                {
                  backgroundColor: liked ? colors.primaryLight : colors.surfaceMuted,
                  borderRadius: radii.pill,
                },
              ]}
            >
              <Heart
                size={15}
                color={liked ? colors.primary : colors.textPrimary}
                fill={liked ? colors.primary : 'transparent'}
              />
              <Text
                style={[
                  typography.label,
                  { color: liked ? colors.primaryDark : colors.textPrimary, marginLeft: 5 },
                ]}
              >
                {article.engagement.likeCount}
              </Text>
            </Pressable>

            <Pressable
              onPress={onPressComment}
              hitSlop={hitSlop}
              style={[
                styles.pillAction,
                { backgroundColor: colors.surfaceMuted, borderRadius: radii.pill },
              ]}
            >
              <MessageCircle size={15} color={colors.textPrimary} />
              <Text style={[typography.label, { color: colors.textPrimary, marginLeft: 5 }]}>
                {article.engagement.commentCount}
              </Text>
            </Pressable>
          </View>

          <View style={[styles.rightFooter, { gap: spacing.xs }]}>
            <Pressable
              onPress={onPressBookmark}
              hitSlop={hitSlop}
              style={[
                styles.circleAction,
                { backgroundColor: bookmarked ? colors.primaryLight : colors.surfaceMuted },
              ]}
            >
              <Bookmark
                size={15}
                color={bookmarked ? colors.primary : colors.textPrimary}
                fill={bookmarked ? colors.primary : 'transparent'}
              />
            </Pressable>
            <Pressable
              onPress={onPressShare}
              hitSlop={hitSlop}
              style={[styles.circleAction, { backgroundColor: colors.surfaceMuted }]}
            >
              <Share2 size={15} color={colors.textPrimary} />
            </Pressable>
          </View>
        </View>
      </View>
    </Pressable>
  );
}

function getHttpImageUri(uri?: string | null): string | null {
  const value = uri?.trim();
  if (!value) return null;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? value : null;
  } catch {
    return null;
  }
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    overflow: 'hidden',
  },
  publisherRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  metadataRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  thumbnail: {
    width: '100%',
    aspectRatio: 16 / 9,
  },
  sourceLinkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
  },
  sourceLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginRight: 8,
  },
  readOriginalRight: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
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
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  circleAction: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
