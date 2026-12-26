import React, { useEffect, useState } from 'react';
import {
  Alert,
  Dimensions,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Play, X } from 'lucide-react-native';
import {
  buildYouTubeEmbedUrl,
  extractYouTubeVideoId,
  resolveYouTubeWatchUrl,
  type MediaAttachment,
} from '../../../shared';
import { performanceTracker } from '../../../cache/performanceMetrics';
import { AppButton, CategoryImage, YouTubeIcon, useTheme } from '../../../design-system';

export interface MediaGalleryViewerProps {
  visible: boolean;
  media: readonly MediaAttachment[];
  category?: string | null;
  initialIndex?: number;
  onClose: () => void;
}

export function MediaGalleryViewer({
  visible,
  media,
  category = 'image',
  initialIndex = 0,
  onClose,
}: MediaGalleryViewerProps): React.JSX.Element {
  const { colors, typography } = useTheme();
  const [activeIndex, setActiveIndex] = useState(initialIndex);
  const windowWidth = Dimensions.get('window').width;

  useEffect(() => {
    if (visible) {
      setActiveIndex(initialIndex);
    }
  }, [initialIndex, visible]);

  if (!visible || media.length === 0) {
    return <View />;
  }

  const handleOpenVideoStream = async (url: string) => {
    const resolved = resolveYouTubeWatchUrl(url) ?? url;
    try {
      await Linking.openURL(resolved);
    } catch {
      Alert.alert('Unable to play video', 'Could not open the video stream.');
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.topBar}>
          <Text style={[typography.label, { color: '#FFFFFF' }]}>
            {activeIndex + 1} / {media.length}
          </Text>
          <Pressable
            onPress={onClose}
            accessibilityLabel="Close photo viewer"
            style={styles.closeBtn}
          >
            <X size={22} color="#FFFFFF" />
          </Pressable>
        </View>

        <ScrollView
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          contentOffset={{ x: initialIndex * windowWidth, y: 0 }}
          onMomentumScrollEnd={(e) => {
            const next = Math.round(e.nativeEvent.contentOffset.x / windowWidth);
            setActiveIndex(Math.max(0, Math.min(media.length - 1, next)));
          }}
        >
          {media.map((item, idx) => (
            <View
              key={item.mediaId || item.objectKey || idx}
              style={[styles.slide, { width: windowWidth }]}
            >
              {item.type === 'video' ? (
                <View style={styles.videoCard}>
                  {Platform.OS === 'web' && extractYouTubeVideoId(item.url) ? (
                    <View style={styles.webFrameWrap}>
                      {React.createElement('iframe', {
                        src: buildYouTubeEmbedUrl(extractYouTubeVideoId(item.url)!, { autoplay: true }),
                        title: 'YouTube Video',
                        style: { width: '100%', height: '100%', border: 0 },
                        referrerPolicy: 'strict-origin-when-cross-origin',
                        allow: 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share',
                        allowFullScreen: true,
                      })}
                    </View>
                  ) : (
                    <CategoryImage
                      uri={item.thumbUrl ?? item.url}
                      category={category}
                      contentFit="contain"
                      style={styles.videoPoster}
                      onLoadDurationMs={(ms) => performanceTracker.recordImageLoad(ms)}
                    />
                  )}
                  <View style={{ marginTop: 16 }}>
                    <AppButton
                      title={extractYouTubeVideoId(item.url) ? 'Watch on YouTube' : 'Stream Video'}
                      variant="primary"
                      leftIcon={
                        extractYouTubeVideoId(item.url) ? (
                          <YouTubeIcon size={16} />
                        ) : (
                          <Play size={16} color={colors.onPrimary} />
                        )
                      }
                      onPress={() => void handleOpenVideoStream(item.url)}
                    />
                  </View>
                </View>
              ) : (
                <CategoryImage
                  uri={item.url}
                  category={category}
                  contentFit="contain"
                  recyclingKey={item.mediaId || item.objectKey}
                  style={styles.fullImage}
                  onLoadDurationMs={(ms) => performanceTracker.recordImageLoad(ms)}
                />
              )}
            </View>
          ))}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(12, 16, 14, 0.96)',
  },
  topBar: {
    paddingTop: 48,
    paddingHorizontal: 20,
    paddingBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  closeBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  slide: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 12,
  },
  fullImage: {
    width: '100%',
    height: '82%',
  },
  videoCard: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoPoster: {
    width: '100%',
    height: 320,
  },
  webFrameWrap: {
    width: '100%',
    aspectRatio: 16 / 9,
    maxHeight: 420,
    backgroundColor: '#000000',
    borderRadius: 12,
    overflow: 'hidden',
  },
});
