import React, { useEffect, useRef, useState } from 'react';
import { Image } from 'expo-image';
import {
  StyleSheet,
  View,
  type ImageStyle,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useTheme } from '../ThemeContext';
import { getCategoryFallbackIcon } from '../categoryImageFallback';

export interface CategoryImageProps {
  uri?: string | null;
  category?: string | null;
  accessibilityLabel?: string;
  aspectRatio?: number;
  recyclingKey?: string;
  contentFit?: 'cover' | 'contain' | 'fill' | 'none' | 'scale-down';
  style?: StyleProp<ViewStyle | ImageStyle>;
  iconSize?: number;
  onLoadDurationMs?: (durationMs: number) => void;
  onError?: () => void;
}

/** Image frame with a theme-aware loading skeleton and category-specific empty/error state. */
export function CategoryImage({
  uri,
  category,
  accessibilityLabel,
  aspectRatio,
  recyclingKey,
  contentFit = 'cover',
  style,
  iconSize = 34,
  onLoadDurationMs,
  onError,
}: CategoryImageProps): React.JSX.Element {
  const { colors, radii } = useTheme();
  const hasUri = Boolean(uri?.trim());
  const [failed, setFailed] = useState(!hasUri);
  const [loading, setLoading] = useState(hasUri);
  const FallbackIcon = getCategoryFallbackIcon(category);
  const loadStartedAt = useRef(Date.now());

  useEffect(() => {
    const nextHasUri = Boolean(uri?.trim());
    setFailed(!nextHasUri);
    setLoading(nextHasUri);
    loadStartedAt.current = Date.now();
  }, [uri, recyclingKey]);

  return (
    <View
      accessible
      accessibilityLabel={accessibilityLabel}
      style={[
        styles.frame,
        { backgroundColor: colors.surfaceMuted, borderRadius: radii.md },
        aspectRatio ? { aspectRatio } : undefined,
        style as StyleProp<ViewStyle>,
      ]}
    >
      {hasUri && !failed ? (
        <>
          <Image
            key={recyclingKey ?? uri}
            source={{ uri: uri! }}
            contentFit={contentFit}
            cachePolicy="memory-disk"
            transition={180}
            recyclingKey={recyclingKey ?? uri!}
            onLoad={() => {
              setLoading(false);
              onLoadDurationMs?.(Math.max(0, Date.now() - loadStartedAt.current));
            }}
            onError={() => {
              setLoading(false);
              setFailed(true);
              onError?.();
            }}
            style={styles.image}
          />
          {loading ? (
            <View
              pointerEvents="none"
              style={[styles.skeleton, { backgroundColor: colors.surfaceMuted }]}
            >
              <View style={[styles.skeletonBand, { backgroundColor: colors.surface }]} />
            </View>
          ) : null}
        </>
      ) : (
        <View style={styles.fallback}>
          <FallbackIcon size={iconSize} color={colors.primary} strokeWidth={1.65} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    position: 'relative',
    overflow: 'hidden',
    width: '100%',
  },
  image: {
    ...StyleSheet.absoluteFill,
    width: '100%',
    height: '100%',
  },
  skeleton: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skeletonBand: {
    width: '72%',
    height: '24%',
    opacity: 0.45,
    borderRadius: 8,
  },
  fallback: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
