import React, { useMemo, useState } from 'react';
import {
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Building2, Plus } from 'lucide-react-native';
import { CACHE_POLICIES } from '../../../cache/cachePolicies';
import { useFeatureFlags } from '../../../config/useFeatureFlags';
import { getFriendlyErrorMessage } from '../../../services/errorHandler';
import {
  buildBusinessDiscoverySections,
  BUSINESS_CATEGORIES,
  computeBusinessDiscoveryScore,
  getBusinessCategoryLabel,
  matchesLocalityScope,
  type BusinessCategory,
} from '../../../shared';
import {
  AppButton,
  AppInput,
  BusinessCard,
  CategoryChip,
  EmptyState,
  LoadingSkeleton,
  useTheme,
} from '../../../design-system';
import {
  pickMultipleImagesFromLibrary,
  pickSingleImageFromLibrary,
} from '../../../services/mediaPickerHelpers';
import { useLocalityStore } from '../../../store/localityStore';
import { useAuth } from '../../auth/context/AuthContext';
import {
  createBusinessSubmissionMobile,
  fetchAllActiveBusinesses,
} from '../services/businessesService';

export function BusinessesScreen(): React.JSX.Element {
  const { colors, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const queryClient = useQueryClient();
  const flags = useFeatureFlags();
  const { profile, isGuest, guardAction } = useAuth();
  const activeLocality = useLocalityStore((s) => s.activeLocality);

  const [searchText, setSearchText] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [scopeMode, setScopeMode] = useState<'local' | 'all_goa'>('local');
  const [addOpen, setAddOpen] = useState(false);

  const [bizName, setBizName] = useState('');
  const [bizCategory, setBizCategory] = useState<BusinessCategory>('restaurants');
  const [bizDesc, setBizDesc] = useState('');
  const [bizAddress, setBizAddress] = useState('');
  const [bizArea, setBizArea] = useState('');
  const [bizHours, setBizHours] = useState('');
  const [bizPhone, setBizPhone] = useState('');
  const [bizWebsite, setBizWebsite] = useState('');
  const [bizServicesText, setBizServicesText] = useState('');
  const [bizPrivateEmail, setBizPrivateEmail] = useState('');
  const [bizPrivatePhone, setBizPrivatePhone] = useState('');
  const [logoUri, setLogoUri] = useState<string | null>(null);
  const [coverUri, setCoverUri] = useState<string | null>(null);
  const [galleryUris, setGalleryUris] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [submitMsg, setSubmitMsg] = useState('');

  const businessesQuery = useQuery({
    queryKey: ['businesses', activeLocality.id],
    enabled: flags.businessesEnabled,
    staleTime: CACHE_POLICIES.feed.staleTime,
    queryFn: () => fetchAllActiveBusinesses(500),
  });

  const localCount = useMemo(
    () =>
      (businessesQuery.data ?? []).filter((b) =>
        matchesLocalityScope(b, activeLocality.id)
      ).length,
    [businessesQuery.data, activeLocality.id]
  );

  const availableCategories = useMemo(() => {
    const counts = new Map<BusinessCategory, number>();
    for (const b of businessesQuery.data ?? []) {
      if (scopeMode === 'local' && !matchesLocalityScope(b, activeLocality.id)) {
        continue;
      }
      counts.set(b.category, (counts.get(b.category) ?? 0) + 1);
    }
    return BUSINESS_CATEGORIES.filter((cat) => (counts.get(cat) ?? 0) > 0).map((cat) => ({
      category: cat,
      count: counts.get(cat) ?? 0,
    }));
  }, [businessesQuery.data, activeLocality.id, scopeMode]);

  const discoverySections = useMemo(
    () =>
      buildBusinessDiscoverySections(
        businessesQuery.data ?? [],
        activeLocality.id,
        Date.now(),
        10,
        { localityOnly: scopeMode === 'local' }
      ),
    [businessesQuery.data, activeLocality.id, scopeMode]
  );

  const hasFilter = searchText.trim().length > 0 || categoryFilter !== 'all';

  const filteredBusinesses = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return (businessesQuery.data ?? [])
      .filter((b) => {
        if (scopeMode === 'local' && !matchesLocalityScope(b, activeLocality.id)) {
          return false;
        }
        if (categoryFilter !== 'all' && b.category !== categoryFilter) return false;
        if (!q) return true;
        const hay = `${b.name} ${b.description} ${b.serviceAreaText} ${b.address ?? ''} ${(b.services ?? []).join(' ')} ${b.category} ${b.localitySnapshot?.name ?? ''}`.toLowerCase();
        return hay.includes(q);
      })
      .sort(
        (a, b) =>
          computeBusinessDiscoveryScore(b, activeLocality.id) -
          computeBusinessDiscoveryScore(a, activeLocality.id)
      );
  }, [businessesQuery.data, searchText, categoryFilter, activeLocality.id, scopeMode]);

  if (!flags.businessesEnabled) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background, padding: spacing.lg, justifyContent: 'center' }]}>
        <EmptyState
          title="Goa Local Faves & Businesses (Phase 2)"
          body="This module is currently disabled in featureFlags. Enable businessesEnabled in Admin Settings or Remote Config to unlock it."
          icon={<Building2 size={24} color={colors.primary} />}
        />
      </View>
    );
  }

  const handleOpenAdd = () => {
    if (isGuest || !profile) {
      void guardAction('comment', 'Businesses');
      return;
    }
    setSubmitMsg('');
    setAddOpen(true);
  };

  const handlePickLogo = async () => {
    const asset = await pickSingleImageFromLibrary();
    if (asset) setLogoUri(asset.uri);
  };

  const handlePickCover = async () => {
    const asset = await pickSingleImageFromLibrary();
    if (asset) setCoverUri(asset.uri);
  };

  const handlePickGallery = async () => {
    const assets = await pickMultipleImagesFromLibrary(6);
    if (assets.length > 0) setGalleryUris(assets.map((a) => a.uri));
  };

  const handleSubmitBusiness = async () => {
    if (!profile || bizName.trim().length < 2) {
      setSubmitMsg('Enter a business name (2+ characters).');
      return;
    }
    setSubmitting(true);
    setSubmitMsg('');
    try {
      await createBusinessSubmissionMobile({
        owner: profile,
        name: bizName,
        category: bizCategory,
        description: bizDesc,
        serviceAreaText: bizArea || activeLocality.name,
        address: bizAddress,
        locality: activeLocality,
        contactPhone: bizPhone,
        websiteUrl: bizWebsite,
        openingHours: bizHours,
        services: bizServicesText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        ownerEmail: bizPrivateEmail,
        ownerPhone: bizPrivatePhone,
        logoUri,
        coverUri,
        galleryUris,
      });
      setBizName('');
      setBizDesc('');
      setBizAddress('');
      setBizArea('');
      setBizServicesText('');
      setBizPrivateEmail('');
      setBizPrivatePhone('');
      setLogoUri(null);
      setCoverUri(null);
      setGalleryUris([]);
      setAddOpen(false);
      setSubmitMsg('Submitted for Admin approval (unverified until approved).');
      void queryClient.invalidateQueries({ queryKey: ['businesses'] });
    } catch (err) {
      setSubmitMsg(getFriendlyErrorMessage(err, 'Unable to submit business.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <ScrollView
        style={[styles.container, { backgroundColor: colors.background }]}
        contentContainerStyle={{ padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxxl }}
        refreshControl={
          <RefreshControl
            refreshing={businessesQuery.isRefetching}
            onRefresh={() => void businessesQuery.refetch()}
            tintColor={colors.primary}
          />
        }
      >
        <View style={styles.headerRow}>
          <Text style={[typography.h2, { color: colors.textPrimary, flex: 1 }]}>
            Local Faves · {activeLocality.name}
          </Text>
          <AppButton
            title="Add Business"
            size="sm"
            leftIcon={<Plus size={14} color={colors.onPrimary} />}
            onPress={handleOpenAdd}
          />
        </View>

        {submitMsg ? (
          <Text style={[typography.bodySmall, { color: colors.primaryDark }]}>{submitMsg}</Text>
        ) : null}

        <AppInput
          value={searchText}
          onChangeText={setSearchText}
          placeholder="Search beaches, zoos, landmarks, shops, cafes..."
        />

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          <CategoryChip
            label={`${activeLocality.name} (${localCount})`}
            selected={scopeMode === 'local'}
            onPress={() => {
              setScopeMode('local');
              setCategoryFilter('all');
            }}
          />
          <CategoryChip
            label={`All Goa (${businessesQuery.data?.length ?? 0})`}
            selected={scopeMode === 'all_goa'}
            onPress={() => {
              setScopeMode('all_goa');
              setCategoryFilter('all');
            }}
          />
        </ScrollView>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          <CategoryChip
            label="Discovery"
            selected={categoryFilter === 'all'}
            onPress={() => setCategoryFilter('all')}
          />
          {availableCategories.map(({ category, count }) => (
            <CategoryChip
              key={category}
              label={`${getBusinessCategoryLabel(category)} (${count})`}
              selected={categoryFilter === category}
              onPress={() => setCategoryFilter(category)}
            />
          ))}
        </ScrollView>

        {businessesQuery.isLoading ? (
          <LoadingSkeleton count={3} />
        ) : hasFilter ? (
          filteredBusinesses.length === 0 ? (
            <EmptyState
              title="No matching businesses"
              body="Try another search query or add a Goa business."
              icon={<Building2 size={24} color={colors.primary} />}
            />
          ) : (
            <View style={{ gap: spacing.md }}>
              {filteredBusinesses.map((biz) => (
                <BusinessCard
                  key={biz.id}
                  business={biz}
                  onPress={() => navigation.navigate('BusinessDetail', { businessId: biz.id })}
                  onPressRecommend={() =>
                    navigation.navigate('BusinessDetail', { businessId: biz.id })
                  }
                />
              ))}
            </View>
          )
        ) : discoverySections.length === 0 ? (
          <View style={{ gap: spacing.sm }}>
            <EmptyState
              title={`No businesses listed in ${activeLocality.name}`}
              body="Switch to All Goa to browse statewide places, or add a trusted local business here."
              icon={<Building2 size={24} color={colors.primary} />}
            />
            {scopeMode === 'local' && (businessesQuery.data?.length ?? 0) > 0 ? (
              <AppButton
                title={`Browse All Goa (${businessesQuery.data?.length ?? 0})`}
                variant="secondary"
                onPress={() => setScopeMode('all_goa')}
              />
            ) : null}
          </View>
        ) : (
          <View style={{ gap: spacing.lg }}>
            {discoverySections.map((section) => (
              <View key={section.key} style={{ gap: spacing.sm }}>
                <View>
                  <Text style={[typography.h3, { color: colors.textPrimary }]}>{section.title}</Text>
                  <Text style={[typography.caption, { color: colors.textSecondary }]}>
                    {section.subtitle}
                  </Text>
                </View>
                {section.businesses.map((biz) => (
                  <BusinessCard
                    key={`${section.key}_${biz.id}`}
                    business={biz}
                    onPress={() => navigation.navigate('BusinessDetail', { businessId: biz.id })}
                    onPressRecommend={() =>
                      navigation.navigate('BusinessDetail', { businessId: biz.id })
                    }
                  />
                ))}
              </View>
            ))}
          </View>
        )}
      </ScrollView>

      <Modal visible={addOpen} animationType="slide" onRequestClose={() => setAddOpen(false)}>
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
          <View style={styles.headerRow}>
            <Text style={[typography.h2, { color: colors.textPrimary }]}>Add a Goa Business</Text>
            <AppButton title="Close" variant="ghost" size="sm" onPress={() => setAddOpen(false)} />
          </View>
          <Text style={[typography.caption, { color: colors.textSecondary }]}>
            Submissions begin pending & unverified until approved by moderation.
          </Text>

          <AppInput label="Business Name" value={bizName} onChangeText={setBizName} />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {BUSINESS_CATEGORIES.map((cat) => (
              <CategoryChip
                key={cat}
                label={getBusinessCategoryLabel(cat)}
                selected={bizCategory === cat}
                onPress={() => setBizCategory(cat)}
              />
            ))}
          </ScrollView>
          <AppInput label="Public Address" value={bizAddress} onChangeText={setBizAddress} />
          <AppInput label="Service Area" value={bizArea} onChangeText={setBizArea} placeholder={activeLocality.name} />
          <AppInput label="Opening Hours" value={bizHours} onChangeText={setBizHours} placeholder="Mon-Sat 9am-8pm" />
          <AppInput label="Public Phone" value={bizPhone} onChangeText={setBizPhone} />
          <AppInput label="Website URL" value={bizWebsite} onChangeText={setBizWebsite} placeholder="https://..." />
          <AppInput label="Services (comma-separated)" value={bizServicesText} onChangeText={setBizServicesText} />
          <AppInput label="Private Owner Email (not public)" value={bizPrivateEmail} onChangeText={setBizPrivateEmail} />
          <AppInput label="Private Owner Phone (not public)" value={bizPrivatePhone} onChangeText={setBizPrivatePhone} />
          <AppInput label="Description" value={bizDesc} onChangeText={setBizDesc} multiline />

          <AppButton
            title={logoUri ? 'Logo Selected ✓' : 'Select Brand Logo'}
            variant="outline"
            onPress={() => void handlePickLogo()}
          />
          <AppButton
            title={coverUri ? 'Cover Photo Selected ✓' : 'Select Cover Banner'}
            variant="outline"
            onPress={() => void handlePickCover()}
          />
          <AppButton
            title={galleryUris.length > 0 ? `Gallery Photos (${galleryUris.length})` : 'Add Gallery Photos'}
            variant="outline"
            onPress={() => void handlePickGallery()}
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
            {submitMsg ? (
              <Text style={[typography.bodySmall, { color: colors.error, marginBottom: spacing.xs }]}>
                {submitMsg}
              </Text>
            ) : null}
            <AppButton
              title={submitting ? 'Submitting...' : 'Submit Business'}
              loading={submitting}
              fullWidth
              onPress={() => void handleSubmitBusiness()}
            />
          </View>
        </View>
      </Modal>
    </>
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
  modalFooter: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
