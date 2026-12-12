import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { useQueryClient } from '@tanstack/react-query';
import { Camera, Globe2, Lock, MapPin, X } from 'lucide-react-native';
import {
  CONTENT_LIMITS,
  type LocalitySnapshot,
  type MediaAttachment,
  type Post,
  type PostType,
  type PostVisibility,
} from "../../../shared";
import {
  AppButton,
  CategoryChip,
  LoadingSkeleton,
  LocalitySelector,
  UserAvatar,
  useSafeComposerLayout,
  useTheme,
} from '../../../design-system';
import type { RootStackParamList } from '../../../navigation/types';
import { getFriendlyErrorMessage } from '../../../services/errorHandler';
import {
  pickMultipleImagesFromLibrary,
  type PickedImageAsset,
} from '../../../services/mediaService';
import { useLocalityStore } from '../../../store/localityStore';
import { useUiPrefsStore } from '../../../store/uiPrefsStore';
import {
  invalidateOnPostCreated,
  invalidateOnPostEdited,
  prependOptimisticPostToFeedCaches,
} from '../../../cache/cacheInvalidation';
import { enqueueOfflinePost } from '../../../cache/offlineOutbox';
import { isLikelyNetworkOutageError } from '../../../cache/outboxCore';
import { useAuth } from '../../auth/context/AuthContext';
import { getSeedLocalityAncestors } from '../../localities/services/localityService';
import { resolvePostTypeForMedia, resolveTokenSafeBadges, ZERO_ENGAGEMENT_COUNTERS } from '../services/feedHelpers';
import {
  createPost,
  fetchPostById,
  updateOwnPost,
} from '../services/postService';

const POST_TYPE_OPTIONS: Array<{ key: PostType; label: string }> = [
  { key: 'text', label: 'Update' },
  { key: 'photo', label: 'Photo' },
  { key: 'question', label: 'Question' },
  { key: 'recommendation', label: 'Recommendation' },
  { key: 'announcement', label: 'Announcement' },
];

const CATEGORY_TAGS = [
  'General',
  'Local Help',
  'Lost & Found',
  'Safety',
  'Recommendations',
  'Utilities',
  'Community',
] as const;

export function CreatePostScreen(): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();
  const { bottomSafeInset, keyboardBehavior, keyboardVerticalOffset } =
    useSafeComposerLayout(spacing.lg);
  const navigation = useNavigation();
  const route = useRoute<RouteProp<RootStackParamList, 'CreatePost'>>();
  const queryClient = useQueryClient();
  const { profile, claims, refreshProfile, guardAction } = useAuth();

  const homeLocality = useLocalityStore((s) => s.homeLocality);
  const activeLocality = useLocalityStore((s) => s.activeLocality);
  const followedLocalities = useLocalityStore((s) => s.followedLocalities);
  const toggleFollowLocality = useLocalityStore((s) => s.toggleFollowLocality);
  const isOffline = useUiPrefsStore((s) => s.isOffline);

  const editPostId = route.params?.editPostId;
  const isEditing = Boolean(editPostId);

  const [loadingPost, setLoadingPost] = useState(isEditing);
  const [editingPost, setEditingPost] = useState<Post | null>(null);

  const [postType, setPostType] = useState<PostType>(
    route.params?.initialType ?? 'text'
  );
  const [body, setBody] = useState('');
  const [categoryTag, setCategoryTag] = useState<string | null>(null);
  const [visibility, setVisibility] =
    useState<Extract<PostVisibility, 'public' | 'locality'>>('locality');
  const [selectedLocality, setSelectedLocality] =
    useState<LocalitySnapshot>(activeLocality);
  const hasCustomLocalityRef = useRef(false);
  const [keptMedia, setKeptMedia] = useState<MediaAttachment[]>([]);
  const [localImages, setLocalImages] = useState<PickedImageAsset[]>([]);
  const [localitySheetOpen, setLocalitySheetOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [uploadPercent, setUploadPercent] = useState<number | null>(null);
  const [publishError, setPublishError] = useState<string | null>(null);

  useLayoutEffect(() => {
    navigation.setOptions({
      title: isEditing ? 'Edit post' : 'Create post',
    });
  }, [isEditing, navigation]);

  useEffect(() => {
    if (!isEditing && !hasCustomLocalityRef.current) {
      setSelectedLocality(activeLocality);
    }
  }, [activeLocality, isEditing]);

  useEffect(() => {
    if (!editPostId) return;
    let active = true;
    const loadExisting = async () => {
      try {
        const cached = queryClient.getQueryData<Post | null>(['postDetail', editPostId]);
        const post = cached ?? (await fetchPostById(editPostId));
        if (!active) return;
        if (!post) {
          Alert.alert('Post unavailable', 'Could not find this post to edit.');
          navigation.goBack();
          return;
        }
        setEditingPost(post);
        setPostType(post.type);
        setBody(post.body);
        setCategoryTag(post.categoryTag);
        setVisibility(post.visibility === 'public' ? 'public' : 'locality');
        setSelectedLocality(post.localitySnapshot);
        setKeptMedia(post.media);
      } catch (err) {
        Alert.alert('Load error', getFriendlyErrorMessage(err));
        navigation.goBack();
      } finally {
        if (active) setLoadingPost(false);
      }
    };
    void loadExisting();
    return () => {
      active = false;
    };
  }, [editPostId, navigation, queryClient]);

  const totalMediaCount = keptMedia.length + localImages.length;
  const remainingSlots = Math.max(0, CONTENT_LIMITS.POST_MEDIA_MAX - totalMediaCount);

  const handlePickPhotos = async () => {
    if (!guardAction('upload_media', 'CreatePost')) return;
    if (remainingSlots <= 0) {
      Alert.alert(
        'Photo limit reached',
        `You can attach up to ${CONTENT_LIMITS.POST_MEDIA_MAX} photos per post.`
      );
      return;
    }
    try {
      const picked = await pickMultipleImagesFromLibrary(remainingSlots);
      if (picked.length > 0) {
        setLocalImages((prev) =>
          [...prev, ...picked].slice(0, CONTENT_LIMITS.POST_MEDIA_MAX - keptMedia.length)
        );
      }
    } catch (err) {
      Alert.alert('Photo error', getFriendlyErrorMessage(err));
    }
  };

  useEffect(() => {
    if (!isEditing && !hasCustomLocalityRef.current) {
      setSelectedLocality(activeLocality);
    }
  }, [activeLocality, isEditing]);

  useEffect(() => {
    if (!isEditing && route.params?.openPicker) {
      void handlePickPhotos();
    }
    // Run once on mount when invoked from the Camera shortcut
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handlePublish = async () => {
    if (!guardAction('create_post', 'CreatePost')) return;
    if (!profile) {
      Alert.alert('Sign in required', 'Please wait for your profile to finish loading.');
      return;
    }

    const trimmed = body.trim();
    if (!trimmed) {
      Alert.alert('Write something', 'Please add text before sharing with your neighbours.');
      return;
    }

    setPublishError(null);
    setSubmitting(true);
    setUploadPercent(localImages.length > 0 ? 0 : null);

    const queuePostOffline = async (clientPostId: string) => {
      const now = Date.now();
      await enqueueOfflinePost(profile.id, {
        clientPostId,
        author: profile,
        tokenBadges: claims?.badges,
        type: postType,
        body: trimmed,
        locality: selectedLocality,
        visibility,
        categoryTag: categoryTag ?? null,
        localImages,
      });

      const syntheticPost: Post = {
        id: clientPostId,
        authorId: profile.id,
        authorSnapshot: {
          displayName: profile.displayName.slice(0, 50),
          avatarUrl: profile.avatarUrl ?? null,
          badges: resolveTokenSafeBadges(claims?.badges, profile.badges),
        },
        type: resolvePostTypeForMedia(postType, localImages.length),
        body: trimmed,
        media: localImages.map((img, idx) => ({
          mediaId: `local_${clientPostId}_${idx}`,
          objectKey: `local/${clientPostId}/${idx}`,
          url: img.uri,
          thumbUrl: img.uri,
          width: img.width,
          height: img.height,
          type: 'image' as const,
        })),
        localityId: selectedLocality.id,
        localityAncestors: getSeedLocalityAncestors(selectedLocality.id),
        localitySnapshot: selectedLocality,
        visibility,
        groupId: null,
        groupVisibility: null,
        categoryTag: categoryTag ?? null,
        moderationStatus: 'active',
        engagement: { ...ZERO_ENGAGEMENT_COUNTERS },
        isEdited: false,
        editedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      prependOptimisticPostToFeedCaches(queryClient, syntheticPost);
      Alert.alert(
        'Saved offline',
        'Your post has been queued and will publish automatically when your connection returns.'
      );
      navigation.goBack();
    };

    try {
      if (isEditing && editingPost) {
        const keptKeys = new Set(keptMedia.map((m) => m.mediaId || m.objectKey));
        const removedMedia = editingPost.media.filter(
          (m) => !keptKeys.has(m.mediaId || m.objectKey)
        );
        const updated = await updateOwnPost({
          postId: editingPost.id,
          authorId: profile.id,
          body: trimmed,
          categoryTag,
          keptMedia,
          removedMedia,
          newImages: localImages,
          onUploadProgress: (p) => setUploadPercent(Math.round(p * 100)),
        });
        invalidateOnPostEdited(queryClient, updated);
        navigation.goBack();
        return;
      }

      const clientPostId = `post_${profile.id.slice(0, 8)}_${Date.now()}_${Math.random()
        .toString(36)
        .slice(2, 7)}`;

      if (isOffline) {
        await queuePostOffline(clientPostId);
        return;
      }

      try {
        const created = await createPost({
          clientPostId,
          author: profile,
          tokenBadges: claims?.badges,
          type: postType,
          body: trimmed,
          locality: selectedLocality,
          visibility,
          categoryTag,
          localImages,
          onUploadProgress: (p) => setUploadPercent(Math.round(p * 100)),
        });

        invalidateOnPostCreated(queryClient, profile.id, created);
        void refreshProfile().catch(() => undefined);
        navigation.goBack();
      } catch (innerErr) {
        if (isLikelyNetworkOutageError(innerErr)) {
          await queuePostOffline(clientPostId);
          return;
        }
        throw innerErr;
      }
    } catch (err) {
      const friendly = getFriendlyErrorMessage(err);
      setPublishError(friendly);
      Alert.alert(
        isEditing ? 'Could not update post' : 'Could not publish post',
        friendly
      );
    } finally {
      setSubmitting(false);
      setUploadPercent(null);
    }
  };

  if (loadingPost) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background, padding: spacing.lg }]}>
        <LoadingSkeleton count={2} />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: colors.background }]}
      behavior={keyboardBehavior}
      keyboardVerticalOffset={keyboardVerticalOffset}
    >
      <ScrollView
        contentContainerStyle={{
          padding: spacing.lg,
          paddingBottom: spacing.xxxl + bottomSafeInset,
          gap: spacing.lg,
        }}
        keyboardShouldPersistTaps="handled"
      >
        {/* Author + Locality Header */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderRadius: radii.card,
              padding: spacing.lg,
              gap: spacing.md,
            },
          ]}
        >
          <View style={styles.authorRow}>
            <UserAvatar
              name={profile?.displayName ?? 'Neighbour'}
              uri={profile?.avatarUrl ?? null}
              size="md"
            />
            <View style={{ flex: 1, marginLeft: spacing.sm }}>
              <Text style={[typography.h3, { color: colors.textPrimary }]}>
                {profile?.displayName ?? 'Neighbour'}
              </Text>
              <View style={[styles.metaBadges, { marginTop: 4, gap: spacing.xs }]}>
                <Pressable
                  onPress={() => (!isEditing ? setLocalitySheetOpen(true) : undefined)}
                  disabled={isEditing}
                  style={[
                    styles.metaPill,
                    {
                      backgroundColor: colors.primaryLight,
                      borderRadius: radii.pill,
                    },
                  ]}
                >
                  <MapPin size={12} color={colors.primaryDark} />
                  <Text style={[typography.caption, { color: colors.primaryDark, marginLeft: 4, fontWeight: '600' }]}>
                    {selectedLocality.name}
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() =>
                    !isEditing &&
                    setVisibility((prev) => (prev === 'locality' ? 'public' : 'locality'))
                  }
                  disabled={isEditing}
                  style={[
                    styles.metaPill,
                    {
                      backgroundColor: colors.surfaceMuted,
                      borderRadius: radii.pill,
                    },
                  ]}
                >
                  {visibility === 'public' ? (
                    <Globe2 size={12} color={colors.textPrimary} />
                  ) : (
                    <Lock size={12} color={colors.textPrimary} />
                  )}
                  <Text style={[typography.caption, { color: colors.textPrimary, marginLeft: 4, fontWeight: '500' }]}>
                    {visibility === 'public' ? 'All Goa' : 'Locality & Nearby'}
                  </Text>
                </Pressable>
              </View>
            </View>
          </View>

          {!isEditing ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.xs }}>
              {POST_TYPE_OPTIONS.map((opt) => (
                <CategoryChip
                  key={opt.key}
                  label={opt.label}
                  selected={postType === opt.key}
                  onPress={() => setPostType(opt.key)}
                />
              ))}
            </ScrollView>
          ) : (
            <Text style={[typography.caption, { color: colors.textSecondary }]}>
              Editing body, photos, and topic tag. Post locality and visibility stay unchanged.
            </Text>
          )}

          <TextInput
            value={body}
            onChangeText={setBody}
            multiline
            maxLength={CONTENT_LIMITS.POST_BODY_MAX}
            placeholder={`Share an update, question, or recommendation in ${selectedLocality.name}...`}
            placeholderTextColor={colors.textSecondary}
            textAlignVertical="top"
            style={[
              typography.body,
              styles.bodyInput,
              {
                color: colors.textPrimary,
                backgroundColor: colors.background,
                borderColor: colors.border,
                borderRadius: radii.md,
                padding: spacing.md,
              },
            ]}
          />

          <View style={styles.charCountRow}>
            <Text style={[typography.caption, { color: colors.textSecondary }]}>
              Your home street address is never exposed.
            </Text>
            <Text style={[typography.caption, { color: colors.textSecondary }]}>
              {body.length}/{CONTENT_LIMITS.POST_BODY_MAX}
            </Text>
          </View>
        </View>

        {/* Category Tag Picker */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderRadius: radii.card,
              padding: spacing.lg,
              gap: spacing.sm,
            },
          ]}
        >
          <Text style={[typography.label, { color: colors.textPrimary }]}>
            Topic tag (optional)
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.xs }}>
            {CATEGORY_TAGS.map((tag) => (
              <CategoryChip
                key={tag}
                label={tag}
                selected={categoryTag === tag}
                onPress={() => setCategoryTag((prev) => (prev === tag ? null : tag))}
              />
            ))}
          </ScrollView>
        </View>

        {/* Photo Attachments */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderRadius: radii.card,
              padding: spacing.lg,
              gap: spacing.md,
            },
          ]}
        >
          <View style={styles.photoHeader}>
            <Text style={[typography.label, { color: colors.textPrimary }]}>
              Photos ({totalMediaCount}/{CONTENT_LIMITS.POST_MEDIA_MAX})
            </Text>
            <AppButton
              title={totalMediaCount > 0 ? 'Add more photos' : 'Add photos'}
              size="sm"
              variant="outline"
              leftIcon={<Camera size={15} color={colors.primary} />}
              disabled={remainingSlots === 0 || submitting}
              onPress={() => void handlePickPhotos()}
            />
          </View>

          {totalMediaCount > 0 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm }}>
              {keptMedia.map((item, idx) => (
                <View key={item.mediaId || item.objectKey || idx} style={styles.thumbBox}>
                  <Image
                    source={{ uri: item.thumbUrl ?? item.url }}
                    style={[styles.thumbImg, { borderRadius: radii.md }]}
                  />
                  <Pressable
                    onPress={() =>
                      setKeptMedia((prev) => prev.filter((_, i) => i !== idx))
                    }
                    accessibilityLabel="Remove photo"
                    style={styles.removeBadge}
                  >
                    <X size={14} color="#FFFFFF" />
                  </Pressable>
                </View>
              ))}

              {localImages.map((img, idx) => (
                <View key={`${img.uri}-${idx}`} style={styles.thumbBox}>
                  <Image
                    source={{ uri: img.uri }}
                    style={[styles.thumbImg, { borderRadius: radii.md }]}
                  />
                  <Pressable
                    onPress={() =>
                      setLocalImages((prev) => prev.filter((_, i) => i !== idx))
                    }
                    accessibilityLabel="Remove new photo"
                    style={styles.removeBadge}
                  >
                    <X size={14} color="#FFFFFF" />
                  </Pressable>
                </View>
              ))}
            </ScrollView>
          ) : (
            <Text style={[typography.caption, { color: colors.textSecondary }]}>
              Attach up to 10 photos. Images are automatically compressed before upload.
            </Text>
          )}
          {uploadPercent !== null ? (
            <View style={{ gap: 6 }}>
              <Text style={[typography.caption, { color: colors.textSecondary }]}>
                Uploading compressed photos & thumbnails ({uploadPercent}%)...
              </Text>
              <View
                style={[
                  styles.progressTrack,
                  { backgroundColor: colors.surfaceMuted, borderRadius: radii.pill },
                ]}
              >
                <View
                  style={[
                    styles.progressFill,
                    {
                      backgroundColor: colors.primary,
                      width: `${Math.max(4, Math.min(100, uploadPercent))}%`,
                    },
                  ]}
                />
              </View>
            </View>
          ) : null}

          {publishError ? (
            <View
              style={[
                styles.errorBox,
                {
                  backgroundColor: colors.surfaceMuted,
                  borderColor: colors.error,
                  borderRadius: radii.md,
                  padding: spacing.md,
                },
              ]}
            >
              <Text style={[typography.caption, { color: colors.error, flex: 1 }]}>
                {publishError}
              </Text>
              <AppButton
                title="Retry"
                size="sm"
                variant="outline"
                onPress={() => void handlePublish()}
                disabled={submitting}
              />
            </View>
          ) : null}
        </View>

        <AppButton
          title={isEditing ? 'Save changes' : 'Publish to neighbourhood'}
          size="lg"
          fullWidth
          loading={submitting}
          disabled={!body.trim()}
          onPress={() => void handlePublish()}
        />
      </ScrollView>

      <LocalitySelector
        visible={localitySheetOpen}
        onClose={() => setLocalitySheetOpen(false)}
        activeLocality={selectedLocality}
        homeLocality={homeLocality}
        followedLocalities={followedLocalities}
        onSelectLocality={(loc) => {
          hasCustomLocalityRef.current = true;
          setSelectedLocality(loc);
        }}
        onToggleFollowLocality={toggleFollowLocality}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  card: {
    borderWidth: 1,
  },
  authorRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  metaBadges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  metaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  bodyInput: {
    minHeight: 140,
    borderWidth: 1,
  },
  charCountRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  photoHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  thumbBox: {
    position: 'relative',
  },
  thumbImg: {
    width: 96,
    height: 96,
  },
  removeBadge: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(0,0,0,0.68)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressTrack: {
    height: 6,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    gap: 10,
  },
});
