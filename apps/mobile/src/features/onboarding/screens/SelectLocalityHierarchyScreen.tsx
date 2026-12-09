import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Locality } from '@goa-connect/shared';
import {
  AppButton,
  CategoryChip,
  useTheme,
} from '../../../design-system';
import type { OnboardingStackParamList } from '../../../navigation/types';
import {
  buildSnapshotFromHierarchy,
  fetchChildLocalities,
} from '../../localities/services/localityService';

export function SelectLocalityHierarchyScreen(): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();
  const navigation =
    useNavigation<NativeStackNavigationProp<OnboardingStackParamList>>();
  const route = useRoute<RouteProp<OnboardingStackParamList, 'SelectLocalityHierarchy'>>();

  const [states, setStates] = useState<Locality[]>([]);
  const [districts, setDistricts] = useState<Locality[]>([]);
  const [talukas, setTalukas] = useState<Locality[]>([]);
  const [villages, setVillages] = useState<Locality[]>([]);
  const [wards, setWards] = useState<Locality[]>([]);

  const [selectedState, setSelectedState] = useState<Locality | null>(null);
  const [selectedDistrict, setSelectedDistrict] = useState<Locality | null>(null);
  const [selectedTaluka, setSelectedTaluka] = useState<Locality | null>(null);
  const [selectedVillage, setSelectedVillage] = useState<Locality | null>(null);
  const [selectedWard, setSelectedWard] = useState<Locality | null>(null);

  useEffect(() => {
    fetchChildLocalities('loc_in', 'state').then((list) => {
      setStates(list);
      const goa = list.find((s) => s.id === 'loc_in_ga') ?? list[0] ?? null;
      setSelectedState(goa);
    });
  }, []);

  useEffect(() => {
    if (!selectedState) {
      setDistricts([]);
      return;
    }
    fetchChildLocalities(selectedState.id, 'district').then((list) => {
      setDistricts(list);
      setSelectedDistrict(list[0] ?? null);
    });
  }, [selectedState]);

  useEffect(() => {
    if (!selectedDistrict) {
      setTalukas([]);
      return;
    }
    fetchChildLocalities(selectedDistrict.id, 'taluka').then((list) => {
      setTalukas(list);
      setSelectedTaluka(null);
      setVillages([]);
      setSelectedVillage(null);
      setWards([]);
      setSelectedWard(null);
    });
  }, [selectedDistrict]);

  useEffect(() => {
    if (!selectedTaluka) {
      setVillages([]);
      return;
    }
    fetchChildLocalities(selectedTaluka.id, 'city_village').then((list) => {
      setVillages(list);
      setSelectedVillage(null);
      setWards([]);
      setSelectedWard(null);
    });
  }, [selectedTaluka]);

  useEffect(() => {
    if (!selectedVillage) {
      setWards([]);
      return;
    }
    fetchChildLocalities(selectedVillage.id, 'ward').then((list) => {
      setWards(list);
      setSelectedWard(null);
    });
  }, [selectedVillage]);

  const chosenLocality = selectedWard ?? selectedVillage;

  const handleNext = () => {
    if (!chosenLocality) return;
    const knownNodes = [
      ...states,
      ...districts,
      ...talukas,
      ...villages,
      ...wards,
    ];
    const snapshot = buildSnapshotFromHierarchy(chosenLocality, knownNodes);
    navigation.navigate('LocalityPrivacyAndFollow', {
      ...route.params,
      homeLocality: chosenLocality,
      homeLocalitySnapshot: snapshot,
      nearbySuggestions: villages.filter((v) => v.id !== chosenLocality.id).slice(0, 6),
    });
  };

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={{ padding: spacing.xl, gap: spacing.lg }}>
        <Text style={[typography.label, { color: colors.primary }]}>STEP 2 OF 3</Text>
        <View>
          <Text style={[typography.h1, { color: colors.textPrimary }]}>
            Select your home locality
          </Text>
          <Text style={[typography.bodySmall, { color: colors.textSecondary, marginTop: 4 }]}>
            Choose your State, District, Taluka, and Village or City. No GPS required.
          </Text>
        </View>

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
          <View>
            <Text style={[typography.label, { color: colors.textSecondary, marginBottom: spacing.xs }]}>
              1. STATE
            </Text>
            <View style={styles.chipWrap}>
              {states.map((st) => (
                <CategoryChip
                  key={st.id}
                  label={st.name}
                  selected={selectedState?.id === st.id}
                  onPress={() => setSelectedState(st)}
                />
              ))}
            </View>
          </View>

          <View>
            <Text style={[typography.label, { color: colors.textSecondary, marginBottom: spacing.xs }]}>
              2. DISTRICT
            </Text>
            <View style={styles.chipWrap}>
              {districts.map((d) => (
                <CategoryChip
                  key={d.id}
                  label={d.name}
                  selected={selectedDistrict?.id === d.id}
                  onPress={() => setSelectedDistrict(d)}
                />
              ))}
            </View>
          </View>

          <View>
            <Text style={[typography.label, { color: colors.textSecondary, marginBottom: spacing.xs }]}>
              3. TALUKA
            </Text>
            <View style={styles.chipWrap}>
              {talukas.map((t) => (
                <CategoryChip
                  key={t.id}
                  label={t.name}
                  selected={selectedTaluka?.id === t.id}
                  onPress={() => setSelectedTaluka(t)}
                />
              ))}
            </View>
          </View>

          {selectedTaluka ? (
            <View>
              <Text style={[typography.label, { color: colors.textSecondary, marginBottom: spacing.xs }]}>
                4. VILLAGE / CITY
              </Text>
              <View style={styles.chipWrap}>
                {villages.map((v) => (
                  <CategoryChip
                    key={v.id}
                    label={v.name}
                    selected={selectedVillage?.id === v.id}
                    onPress={() => setSelectedVillage(v)}
                  />
                ))}
              </View>
            </View>
          ) : null}

          {wards.length > 0 ? (
            <View>
              <Text style={[typography.label, { color: colors.textSecondary, marginBottom: spacing.xs }]}>
                5. WARD / NEIGHBOURHOOD (OPTIONAL)
              </Text>
              <View style={styles.chipWrap}>
                {wards.map((w) => (
                  <CategoryChip
                    key={w.id}
                    label={w.name}
                    selected={selectedWard?.id === w.id}
                    onPress={() =>
                      setSelectedWard((prev) => (prev?.id === w.id ? null : w))
                    }
                  />
                ))}
              </View>
            </View>
          ) : null}
        </View>

        <AppButton
          title={
            chosenLocality
              ? `Continue with ${chosenLocality.name}`
              : 'Select village or city to continue'
          }
          size="lg"
          fullWidth
          disabled={!chosenLocality}
          onPress={handleNext}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  card: {
    borderWidth: 1,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
});
