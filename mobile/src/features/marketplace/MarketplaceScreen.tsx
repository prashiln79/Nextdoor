import React, { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  BookmarkPlus,
  Gift,
  MapPin,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Tag,
} from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { CACHE_POLICIES } from '../../cache/cachePolicies';
import { useFeatureFlags } from '../../config/useFeatureFlags';
import { getFriendlyErrorMessage } from '../../services/errorHandler';
import {
  estimateLocalityDistanceKm,
  filterAndSortMarketplaceListings,
  formatINR,
  formatRelativeTime,
  MARKETPLACE_CATEGORIES,
  MARKETPLACE_CONDITIONS,
  MARKETPLACE_CONTACT_PREFERENCES,
  type MarketplaceCategory,
  type MarketplaceCondition,
  type MarketplaceContactPreference,
  type MarketplaceListing,
  type MediaAttachment,
  type SavedMarketplaceSearch,
} from '../../shared';
import {
  AppButton,
  AppInput,
  CategoryChip,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  MarketplaceItemCard,
  StatusPill,
  useTheme,
} from '../../design-system';
import { pickMultipleImagesFromLibrary } from '../../services/mediaPickerHelpers';
import { useLocalityStore } from '../../store/localityStore';
import { useAuth } from '../auth/context/AuthContext';
import {
  createMarketplaceListingMobile,
  deleteSavedSearchMobile,
  fetchAllMarketplaceListings,
  fetchMarketplaceInquiriesMobile,
  fetchSavedListingIdsMobile,
  fetchSavedSearchesMobile,
  renewMarketplaceListingMobile,
  saveMarketplaceSearchMobile,
  toggleSavedListingMobile,
  updateMarketplaceListingMobile,
  updateMarketplaceListingStatusMobile,
} from './services/marketplaceService';

const PREVIEW_CATEGORIES = [
  'Furniture',
  'Electronics',
  'Vehicles',
  'Home appliances',
  'Household items',
  'Gardening',
  'Free items',
] as const;

type MarketplaceTab = 'all' | 'mine' | 'saved' | 'searches' | 'inquiries';
type SortOption = 'relevant' | 'newest' | 'price_asc' | 'price_desc' | 'nearest';

export interface MarketplaceScreenProps {
  /**
   * Driven by Firebase Remote Config (`marketplace_enabled`) & appSettings.
   */
  marketplaceEnabled: boolean;
}

export function MarketplaceScreen({
  marketplaceEnabled,
}: MarketplaceScreenProps): React.JSX.Element {
  const { colors, radii, shadows, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();
  const navigation = useNavigation();
  const queryClient = useQueryClient();
  const liveFlags = useFeatureFlags();
  const effectiveEnabled = marketplaceEnabled || liveFlags.marketplaceEnabled;
  const { profile, claims, isGuest, guardAction } = useAuth();
  const activeLocality = useLocalityStore((s) => s.activeLocality);

  const [tab, setTab] = useState<MarketplaceTab>('all');
  const [searchText, setSearchText] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [freeOnly, setFreeOnly] = useState(false);
  const [discountedOnly, setDiscountedOnly] = useState(false);
  const [distanceKm, setDistanceKm] = useState<number | 'all'>('all');
  const [pricePreset, setPricePreset] = useState<'any' | 'under_500' | 'under_2000' | 'under_5000' | 'over_5000'>('any');
  const [sortBy, setSortBy] = useState<SortOption>('relevant');

  const [composerOpen, setComposerOpen] = useState(false);
  const [editingListing, setEditingListing] = useState<MarketplaceListing | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<MarketplaceCategory>('furniture');
  const [condition, setCondition] = useState<MarketplaceCondition>('good');
  const [contactPreference, setContactPreference] =
    useState<MarketplaceContactPreference>('in_app_inquiry');
  const [priceText, setPriceText] = useState('500');
  const [originalPriceText, setOriginalPriceText] = useState('');
  const [isFree, setIsFree] = useState(false);
  const [existingMedia, setExistingMedia] = useState<MediaAttachment[]>([]);
  const [pickedUris, setPickedUris] = useState<string[]>([]);
  const [savingListing, setSavingListing] = useState(false);
  const [composerError, setComposerError] = useState('');

  const listingsQuery = useQuery({
    queryKey: ['marketplaceListings', activeLocality.id, profile?.id ?? 'anon'],
    enabled: effectiveEnabled,
    staleTime: CACHE_POLICIES.feed.staleTime,
    queryFn: () => fetchAllMarketplaceListings(120, profile?.id),
  });

  const savedIdsQuery = useQuery({
    queryKey: ['savedListings', profile?.id ?? 'guest'],
    enabled: effectiveEnabled && Boolean(profile?.id && !isGuest),
    queryFn: () => fetchSavedListingIdsMobile(profile!.id),
  });

  const savedSearchesQuery = useQuery({
    queryKey: ['savedMarketplaceSearches', profile?.id ?? 'guest'],
    enabled: effectiveEnabled && Boolean(profile?.id && !isGuest),
    queryFn: () => fetchSavedSearchesMobile(profile!.id),
  });

  const inquiriesQuery = useQuery({
    queryKey: ['marketplaceInquiries', profile?.id ?? 'guest'],
    enabled: effectiveEnabled && Boolean(profile?.id && !isGuest),
    queryFn: () => fetchMarketplaceInquiriesMobile(profile!.id),
  });

  const savedIdsSet = useMemo(() => new Set(savedIdsQuery.data ?? []), [savedIdsQuery.data]);

  const filteredListings = useMemo(() => {
    if (!effectiveEnabled || tab === 'searches' || tab === 'inquiries') return [];
    const minPriceInr = pricePreset === 'over_5000' ? 5000 : null;
    const maxPriceInr =
      pricePreset === 'under_500'
        ? 500
        : pricePreset === 'under_2000'
          ? 2000
          : pricePreset === 'under_5000'
            ? 5000
            : null;
    return filterAndSortMarketplaceListings(listingsQuery.data ?? [], {
      tab,
      currentUserId: profile?.id,
      savedIds: savedIdsSet,
      searchText,
      category: categoryFilter,
      freeOnly,
      discountedOnly,
      distanceKm,
      minPriceInr,
      maxPriceInr,
      sortBy,
      activeLocalityId: activeLocality.id,
    });
  }, [
    marketplaceEnabled,
    tab,
    listingsQuery.data,
    profile?.id,
    savedIdsSet,
    searchText,
    categoryFilter,
    freeOnly,
    discountedOnly,
    distanceKm,
    pricePreset,
    sortBy,
    activeLocality.id,
  ]);

  const openCreateModal = () => {
    if (!guardAction('marketplace', 'Marketplace')) return;
    setEditingListing(null);
    setTitle('');
    setDescription('');
    setCategory('furniture');
    setCondition('good');
    setContactPreference('in_app_inquiry');
    setPriceText('500');
    setOriginalPriceText('');
    setIsFree(false);
    setExistingMedia([]);
    setPickedUris([]);
    setComposerError('');
    setComposerOpen(true);
  };

  const openEditModal = (item: MarketplaceListing) => {
    setEditingListing(item);
    setTitle(item.title);
    setDescription(item.description);
    setCategory(item.category);
    setCondition(item.condition ?? 'good');
    setContactPreference(item.contactPreference ?? 'in_app_inquiry');
    setPriceText(String(item.priceInr));
    setOriginalPriceText(item.originalPriceInr ? String(item.originalPriceInr) : '');
    setIsFree(item.isFree);
    setExistingMedia(item.media ?? []);
    setPickedUris([]);
    setComposerError('');
    setComposerOpen(true);
  };

  const handlePickPhotos = async () => {
    const assets = await pickMultipleImagesFromLibrary(6 - existingMedia.length);
    if (assets.length > 0) {
      setPickedUris((prev) => [...prev, ...assets.map((a) => a.uri)].slice(0, 6));
    }
  };

  const handleSaveListing = async () => {
    if (!guardAction('marketplace', 'Marketplace')) {
      setComposerOpen(false);
      return;
    }
    setSavingListing(true);
    setComposerError('');
    try {
      const priceInr = Number(priceText) || 0;
      const origInr = originalPriceText.trim() ? Number(originalPriceText) : null;
      if (editingListing) {
        await updateMarketplaceListingMobile(editingListing.id, profile, {
          tokenBadges: claims?.badges,
          title,
          description,
          category,
          priceInr,
          originalPriceInr: origInr,
          isFree,
          condition,
          contactPreference,
          locality: activeLocality,
          existingMedia,
          newImageUris: pickedUris,
        });
      } else {
        await createMarketplaceListingMobile({
          seller: profile,
          tokenBadges: claims?.badges,
          title,
          description,
          category,
          priceInr,
          originalPriceInr: origInr,
          isFree,
          condition,
          contactPreference,
          locality: activeLocality,
          imageUris: pickedUris,
        });
      }
      setComposerOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['marketplaceListings'] });
    } catch (err) {
      setComposerError(getFriendlyErrorMessage(err, 'Unable to publish listing.'));
    } finally {
      setSavingListing(false);
    }
  };

  const handleSaveSearch = async () => {
    if (!guardAction('marketplace', 'Marketplace') || !profile) return;
    const entry: SavedMarketplaceSearch = {
      id: `ss_${Date.now()}`,
      label: `${searchText.trim() || 'All items'} · ${categoryFilter === 'all' ? 'All categories' : categoryFilter} in ${activeLocality.name}`,
      query: searchText,
      category: categoryFilter,
      freeOnly,
      discountedOnly,
      distanceKm,
      minPriceInr: pricePreset === 'over_5000' ? 5000 : null,
      maxPriceInr:
        pricePreset === 'under_500'
          ? 500
          : pricePreset === 'under_2000'
            ? 2000
            : pricePreset === 'under_5000'
              ? 5000
              : null,
      sortBy,
      createdAt: Date.now(),
    };
    await saveMarketplaceSearchMobile(profile.id, entry);
    void queryClient.invalidateQueries({ queryKey: ['savedMarketplaceSearches', profile.id] });
  };

  if (effectiveEnabled) {
    const cycleDistance = () => {
      const order: Array<number | 'all'> = ['all', 5, 10, 25, 50];
      const next = order[(order.indexOf(distanceKm) + 1) % order.length] ?? 'all';
      setDistanceKm(next);
    };

    const cycleSort = () => {
      const order: SortOption[] = ['relevant', 'newest', 'price_asc', 'price_desc', 'nearest'];
      setSortBy(order[(order.indexOf(sortBy) + 1) % order.length] ?? 'relevant');
    };

    const cyclePricePreset = () => {
      const order: Array<typeof pricePreset> = [
        'any',
        'under_500',
        'under_2000',
        'under_5000',
        'over_5000',
      ];
      setPricePreset(order[(order.indexOf(pricePreset) + 1) % order.length] ?? 'any');
    };

    const pairedRows: MarketplaceListing[][] = [];
    for (let i = 0; i < filteredListings.length; i += 2) {
      pairedRows.push(filteredListings.slice(i, i + 2));
    }

    return (
      <>
        <ScrollView
          style={[styles.container, { backgroundColor: colors.background }]}
          contentContainerStyle={{ padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxxl + 40 }}
          refreshControl={
            <RefreshControl
              refreshing={listingsQuery.isRefetching}
              onRefresh={() => void listingsQuery.refetch()}
              tintColor={colors.primary}
            />
          }
        >
          <View style={styles.headerRow}>
            <Text style={[typography.h2, { color: colors.textPrimary, flex: 1 }]}>
              Marketplace · {activeLocality.name}
            </Text>
            <AppButton
              title="Sell / Give"
              size="sm"
              leftIcon={<Plus size={14} color={colors.onPrimary} />}
              onPress={openCreateModal}
            />
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            <CategoryChip label="All listings" selected={tab === 'all'} onPress={() => setTab('all')} />
            <CategoryChip label="My listings" selected={tab === 'mine'} onPress={() => setTab('mine')} />
            <CategoryChip
              label={`Saved (${savedIdsSet.size})`}
              selected={tab === 'saved'}
              onPress={() => setTab('saved')}
            />
            <CategoryChip
              label={`Saved searches (${savedSearchesQuery.data?.length ?? 0})`}
              selected={tab === 'searches'}
              onPress={() => setTab('searches')}
            />
            <CategoryChip
              label={`Messages (${inquiriesQuery.data?.length ?? 0})`}
              selected={tab === 'inquiries'}
              onPress={() => setTab('inquiries')}
            />
          </ScrollView>

          {tab === 'searches' ? (
            <View style={{ gap: spacing.sm }}>
              {(savedSearchesQuery.data ?? []).map((s) => (
                <View
                  key={s.id}
                  style={[
                    styles.cardRow,
                    { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, padding: spacing.md },
                  ]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={[typography.h3, { color: colors.textPrimary }]}>{s.label}</Text>
                    <Text style={[typography.caption, { color: colors.textSecondary }]}>
                      {s.distanceKm === 'all' ? 'All Goa' : `${s.distanceKm} km`} · Sort: {s.sortBy}
                    </Text>
                  </View>
                  <AppButton
                    title="Open"
                    size="sm"
                    variant="secondary"
                    onPress={() => {
                      setSearchText(s.query);
                      setCategoryFilter(s.category);
                      setFreeOnly(s.freeOnly);
                      setDiscountedOnly(s.discountedOnly);
                      setDistanceKm(s.distanceKm);
                      setSortBy(s.sortBy);
                      setTab('all');
                    }}
                  />
                  <AppButton
                    title="Remove"
                    size="sm"
                    variant="ghost"
                    onPress={() => {
                      if (!profile) return;
                      void deleteSavedSearchMobile(profile.id, s.id).then(() =>
                        queryClient.invalidateQueries({ queryKey: ['savedMarketplaceSearches', profile.id] })
                      );
                    }}
                  />
                </View>
              ))}
              {(savedSearchesQuery.data ?? []).length === 0 ? (
                <EmptyState
                  title="No saved searches yet"
                  body="Apply filters on All listings and tap Save search to bookmark your filters."
                />
              ) : null}
            </View>
          ) : tab === 'inquiries' ? (
            <View style={{ gap: spacing.sm }}>
              {(inquiriesQuery.data ?? []).map((inq) => (
                <Pressable
                  key={inq.id}
                  onPress={() =>
                    navigation.navigate('MessagesCenter', {
                      inquiryId: inq.id,
                    })
                  }
                  style={[
                    styles.cardRow,
                    { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, padding: spacing.md },
                  ]}
                >
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[typography.h3, { color: colors.textPrimary }]}>{inq.listingTitle}</Text>
                    <Text style={[typography.caption, { color: colors.textSecondary }]}>
                      {inq.listingIsFree ? 'Free' : formatINR(inq.listingPriceInr)} · {inq.buyerSnapshot.displayName} & {inq.sellerSnapshot.displayName}
                    </Text>
                    <Text style={[typography.bodySmall, { color: colors.textPrimary }]} numberOfLines={1}>
                      {inq.lastMessage}
                    </Text>
                  </View>
                  <Text style={[typography.caption, { color: colors.textSecondary }]}>
                    {formatRelativeTime(inq.lastMessageAt)}
                  </Text>
                </Pressable>
              ))}
              {(inquiriesQuery.data ?? []).length === 0 ? (
                <EmptyState
                  title="No buyer messages yet"
                  body="Tap Contact Seller on any listing to start a thread."
                />
              ) : null}
            </View>
          ) : (
            <>
              <AppInput
                value={searchText}
                onChangeText={setSearchText}
                placeholder={`Search listings in ${activeLocality.name}...`}
              />

              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                <CategoryChip label="Free" selected={freeOnly} onPress={() => setFreeOnly((v) => !v)} />
                <CategoryChip label="Discounted" selected={discountedOnly} onPress={() => setDiscountedOnly((v) => !v)} />
                <CategoryChip
                  label={distanceKm === 'all' ? 'Distance: All Goa' : `Within ${distanceKm} km`}
                  selected={distanceKm !== 'all'}
                  onPress={cycleDistance}
                />
                <CategoryChip
                  label={`Price: ${pricePreset.replace(/_/g, ' ')}`}
                  selected={pricePreset !== 'any'}
                  onPress={cyclePricePreset}
                />
                <CategoryChip label={`Sort: ${sortBy.replace(/_/g, ' ')}`} onPress={cycleSort} />
                <CategoryChip label="Save search" onPress={() => void handleSaveSearch()} />
              </ScrollView>

              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                <CategoryChip
                  label="All Categories"
                  selected={categoryFilter === 'all'}
                  onPress={() => setCategoryFilter('all')}
                />
                {MARKETPLACE_CATEGORIES.map((cat) => (
                  <CategoryChip
                    key={cat}
                    label={cat.replace(/_/g, ' ')}
                    selected={categoryFilter === cat}
                    onPress={() => setCategoryFilter(cat)}
                  />
                ))}
              </ScrollView>

              {listingsQuery.isLoading ? (
                <LoadingSkeleton count={3} />
              ) : listingsQuery.isError ? (
                <ErrorState
                  title="Unable to load Marketplace"
                  body={
                    listingsQuery.error
                      ? getFriendlyErrorMessage(listingsQuery.error, 'Could not load listings.')
                      : 'Check your connection and retry.'
                  }
                  onRetry={() => void listingsQuery.refetch()}
                />
              ) : pairedRows.length === 0 ? (
                <EmptyState
                  title="No listings match your filters"
                  body="Try clearing your search or expanding the distance filter to All Goa."
                  icon={<ShoppingBag size={24} color={colors.primary} />}
                />
              ) : (
                <View style={{ gap: spacing.md }}>
                  {pairedRows.map((pair, rowIndex) => (
                    <View key={pair[0]?.id ?? rowIndex} style={styles.pairRow}>
                      {pair.map((item) => {
                        const km = estimateLocalityDistanceKm(activeLocality.id, item.localityId);
                        const distLabel = km === null ? undefined : km === 0 ? 'Nearby' : `${km} km`;
                        return (
                          <View key={item.id} style={styles.gridItem}>
                            <MarketplaceItemCard
                              item={item}
                              distanceLabel={distLabel}
                              saved={savedIdsSet.has(item.id)}
                              onToggleSave={() => {
                                if (!guardAction('bookmark', 'Marketplace') || !profile?.id) return;
                                const uid = profile.id;
                                const wasSaved = savedIdsSet.has(item.id);
                                const prev = queryClient.getQueryData<string[]>(['savedListings', uid]) ?? [];
                                const next = wasSaved
                                  ? prev.filter((id) => id !== item.id)
                                  : Array.from(new Set([...prev, item.id]));
                                queryClient.setQueryData<string[]>(['savedListings', uid], next);
                                void toggleSavedListingMobile(uid, item.id, wasSaved).catch(() => {
                                  queryClient.setQueryData<string[]>(['savedListings', uid], prev);
                                });
                              }}
                              onPress={() => navigation.navigate('MarketplaceListingDetail', { listingId: item.id })}
                            />
                            {tab === 'mine' && item.sellerId === profile?.id ? (
                              <View style={styles.ownerActions}>
                                <AppButton title="Edit" size="sm" variant="outline" onPress={() => openEditModal(item)} />
                                {item.status !== 'active' ? (
                                  <AppButton
                                    title="Renew"
                                    size="sm"
                                    variant="secondary"
                                    onPress={() =>
                                      void renewMarketplaceListingMobile(item.id).then(() =>
                                        queryClient.invalidateQueries({ queryKey: ['marketplaceListings'] })
                                      )
                                    }
                                  />
                                ) : (
                                  <AppButton
                                    title="Sold"
                                    size="sm"
                                    variant="secondary"
                                    onPress={() =>
                                      void updateMarketplaceListingStatusMobile(item.id, 'sold').then(() =>
                                        queryClient.invalidateQueries({ queryKey: ['marketplaceListings'] })
                                      )
                                    }
                                  />
                                )}
                              </View>
                            ) : null}
                          </View>
                        );
                      })}
                      {pair.length === 1 ? <View style={styles.gridItem} /> : null}
                    </View>
                  ))}
                </View>
              )}
            </>
          )}
        </ScrollView>

        <Modal visible={composerOpen} animationType="slide" onRequestClose={() => setComposerOpen(false)}>
          <View style={[styles.container, { backgroundColor: colors.background }]}>
            <ScrollView
              style={styles.container}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{
                paddingHorizontal: spacing.lg,
                paddingTop: Math.max(insets.top, spacing.lg),
                gap: spacing.md,
                paddingBottom: spacing.xl,
              }}
            >
            <View style={styles.headerRow}>
              <Text style={[typography.h2, { color: colors.textPrimary }]}>
                {editingListing ? 'Edit Listing' : 'Create Marketplace Listing'}
              </Text>
              <AppButton title="Close" variant="ghost" size="sm" onPress={() => setComposerOpen(false)} />
            </View>

            <AppInput label="Title" value={title} onChangeText={setTitle} placeholder="e.g. Teak Study Desk" />
            <AppInput
              label="Description"
              value={description}
              onChangeText={setDescription}
              placeholder="Condition, dimensions, pickup notes..."
              multiline
            />

            <CategoryChip label="Give away for Free (₹0)" selected={isFree} onPress={() => setIsFree((v) => !v)} />

            {!isFree ? (
              <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                <View style={{ flex: 1 }}>
                  <AppInput
                    label="Price (INR ₹)"
                    value={priceText}
                    onChangeText={setPriceText}
                    keyboardType="numeric"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <AppInput
                    label="Original MRP ₹ (Discount)"
                    value={originalPriceText}
                    onChangeText={setOriginalPriceText}
                    keyboardType="numeric"
                    placeholder="Optional"
                  />
                </View>
              </View>
            ) : null}

            <Text style={[typography.label, { color: colors.textSecondary }]}>Category</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {MARKETPLACE_CATEGORIES.map((cat) => (
                <CategoryChip
                  key={cat}
                  label={cat.replace(/_/g, ' ')}
                  selected={category === cat}
                  onPress={() => setCategory(cat)}
                />
              ))}
            </ScrollView>

            <Text style={[typography.label, { color: colors.textSecondary }]}>Condition</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {MARKETPLACE_CONDITIONS.map((cond) => (
                <CategoryChip
                  key={cond}
                  label={cond.replace(/_/g, ' ')}
                  selected={condition === cond}
                  onPress={() => setCondition(cond)}
                />
              ))}
            </ScrollView>

            <Text style={[typography.label, { color: colors.textSecondary }]}>Contact Preference</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {MARKETPLACE_CONTACT_PREFERENCES.map((cp) => (
                <CategoryChip
                  key={cp}
                  label={cp.replace(/_/g, ' ')}
                  selected={contactPreference === cp}
                  onPress={() => setContactPreference(cp)}
                />
              ))}
            </ScrollView>

            <AppButton
              title={`Add Product Photos (${existingMedia.length + pickedUris.length}/6)`}
              variant="outline"
              onPress={() => void handlePickPhotos()}
            />

            </ScrollView>
            <View
              style={{
                borderTopWidth: StyleSheet.hairlineWidth,
                borderTopColor: colors.border,
                backgroundColor: colors.surface,
                paddingHorizontal: spacing.lg,
                paddingTop: spacing.sm,
                paddingBottom: Math.max(insets.bottom, spacing.md),
              }}
            >
              {composerError ? (
                <Text style={[typography.bodySmall, { color: colors.error, marginBottom: spacing.xs }]}>
                  {composerError}
                </Text>
              ) : null}
              <AppButton
                title={savingListing ? 'Saving...' : editingListing ? 'Save Changes' : 'Publish Listing'}
                loading={savingListing}
                fullWidth
                onPress={() => void handleSaveListing()}
              />
            </View>
          </View>
        </Modal>
      </>
    );
  }

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={{
        padding: spacing.lg,
        paddingBottom: spacing.xxxl + 40,
        gap: spacing.lg,
      }}
    >
      <View
        style={[
          styles.heroCard,
          shadows.subtle,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
            borderRadius: radii.lg,
            padding: spacing.xl,
          },
        ]}
      >
        <View style={styles.topRow}>
          <View style={[styles.heroIcon, { backgroundColor: colors.primaryLight }]}>
            <ShoppingBag size={26} color={colors.primary} strokeWidth={1.85} />
          </View>
          <StatusPill label={t('marketplace.comingSoonBadge')} tone="brand" />
        </View>

        <Text style={[typography.h1, { color: colors.textPrimary, marginTop: spacing.md }]}>
          {t('marketplace.title')}
        </Text>
        <Text style={[typography.body, { color: colors.textSecondary, marginTop: spacing.xs }]}>
          {t('marketplace.subtitle', { locality: activeLocality.name })}
        </Text>

        <View style={[styles.chipWrap, { marginTop: spacing.md }]}>
          {PREVIEW_CATEGORIES.map((categoryLabel) => (
            <CategoryChip key={categoryLabel} label={categoryLabel} />
          ))}
        </View>
      </View>

      <View
        style={[
          styles.card,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
            borderRadius: radii.card,
            padding: spacing.lg,
          },
        ]}
      >
        <Text style={[typography.h3, { color: colors.textPrimary }]}>
          {t('marketplace.howItWorksTitle')}
        </Text>

        <View style={[styles.bulletRow, { marginTop: spacing.md }]}>
          <View style={[styles.bulletIcon, { backgroundColor: colors.surfaceMuted }]}>
            <MapPin size={16} color={colors.primary} />
          </View>
          <Text style={[typography.bodySmall, { color: colors.textSecondary, flex: 1 }]}>
            {t('marketplace.bulletLocal')}
          </Text>
        </View>

        <View style={[styles.bulletRow, { marginTop: spacing.sm }]}>
          <View style={[styles.bulletIcon, { backgroundColor: colors.surfaceMuted }]}>
            <Tag size={16} color={colors.primary} />
          </View>
          <Text style={[typography.bodySmall, { color: colors.textSecondary, flex: 1 }]}>
            {t('marketplace.bulletInr')}
          </Text>
        </View>

        <View style={[styles.bulletRow, { marginTop: spacing.sm }]}>
          <View style={[styles.bulletIcon, { backgroundColor: colors.surfaceMuted }]}>
            <Gift size={16} color={colors.primary} />
          </View>
          <Text style={[typography.bodySmall, { color: colors.textSecondary, flex: 1 }]}>
            {t('marketplace.bulletFree')}
          </Text>
        </View>

        <View style={[styles.bulletRow, { marginTop: spacing.sm }]}>
          <View style={[styles.bulletIcon, { backgroundColor: colors.surfaceMuted }]}>
            <ShieldCheck size={16} color={colors.primary} />
          </View>
          <Text style={[typography.bodySmall, { color: colors.textSecondary, flex: 1 }]}>
            {t('marketplace.bulletVerified')}
          </Text>
        </View>

        <Text style={[typography.caption, { color: colors.textSecondary, marginTop: spacing.lg }]}>
          {t('marketplace.flagDisabledHint')}
        </Text>
      </View>

      <EmptyState
        title={t('marketplace.placeholderFeedTitle')}
        body={t('marketplace.placeholderFeedBody')}
        icon={<ShoppingBag size={24} color={colors.primary} />}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  pairRow: {
    flexDirection: 'row',
    gap: 12,
  },
  gridItem: {
    flex: 1,
    gap: 6,
  },
  ownerActions: {
    flexDirection: 'row',
    gap: 6,
  },
  cardRow: {
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  heroCard: { borderWidth: 1 },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  heroIcon: {
    width: 48,
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  card: { borderWidth: 1 },
  bulletRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  bulletIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
