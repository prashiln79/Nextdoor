import React, { useEffect, useState } from 'react';
import {
  Dimensions,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { X } from 'lucide-react-native';
import type { MediaAttachment } from "../../../shared";
import { useTheme } from '../../../design-system';

export interface MediaGalleryViewerProps {
  visible: boolean;
  media: readonly MediaAttachment[];
  initialIndex?: number;
  onClose: () => void;
}

export function MediaGalleryViewer({
  visible,
  media,
  initialIndex = 0,
  onClose,
}: MediaGalleryViewerProps): React.JSX.Element {
  const { typography } = useTheme();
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
            <View key={item.mediaId || item.objectKey || idx} style={[styles.slide, { width: windowWidth }]}>
              <Image
                source={{ uri: item.url, cache: 'force-cache' }}
                style={styles.fullImage}
                resizeMode="contain"
              />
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
});
