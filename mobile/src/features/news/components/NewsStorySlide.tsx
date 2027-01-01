import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  Bookmark,
  ExternalLink,
  Heart,
  MapPin,
  Share2,
} from 'lucide-react-native';
import {
  buildYouTubeThumbnailUrl,
  extractYouTubeVideoId,
  formatRelativeTime,
  resolveNewsTrustStatus,
  type NewsItem,
} from '../../../shared';
import {
  CachedVideoPoster,
  CategoryImage,
  StatusPill,
  VerificationBadge,
  YouTubeIcon,
  hitSlop,
  useTheme,
} from '../../../design-system';
import { formatNewsCategoryLabel } from '../services/newsHelpers';
import { usePostEngagement } from '../../../store/engagementStore';

export interface NewsStorySlideProps {
  article: NewsItem;
  height: number;
  index: number;
  total: number;
  liked: boolean;
  bookmarked: boolean;
  onPressFullStory: () => void;
  onPressSource: () => void;
  onPressLike: () => void;
  onPressBookmark: () => void;
  onPressShare: () => void;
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

export function NewsStorySlide({
  article,
  height,
  index,
  total,
  liked,
  bookmarked,
  onPressFullStory,
  onPressSource,
  onPressLike,
  onPressBookmark,
  onPressShare,
}: NewsStorySlideProps): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();
  const storeEng = usePostEngagement(article.id);
  const resolvedLiked = storeEng?.isLikedByMe ?? liked;
  const resolvedLikeCount = storeEng?.likeCount ?? article.engagement.likeCount;
  const ytVideoId = extractYouTubeVideoId(article.sourceUrl);
  const isYouTube = Boolean(ytVideoId);
  const imageUri =
    getHttpImageUri(article.thumbnailUrl) ??
    (ytVideoId ? buildYouTubeThumbnailUrl(ytVideoId) : null);
  const imageKey = `${article.id}:${imageUri ?? ''}`;
  const [failedImageKey, setFailedImageKey] = useState<string | null>(null);
  const [bodyBoxHeight, setBodyBoxHeight] = useState(0);
  const [bodyContentHeight, setBodyContentHeight] = useState(0);
  const bodyOverflows = bodyContentHeight > bodyBoxHeight + 8;
  const hasImage = Boolean(imageUri) && failedImageKey !== imageKey;
  const categoryLabel = isYouTube
    ? 'Video'
    : formatNewsCategoryLabel(article.category, article.categoryLabel);
  const trust = resolveNewsTrustStatus(article);
  const trustTone =
    trust.meta.tone === 'green'
      ? 'success'
      : trust.meta.tone === 'blue'
        ? 'brand'
        : trust.meta.tone === 'amber'
          ? 'warning'
          : 'neutral';

  return (
    <View
      style={[
        styles.slide,
        {
          height,
          backgroundColor: colors.background,
          paddingHorizontal: spacing.lg,
          paddingVertical: spacing.md,
        },
      ]}
    >
      <View
        style={[
          styles.card,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
            borderRadius: radii.card,
          },
        ]}
      >
        {/* Top Media (16:9 when available; clean branded strip otherwise) */}
        {isYouTube ? (
          <View style={styles.mediaBox}>
            <CachedVideoPoster
              thumbnailUri={imageUri}
              category={article.category}
              aspectRatio={16 / 9}
              recyclingKey={article.id}
              isYouTube
              onPressPlay={onPressSource}
            />
          </View>
        ) : hasImage ? (
          <Pressable
            onPress={onPressFullStory}
            accessibilityRole="button"
            accessibilityLabel={article.headline}
            style={[styles.mediaBox, { backgroundColor: colors.surfaceMuted }]}
          >
            <CategoryImage
              uri={imageUri}
              category={article.category}
              accessibilityLabel={article.headline}
              recyclingKey={article.id}
              style={styles.heroImage}
              onError={() => setFailedImageKey(imageKey)}
            />
          </Pressable>
        ) : (
          <Pressable
            onPress={onPressFullStory}
            accessibilityRole="button"
            accessibilityLabel={`${article.headline} — Goa Connect`}
            style={[
              styles.mediaBox,
              styles.goaPlaceholder,
              {
                backgroundColor: colors.primaryLight,
                borderBottomColor: colors.border,
              },
            ]}
          >
            <View style={[styles.phCircleLarge, { backgroundColor: 'rgba(22, 131, 74, 0.08)' }]} />
            <View style={[styles.phCircleSmall, { backgroundColor: 'rgba(22, 131, 74, 0.12)' }]} />
            <Text
              style={{
                fontSize: 12,
                fontWeight: '700',
                letterSpacing: 1.4,
                color: colors.primary,
                textTransform: 'uppercase',
              }}
            >
              {categoryLabel}
            </Text>
            <Text
              style={{
                fontSize: 28,
                fontWeight: '700',
                letterSpacing: -0.5,
                color: colors.primaryDark,
                marginTop: 4,
              }}
            >
              Goa Connect
            </Text>
            <Text
              style={[
                typography.caption,
                { color: colors.textSecondary, marginTop: 4 },
              ]}
            >
              Verified Local News · {article.localitySnapshot?.name || 'Goa'}
            </Text>
          </Pressable>
        )}

        {/* Story Body (only scrolls internally when text actually overflows, so swipe works anywhere on the card) */}
        <ScrollView
          style={styles.bodyScroll}
          contentContainerStyle={{ padding: spacing.lg, gap: spacing.sm }}
          showsVerticalScrollIndicator={bodyOverflows}
          scrollEnabled={bodyOverflows}
          nestedScrollEnabled={bodyOverflows}
          onLayout={(e) => setBodyBoxHeight(e.nativeEvent.layout.height)}
          onContentSizeChange={(_w, h) => setBodyContentHeight(h)}
        >
          {/* Category, Locality & Story Position */}
          <View style={styles.metaTopRow}>
            <View style={styles.pillRow}>
              <View
                style={[
                  styles.categoryPill,
                  { backgroundColor: isYouTube ? '#FEF2F2' : colors.primaryLight },
                ]}
              >
                {isYouTube ? <YouTubeIcon size={12} /> : null}
                <Text
                  style={[
                    typography.caption,
                    { color: isYouTube ? '#B91C1C' : colors.primaryDark, fontWeight: '600' },
                  ]}
                  numberOfLines={1}
                >
                  {categoryLabel}
                </Text>
              </View>
              <View style={styles.localityRow}>
                <MapPin size={12} color={colors.textSecondary} />
                <Text
                  style={[typography.caption, { color: colors.textSecondary }]}
                  numberOfLines={1}
                >
                  {article.localitySnapshot?.name || 'Goa'}
                </Text>
              </View>
              {trust.articleStatus !== 'sourced' ? (
                <StatusPill label={trust.meta.shortLabel} tone={trustTone} />
              ) : null}
              {trust.isCorrected ? <StatusPill label="Corrected" tone="neutral" /> : null}
            </View>
            <Text style={[typography.caption, { color: colors.textSecondary }]}>
              {index + 1} / {total}
            </Text>
          </View>

          {/* Headline (22px semibold) */}
          <Pressable onPress={onPressFullStory} accessibilityRole="button">
            <Text
              style={{
                fontSize: 22,
                lineHeight: 29,
                fontWeight: '600',
                color: colors.textPrimary,
                marginTop: 2,
              }}
            >
              {article.headline}
            </Text>
          </Pressable>

          {/* Summary (16px regular, 25px line height) */}
          <Text
            style={{
              fontSize: 16,
              lineHeight: 25,
              fontWeight: '400',
              color: colors.textSecondary,
              marginTop: 4,
            }}
          >
            {article.excerpt || 'Tap Read Full Story below to view the complete update.'}
          </Text>

          {/* Publisher Attribution & Time */}
          <Pressable
            onPress={onPressSource}
            hitSlop={hitSlop}
            accessibilityRole="link"
            accessibilityLabel={`Source: ${article.publisherSnapshot?.name || article.sourceName || 'Goa Connect'}`}
            style={[styles.sourceRow, { marginTop: spacing.sm }]}
          >
            <Text
              style={[
                typography.bodySmall,
                { color: colors.textPrimary, fontWeight: '600', flexShrink: 1 },
              ]}
              numberOfLines={1}
            >
              {article.publisherSnapshot?.name || article.sourceName || 'Goa Connect'}
            </Text>
            {article.publisherSnapshot?.isVerified ? (
              <VerificationBadge kind="publisher" compact />
            ) : null}
            <Text style={[typography.caption, { color: colors.textSecondary }]}>
              · {formatRelativeTime(article.sourcePublishedAt)}
            </Text>
            <ExternalLink size={12} color={colors.primary} style={{ marginLeft: 2 }} />
          </Pressable>
        </ScrollView>

        {/* Bottom One-Handed Action Bar */}
        <View
          style={[
            styles.footer,
            {
              borderTopColor: colors.border,
              backgroundColor: colors.surface,
              paddingHorizontal: spacing.md,
              paddingVertical: spacing.xs,
            },
          ]}
        >
          <View style={styles.footerActions}>
            <Pressable
              onPress={onPressLike}
              hitSlop={hitSlop}
              accessibilityRole="button"
              accessibilityLabel={resolvedLiked ? 'Unlike story' : 'Like story'}
              style={styles.iconBtn}
            >
              <Heart
                size={18}
                color={resolvedLiked ? colors.primary : colors.textSecondary}
                fill={resolvedLiked ? colors.primary : 'transparent'}
              />
              {resolvedLikeCount > 0 ? (
                <Text
                  style={[
                    typography.caption,
                    { color: resolvedLiked ? colors.primaryDark : colors.textSecondary, marginLeft: 5 },
                  ]}
                >
                  {resolvedLikeCount}
                </Text>
              ) : null}
            </Pressable>

            <Pressable
              onPress={onPressBookmark}
              hitSlop={hitSlop}
              accessibilityRole="button"
              accessibilityLabel={bookmarked ? 'Remove bookmark' : 'Bookmark story'}
              style={styles.iconBtn}
            >
              <Bookmark
                size={18}
                color={bookmarked ? colors.primary : colors.textSecondary}
                fill={bookmarked ? colors.primary : 'transparent'}
              />
            </Pressable>

            <Pressable
              onPress={onPressShare}
              hitSlop={hitSlop}
              accessibilityRole="button"
              accessibilityLabel="Share story"
              style={styles.iconBtn}
            >
              <Share2 size={18} color={colors.textSecondary} />
            </Pressable>
          </View>

          <Pressable
            onPress={onPressSource}
            accessibilityRole="link"
            accessibilityLabel="Read full story on original publisher site"
            style={[
              styles.readFullBtn,
              { backgroundColor: colors.primaryLight, borderRadius: radii.pill },
            ]}
          >
            <Text style={[typography.bodySmall, { color: colors.primaryDark, fontWeight: '600' }]}>
              Read full story
            </Text>
            <ExternalLink size={14} color={colors.primaryDark} style={{ marginLeft: 5 }} />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  slide: {
    width: '100%',
  },
  card: {
    flex: 1,
    borderWidth: 1,
    overflow: 'hidden',
  },
  mediaBox: {
    width: '100%',
    aspectRatio: 16 / 9,
    overflow: 'hidden',
  },
  heroImage: {
    width: '100%',
    height: '100%',
  },
  goaPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    position: 'relative',
    paddingHorizontal: 24,
  },
  phCircleLarge: {
    position: 'absolute',
    width: 190,
    height: 190,
    borderRadius: 95,
    top: -60,
    right: -40,
  },
  phCircleSmall: {
    position: 'absolute',
    width: 120,
    height: 120,
    borderRadius: 60,
    bottom: -45,
    left: -30,
  },
  bodyScroll: {
    flex: 1,
  },
  metaTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  pillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  categoryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  localityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    flexShrink: 1,
  },
  sourceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 5,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: StyleSheet.hairlineWidth,
    minHeight: 54,
  },
  footerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  iconBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 42,
    minHeight: 42,
    paddingHorizontal: 8,
  },
  readFullBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 14,
    paddingVertical: 9,
    minHeight: 40,
  },
});
