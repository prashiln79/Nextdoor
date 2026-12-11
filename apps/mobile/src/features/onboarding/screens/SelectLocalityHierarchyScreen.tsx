import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Check, MapPin, Search, X } from 'lucide-react-native';
import type { Locality } from '@goa-connect/shared';
import {
  AppButton,
  AppInput,
  CategoryChip,
  useTheme,
} from '../../../design-system';
import type { OnboardingStackParamList } from '../../../navigation/types';
import {
  buildSnapshotFromHierarchy,
  fetchChildLocalities,
  getSeedLocalitiesByLevelAndParent,
  getSeedLocalityById,
  resolveLocalityHierarchySelection,
  searchSeedLocalities,
} from '../../localities/services/localityService';

type Nav = NativeStackNavigationProp<OnboardingStackParamList, 'SelectLocalityHierarchy'>;
type Route = RouteProp<OnboardingStackParamList, 'SelectLocalityHierarchy'>;

const GOA_STATE_ID = 'loc_in_ga';

function formatSearchSubtitle(item: Locality): string {
  const chain = resolveLocalityHierarchySelection(item);
  if (item.level === 'district') {
    return `${chain.state?.name ?? 'Goa'} • District`;
  }
  if (item.level === 'taluka') {
    return `${chain.district?.name ?? 'Goa'} • Taluka`;
  }
  if (item.level === 'ward') {
    const parts = [chain.village?.name, chain.taluka?.name].filter(Boolean);
    return `${parts.join(', ')} • Ward`;
  }
  const parts = [chain.taluka?.name, chain.district?.name].filter(Boolean);
  return parts.join(', ');
}

export function SelectLocalityHierarchyScreen(): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();
  const navigation = useNavigation<Nav>();
  const route = useRoute<Route>();

  const initialStates = useMemo(
    () => getSeedLocalitiesByLevelAndParent('state', 'loc_in'),
    []
  );
  const defaultGoa = useMemo(
    () =>
      initialStates.find((s) => s.id === GOA_STATE_ID) ??
      getSeedLocalityById(GOA_STATE_ID) ??
      initialStates[0] ??
      null,
    [initialStates]
  );
  const initialDistricts = useMemo(
    () =>
      defaultGoa
        ? getSeedLocalitiesByLevelAndParent('district', defaultGoa.id)
        : [],
    [defaultGoa]
  );
  const defaultDistrict = initialDistricts[0] ?? null;
  const initialTalukas = useMemo(
    () =>
      defaultDistrict
        ? getSeedLocalitiesByLevelAndParent('taluka', defaultDistrict.id)
        : [],
    [defaultDistrict]
  );

  const [states, setStates] = useState<Locality[]>(initialStates);
  const [districts, setDistricts] = useState<Locality[]>(initialDistricts);
  const [talukas, setTalukas] = useState<Locality[]>(initialTalukas);
  const [villages, setVillages] = useState<Locality[]>([]);
  const [wards, setWards] = useState<Locality[]>([]);

  const [selectedState, setSelectedState] = useState<Locality | null>(defaultGoa);
  const [selectedDistrict, setSelectedDistrict] = useState<Locality | null>(
    defaultDistrict
  );
  const [selectedTaluka, setSelectedTaluka] = useState<Locality | null>(null);
  const [selectedVillage, setSelectedVillage] = useState<Locality | null>(null);
  const [selectedWard, setSelectedWard] = useState<Locality | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [villageFilter, setVillageFilter] = useState('');

  const stateReqRef = useRef(0);
  const districtReqRef = useRef(0);
  const talukaReqRef = useRef(0);
  const villageReqRef = useRef(0);

  // Refresh state/district/taluka lists in background in case Firestore adds more nodes.
  useEffect(() => {
    let active = true;
    const reqId = ++stateReqRef.current;
    fetchChildLocalities('loc_in', 'state').then((list) => {
      if (!active || stateReqRef.current !== reqId || list.length === 0) return;
      setStates(list);
    });
    if (defaultGoa) {
      const distReqId = ++districtReqRef.current;
      fetchChildLocalities(defaultGoa.id, 'district').then((list) => {
        if (!active || districtReqRef.current !== distReqId || list.length === 0) {
          return;
        }
        setDistricts(list);
      });
    }
    if (defaultDistrict) {
      const talReqId = ++talukaReqRef.current;
      fetchChildLocalities(defaultDistrict.id, 'taluka').then((list) => {
        if (!active || talukaReqRef.current !== talReqId || list.length === 0) {
          return;
        }
        setTalukas(list);
      });
    }
    return () => {
      active = false;
    };
  }, [defaultDistrict, defaultGoa]);

  const loadDistrictsForState = (stateNode: Locality, preserveCurrent = false) => {
    const reqId = ++districtReqRef.current;
    const seedList = getSeedLocalitiesByLevelAndParent('district', stateNode.id);
    setDistricts(seedList);
    if (!preserveCurrent) {
      const nextDist = seedList[0] ?? null;
      setSelectedDistrict(nextDist);
      if (nextDist) {
        loadTalukasForDistrict(nextDist, false);
      } else {
        setTalukas([]);
        setSelectedTaluka(null);
        setVillages([]);
        setSelectedVillage(null);
        setWards([]);
        setSelectedWard(null);
      }
    }
    fetchChildLocalities(stateNode.id, 'district').then((list) => {
      if (districtReqRef.current === reqId && list.length > 0) {
        setDistricts(list);
      }
    });
  };

  const loadTalukasForDistrict = (districtNode: Locality, preserveCurrent = false) => {
    const reqId = ++talukaReqRef.current;
    const seedList = getSeedLocalitiesByLevelAndParent('taluka', districtNode.id);
    setTalukas(seedList);
    if (!preserveCurrent) {
      setSelectedTaluka(null);
      setVillages([]);
      setSelectedVillage(null);
      setWards([]);
      setSelectedWard(null);
      setVillageFilter('');
    }
    fetchChildLocalities(districtNode.id, 'taluka').then((list) => {
      if (talukaReqRef.current === reqId && list.length > 0) {
        setTalukas(list);
      }
    });
  };

  const loadVillagesForTaluka = (talukaNode: Locality, preserveCurrent = false) => {
    const reqId = ++villageReqRef.current;
    const seedList = getSeedLocalitiesByLevelAndParent('city_village', talukaNode.id);
    setVillages(seedList);
    if (!preserveCurrent) {
      setSelectedVillage(null);
      setWards([]);
      setSelectedWard(null);
      setVillageFilter('');
    }
    fetchChildLocalities(talukaNode.id, 'city_village').then((list) => {
      if (villageReqRef.current === reqId && list.length > 0) {
        setVillages(list);
      }
    });
  };

  const loadWardsForVillage = (villageNode: Locality, preserveCurrent = false) => {
    const seedList = getSeedLocalitiesByLevelAndParent('ward', villageNode.id);
    setWards(seedList);
    if (!preserveCurrent) {
      setSelectedWard(null);
    }
    fetchChildLocalities(villageNode.id, 'ward').then((list) => {
      setWards(list);
    });
  };

  const handleSelectState = (stateNode: Locality) => {
    setSelectedState(stateNode);
    loadDistrictsForState(stateNode, false);
  };

  const handleSelectDistrict = (districtNode: Locality) => {
    setSelectedDistrict(districtNode);
    loadTalukasForDistrict(districtNode, false);
  };

  const handleSelectTaluka = (talukaNode: Locality) => {
    setSelectedTaluka(talukaNode);
    loadVillagesForTaluka(talukaNode, false);
  };

  const handleSelectVillage = (villageNode: Locality) => {
    setSelectedVillage(villageNode);
    loadWardsForVillage(villageNode, false);
  };

  const handleSelectSearchResult = (item: Locality) => {
    const chain = resolveLocalityHierarchySelection(item);
    const targetState = chain.state ?? defaultGoa;
    if (targetState) {
      setSelectedState(targetState);
      loadDistrictsForState(targetState, true);
    }

    if (chain.district) {
      setSelectedDistrict(chain.district);
      loadTalukasForDistrict(chain.district, true);
    }

    if (chain.taluka) {
      setSelectedTaluka(chain.taluka);
      loadVillagesForTaluka(chain.taluka, true);
    } else {
      setSelectedTaluka(null);
      setVillages([]);
    }

    if (chain.village) {
      setSelectedVillage(chain.village);
      loadWardsForVillage(chain.village, true);
    } else {
      setSelectedVillage(null);
      setWards([]);
    }

    setSelectedWard(chain.ward ?? null);
    setVillageFilter('');
    setSearchQuery('');
  };

  const searchResults = useMemo(
    () => (searchQuery.trim().length >= 2 ? searchSeedLocalities(searchQuery, 15) : []),
    [searchQuery]
  );

  const filteredVillages = useMemo(() => {
    const q = villageFilter.trim().toLowerCase();
    if (!q) return villages;
    return villages.filter(
      (v) => v.name.toLowerCase().includes(q) || v.slug.toLowerCase().includes(q)
    );
  }, [villageFilter, villages]);

  const showStateSelector = states.length > 1;
  const stepOffset = showStateSelector ? 1 : 0;

  const chosenLocality = selectedWard ?? selectedVillage;

  const selectedPathLabel = useMemo(() => {
    if (!chosenLocality) return null;
    const parts = [
      selectedWard?.name,
      selectedVillage?.name,
      selectedTaluka?.name,
      selectedDistrict?.name,
    ].filter(Boolean);
    return parts.join(' • ');
  }, [chosenLocality, selectedDistrict, selectedTaluka, selectedVillage, selectedWard]);

  const handleNext = () => {
    if (!chosenLocality) return;
    const knownNodes = [
      selectedState,
      selectedDistrict,
      selectedTaluka,
      selectedVillage,
      selectedWard,
    ].filter((n): n is Locality => Boolean(n));

    const snapshot = buildSnapshotFromHierarchy(chosenLocality, knownNodes);
    const nearbySuggestions = villages
      .filter((v) => v.id !== chosenLocality.id && v.id !== selectedVillage?.id)
      .slice(0, 8);

    navigation.navigate('LocalityPrivacyAndFollow', {
      ...route.params,
      homeLocality: chosenLocality,
      homeLocalitySnapshot: snapshot,
      nearbySuggestions,
    });
  };

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: colors.background }]}
      edges={['top', 'bottom']}
    >
      <ScrollView
        contentContainerStyle={[styles.scrollContent, { padding: spacing.xl }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.topRow}>
          <Text style={[typography.label, { color: colors.primary }]}>STEP 2 OF 3</Text>
          {!showStateSelector && selectedState ? (
            <View
              style={[
                styles.stateBadge,
                {
                  backgroundColor: colors.primaryLight,
                  borderRadius: radii.pill,
                  paddingHorizontal: spacing.sm,
                  paddingVertical: 4,
                },
              ]}
            >
              <MapPin size={13} color={colors.primaryDark} />
              <Text
                style={[
                  typography.caption,
                  { color: colors.primaryDark, fontWeight: '600', marginLeft: 4 },
                ]}
              >
                {selectedState.name}, India
              </Text>
            </View>
          ) : null}
        </View>

        <Text
          style={[
            typography.h1,
            { color: colors.textPrimary, marginTop: spacing.xs },
          ]}
        >
          Where in {selectedState?.name ?? 'Goa'} do you live?
        </Text>
        <Text
          style={[
            typography.body,
            { color: colors.textSecondary, marginTop: spacing.xs },
          ]}
        >
          Search directly or browse District, Taluka, and Village / Town.
        </Text>

        {/* Quick Search across all Goa localities */}
        <AppInput
          containerStyle={{ marginTop: spacing.lg }}
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Search village, town or ward (e.g. Calangute, St. Cruz, Margao)"
          autoCapitalize="words"
          autoCorrect={false}
          returnKeyType="search"
          accessibilityLabel="Search Goa villages, towns, or wards"
          leftSlot={<Search size={18} color={colors.textSecondary} />}
          rightSlot={
            searchQuery.length > 0 ? (
              <Pressable
                onPress={() => setSearchQuery('')}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Clear locality search"
              >
                <X size={18} color={colors.textSecondary} />
              </Pressable>
            ) : undefined
          }
        />

        {searchQuery.trim().length >= 2 ? (
          <View
            style={[
              styles.searchResultsCard,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                borderRadius: radii.md,
                marginTop: spacing.sm,
              },
            ]}
          >
            {searchResults.length === 0 ? (
              <View style={{ padding: spacing.md }}>
                <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
                  No localities match "{searchQuery.trim()}". Try browsing by District
                  and Taluka below.
                </Text>
              </View>
            ) : (
              searchResults.map((item, idx) => {
                const isSelected = chosenLocality?.id === item.id;
                return (
                  <Pressable
                    key={item.id}
                    onPress={() => handleSelectSearchResult(item)}
                    accessibilityRole="button"
                    style={({ pressed }) => [
                      styles.searchResultRow,
                      {
                        paddingHorizontal: spacing.md,
                        paddingVertical: spacing.sm + 2,
                        borderBottomWidth:
                          idx === searchResults.length - 1 ? 0 : StyleSheet.hairlineWidth,
                        borderBottomColor: colors.border,
                        backgroundColor: pressed
                          ? colors.surfaceMuted
                          : isSelected
                            ? colors.primaryLight
                            : 'transparent',
                      },
                    ]}
                  >
                    <View style={styles.searchResultText}>
                      <Text
                        style={[
                          typography.body,
                          {
                            color: isSelected ? colors.primaryDark : colors.textPrimary,
                            fontWeight: '600',
                          },
                        ]}
                      >
                        {item.name}
                      </Text>
                      <Text
                        style={[typography.caption, { color: colors.textSecondary }]}
                        numberOfLines={1}
                      >
                        {formatSearchSubtitle(item)}
                      </Text>
                    </View>
                    {isSelected ? <Check size={18} color={colors.primary} /> : null}
                  </Pressable>
                );
              })
            )}
          </View>
        ) : null}

        {showStateSelector ? (
          <>
            <Text
              style={[
                typography.label,
                { color: colors.textSecondary, marginTop: spacing.lg },
              ]}
            >
              1. STATE
            </Text>
            <View style={[styles.chipsRow, { marginTop: spacing.sm }]}>
              {states.map((s) => (
                <CategoryChip
                  key={s.id}
                  label={s.name}
                  selected={selectedState?.id === s.id}
                  onPress={() => handleSelectState(s)}
                />
              ))}
            </View>
          </>
        ) : null}

        <Text
          style={[
            typography.label,
            { color: colors.textSecondary, marginTop: spacing.lg },
          ]}
        >
          {1 + stepOffset}. DISTRICT
        </Text>
        <View style={[styles.chipsRow, { marginTop: spacing.sm }]}>
          {districts.map((d) => (
            <CategoryChip
              key={d.id}
              label={d.name}
              selected={selectedDistrict?.id === d.id}
              onPress={() => handleSelectDistrict(d)}
            />
          ))}
        </View>

        {talukas.length > 0 ? (
          <>
            <Text
              style={[
                typography.label,
                { color: colors.textSecondary, marginTop: spacing.lg },
              ]}
            >
              {2 + stepOffset}. TALUKA
            </Text>
            <View style={[styles.chipsRow, { marginTop: spacing.sm }]}>
              {talukas.map((t) => (
                <CategoryChip
                  key={t.id}
                  label={t.name}
                  selected={selectedTaluka?.id === t.id}
                  onPress={() => handleSelectTaluka(t)}
                />
              ))}
            </View>
          </>
        ) : null}

        {selectedTaluka && villages.length > 0 ? (
          <>
            <View style={[styles.sectionHeaderRow, { marginTop: spacing.lg }]}>
              <Text style={[typography.label, { color: colors.textSecondary }]}>
                {3 + stepOffset}. VILLAGE / CITY ({filteredVillages.length}
                {villageFilter.trim() ? ` of ${villages.length}` : ''})
              </Text>
            </View>

            {villages.length > 10 ? (
              <AppInput
                containerStyle={{ marginTop: spacing.sm }}
                value={villageFilter}
                onChangeText={setVillageFilter}
                placeholder={`Filter places in ${selectedTaluka.name}...`}
                autoCapitalize="words"
                autoCorrect={false}
                accessibilityLabel={`Filter villages in ${selectedTaluka.name}`}
                leftSlot={<Search size={16} color={colors.textSecondary} />}
                rightSlot={
                  villageFilter.length > 0 ? (
                    <Pressable
                      onPress={() => setVillageFilter('')}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel="Clear village filter"
                    >
                      <X size={16} color={colors.textSecondary} />
                    </Pressable>
                  ) : undefined
                }
              />
            ) : null}

            {filteredVillages.length === 0 ? (
              <Text
                style={[
                  typography.bodySmall,
                  { color: colors.textSecondary, marginTop: spacing.sm },
                ]}
              >
                No villages or towns match "{villageFilter.trim()}" in{' '}
                {selectedTaluka.name}. Try clearing the filter or searching all of Goa
                above.
              </Text>
            ) : (
              <View style={[styles.chipsRow, { marginTop: spacing.sm }]}>
                {filteredVillages.map((v) => (
                  <CategoryChip
                    key={v.id}
                    label={v.name}
                    selected={selectedVillage?.id === v.id}
                    onPress={() => handleSelectVillage(v)}
                  />
                ))}
              </View>
            )}
          </>
        ) : null}

        {selectedVillage && wards.length > 0 ? (
          <>
            <Text
              style={[
                typography.label,
                { color: colors.textSecondary, marginTop: spacing.lg },
              ]}
            >
              {4 + stepOffset}. WARD / NEIGHBOURHOOD (OPTIONAL)
            </Text>
            <View style={[styles.chipsRow, { marginTop: spacing.sm }]}>
              <CategoryChip
                label={`All of ${selectedVillage.name}`}
                selected={selectedWard === null}
                onPress={() => setSelectedWard(null)}
              />
              {wards.map((w) => (
                <CategoryChip
                  key={w.id}
                  label={w.name}
                  selected={selectedWard?.id === w.id}
                  onPress={() => setSelectedWard(w)}
                />
              ))}
            </View>
          </>
        ) : null}
      </ScrollView>

      <View
        style={[
          styles.footer,
          {
            backgroundColor: colors.surface,
            borderTopColor: colors.border,
            paddingHorizontal: spacing.xl,
            paddingVertical: spacing.md,
          },
        ]}
      >
        {selectedPathLabel ? (
          <View style={[styles.selectedSummaryRow, { marginBottom: spacing.sm }]}>
            <MapPin size={14} color={colors.primary} />
            <Text
              style={[
                typography.caption,
                { color: colors.textSecondary, marginLeft: 6, flex: 1 },
              ]}
              numberOfLines={1}
            >
              {selectedPathLabel}
            </Text>
          </View>
        ) : null}
        <AppButton
          title={
            chosenLocality
              ? `Continue with ${chosenLocality.name}`
              : 'Select a Taluka & Village to Continue'
          }
          disabled={!chosenLocality}
          fullWidth
          size="lg"
          onPress={handleNext}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 28,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stateBadge: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  searchResultsCard: {
    borderWidth: 1,
    overflow: 'hidden',
  },
  searchResultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  searchResultText: {
    flex: 1,
    marginRight: 8,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  footer: {
    borderTopWidth: 1,
  },
  selectedSummaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
});
