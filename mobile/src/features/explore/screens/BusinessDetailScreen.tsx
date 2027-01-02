import React, { useState } from 'react';
import {
  Image,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRoute, type RouteProp } from '@react-navigation/native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getFriendlyErrorMessage } from '../../../services/errorHandler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ArrowLeft,
  Award,
  Briefcase,
  Building2,
  Clock,
  Compass,
  Droplets,
  Flag,
  Globe,
  Heart,
  HeartPulse,
  Home,
  Landmark,
  MapPin,
  Palette,
  Phone,
  ShieldCheck,
  Star,
  Store,
  ThumbsUp,
  Trees,
  Utensils,
  Waves,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react-native';
import {
  BUSINESS_CLAIM_RELATIONSHIPS,
  canUserManageBusiness,
  canUserRecommendBusiness,
  formatBusinessRatingText,
  formatIndianDateTime,
  formatRelativeTime,
  getBusinessBrandTheme,
  getBusinessCategoryLabel,
  getLocalBusinessDirectionsUrl,
  isBusinessClaimed,
  isBusinessVerified,
  resolveBusinessCoverImage,
  resolveBusinessLogoUrl,
  type BusinessCategory,
  type BusinessClaimRelationship,
  type ContentReportReason,
} from '../../../shared';
import {
  AppButton,
  AppInput,
  BusinessBrandLogo,
  CachedImage,
  CategoryChip,
  EmptyState,
  LoadingSkeleton,
  StatusPill,
  UserAvatar,
  VerificationBadge,
  useTheme,
} from '../../../design-system';
import { PLACEHOLDER_COVER_ASSETS } from '../../../design-system/components/placeholderAssets';
import type { RootStackParamList } from '../../../navigation/types';
import {
  pickMultipleImagesFromLibrary,
  pickSingleImageFromLibrary,
} from '../../../services/mediaPickerHelpers';
import { useLocalityStore } from '../../../store/localityStore';
import { useAuth } from '../../auth/context/AuthContext';
import {
  fetchBusinessByIdMobile,
  fetchBusinessRecommendationsMobile,
  fetchBusinessUpdatesMobile,
  postBusinessUpdateMobile,
  removeBusinessRecommendationMobile,
  reportBusinessOrRecommendationMobile,
  submitBusinessClaimMobile,
  submitBusinessRecommendationMobile,
  updateBusinessProfileMobile,
} from '../services/businessesService';

const BUSINESS_CATEGORY_ICONS: Record<BusinessCategory, LucideIcon> = {
  restaurants: Utensils,
  hotels: Building2,
  shops: Store,
  electricians: Zap,
  plumbers: Droplets,
  mechanics: Wrench,
  healthcare: HeartPulse,
  travel_operators: Compass,
  local_professionals: Briefcase,
  home_services: Home,
  beaches: Waves,
  parks_zoos: Trees,
  heritage_landmarks: Landmark,
  museums_culture: Palette,
  public_services: ShieldCheck,
};

export function BusinessDetailScreen(): React.JSX.Element {
  const route = useRoute<RouteProp<RootStackParamList, 'BusinessDetail'>>();
  const queryClient = useQueryClient();
  const { colors, radii, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const { profile, isGuest, guardAction } = useAuth();
  const activeLocality = useLocalityStore((s) => s.activeLocality);
  const { businessId } = route.params;

  const [recOpen, setRecOpen] = useState(false);
  const [recNote, setRecNote] = useState('');
  const [recRating, setRecRating] = useState<number | null>(null);
  const [savingRec, setSavingRec] = useState(false);

  const [claimOpen, setClaimOpen] = useState(false);
  const [claimRel, setClaimRel] = useState<BusinessClaimRelationship>('owner');
  const [claimPhone, setClaimPhone] = useState('');
  const [claimEmail, setClaimEmail] = useState('');
  const [claimNotes, setClaimNotes] = useState('');
  const [claimProofUri, setClaimProofUri] = useState<string | null>(null);
  const [submittingClaim, setSubmittingClaim] = useState(false);

  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editHours, setEditHours] = useState('');
  const [editWebsite, setEditWebsite] = useState('');
  const [editServices, setEditServices] = useState('');
  const [editLogoUri, setEditLogoUri] = useState<string | null>(null);
  const [editCoverUri, setEditCoverUri] = useState<string | null>(null);
  const [editGalleryUris, setEditGalleryUris] = useState<string[]>([]);

  const [updateTitle, setUpdateTitle] = useState('');
  const [updateBody, setUpdateBody] = useState('');
  const [feedback, setFeedback] = useState('');

  const [reportTarget, setReportTarget] = useState<{
    targetType: 'business' | 'businessRecommendation';
    targetId: string;
    targetPath: string;
    label: string;
  } | null>(null);
  const [reportReason, setReportReason] = useState<ContentReportReason>('misinformation');
  const [reportDetails, setReportDetails] = useState('');
  const [reportError, setReportError] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);

  const businessQuery = useQuery({
    queryKey: ['businessDetail', businessId],
    queryFn: () => fetchBusinessByIdMobile(businessId),
  });

  const recsQuery = useQuery({
    queryKey: ['businessRecommendations', businessId],
    queryFn: () => fetchBusinessRecommendationsMobile(businessId),
  });

  const updatesQuery = useQuery({
    queryKey: ['businessUpdates', businessId],
    queryFn: () => fetchBusinessUpdatesMobile(businessId),
  });

  if (businessQuery.isLoading) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background, padding: spacing.lg }]}>
        <LoadingSkeleton count={2} />
      </View>
    );
  }

  const business = businessQuery.data;
  if (!business) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background, padding: spacing.lg, justifyContent: 'center' }]}>
        <EmptyState
          title="Business unavailable"
          body="This business page may be pending Admin review or unavailable."
          icon={<Building2 size={24} color={colors.primary} />}
        />
      </View>
    );
  }

  const uid = profile?.id;
  const verified = isBusinessVerified(business);
  const claimed = isBusinessClaimed(business);
  const canRecommend = canUserRecommendBusiness(business, isGuest ? null : uid);
  const isManager = !isGuest && canUserManageBusiness(business, uid);
  const myRec = (recsQuery.data ?? []).find((r) => r.userId === uid) ?? null;

  const openRecDrawer = () => {
    if (!guardAction('comment', 'BusinessDetail')) return;
    setRecNote(myRec?.note ?? '');
    setRecRating(myRec?.rating ?? null);
    setFeedback('');
    setRecOpen(true);
  };

  const canSubmitRec = recRating !== null || recNote.trim().length > 0;

  const handleSaveRec = async () => {
    if (!profile) return;
    const trimmedNote = recNote.trim();
    if (recRating === null && !trimmedNote) {
      setFeedback('Please add a star rating or a short recommendation note.');
      return;
    }

    const prevBusiness = business;
    const prevRecs = recsQuery.data ?? [];
    const now = Date.now();
    const isNew = !myRec;

    // 0ms optimistic update so UI reflects immediately
    const optimisticRec = {
      ...(myRec ?? {}),
      id: myRec?.id ?? `${businessId}_${profile.id}`,
      businessId,
      userId: profile.id,
      userSnapshot: {
        displayName: profile.displayName,
        handle: profile.handle,
        avatarUrl: profile.avatarUrl,
        badges: profile.badges,
      },
      localitySnapshot: myRec?.localitySnapshot ?? activeLocality,
      status: 'active' as const,
      note: trimmedNote,
      rating: recRating,
      createdAt: myRec?.createdAt ?? now,
      updatedAt: now,
    };

    queryClient.setQueryData(['businessRecommendations', businessId], (old: typeof prevRecs = []) =>
      isNew
        ? [optimisticRec, ...old]
        : old.map((r) => (r.userId === profile.id ? optimisticRec : r))
    );
    if (isNew) {
      queryClient.setQueryData(['business', businessId], (old: typeof business | undefined) =>
        old ? { ...old, recommendationCount: (old.recommendationCount ?? 0) + 1 } : old
      );
    }

    setRecOpen(false);
    setSavingRec(true);
    setFeedback('Local Fave & rating saved!');

    try {
      const saved = await submitBusinessRecommendationMobile(business, profile, activeLocality, trimmedNote, recRating);
      queryClient.setQueryData(['business', businessId], (old: typeof business | undefined) =>
        old
          ? {
              ...old,
              recommendationCount: saved.recommendationCount,
              ratingAverage: saved.ratingAverage,
              ratingCount: saved.ratingCount,
            }
          : old
      );
      queryClient.setQueriesData<Array<typeof business>>({ queryKey: ['businesses'] }, (old) =>
        Array.isArray(old)
          ? old.map((b) =>
              b.id === businessId
                ? {
                    ...b,
                    recommendationCount: saved.recommendationCount,
                    ratingAverage: saved.ratingAverage,
                    ratingCount: saved.ratingCount,
                  }
                : b
            )
          : old
      );
      void queryClient.invalidateQueries({ queryKey: ['business', businessId] });
      void queryClient.invalidateQueries({ queryKey: ['businessRecommendations', businessId] });
    } catch (err) {
      // Roll back optimistic state on failure
      queryClient.setQueryData(['businessRecommendations', businessId], prevRecs);
      queryClient.setQueryData(['business', businessId], prevBusiness);
      setFeedback(getFriendlyErrorMessage(err, 'Unable to save recommendation.'));
    } finally {
      setSavingRec(false);
    }
  };

  const handleRemoveRec = async () => {
    if (!profile) return;
    const prevBusiness = business;
    const prevRecs = recsQuery.data ?? [];

    // 0ms optimistic removal
    queryClient.setQueryData(['businessRecommendations', businessId], (old: typeof prevRecs = []) =>
      old.filter((r) => r.userId !== profile.id)
    );
    queryClient.setQueryData(['business', businessId], (old: typeof business | undefined) =>
      old
        ? { ...old, recommendationCount: Math.max(0, (old.recommendationCount ?? 0) - 1) }
        : old
    );

    setRecOpen(false);
    setRecNote('');
    setRecRating(null);
    setFeedback('Recommendation removed.');

    try {
      const removed = await removeBusinessRecommendationMobile(business, profile.id);
      queryClient.setQueryData(['business', businessId], (old: typeof business | undefined) =>
        old
          ? {
              ...old,
              recommendationCount: removed.recommendationCount,
              ratingAverage: removed.ratingAverage,
              ratingCount: removed.ratingCount,
            }
          : old
      );
      queryClient.setQueriesData<Array<typeof business>>({ queryKey: ['businesses'] }, (old) =>
        Array.isArray(old)
          ? old.map((b) =>
              b.id === businessId
                ? {
                    ...b,
                    recommendationCount: removed.recommendationCount,
                    ratingAverage: removed.ratingAverage,
                    ratingCount: removed.ratingCount,
                  }
                : b
            )
          : old
      );
      void queryClient.invalidateQueries({ queryKey: ['business', businessId] });
      void queryClient.invalidateQueries({ queryKey: ['businessRecommendations', businessId] });
    } catch (err) {
      queryClient.setQueryData(['businessRecommendations', businessId], prevRecs);
      queryClient.setQueryData(['business', businessId], prevBusiness);
      setFeedback(getFriendlyErrorMessage(err, 'Unable to remove recommendation.'));
    }
  };

  const handlePickProof = async () => {
    const asset = await pickSingleImageFromLibrary();
    if (asset) setClaimProofUri(asset.uri);
  };

  const handleSubmitClaim = async () => {
    if (!profile || !claimProofUri) {
      setFeedback('Please attach an ownership verification document.');
      return;
    }
    setSubmittingClaim(true);
    setFeedback('');
    try {
      await submitBusinessClaimMobile({
        business,
        user: profile,
        localityName: activeLocality.name,
        relationship: claimRel,
        businessPhone: claimPhone,
        businessEmail: claimEmail,
        notes: claimNotes,
        proofImageUri: claimProofUri,
      });
      setClaimOpen(false);
      setFeedback('Ownership claim submitted for Admin review.');
      await businessQuery.refetch();
    } catch (err) {
      setFeedback(getFriendlyErrorMessage(err, 'Claim submission failed.'));
    } finally {
      setSubmittingClaim(false);
    }
  };

  const openEditDrawer = () => {
    setEditName(business.name);
    setEditDesc(business.description);
    setEditAddress(business.address ?? '');
    setEditPhone(business.contactPhone ?? '');
    setEditHours(business.openingHours ?? '');
    setEditWebsite(business.websiteUrl ?? '');
    setEditServices((business.services ?? []).join(', '));
    setEditLogoUri(null);
    setEditCoverUri(null);
    setEditGalleryUris([]);
    setEditOpen(true);
  };

  const handleSaveEdits = async () => {
    if (!profile) return;
    await updateBusinessProfileMobile(business.id, profile.id, {
      name: editName,
      description: editDesc,
      address: editAddress || null,
      contactPhone: editPhone || null,
      websiteUrl: editWebsite || null,
      openingHours: editHours || null,
      services: editServices
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      existingLogoUrl: business.logoUrl,
      existingCoverUrl: business.coverUrl,
      existingGallery: business.gallery ?? [],
      logoUri: editLogoUri,
      coverUri: editCoverUri,
      newGalleryUris: editGalleryUris,
    });
    setEditOpen(false);
    setFeedback('Business profile updated.');
    await businessQuery.refetch();
    void queryClient.invalidateQueries({ queryKey: ['businesses'] });
  };

  const handlePostUpdate = async () => {
    if (!profile || updateTitle.trim().length < 3 || updateBody.trim().length < 5) {
      setFeedback('Enter a title (3+ chars) and details (5+ chars).');
      return;
    }
    await postBusinessUpdateMobile(business.id, profile.id, updateTitle, updateBody);
    setUpdateTitle('');
    setUpdateBody('');
    setFeedback('Business update published.');
    await updatesQuery.refetch();
  };

  const handleReportBusiness = () => {
    if (!profile) {
      void guardAction('report_content', 'BusinessDetail');
      return;
    }
    setReportReason('misinformation');
    setReportDetails('');
    setReportError('');
    setReportTarget({
      targetType: 'business',
      targetId: business.id,
      targetPath: `nextdoor/data/businesses/${business.id}`,
      label: business.name,
    });
  };

  const handleReportRecommendation = (recUserId: string, authorName: string) => {
    if (!profile) {
      void guardAction('report_content', 'BusinessDetail');
      return;
    }
    setReportReason('spam');
    setReportDetails('');
    setReportError('');
    setReportTarget({
      targetType: 'businessRecommendation',
      targetId: recUserId,
      targetPath: `nextdoor/data/businesses/${business.id}/recommendations/${recUserId}`,
      label: `recommendation by ${authorName} on ${business.name}`,
    });
  };

  const handleSubmitReport = async () => {
    if (!profile || !reportTarget || submittingReport) return;
    const trimmed = reportDetails.trim();
    if (trimmed.length < 5) {
      setReportError('Please describe the issue (at least 5 characters) so moderators can review it.');
      return;
    }
    setSubmittingReport(true);
    setReportError('');
    try {
      await reportBusinessOrRecommendationMobile({
        reporterId: profile.id,
        targetType: reportTarget.targetType,
        targetId: reportTarget.targetId,
        targetPath: reportTarget.targetPath,
        reason: reportReason,
        details: trimmed,
      });
      setFeedback(
        reportTarget.targetType === 'business'
          ? 'Business reported for moderation.'
          : 'Recommendation reported for moderation.'
      );
      setReportTarget(null);
      setReportDetails('');
    } catch {
      setReportError('Could not submit your report right now. Please try again.');
    } finally {
      setSubmittingReport(false);
    }
  };

  const reportReasonOptions: Array<{ value: ContentReportReason; label: string }> =
    reportTarget?.targetType === 'businessRecommendation'
      ? [
          { value: 'spam', label: 'Spam / Fake review' },
          { value: 'harassment', label: 'Harassment / Abuse' },
          { value: 'misinformation', label: 'False / Misleading' },
          { value: 'hate_speech', label: 'Hate speech' },
          { value: 'other', label: 'Other' },
        ]
      : [
          { value: 'misinformation', label: 'Wrong info / hours' },
          { value: 'scam_or_fraud', label: 'Scam / Fake listing' },
          { value: 'spam', label: 'Duplicate / Spam' },
          { value: 'inappropriate_media', label: 'Inappropriate photo' },
          { value: 'other', label: 'Closed / Other' },
        ];

  const brandTheme = getBusinessBrandTheme(business.category, business.name);
  const coverUri = resolveBusinessCoverImage(business);
  const logoUri = resolveBusinessLogoUrl(business);
  const CategoryIcon = BUSINESS_CATEGORY_ICONS[business.category] ?? Store;
  const placeholderCover = brandTheme.coverAssetPath
    ? PLACEHOLDER_COVER_ASSETS[brandTheme.coverAssetPath]
    : undefined;

  return (
    <>
      <ScrollView
        style={[styles.container, { backgroundColor: colors.background }]}
        contentContainerStyle={{ paddingBottom: spacing.xxxl }}
      >
        <View
          style={[
            styles.coverWrap,
            {
              backgroundColor: brandTheme.brandId ? brandTheme.bgHex : colors.primaryLight,
              borderBottomColor: colors.border,
            },
          ]}
        >
          {coverUri ? (
            <CachedImage uri={coverUri} style={styles.cover} />
          ) : (
            <>
              {placeholderCover ? (
                <Image source={placeholderCover} style={styles.coverArt} resizeMode="cover" />
              ) : null}
              <View style={styles.brandHeroCover}>
                <View
                  style={[
                    styles.heroCategoryPill,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <CategoryIcon size={14} color={colors.primaryDark} />
                  <Text style={[typography.label, { color: colors.primaryDark, fontWeight: '700' }]}>
                    {brandTheme.categoryLabel}
                  </Text>
                </View>
              </View>
            </>
          )}
        </View>

        <View style={styles.detailOverlapRow}>
          <View
            style={[
              styles.detailLogoFrame,
              { backgroundColor: colors.surface, borderColor: colors.surface },
            ]}
          >
            {logoUri ? (
              <UserAvatar name={business.name} uri={logoUri} size="xl" />
            ) : (
              <BusinessBrandLogo theme={brandTheme} size={64} borderRadius={14} />
            )}
          </View>
        </View>

        <View style={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.xl, paddingTop: spacing.sm, gap: spacing.md }}>
          <View style={styles.headerRow}>
            <View style={{ flex: 1 }}>
              <View style={styles.badgeRow}>
                <Text
                  style={[
                    typography.h2,
                    { color: colors.textPrimary, flexShrink: 1, fontSize: 20, lineHeight: 26, fontWeight: '600' },
                  ]}
                >
                  {business.name}
                </Text>
              </View>
              <Text style={[typography.bodySmall, { color: colors.textSecondary, marginTop: 4, fontSize: 14, lineHeight: 20 }]}>
                {getBusinessCategoryLabel(business.category)} ·{' '}
                {business.localitySnapshot?.name ?? business.serviceAreaText}
              </Text>
              <View style={[styles.badgeRow, { marginTop: 8 }]}>
                <StatusPill
                  label={verified ? 'Verified' : 'Unverified'}
                  tone={verified ? 'success' : 'neutral'}
                />
                <StatusPill
                  label={
                    claimed
                      ? 'Claimed'
                      : business.claimedStatus === 'claim_pending'
                        ? 'Claim Pending'
                        : 'Unclaimed'
                  }
                  tone={claimed ? 'brand' : 'neutral'}
                />
              </View>
            </View>
          </View>

          <View style={styles.badgeRow}>
            <Pressable
              accessibilityRole={canRecommend ? 'button' : 'text'}
              accessibilityLabel={`${business.recommendationCount} Neighbour Faves. Tap to recommend or rate`}
              disabled={!canRecommend}
              onPress={openRecDrawer}
              style={[styles.faveRow, { backgroundColor: colors.primaryLight }]}
            >
              <Heart size={16} color={colors.primary} fill={colors.primary} />
              <Text style={[typography.label, { color: colors.primaryDark, fontWeight: '700' }]}>
                {business.recommendationCount} Neighbour Faves
              </Text>
            </Pressable>
            {(() => {
              const rText = formatBusinessRatingText(business);
              if (!rText) return null;
              return (
                <Pressable
                  accessibilityRole={canRecommend ? 'button' : 'text'}
                  accessibilityLabel={`Rating ${rText}. Tap to update your rating`}
                  disabled={!canRecommend}
                  onPress={openRecDrawer}
                  style={[styles.faveRow, { backgroundColor: '#FEF3C7' }]}
                >
                  <Star size={15} color="#D97706" fill="#D97706" />
                  <Text style={[typography.label, { color: '#92400E', fontWeight: '700' }]}>
                    {rText}
                  </Text>
                </Pressable>
              );
            })()}
          </View>

          <View style={styles.actionWrap}>
            {canRecommend ? (
              <AppButton
                title={myRec ? 'Update Fave' : 'Recommend'}
                variant={myRec ? 'secondary' : 'primary'}
                size="md"
                style={styles.actionBtn}
                leftIcon={
                  <ThumbsUp
                    size={15}
                    color={myRec ? colors.textPrimary : colors.onPrimary}
                  />
                }
                onPress={openRecDrawer}
              />
            ) : null}

            {isManager ? (
              <AppButton
                title="Manage Profile"
                variant="outline"
                size="md"
                style={styles.actionBtn}
                onPress={openEditDrawer}
              />
            ) : null}

            {!claimed && !isGuest ? (
              <AppButton
                title="Claim Business"
                variant="outline"
                size="md"
                style={styles.actionBtn}
                leftIcon={<ShieldCheck size={15} color={colors.textPrimary} />}
                onPress={() => setClaimOpen(true)}
              />
            ) : null}

            <AppButton
              title="Report"
              variant="ghost"
              size="md"
              style={styles.actionBtn}
              leftIcon={<Flag size={15} color={colors.textSecondary} />}
              onPress={() => void handleReportBusiness()}
            />
          </View>

          {feedback ? (
            <Text style={[typography.bodySmall, { color: colors.primaryDark }]}>{feedback}</Text>
          ) : null}

          <Text style={[typography.body, { color: colors.textPrimary, fontSize: 16, lineHeight: 24 }]}>
            {business.description}
          </Text>

          <View
            style={[
              styles.infoBox,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                borderRadius: radii.card,
                padding: spacing.md,
                gap: spacing.sm,
              },
            ]}
          >
            <View style={styles.infoLine}>
              <MapPin size={16} color={colors.primary} style={{ marginTop: 2 }} />
              <Text style={[typography.bodySmall, { color: colors.textPrimary, flex: 1, lineHeight: 20 }]}>
                {business.address || business.serviceAreaText}
              </Text>
            </View>
            <View style={styles.infoLine}>
              <Clock size={16} color={colors.primary} />
              <Text style={[typography.bodySmall, { color: colors.textSecondary, flex: 1 }]}>
                {business.openingHours || 'Hours not specified'}
              </Text>
            </View>
            <View
              style={[
                styles.infoActionsRow,
                { borderTopColor: colors.border, paddingTop: spacing.sm, marginTop: 2 },
              ]}
            >
              <AppButton
                title="Directions"
                size="sm"
                variant="secondary"
                leftIcon={<Compass size={14} color={colors.textPrimary} />}
                onPress={() => void Linking.openURL(getLocalBusinessDirectionsUrl(business))}
              />
              {business.contactPhone ? (
                <AppButton
                  title={business.contactPhone}
                  size="sm"
                  variant="secondary"
                  leftIcon={<Phone size={14} color={colors.textPrimary} />}
                  onPress={() => void Linking.openURL(`tel:${business.contactPhone}`)}
                />
              ) : null}
              {business.websiteUrl ? (
                <AppButton
                  title="Website"
                  size="sm"
                  variant="outline"
                  leftIcon={<Globe size={14} color={colors.textPrimary} />}
                  onPress={() => void Linking.openURL(business.websiteUrl!)}
                />
              ) : null}
            </View>
          </View>

          {(business.services?.length ?? 0) > 0 ? (
            <View style={{ gap: spacing.xs }}>
              <Text style={[typography.label, { color: colors.textSecondary }]}>
                Services &amp; Offerings
              </Text>
              <View style={styles.chipWrap}>
                {business.services!.map((srv) => (
                  <CategoryChip key={srv} label={srv} />
                ))}
              </View>
            </View>
          ) : null}

          {(business.gallery?.length ?? 0) > 0 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {business.gallery!.map((img) => (
                <CachedImage key={img.mediaId} uri={img.url} style={styles.galleryImg} />
              ))}
            </ScrollView>
          ) : null}

          {/* Business Updates */}
          <Text style={[typography.h3, { color: colors.textPrimary, fontSize: 17, fontWeight: '600', marginTop: spacing.sm }]}>
            Business Updates ({updatesQuery.data?.length ?? 0})
          </Text>
          {isManager ? (
            <View
              style={[
                styles.infoBox,
                { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.card, padding: spacing.md, gap: spacing.sm },
              ]}
            >
              <AppInput
                label="Post Business Update"
                value={updateTitle}
                onChangeText={setUpdateTitle}
                placeholder="Update title..."
              />
              <AppInput
                value={updateBody}
                onChangeText={setUpdateBody}
                placeholder="Share opening hours, seasonal menu, or notices..."
                multiline
              />
              <AppButton title="Publish Update" size="sm" onPress={() => void handlePostUpdate()} />
            </View>
          ) : null}
          {(updatesQuery.data ?? []).length === 0 && !isManager ? (
            <View
              style={[
                styles.emptyCard,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  borderRadius: radii.card,
                  padding: spacing.lg,
                },
              ]}
            >
              <View style={[styles.emptyIconCircle, { backgroundColor: colors.surfaceMuted }]}>
                <Clock size={18} color={colors.textSecondary} />
              </View>
              <Text style={[typography.label, { color: colors.textPrimary, marginTop: 8 }]}>
                No updates posted yet
              </Text>
              <Text style={[typography.bodySmall, { color: colors.textSecondary, textAlign: 'center', marginTop: 2 }]}>
                Seasonal hours, announcements, and offers from this business will appear here.
              </Text>
            </View>
          ) : null}
          {(updatesQuery.data ?? []).map((upd) => (
            <View
              key={upd.id}
              style={[
                styles.infoBox,
                { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, padding: spacing.md },
              ]}
            >
              <Text style={[typography.h3, { color: colors.textPrimary }]}>{upd.title}</Text>
              <Text style={[typography.caption, { color: colors.textSecondary, marginTop: 2 }]}>
                {formatIndianDateTime(upd.createdAt)}
              </Text>
              <Text style={[typography.bodySmall, { color: colors.textSecondary, marginTop: 6 }]}>
                {upd.body}
              </Text>
            </View>
          ))}

          {/* Neighbour Recommendations */}
          <Text style={[typography.h3, { color: colors.textPrimary, marginTop: spacing.sm }]}>
            Neighbour Recommendations ({recsQuery.data?.length ?? 0})
          </Text>
          {(recsQuery.data ?? []).length === 0 ? (
            <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
              No neighbour endorsements yet.
            </Text>
          ) : (
            (recsQuery.data ?? []).map((rec) => (
              <View
                key={rec.id}
                style={[
                  styles.infoBox,
                  { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, padding: spacing.md, gap: 4 },
                ]}
              >
                <View style={styles.recHeader}>
                  <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                    <Text style={[typography.label, { color: colors.textPrimary }]}>
                      {rec.userSnapshot?.displayName || 'Neighbour'} · {rec.localitySnapshot?.name || 'Goa'} ·{' '}
                      {formatRelativeTime(rec.updatedAt)}
                    </Text>
                    {rec.rating ? (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: '#FEF3C7', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999 }}>
                        <Star size={11} color="#D97706" fill="#D97706" />
                        <Text style={{ fontSize: 11, fontWeight: '700', color: '#92400E' }}>
                          {rec.rating}/5
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  <View style={{ flexShrink: 0 }}>
                    <AppButton
                      title="Report"
                      size="sm"
                      variant="ghost"
                      onPress={() =>
                        void handleReportRecommendation(rec.userId, rec.userSnapshot?.displayName || 'Neighbour')
                      }
                    />
                  </View>
                </View>
                <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
                  {rec.note || 'Recommended as a Local Fave'}
                </Text>
              </View>
            ))
          )}
        </View>
      </ScrollView>

      {/* Recommend Modal */}
      <Modal visible={recOpen} animationType="slide" onRequestClose={() => setRecOpen(false)}>
        <View style={[styles.container, { backgroundColor: colors.background }]}>
          <ScrollView
            style={styles.container}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              paddingHorizontal: spacing.lg,
              paddingTop: Math.max(insets.top, spacing.lg),
              paddingBottom: spacing.xl,
              gap: spacing.md,
            }}
          >
          <View style={styles.modalHeaderRow}>
            <Pressable
              onPress={() => setRecOpen(false)}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Close recommend modal"
              style={[styles.modalBackBtn, { backgroundColor: colors.surfaceMuted }]}
            >
              <ArrowLeft size={20} color={colors.textPrimary} />
            </Pressable>
            <Text style={[typography.h2, { color: colors.textPrimary, flex: 1 }]}>
              Recommend {business.name}
            </Text>
          </View>
          <View style={{ gap: 6 }}>
            <Text style={[typography.label, { color: colors.textSecondary }]}>
              Your rating (optional)
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              {[1, 2, 3, 4, 5].map((star) => {
                const active = recRating !== null && star <= recRating;
                return (
                  <Pressable
                    key={star}
                    onPress={() => setRecRating(recRating === star ? null : star)}
                    accessibilityRole="button"
                    accessibilityLabel={`${star} star${star > 1 ? 's' : ''}`}
                    hitSlop={6}
                  >
                    <Star
                      size={28}
                      color={active ? '#D97706' : colors.border}
                      fill={active ? '#D97706' : 'transparent'}
                    />
                  </Pressable>
                );
              })}
              {recRating !== null ? (
                <Text style={[typography.label, { color: '#92400E', marginLeft: 4 }]}>
                  {recRating}/5
                </Text>
              ) : null}
            </View>
          </View>
          <AppInput
            label="Why do you recommend this business?"
            value={recNote}
            onChangeText={setRecNote}
            placeholder="Share your genuine experience with neighbours..."
            multiline
          />
          </ScrollView>
          <View
            style={[
              styles.modalFooter,
              {
                borderTopColor: colors.border,
                backgroundColor: colors.surface,
                paddingHorizontal: spacing.lg,
                paddingTop: spacing.sm,
                paddingBottom:
                  Platform.OS === 'android'
                    ? Math.max(insets.bottom, 24) + spacing.md
                    : Math.max(insets.bottom, spacing.md) + spacing.xs,
              },
            ]}
          >
            {!canSubmitRec ? (
              <Text style={[typography.caption, { color: colors.textSecondary, marginBottom: spacing.xs }]}>
                Add a star rating or write a short note to save your recommendation.
              </Text>
            ) : null}
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <AppButton title="Cancel" variant="outline" fullWidth onPress={() => setRecOpen(false)} />
              </View>
              <View style={{ flex: 1 }}>
                <AppButton
                  title={savingRec ? 'Saving...' : 'Save Fave'}
                  loading={savingRec}
                  disabled={!canSubmitRec || savingRec}
                  fullWidth
                  onPress={() => void handleSaveRec()}
                />
              </View>
            </View>
            {myRec ? (
              <View style={{ marginTop: spacing.xs }}>
                <AppButton
                  title="Remove my Fave"
                  variant="destructive"
                  fullWidth
                  onPress={() => void handleRemoveRec()}
                />
              </View>
            ) : null}
          </View>
        </View>
      </Modal>

      {/* Claim Business Modal */}
      <Modal visible={claimOpen} animationType="slide" onRequestClose={() => setClaimOpen(false)}>
        <View style={[styles.container, { backgroundColor: colors.background }]}>
          <ScrollView
            style={styles.container}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              paddingHorizontal: spacing.lg,
              paddingTop: Math.max(insets.top, spacing.lg),
              paddingBottom: spacing.xl,
              gap: spacing.md,
            }}
          >
          <View style={styles.modalHeaderRow}>
            <Pressable
              onPress={() => setClaimOpen(false)}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Close claim modal"
              style={[styles.modalBackBtn, { backgroundColor: colors.surfaceMuted }]}
            >
              <ArrowLeft size={20} color={colors.textPrimary} />
            </Pressable>
            <Text style={[typography.h2, { color: colors.textPrimary, flex: 1 }]}>
              Claim {business.name}
            </Text>
          </View>
          <Text style={[typography.caption, { color: colors.textSecondary }]}>
            Claims require Admin verification before ownership or Verified badges are granted.
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {BUSINESS_CLAIM_RELATIONSHIPS.map((rel) => (
              <CategoryChip
                key={rel}
                label={rel.replace(/_/g, ' ')}
                selected={claimRel === rel}
                onPress={() => setClaimRel(rel)}
              />
            ))}
          </ScrollView>
          <AppInput label="Business Phone" value={claimPhone} onChangeText={setClaimPhone} />
          <AppInput label="Business Email" value={claimEmail} onChangeText={setClaimEmail} />
          <AppInput
            label="Verification Notes"
            value={claimNotes}
            onChangeText={setClaimNotes}
            multiline
          />
          <AppButton
            title={claimProofUri ? 'Proof Attached ✓ (Tap to change)' : 'Attach Ownership Proof (Private R2)'}
            variant="outline"
            onPress={() => void handlePickProof()}
          />
          </ScrollView>
          <View
            style={[
              styles.modalFooter,
              {
                borderTopColor: colors.border,
                backgroundColor: colors.surface,
                paddingHorizontal: spacing.lg,
                paddingTop: spacing.sm,
                paddingBottom:
                  Platform.OS === 'android'
                    ? Math.max(insets.bottom, 24) + spacing.md
                    : Math.max(insets.bottom, spacing.md) + spacing.xs,
              },
            ]}
          >
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <AppButton title="Cancel" variant="outline" fullWidth onPress={() => setClaimOpen(false)} />
              </View>
              <View style={{ flex: 1 }}>
                <AppButton
                  title={submittingClaim ? 'Submitting...' : 'Submit Claim'}
                  loading={submittingClaim}
                  fullWidth
                  onPress={() => void handleSubmitClaim()}
                />
              </View>
            </View>
          </View>
        </View>
      </Modal>

      {/* Manage Business Modal */}
      <Modal visible={editOpen} animationType="slide" onRequestClose={() => setEditOpen(false)}>
        <View style={[styles.container, { backgroundColor: colors.background }]}>
          <ScrollView
            style={styles.container}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              paddingHorizontal: spacing.lg,
              paddingTop: Math.max(insets.top, spacing.lg),
              paddingBottom: spacing.xl,
              gap: spacing.md,
            }}
          >
          <View style={styles.modalHeaderRow}>
            <Pressable
              onPress={() => setEditOpen(false)}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Close manage business modal"
              style={[styles.modalBackBtn, { backgroundColor: colors.surfaceMuted }]}
            >
              <ArrowLeft size={20} color={colors.textPrimary} />
            </Pressable>
            <Text style={[typography.h2, { color: colors.textPrimary, flex: 1 }]}>Manage Business Profile</Text>
          </View>
          <AppInput label="Name" value={editName} onChangeText={setEditName} />
          <AppInput label="Address" value={editAddress} onChangeText={setEditAddress} />
          <AppInput label="Public Phone" value={editPhone} onChangeText={setEditPhone} />
          <AppInput label="Opening Hours" value={editHours} onChangeText={setEditHours} />
          <AppInput label="Website URL" value={editWebsite} onChangeText={setEditWebsite} />
          <AppInput label="Services (comma-separated)" value={editServices} onChangeText={setEditServices} />
          <AppInput label="Description" value={editDesc} onChangeText={setEditDesc} multiline />
          <AppButton
            title={editLogoUri ? 'New Logo Selected ✓' : 'Update Brand Logo'}
            variant="outline"
            onPress={() => void pickSingleImageFromLibrary().then((a) => a && setEditLogoUri(a.uri))}
          />
          <AppButton
            title={editCoverUri ? 'New Cover Selected ✓' : 'Update Cover Banner'}
            variant="outline"
            onPress={() => void pickSingleImageFromLibrary().then((a) => a && setEditCoverUri(a.uri))}
          />
          <AppButton
            title={editGalleryUris.length > 0 ? `Adding ${editGalleryUris.length} Gallery Photos ✓` : 'Add Gallery Photos'}
            variant="outline"
            onPress={() =>
              void pickMultipleImagesFromLibrary(6).then((assets) => {
                if (assets.length) setEditGalleryUris(assets.map((a) => a.uri));
              })
            }
          />
          </ScrollView>
          <View
            style={[
              styles.modalFooter,
              {
                borderTopColor: colors.border,
                backgroundColor: colors.surface,
                paddingHorizontal: spacing.lg,
                paddingTop: spacing.sm,
                paddingBottom:
                  Platform.OS === 'android'
                    ? Math.max(insets.bottom, 24) + spacing.md
                    : Math.max(insets.bottom, spacing.md) + spacing.xs,
              },
            ]}
          >
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <AppButton title="Cancel" variant="outline" fullWidth onPress={() => setEditOpen(false)} />
              </View>
              <View style={{ flex: 1 }}>
                <AppButton title="Save Changes" fullWidth onPress={() => void handleSaveEdits()} />
              </View>
            </View>
          </View>
        </View>
      </Modal>

      {/* Report Business / Recommendation Modal */}
      <Modal
        visible={reportTarget !== null}
        animationType="slide"
        onRequestClose={() => {
          if (!submittingReport) setReportTarget(null);
        }}
      >
        <View style={[styles.container, { backgroundColor: colors.background }]}>
          <ScrollView
            style={styles.container}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              paddingHorizontal: spacing.lg,
              paddingTop: Math.max(insets.top, spacing.lg),
              paddingBottom: spacing.xl,
              gap: spacing.md,
            }}
          >
          <View style={styles.modalHeaderRow}>
            <Pressable
              onPress={() => {
                if (!submittingReport) setReportTarget(null);
              }}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Close report modal"
              style={[styles.modalBackBtn, { backgroundColor: colors.surfaceMuted }]}
            >
              <ArrowLeft size={20} color={colors.textPrimary} />
            </Pressable>
            <Text style={[typography.h2, { color: colors.textPrimary, flex: 1 }]}>
              {reportTarget?.targetType === 'businessRecommendation'
                ? 'Report Recommendation'
                : 'Report Business'}
            </Text>
          </View>
          <Text style={[typography.caption, { color: colors.textSecondary }]}>
            Reporting: {reportTarget?.label}
          </Text>
          <Text style={[typography.label, { color: colors.textPrimary, fontWeight: '700' }]}>
            What is the issue?
          </Text>
          <View style={styles.chipWrap}>
            {reportReasonOptions.map((opt) => (
              <CategoryChip
                key={opt.value}
                label={opt.label}
                selected={reportReason === opt.value}
                onPress={() => setReportReason(opt.value)}
              />
            ))}
          </View>
          <AppInput
            label="Details for moderators"
            placeholder="e.g. Wrong opening hours, permanently closed, incorrect address or phone..."
            value={reportDetails}
            onChangeText={(text) => {
              setReportDetails(text);
              if (reportError) setReportError('');
            }}
            multiline
            maxLength={500}
          />
          </ScrollView>
          <View
            style={[
              styles.modalFooter,
              {
                borderTopColor: colors.border,
                backgroundColor: colors.surface,
                paddingHorizontal: spacing.lg,
                paddingTop: spacing.sm,
                paddingBottom:
                  Platform.OS === 'android'
                    ? Math.max(insets.bottom, 24) + spacing.md
                    : Math.max(insets.bottom, spacing.md) + spacing.xs,
              },
            ]}
          >
            {reportError ? (
              <Text style={[typography.caption, { color: '#B91C1C', marginBottom: spacing.xs }]}>
                {reportError}
              </Text>
            ) : null}
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <AppButton
                  title="Cancel"
                  variant="outline"
                  fullWidth
                  disabled={submittingReport}
                  onPress={() => setReportTarget(null)}
                />
              </View>
              <View style={{ flex: 1 }}>
                <AppButton
                  title={submittingReport ? 'Submitting...' : 'Submit Report'}
                  loading={submittingReport}
                  fullWidth
                  onPress={() => void handleSubmitReport()}
                />
              </View>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  modalFooter: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  modalBackBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  coverWrap: {
    position: 'relative',
    width: '100%',
    height: 136,
    borderBottomWidth: StyleSheet.hairlineWidth,
    justifyContent: 'flex-start',
    alignItems: 'flex-end',
    overflow: 'hidden',
  },
  cover: { width: '100%', height: 136 },
  coverArt: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    width: '100%',
    height: 136,
  },
  brandHeroCover: { padding: 12, zIndex: 1 },
  heroCategoryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  detailOverlapRow: {
    paddingHorizontal: 16,
    marginTop: -34,
    zIndex: 2,
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  detailLogoFrame: {
    borderRadius: 18,
    borderWidth: 3,
    padding: 1,
    elevation: 2,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 3,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center' },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  faveRow: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  actionWrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  actionBtn: { minHeight: 42 },
  emptyCard: {
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoBox: { borderWidth: 1 },
  infoLine: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  infoActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  galleryImg: { width: 120, height: 90, borderRadius: 10 },
  recHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
});
