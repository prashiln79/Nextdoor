import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import type { NewsItem } from '../../shared';
import { useTheme } from '../ThemeContext';
import { UserAvatar } from './UserAvatar';

export interface NewsGraphicCardProps {
  article: Pick<
    NewsItem,
    'headline' | 'excerpt' | 'category' | 'categoryLabel' | 'label' | 'publisherSnapshot' | 'localitySnapshot'
  >;
  style?: StyleProp<ViewStyle>;
}

const ACCENT_BY_LABEL: Record<NewsItem['label'], { accent: string; tag: string }> = {
  verified_news: { accent: '#D32F2F', tag: 'NEWS UPDATE' },
  official_update: { accent: '#1565C0', tag: 'OFFICIAL' },
  global_advisory: { accent: '#B91C1C', tag: 'GLOBAL ADVISORY' },
  citizen_report: { accent: '#D97706', tag: 'CITIZEN' },
  under_review: { accent: '#B45309', tag: 'UPDATE' },
  sponsored: { accent: '#475569', tag: 'SPONSORED' },
};

function getWatermarkWord(publisherName: string): string {
  const firstWord = publisherName.trim().split(/\s+/)[0] || 'GOA';
  return firstWord.toUpperCase().slice(0, 12);
}

/**
 * Broadcast-style graphic card generated from news metadata whenever an article
 * has no thumbnail image (or the remote thumbnail fails to load).
 */
export function NewsGraphicCard({ article, style }: NewsGraphicCardProps): React.JSX.Element {
  const { isDark } = useTheme();
  const publisherName = article.publisherSnapshot.name?.trim() || 'Goa Connect';
  const watermarkWord = getWatermarkWord(publisherName);
  const labelStyle = ACCENT_BY_LABEL[article.label] ?? ACCENT_BY_LABEL.verified_news;
  const tagText = (article.categoryLabel || labelStyle.tag).toUpperCase().slice(0, 18);

  const canvasBg = isDark ? '#181C22' : '#EFEFEF';
  const headerBg = isDark ? '#20262E' : '#FFFFFF';
  const textPrimary = isDark ? '#F3F4F6' : '#111827';
  const watermarkColor = isDark ? 'rgba(255, 255, 255, 0.05)' : 'rgba(17, 24, 39, 0.055)';
  const localityTextColor = isDark ? '#9CA3AF' : '#4B5563';

  return (
    <View
      accessibilityRole="image"
      accessibilityLabel={`${publisherName} ${tagText}: ${article.headline}`}
      style={[styles.container, { backgroundColor: canvasBg }, style]}
    >
      {/* Top crimson/accent ribbon + header bar */}
      <View style={[styles.topRibbon, { backgroundColor: labelStyle.accent }]} />
      <View
        style={[
          styles.headerBar,
          {
            backgroundColor: headerBg,
            borderBottomColor: labelStyle.accent,
          },
        ]}
      >
        <View style={styles.logoWrap}>
          {article.publisherSnapshot?.logoUrl ? (
            <UserAvatar
              name={publisherName}
              uri={article.publisherSnapshot.logoUrl}
              size="sm"
            />
          ) : (
            <View style={[styles.monogramBadge, { backgroundColor: labelStyle.accent }]}>
              <Text style={styles.monogramText}>
                {publisherName.slice(0, 2).toUpperCase()}
              </Text>
            </View>
          )}
        </View>
        <View style={styles.bannerTitleRow}>
          <Text
            style={[styles.publisherBannerText, { color: textPrimary }]}
            numberOfLines={1}
          >
            {publisherName.toUpperCase()}
          </Text>
          <Text
            style={[styles.tagBannerText, { color: labelStyle.accent }]}
            numberOfLines={1}
          >
            {tagText}
          </Text>
        </View>
      </View>

      {/* Subtle watermarked canvas + centered news headline */}
      <View style={styles.body}>
        <View style={styles.watermarkLayer} pointerEvents="none">
          <View style={styles.watermarkRow}>
            <Text style={[styles.watermarkText, { color: watermarkColor }]}>{watermarkWord}</Text>
            <Text style={[styles.watermarkText, { color: watermarkColor }]}>{watermarkWord}</Text>
            <Text style={[styles.watermarkText, { color: watermarkColor }]}>{watermarkWord}</Text>
          </View>
          <View style={[styles.watermarkRow, styles.watermarkRowOffset]}>
            <Text style={[styles.watermarkText, { color: watermarkColor }]}>{watermarkWord}</Text>
            <Text style={[styles.watermarkText, { color: watermarkColor }]}>{watermarkWord}</Text>
            <Text style={[styles.watermarkText, { color: watermarkColor }]}>{watermarkWord}</Text>
          </View>
          <View style={styles.watermarkRow}>
            <Text style={[styles.watermarkText, { color: watermarkColor }]}>{watermarkWord}</Text>
            <Text style={[styles.watermarkText, { color: watermarkColor }]}>{watermarkWord}</Text>
            <Text style={[styles.watermarkText, { color: watermarkColor }]}>{watermarkWord}</Text>
          </View>
        </View>

        <View style={styles.headlineWrap}>
          <Text
            style={[styles.headlineText, { color: textPrimary }]}
            numberOfLines={5}
          >
            {article.headline}
          </Text>
        </View>

        {article.localitySnapshot?.name ? (
          <View style={styles.footerRow}>
            <Text style={[styles.localityLabel, { color: localityTextColor }]} numberOfLines={1}>
              {article.localitySnapshot?.name || 'Goa'} · Goa Connect
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    aspectRatio: 16 / 9,
    overflow: 'hidden',
  },
  topRibbon: {
    height: 4,
    width: '100%',
  },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderBottomWidth: 2,
    gap: 8,
  },
  logoWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  monogramBadge: {
    width: 26,
    height: 26,
    borderRadius: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monogramText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  bannerTitleRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    overflow: 'hidden',
  },
  publisherBannerText: {
    fontSize: 13,
    fontWeight: '900',
    letterSpacing: 0.3,
    flexShrink: 1,
  },
  tagBannerText: {
    fontSize: 13,
    fontWeight: '900',
    letterSpacing: 0.3,
    flexShrink: 0,
  },
  body: {
    flex: 1,
    paddingHorizontal: 18,
    paddingVertical: 10,
    justifyContent: 'center',
    position: 'relative',
  },
  watermarkLayer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: 'space-evenly',
    paddingHorizontal: 10,
  },
  watermarkRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
  },
  watermarkRowOffset: {
    paddingLeft: 28,
  },
  watermarkText: {
    fontSize: 17,
    fontWeight: '900',
    letterSpacing: 1.5,
  },
  headlineWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  headlineText: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '600',
    textAlign: 'center',
  },
  footerRow: {
    position: 'absolute',
    bottom: 6,
    left: 12,
    right: 12,
    alignItems: 'flex-end',
  },
  localityLabel: {
    fontSize: 10,
    fontWeight: '600',
  },
});
