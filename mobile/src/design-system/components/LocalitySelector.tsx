import React, { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Check, ChevronRight, MapPin, Plus, Search, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  GOA_LOCALITIES_SEED,
  buildLocalitySnapshot,
  type LocalitySeedNode,
  type LocalitySnapshot,
} from "../../shared";
import { useTheme } from '../ThemeContext';
import { AppInput } from './AppInput';
import { CategoryChip } from './CategoryChip';

const seedById = new Map(GOA_LOCALITIES_SEED.map((loc) => [loc.id, loc]));

function searchGoaNodes(queryText: string, limit = 15): LocalitySeedNode[] {
  const q = queryText.trim().toLowerCase();
  if (q.length < 2) return [];

  const levelPriority = (level: LocalitySeedNode['level']): number => {
    if (level === 'city_village') return 0;
    if (level === 'ward') return 1;
    if (level === 'taluka') return 2;
    return 3;
  };

  const scoreNode = (loc: LocalitySeedNode): number | null => {
    const nameLower = loc.name.toLowerCase();
    const slugLower = loc.slug.toLowerCase();
    if (nameLower.startsWith(q) || slugLower.startsWith(q)) return 0;
    const words = nameLower.split(/[\s()/-]+/).filter(Boolean);
    if (words.some((w) => w.startsWith(q))) return 1;
    if (nameLower.includes(q) || slugLower.includes(q)) return 2;
    return null;
  };

  const scored: { loc: LocalitySeedNode; matchRank: number; levelRank: number }[] = [];
  for (const loc of GOA_LOCALITIES_SEED) {
    if (!loc.isActive || loc.level === 'country' || loc.level === 'state' || loc.level === 'district') {
      continue;
    }
    const matchRank = scoreNode(loc);
    if (matchRank !== null) {
      scored.push({ loc, matchRank, levelRank: levelPriority(loc.level) });
    }
  }

  scored.sort((a, b) => {
    if (a.matchRank !== b.matchRank) return a.matchRank - b.matchRank;
    if (a.levelRank !== b.levelRank) return a.levelRank - b.levelRank;
    return a.loc.name.localeCompare(b.loc.name);
  });

  return scored.slice(0, limit).map((s) => s.loc);
}

export interface LocalitySelectorProps {
  visible: boolean;
  onClose: () => void;
  activeLocality: LocalitySnapshot;
  homeLocality: LocalitySnapshot | null;
  followedLocalities: LocalitySnapshot[];
  onSelectLocality: (loc: LocalitySnapshot) => void;
  onToggleFollowLocality?: (loc: LocalitySnapshot) => void;
}

export function LocalitySelector({
  visible,
  onClose,
  activeLocality,
  homeLocality,
  followedLocalities,
  onSelectLocality,
  onToggleFollowLocality,
}: LocalitySelectorProps): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const [selectedDistrictId, setSelectedDistrictId] = useState<string>('loc_in_ga_ng');
  const [selectedTalukaId, setSelectedTalukaId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const districts = useMemo(
    () =>
      GOA_LOCALITIES_SEED.filter((n) => n.level === 'district' && n.isActive).sort((a, b) =>
        a.name.localeCompare(b.name)
      ),
    []
  );

  const talukas = useMemo(
    () =>
      GOA_LOCALITIES_SEED.filter(
        (n) => n.level === 'taluka' && n.parentId === selectedDistrictId && n.isActive
      ).sort((a, b) => a.name.localeCompare(b.name)),
    [selectedDistrictId]
  );

  const talukaCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const node of GOA_LOCALITIES_SEED) {
      if (!node.isActive || (node.level !== 'city_village' && node.level !== 'ward')) {
        continue;
      }
      for (const ancId of node.ancestors) {
        counts.set(ancId, (counts.get(ancId) ?? 0) + 1);
      }
    }
    return counts;
  }, []);

  const townsAndWards = useMemo(() => {
    if (!selectedTalukaId) return [];
    return GOA_LOCALITIES_SEED.filter(
      (n) =>
        (n.level === 'city_village' || n.level === 'ward') &&
        n.ancestors.includes(selectedTalukaId) &&
        n.isActive
    ).sort((a, b) => a.name.localeCompare(b.name));
  }, [selectedTalukaId]);

  const searchResults = useMemo(() => searchGoaNodes(searchQuery, 15), [searchQuery]);

  const handleClose = () => {
    setSearchQuery('');
    onClose();
  };

  const handleChoose = (loc: LocalitySnapshot) => {
    setSearchQuery('');
    onSelectLocality(loc);
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={handleClose}>
      <Pressable style={[styles.overlay, { backgroundColor: colors.scrim }]} onPress={handleClose}>
        <Pressable
          style={[
            styles.sheet,
            {
              backgroundColor: colors.surface,
              borderTopLeftRadius: radii.sheet,
              borderTopRightRadius: radii.sheet,
              padding: spacing.lg,
              paddingBottom: Math.max(insets.bottom, spacing.lg) + spacing.md,
            },
          ]}
          onPress={(e) => e.stopPropagation()}
        >
          <View style={styles.sheetHeader}>
            <View style={{ flex: 1 }}>
              <Text style={[typography.h2, { color: colors.textPrimary }]}>
                Switch Locality
              </Text>
              <Text style={[typography.caption, { color: colors.textSecondary, marginTop: 2 }]}>
                Search or browse any village, town, or taluka in Goa
              </Text>
            </View>
            <Pressable
              onPress={handleClose}
              accessibilityRole="button"
              accessibilityLabel="Close locality switcher"
              style={[styles.closeBtn, { backgroundColor: colors.surfaceMuted }]}
            >
              <X size={18} color={colors.textPrimary} />
            </Pressable>
          </View>

          <AppInput
            containerStyle={{ marginTop: spacing.md }}
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search village, town, ward or taluka..."
            autoCapitalize="words"
            autoCorrect={false}
            returnKeyType="search"
            accessibilityLabel="Search Goa localities"
            leftSlot={<Search size={17} color={colors.textSecondary} />}
            rightSlot={
              searchQuery.length > 0 ? (
                <Pressable
                  onPress={() => setSearchQuery('')}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Clear locality search"
                >
                  <X size={17} color={colors.textSecondary} />
                </Pressable>
              ) : undefined
            }
          />

          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            style={{ marginTop: spacing.md }}
          >
            {searchQuery.trim().length >= 2 ? (
              <View style={{ marginBottom: spacing.lg }}>
                <Text
                  style={[
                    typography.label,
                    { color: colors.textSecondary, marginBottom: spacing.xs },
                  ]}
                >
                  SEARCH RESULTS ({searchResults.length})
                </Text>
                {searchResults.length === 0 ? (
                  <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
                    No Goa localities match "{searchQuery.trim()}".
                  </Text>
                ) : (
                  <View style={{ gap: 6 }}>
                    {searchResults.map((node) => {
                      const snap = buildLocalitySnapshot(node, seedById);
                      const isFollowed = followedLocalities.some((f) => f.id === snap.id);
                      const isActive = activeLocality.id === snap.id;
                      const subtitle =
                        node.level === 'taluka'
                          ? `${snap.districtName ?? 'Goa'} • Taluka`
                          : [snap.talukaName, snap.districtName].filter(Boolean).join(', ');
                      return (
                        <View
                          key={node.id}
                          style={[
                            styles.townRow,
                            {
                              backgroundColor: isActive
                                ? colors.primaryLight
                                : colors.background,
                              borderRadius: radii.sm,
                              paddingHorizontal: spacing.md,
                              paddingVertical: spacing.sm,
                            },
                          ]}
                        >
                          <Pressable
                            onPress={() => handleChoose(snap)}
                            style={{ flex: 1, marginRight: spacing.sm }}
                          >
                            <Text
                              style={[
                                typography.bodySmall,
                                {
                                  color: isActive ? colors.primaryDark : colors.textPrimary,
                                  fontWeight: '600',
                                },
                              ]}
                            >
                              {node.name}
                            </Text>
                            {subtitle ? (
                              <Text
                                style={[typography.caption, { color: colors.textSecondary }]}
                                numberOfLines={1}
                              >
                                {subtitle}
                              </Text>
                            ) : null}
                          </Pressable>
                          {onToggleFollowLocality && node.level !== 'taluka' ? (
                            <Pressable
                              onPress={() => onToggleFollowLocality(snap)}
                              style={[
                                styles.followMiniBtn,
                                {
                                  backgroundColor: isFollowed
                                    ? colors.primaryLight
                                    : colors.surface,
                                  borderColor: colors.border,
                                  borderRadius: radii.pill,
                                },
                              ]}
                            >
                              {isFollowed ? (
                                <Check size={13} color={colors.primary} />
                              ) : (
                                <Plus size={13} color={colors.textSecondary} />
                              )}
                              <Text
                                style={[
                                  typography.caption,
                                  {
                                    color: isFollowed
                                      ? colors.primaryDark
                                      : colors.textSecondary,
                                    marginLeft: 3,
                                  },
                                ]}
                              >
                                {isFollowed ? 'Following' : 'Follow'}
                              </Text>
                            </Pressable>
                          ) : null}
                        </View>
                      );
                    })}
                  </View>
                )}
              </View>
            ) : null}
            {homeLocality ? (
              <View style={{ marginBottom: spacing.lg }}>
                <Text style={[typography.label, { color: colors.textSecondary, marginBottom: spacing.xs }]}>
                  HOME LOCALITY
                </Text>
                <Pressable
                  onPress={() => handleChoose(homeLocality)}
                  style={[
                    styles.rowCard,
                    {
                      borderColor:
                        activeLocality.id === homeLocality.id ? colors.primary : colors.border,
                      backgroundColor:
                        activeLocality.id === homeLocality.id ? colors.primaryLight : colors.surface,
                      borderRadius: radii.md,
                      padding: spacing.md,
                    },
                  ]}
                >
                  <MapPin size={18} color={colors.primary} />
                  <View style={{ flex: 1, marginLeft: spacing.sm }}>
                    <Text style={[typography.h3, { color: colors.textPrimary }]}>
                      {homeLocality.name}
                    </Text>
                    <Text style={[typography.caption, { color: colors.textSecondary }]}>
                      {[homeLocality.talukaName, homeLocality.districtName]
                        .filter(Boolean)
                        .join(', ')}
                    </Text>
                  </View>
                  {activeLocality.id === homeLocality.id ? (
                    <Check size={18} color={colors.primary} />
                  ) : null}
                </Pressable>
              </View>
            ) : null}

            {followedLocalities.length > 0 ? (
              <View style={{ marginBottom: spacing.lg }}>
                <Text style={[typography.label, { color: colors.textSecondary, marginBottom: spacing.xs }]}>
                  FOLLOWED LOCALITIES
                </Text>
                <View style={styles.chipWrap}>
                  {followedLocalities.map((loc) => (
                    <CategoryChip
                      key={loc.id}
                      label={loc.name}
                      selected={activeLocality.id === loc.id}
                      onPress={() => handleChoose(loc)}
                    />
                  ))}
                </View>
              </View>
            ) : null}

            <Text style={[typography.label, { color: colors.textSecondary, marginBottom: spacing.xs }]}>
              BROWSE GOA HIERARCHY
            </Text>

            <View style={[styles.chipWrap, { marginBottom: spacing.md }]}>
              {districts.map((d) => (
                <CategoryChip
                  key={d.id}
                  label={d.name}
                  selected={selectedDistrictId === d.id}
                  onPress={() => {
                    setSelectedDistrictId(d.id);
                    setSelectedTalukaId(null);
                  }}
                />
              ))}
            </View>

            {talukas.map((taluka) => {
              const expanded = selectedTalukaId === taluka.id;
              const talukaSnap = buildLocalitySnapshot(taluka, seedById);
              return (
                <View key={taluka.id} style={{ marginBottom: spacing.xs }}>
                  <Pressable
                    onPress={() => setSelectedTalukaId(expanded ? null : taluka.id)}
                    style={[
                      styles.talukaRow,
                      {
                        borderColor: colors.border,
                        borderRadius: radii.md,
                        paddingHorizontal: spacing.md,
                        paddingVertical: spacing.md,
                      },
                    ]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={[typography.body, { color: colors.textPrimary, fontWeight: '500' }]}>
                        {taluka.name} Taluka
                      </Text>
                      <Text style={[typography.caption, { color: colors.textSecondary }]}>
                        {talukaCounts.get(taluka.id) ?? 0} villages & wards
                      </Text>
                    </View>
                    <View style={styles.rowActions}>
                      <Pressable
                        onPress={() => handleChoose(talukaSnap)}
                        style={{ marginRight: spacing.sm }}
                      >
                        <Text style={[typography.label, { color: colors.primary }]}>View all</Text>
                      </Pressable>
                      <ChevronRight
                        size={18}
                        color={colors.textSecondary}
                        style={{ transform: [{ rotate: expanded ? '90deg' : '0deg' }] }}
                      />
                    </View>
                  </Pressable>

                  {expanded ? (
                    <View style={{ paddingLeft: spacing.md, marginTop: spacing.xs, gap: 6 }}>
                      {townsAndWards.map((node) => {
                        const snap = buildLocalitySnapshot(node, seedById);
                        const isFollowed = followedLocalities.some((f) => f.id === snap.id);
                        return (
                          <View
                            key={node.id}
                            style={[
                              styles.townRow,
                              {
                                backgroundColor: colors.background,
                                borderRadius: radii.sm,
                                paddingHorizontal: spacing.md,
                                paddingVertical: spacing.sm,
                              },
                            ]}
                          >
                            <Pressable
                              onPress={() => handleChoose(snap)}
                              style={{ flex: 1 }}
                            >
                              <Text style={[typography.bodySmall, { color: colors.textPrimary }]}>
                                {node.name}
                              </Text>
                            </Pressable>
                            {onToggleFollowLocality ? (
                              <Pressable
                                onPress={() => onToggleFollowLocality(snap)}
                                style={[
                                  styles.followMiniBtn,
                                  {
                                    backgroundColor: isFollowed
                                      ? colors.primaryLight
                                      : colors.surface,
                                    borderColor: colors.border,
                                    borderRadius: radii.pill,
                                  },
                                ]}
                              >
                                {isFollowed ? (
                                  <Check size={13} color={colors.primary} />
                                ) : (
                                  <Plus size={13} color={colors.textSecondary} />
                                )}
                                <Text
                                  style={[
                                    typography.caption,
                                    {
                                      color: isFollowed ? colors.primaryDark : colors.textSecondary,
                                      marginLeft: 3,
                                    },
                                  ]}
                                >
                                  {isFollowed ? 'Following' : 'Follow'}
                                </Text>
                              </Pressable>
                            ) : null}
                          </View>
                        );
                      })}
                    </View>
                  ) : null}
                </View>
              );
            })}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    maxHeight: '84%',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  talukaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
  },
  rowActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  townRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  followMiniBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
});
