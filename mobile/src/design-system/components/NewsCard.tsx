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
  resolveNewsTrustStatus,
  type NewsItem,
  type NewsLabel,
  type TrustTone,
} from '../../shared';

function mapTrustToneToStatusTone(tone: TrustTone): StatusTone {
  if (tone === 'green') return 'success';
  if (tone === 'blue') return 'brand';
  if (tone === 'amber') return 'warning';
  return 'neutral';
}
import { useTheme } from '../ThemeContext';
import { hitSlop } from '../tokens';
import { CachedVideoPoster } from './CachedImage';
import { CategoryImage } from './CategoryImage';
import { StatusPill, type StatusTone } from './CategoryChip';
import { VerificationBadge } from './VerificationBadge';
import { YouTubeIcon } from './YouTubeIcon';
import { formatNewsCategoryLabel } from '../../features/news/services/newsHelpers';

const LABEL_CONFIG: Record<NewsLabel, { text: string; tone: StatusTone }> = {
  verified_news: { text: 'Verified news', tone: 'success' },
  official_update: { text: 'Official update', tone: 'brand' },
  global_advisory: { text: 'Advisory', tone: 'error' },
  citizen_report: { text: 'Citizen report', tone: 'warning' },
  under_review: { text: 'Under review', tone: 'warning' },
  sponsored: { text: 'Sponsored', tone: 'neutral' },
};

export interface NewsCardProps {
  article: NewsItem;
  variant?: 'list' | 'carousel' | 'featured' | 'compact';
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
  const trust = resolveNewsTrustStatus(article);
  const isCarousel = variant === 'carousel';
  const isCompact = variant === 'compact';
  const isFeatured = variant === 'featured';
  const ytVideoId = extractYouTubeVideoId(article.sourceUrl);
  const isYouTube = Boolean(ytVideoId);
  const imageUri =
    getHttpImageUri(article.thumbnailUrl) ??
    (ytVideoId ? buildYouTubeThumbnailUrl(ytVideoId) : null);
  const imageKey = `${article.id}:${imageUri ?? ''}`;
  const [failedImageKey, setFailedImageKey] = useState<string | null>(null);
  const hasImage = !isCompact && Boolean(imageUri) && failedImageKey !== imageKey;
  const categoryLabel = isYouTube
    ? 'Video'
    : formatNewsCategoryLabel(article.category, article.categoryLabel);

  return (
    <Pressable
      onPress={onPressCard}
      accessibilityRole="button"
      accessibilityLabel={article.headline}
      style={({ pressed }) => [
        styles.card,
        shadows.subtle,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
          borderRadius: radii.card,
          padding: spacing.lg,
          width: isCarousel ? 312 : '100%',
          opacity: pressed ? 0.96 : 1,
        },
      ]}
    >
      {/* 1. Category label */}
      <View style={styles.categoryRow}>
        <View style={styles.categoryLeft}>
          {isYouTube ? <YouTubeIcon size={14} /> : null}
          <Text
            style={[
              typography.label,
              {
                color: isYouTube ? '#B91C1C' : colors.primaryDark,
                fontWeight: '600',
              },
            ]}
            numberOfLines={1}
          >
            {categoryLabel}
          </Text>
        </View>
        {article.label === 'global_advisory' || article.label === 'sponsored' ? (
          <StatusPill label={labelMeta.text} tone={labelMeta.tone} />
        ) : trust.articleStatus !== 'sourced' ? (
          <StatusPill
            label={trust.isCorrected ? `${trust.meta.shortLabel} · Corrected` : trust.meta.shortLabel}
            tone={mapTrustToneToStatusTone(trust.meta.tone)}
          />
        ) : trust.isCorrected ? (
          <StatusPill label="Corrected" tone="neutral" />
        ) : null}
      </View>

      {/* 2. Prominent headline (19px semibold) */}
      <Text
        style={[
          isFeatured ? typography.h1 : typography.h2,
          { color: colors.textPrimary, marginTop: spacing.xs },
        ]}
        numberOfLines={isFeatured ? 3 : 3}
      >
        {article.headline}
      </Text>

      {/* 3. Short summary (16px regular, 2-3 lines) */}
      {!isCarousel && !isCompact && article.excerpt ? (
        <Text
          style={[
            typography.body,
            { color: colors.textSecondary, marginTop: spacing.sm },
          ]}
          numberOfLines={3}
        >
          {article.excerpt}
        </Text>
      ) : null}

      {/* 4. Relevant 16:9 image (never empty or broken) */}
      {isYouTube ? (
        <View style={[styles.mediaWrap, { borderRadius: radii.md, marginTop: spacing.md }]}>
          <CachedVideoPoster
            thumbnailUri={imageUri}
            category={article.category}
            aspectRatio={16 / 9}
            recyclingKey={article.id}
            isYouTube
            onPressPlay={() => (onPressReadOriginal ?? onPressCard)?.()}
          />
        </View>
      ) : hasImage ? (
        <View style={[styles.mediaWrap, { borderRadius: radii.md, marginTop: spacing.md }]}>
          <CategoryImage
            uri={imageUri}
            category={article.category}
            accessibilityLabel={article.headline}
            recyclingKey={article.id}
            style={styles.thumbnail}
            onError={() => setFailedImageKey(imageKey)}
          />
        </View>
      ) : null}

      {/* 5. Source, locality & published date (13px) */}
      <View style={[styles.metaRow, { marginTop: spacing.md }]}>
        <Text
          style={[
            typography.caption,
            { color: colors.textPrimary, fontWeight: '600', flexShrink: 1 },
          ]}
          numberOfLines={1}
        >
          {article.publisherSnapshot?.name || article.sourceName || 'Goa Connect'}
        </Text>
        {article.publisherSnapshot?.isVerified ? (
          <VerificationBadge kind="publisher" compact />
        ) : null}
        <Text
          style={[typography.caption, { color: colors.textSecondary, flexShrink: 1 }]}
          numberOfLines={1}
        >
          · {article.localitySnapshot?.name || 'Goa'} · {formatRelativeTime(article.sourcePublishedAt)}
        </Text>
      </View>

      {/* 6. Compact accessible actions */}
      {!isCompact ? (
        <View
          style={[
            styles.footer,
            { borderTopColor: colors.border, marginTop: spacing.md, paddingTop: spacing.sm },
          ]}
        >
          <View style={styles.leftFooter}>
            {onPressLike ? (
              <Pressable
                onPress={onPressLike}
                hitSlop={hitSlop}
                accessibilityRole="button"
                accessibilityLabel={liked ? 'Unlike article' : 'Like article'}
                style={[
                  styles.iconAction,
                  { backgroundColor: liked ? colors.primaryLight : 'transparent', borderRadius: radii.pill },
                ]}
              >
                <Heart
                  size={16}
                  color={liked ? colors.primary : colors.textSecondary}
                  fill={liked ? colors.primary : 'transparent'}
                />
                {article.engagement.likeCount > 0 ? (
                  <Text
                    style={[
                      typography.caption,
                      { color: liked ? colors.primaryDark : colors.textSecondary, marginLeft: 5 },
                    ]}
                  >
                    {article.engagement.likeCount}
                  </Text>
                ) : null}
              </Pressable>
            ) : null}

            {onPressComment ? (
              <Pressable
                onPress={onPressComment}
                hitSlop={hitSlop}
                accessibilityRole="button"
                accessibilityLabel="Comments"
                style={styles.iconAction}
              >
                <MessageCircle size={16} color={colors.textSecondary} />
                {article.engagement.commentCount > 0 ? (
                  <Text style={[typography.caption, { color: colors.textSecondary, marginLeft: 5 }]}>
                    {article.engagement.commentCount}
                  </Text>
                ) : null}
              </Pressable>
            ) : null}
          </View>

          <View style={styles.rightFooter}>
            {onPressReadOriginal ? (
              <Pressable
                onPress={onPressReadOriginal}
                hitSlop={hitSlop}
                accessibilityRole="link"
                accessibilityLabel={isYouTube ? 'Watch video' : 'Read original article'}
                style={styles.readLink}
              >
                <Text style={[typography.caption, { color: colors.primary, fontWeight: '600' }]}>
                  {isYouTube ? 'Watch' : 'Original'}
                </Text>
                <ExternalLink size={13} color={colors.primary} style={{ marginLeft: 4 }} />
              </Pressable>
            ) : null}

            {onPressBookmark ? (
              <Pressable
                onPress={onPressBookmark}
                hitSlop={hitSlop}
                accessibilityRole="button"
                accessibilityLabel={bookmarked ? 'Remove bookmark' : 'Bookmark article'}
                style={styles.circleAction}
              >
                <Bookmark
                  size={16}
                  color={bookmarked ? colors.primary : colors.textSecondary}
                  fill={bookmarked ? colors.primary : 'transparent'}
                />
              </Pressable>
            ) : null}

            {onPressShare ? (
              <Pressable
                onPress={onPressShare}
                hitSlop={hitSlop}
                accessibilityRole="button"
                accessibilityLabel="Share article"
                style={styles.circleAction}
              >
                <Share2 size={16} color={colors.textSecondary} />
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}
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
    gap: 0,
  },
  categoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  categoryLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  mediaWrap: {
    width: '100%',
    overflow: 'hidden',
  },
  thumbnail: {
    width: '100%',
    aspectRatio: 16 / 9,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 4,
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
    gap: 6,
  },
  rightFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  iconAction: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 40,
    paddingHorizontal: 10,
  },
  readLink: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 40,
    paddingHorizontal: 8,
  },
  circleAction: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
