import React, { useRef } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp } from 'react-native';
import { Image, type ImageContentFit, type ImageStyle } from 'expo-image';
import { Play } from 'lucide-react-native';
import { useTheme } from '../ThemeContext';
import { CategoryImage } from './CategoryImage';
import { YouTubeIcon } from './YouTubeIcon';

const DEFAULT_BLURHASH_PLACEHOLDER = 'L8R{+M~q00t7~qIUWBofIUxuj[t7';

export function computeClampedAspectRatio(
  width?: number | null,
  height?: number | null,
  fallback = 16 / 10
): number {
  if (!width || !height || width <= 0 || height <= 0) {
    return fallback;
  }
  const raw = width / height;
  if (!Number.isFinite(raw)) return fallback;
  return Math.min(1.91, Math.max(0.8, raw));
}

export interface CachedImageProps {
  uri: string | null | undefined;
  thumbnailUri?: string | null;
  accessibilityLabel?: string;
  contentFit?: ImageContentFit;
  isPrivate?: boolean;
  recyclingKey?: string;
  aspectRatio?: number;
  style?: StyleProp<ImageStyle>;
  priority?: 'low' | 'normal' | 'high';
  onLoadDurationMs?: (durationMs: number) => void;
}

/**
 * Production image component built on expo-image.
 * Enforces memory+disk caching for immutable public R2 URLs (`memory-disk`),
 * strict cache opt-out for private signed URLs (`none`), thumbnail-first
 * placeholders, and zero layout shift when dimensions are supplied.
 */
export function CachedImage({
  uri,
  thumbnailUri,
  accessibilityLabel,
  contentFit = 'cover',
  isPrivate = false,
  recyclingKey,
  aspectRatio,
  style,
  priority = 'normal',
  onLoadDurationMs,
}: CachedImageProps): React.JSX.Element {
  const { colors } = useTheme();
  const loadStartRef = useRef<number>(Date.now());

  if (!uri) {
    return (
      <View
        accessibilityLabel={accessibilityLabel}
        style={[
          { backgroundColor: colors.surfaceMuted },
          aspectRatio ? { aspectRatio } : undefined,
          style,
        ]}
      />
    );
  }

  return (
    <Image
      source={{ uri }}
      placeholder={
        thumbnailUri
          ? { uri: thumbnailUri }
          : { blurhash: DEFAULT_BLURHASH_PLACEHOLDER }
      }
      placeholderContentFit={contentFit}
      cachePolicy={isPrivate ? 'none' : 'memory-disk'}
      contentFit={contentFit}
      transition={180}
      priority={priority}
      recyclingKey={recyclingKey ?? uri}
      accessibilityLabel={accessibilityLabel}
      onLoadStart={() => {
        loadStartRef.current = Date.now();
      }}
      onLoad={() => {
        if (onLoadDurationMs) {
          onLoadDurationMs(Math.max(0, Date.now() - loadStartRef.current));
        }
      }}
      style={[
        { backgroundColor: colors.surfaceMuted },
        aspectRatio ? { aspectRatio } : undefined,
        style,
      ]}
    />
  );
}

export interface CachedVideoPosterProps {
  thumbnailUri?: string | null;
  category?: string | null;
  durationSec?: number;
  aspectRatio?: number;
  recyclingKey?: string;
  isYouTube?: boolean;
  onPressPlay?: () => void;
  style?: StyleProp<ImageStyle>;
}

function formatDuration(seconds?: number): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return 'Video';
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs < 10 ? `0${secs}` : secs}`;
}

/**
 * Thumbnail-first video preview component: displays only the lightweight R2
 * poster thumbnail in feeds and streams/downloads video strictly on explicit tap.
 */
export function CachedVideoPoster({
  thumbnailUri,
  category,
  durationSec,
  aspectRatio = 16 / 9,
  recyclingKey,
  isYouTube = false,
  onPressPlay,
  style,
}: CachedVideoPosterProps): React.JSX.Element {
  const { radii, typography } = useTheme();

  return (
    <Pressable
      onPress={onPressPlay}
      accessibilityRole="button"
      accessibilityLabel="Play video"
      style={[styles.videoWrap, { aspectRatio, borderRadius: radii.md }]}
    >
      <CategoryImage
        uri={thumbnailUri}
        category={category}
        accessibilityLabel="Video thumbnail"
        recyclingKey={recyclingKey}
        aspectRatio={aspectRatio}
        style={[styles.posterImage, style]}
      />
      <View style={styles.scrimOverlay}>
        <View style={styles.playCircle}>
          <Play size={22} color="#FFFFFF" fill="#FFFFFF" />
        </View>
        <View style={styles.durationPill}>
          {isYouTube ? <YouTubeIcon size={14} /> : null}
          <Text style={[typography.caption, { color: '#FFFFFF', fontWeight: '600' }]}>
            {isYouTube && !durationSec ? 'YouTube' : formatDuration(durationSec)}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  videoWrap: {
    width: '100%',
    overflow: 'hidden',
    position: 'relative',
  },
  posterImage: {
    width: '100%',
    height: '100%',
  },
  scrimOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0,0,0,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  playCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: 'rgba(75, 85, 99, 0.56)',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.88)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  durationPill: {
    position: 'absolute',
    bottom: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(0,0,0,0.72)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
});
