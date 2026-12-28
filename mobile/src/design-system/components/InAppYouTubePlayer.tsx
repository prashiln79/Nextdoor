import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  UIManager,
  View,
} from 'react-native';
import { ExternalLink, X } from 'lucide-react-native';
import {
  buildYouTubeEmbedUrl,
  buildYouTubeThumbnailUrl,
  buildYouTubeWatchUrl,
} from '../../shared';
import { useTheme } from '../ThemeContext';
import { AppButton } from './AppButton';
import { CategoryImage } from './CategoryImage';
import { YouTubeIcon } from './YouTubeIcon';

const EMBED_ORIGIN = 'https://goaconnect.pages.dev';

type NativeWebViewComponent = React.ComponentType<Record<string, unknown>>;

let cachedWebViewChecked = false;
let cachedNativeWebView: NativeWebViewComponent | null = null;

/**
 * Resolves `react-native-webview` only when its native `RNCWebView` view manager
 * is linked into the current binary so older dev builds never crash.
 */
function resolveNativeWebView(): NativeWebViewComponent | null {
  if (Platform.OS === 'web') return null;
  if (cachedWebViewChecked) return cachedNativeWebView;
  cachedWebViewChecked = true;
  try {
    const viewManagerExists =
      typeof UIManager?.getViewManagerConfig === 'function' &&
      Boolean(UIManager.getViewManagerConfig('RNCWebView'));
    if (!viewManagerExists) {
      return null;
    }
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('react-native-webview') as {
      default?: NativeWebViewComponent;
      WebView?: NativeWebViewComponent;
    };
    cachedNativeWebView = mod?.default ?? mod?.WebView ?? null;
  } catch {
    cachedNativeWebView = null;
  }
  return cachedNativeWebView;
}

function buildEmbedHtml(videoId: string, autoplay: boolean): string {
  const safeId = encodeURIComponent(videoId);
  const baseEmbed = buildYouTubeEmbedUrl(safeId, { autoplay });
  const src = `${baseEmbed}&enablejsapi=1&origin=${encodeURIComponent(EMBED_ORIGIN)}`;
  return `<!DOCTYPE html>
<html>
  <head>
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
    <style>
      html, body {
        margin: 0;
        padding: 0;
        width: 100%;
        height: 100%;
        background: #000;
        overflow: hidden;
      }
      iframe {
        position: fixed;
        inset: 0;
        width: 100%;
        height: 100%;
        border: 0;
      }
    </style>
  </head>
  <body>
    <iframe
      src="${src}"
      title="YouTube video player"
      referrerpolicy="strict-origin-when-cross-origin"
      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
      allowfullscreen
    ></iframe>
  </body>
</html>`;
}

export async function openExternalYouTubeUrl(urlOrId: string | null | undefined): Promise<void> {
  const raw = String(urlOrId ?? '').trim();
  const target = /^[A-Za-z0-9_-]{11}$/.test(raw) ? buildYouTubeWatchUrl(raw) : raw;
  if (!target) {
    Alert.alert('Video link unavailable', 'No valid YouTube URL was provided.');
    return;
  }
  try {
    await Linking.openURL(target);
  } catch {
    Alert.alert('Unable to open YouTube', 'Could not open this video externally.');
  }
}

export interface InAppYouTubePlayerProps {
  videoId: string;
  title?: string | null;
  autoplay?: boolean;
  aspectRatio?: number;
}

/**
 * Plays a YouTube video inline inside the Goa Connect app using `<iframe>` on web
 * and `react-native-webview` on iOS/Android, with graceful fallback if the native
 * module has not been built into the current dev binary yet.
 */
export function InAppYouTubePlayer({
  videoId,
  title,
  autoplay = true,
  aspectRatio = 16 / 9,
}: InAppYouTubePlayerProps): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const NativeWebView = useMemo(() => resolveNativeWebView(), []);
  const embedUrl = useMemo(
    () => buildYouTubeEmbedUrl(videoId, { autoplay }),
    [autoplay, videoId]
  );
  const html = useMemo(() => buildEmbedHtml(videoId, autoplay), [autoplay, videoId]);

  if (Platform.OS === 'web') {
    return (
      <View style={[styles.playerBox, { aspectRatio, borderRadius: radii.md }]}>
        {React.createElement('iframe', {
          src: embedUrl,
          title: title || 'YouTube Video',
          style: { width: '100%', height: '100%', border: 0 },
          referrerPolicy: 'strict-origin-when-cross-origin',
          allow:
            'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share',
          allowFullScreen: true,
        })}
      </View>
    );
  }

  if (!NativeWebView || loadError) {
    return (
      <View
        style={[
          styles.fallbackBox,
          {
            aspectRatio,
            borderRadius: radii.md,
            backgroundColor: '#0F172A',
            padding: spacing.md,
          },
        ]}
      >
        <CategoryImage
          uri={buildYouTubeThumbnailUrl(videoId)}
          category="news"
          style={styles.fallbackBg}
        />
        <View style={styles.fallbackScrim}>
          <YouTubeIcon size={24} />
          <Text
            style={[
              typography.caption,
              { color: '#F8FAFC', textAlign: 'center', marginTop: 8, marginBottom: 12 },
            ]}
          >
            {loadError
              ? 'Embedded playback could not load (the channel owner may restrict embedding).'
              : 'Rebuild the native Android/iOS app to activate the in-app YouTube player, or open in YouTube now.'}
          </Text>
          <AppButton
            title="Open in YouTube"
            size="sm"
            variant="primary"
            leftIcon={<ExternalLink size={14} color={colors.onPrimary} />}
            onPress={() => void openExternalYouTubeUrl(videoId)}
          />
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.playerBox, { aspectRatio, borderRadius: radii.md }]}>
      <NativeWebView
        source={{ html, baseUrl: EMBED_ORIGIN }}
        style={styles.webview}
        javaScriptEnabled
        domStorageEnabled
        allowsInlineMediaPlayback
        allowsFullscreenVideo
        mediaPlaybackRequiresUserAction={false}
        originWhitelist={['*']}
        mixedContentMode="compatibility"
        scrollEnabled={false}
        bounces={false}
        setSupportMultipleWindows={false}
        onLoadEnd={() => setLoading(false)}
        onError={() => {
          setLoading(false);
          setLoadError(true);
        }}
        onHttpError={() => {
          setLoading(false);
          setLoadError(true);
        }}
      />
      {loading ? (
        <View style={styles.loadingOverlay} pointerEvents="none">
          <ActivityIndicator size="small" color="#FFFFFF" />
        </View>
      ) : null}
    </View>
  );
}

export interface YouTubePlayerModalProps {
  visible: boolean;
  videoId: string | null;
  title?: string | null;
  subtitle?: string | null;
  watchUrl?: string | null;
  onClose: () => void;
}

/**
 * Full-overlay in-app YouTube player modal for Home Feed, News Feed, and Search cards.
 */
export function YouTubePlayerModal({
  visible,
  videoId,
  title,
  subtitle,
  watchUrl,
  onClose,
}: YouTubePlayerModalProps): React.JSX.Element {
  const { typography } = useTheme();
  const targetWatchUrl = watchUrl || (videoId ? buildYouTubeWatchUrl(videoId) : null);

  return (
    <Modal visible={visible && Boolean(videoId)} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalHeader}>
          <View style={styles.modalBrandRow}>
            <YouTubeIcon size={18} />
            <Text style={[typography.label, { color: '#FFFFFF', fontWeight: '700' }]}>
              YouTube Video
            </Text>
          </View>
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close video player"
            style={styles.closeBtn}
          >
            <X size={20} color="#FFFFFF" />
          </Pressable>
        </View>

        <View style={styles.modalBody}>
          {videoId ? (
            <InAppYouTubePlayer videoId={videoId} title={title} autoplay />
          ) : null}

          {title ? (
            <Text
              style={[typography.h3, { color: '#FFFFFF', marginTop: 14 }]}
              numberOfLines={3}
            >
              {title}
            </Text>
          ) : null}

          {subtitle ? (
            <Text
              style={[typography.caption, { color: '#CBD5E1', marginTop: 4 }]}
              numberOfLines={1}
            >
              {subtitle}
            </Text>
          ) : null}

          <Text style={[typography.caption, { color: '#94A3B8', marginTop: 10 }]}>
            Playing inside Goa Connect. If the channel restricted embedding, open it in YouTube below.
          </Text>

          {targetWatchUrl ? (
            <Pressable
              onPress={() => void openExternalYouTubeUrl(targetWatchUrl)}
              accessibilityRole="button"
              style={styles.watchExtBtn}
            >
              <ExternalLink size={14} color="#FFFFFF" />
              <Text style={[typography.label, { color: '#FFFFFF' }]}>Watch on YouTube</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  playerBox: {
    width: '100%',
    backgroundColor: '#000000',
    overflow: 'hidden',
    position: 'relative',
  },
  webview: {
    flex: 1,
    backgroundColor: '#000000',
  },
  loadingOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  fallbackBox: {
    width: '100%',
    overflow: 'hidden',
    position: 'relative',
  },
  fallbackBg: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    width: '100%',
    height: '100%',
  },
  fallbackScrim: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.78)',
    paddingHorizontal: 16,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(10, 14, 12, 0.96)',
    paddingTop: 48,
    paddingHorizontal: 16,
    paddingBottom: 24,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  modalBrandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  closeBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBody: {
    flex: 1,
    justifyContent: 'center',
  },
  watchExtBtn: {
    marginTop: 14,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
});
