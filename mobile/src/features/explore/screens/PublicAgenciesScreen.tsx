import React, { useMemo, useState } from 'react';
import {
  Linking,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  Building2,
  ExternalLink,
  Landmark,
  MapPin,
  Navigation,
  ShieldCheck,
} from 'lucide-react-native';
import {
  VERIFIED_GOA_SOURCE_DIRECTORY,
  getPublicAgencyLocationAndDirections,
  getPublicAgencyPlaceholderTheme,
} from '../../../shared';
import {
  AppButton,
  AppInput,
  CategoryChip,
  EmptyState,
  VerificationBadge,
  useTheme,
} from '../../../design-system';

const AGENCY_TYPE_FILTERS = [
  { id: 'all', label: 'All Agencies' },
  { id: 'government_department', label: 'Government Departments' },
  { id: 'district_administration', label: 'District Admin' },
  { id: 'police', label: 'Police & Safety' },
  { id: 'electricity_department', label: 'Electricity & Utilities' },
  { id: 'tourism_department', label: 'Tourism' },
  { id: 'news_publisher', label: 'Verified Sources' },
] as const;

export function PublicAgenciesScreen(): React.JSX.Element {
  const { colors, radii, shadows, spacing, typography } = useTheme();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedType, setSelectedType] = useState<string>('all');

  const agencies = useMemo(
    () =>
      VERIFIED_GOA_SOURCE_DIRECTORY.map((entry) => {
        const location = getPublicAgencyLocationAndDirections(entry.id, entry.name);
        const placeholder = getPublicAgencyPlaceholderTheme(
          entry.sourceType,
          entry.name,
          entry.id
        );
        return {
          ...entry,
          officeAddress: location.officeAddress,
          directionsUrl: location.directionsUrl,
          placeholder,
        };
      }),
    []
  );

  const filteredAgencies = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return agencies.filter((agency) => {
      if (selectedType !== 'all' && agency.sourceType !== selectedType) {
        return false;
      }
      if (!q) return true;
      return (
        agency.name.toLowerCase().includes(q) ||
        agency.notes.toLowerCase().includes(q) ||
        agency.officeAddress.toLowerCase().includes(q) ||
        agency.placeholder.departmentLabel.toLowerCase().includes(q)
      );
    });
  }, [agencies, searchQuery, selectedType]);

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={{
        padding: spacing.lg,
        paddingBottom: spacing.xxxl + 32,
        gap: spacing.md,
      }}
    >
      <View
        style={[
          styles.noticeCard,
          {
            backgroundColor: colors.surfaceMuted,
            borderColor: colors.border,
            borderRadius: radii.md,
            padding: spacing.md,
          },
        ]}
      >
        <View style={styles.rowCenter}>
          <Landmark size={18} color={colors.primaryDark} />
          <Text
            style={[
              typography.label,
              { color: colors.textPrimary, fontWeight: '700', marginLeft: spacing.xs },
            ]}
          >
            Official Goa Public Agencies &amp; Portals
          </Text>
        </View>
        <Text style={[typography.caption, { color: colors.textSecondary, marginTop: 4 }]}>
          Goa Connect links strictly to official public portals and verified notices. Listed
          departments do not manage private tickets on Goa Connect unless explicitly verified.
        </Text>
      </View>

      <AppInput
        value={searchQuery}
        onChangeText={setSearchQuery}
        placeholder="Search department, police, electricity, or address..."
        autoCapitalize="none"
        autoCorrect={false}
      />

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: spacing.sm }}
      >
        {AGENCY_TYPE_FILTERS.map((filter) => (
          <CategoryChip
            key={filter.id}
            label={filter.label}
            selected={selectedType === filter.id}
            onPress={() => setSelectedType(filter.id)}
          />
        ))}
      </ScrollView>

      {filteredAgencies.length === 0 ? (
        <EmptyState
          title="No matching public agencies"
          body="Try clearing your search or selecting All Agencies."
          icon={<Building2 size={24} color={colors.primary} />}
          actionLabel="Reset filter"
          onAction={() => {
            setSearchQuery('');
            setSelectedType('all');
          }}
        />
      ) : (
        filteredAgencies.map((agency) => (
          <View
            key={agency.id}
            style={[
              styles.card,
              shadows.subtle,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                borderRadius: radii.card,
                overflow: 'hidden',
              },
            ]}
          >
            <View
              style={[
                styles.banner,
                {
                  backgroundColor: colors.primaryLight,
                  borderBottomColor: colors.border,
                  paddingHorizontal: spacing.lg,
                  paddingVertical: spacing.md,
                },
              ]}
            >
              <View
                style={[
                  styles.avatarBadge,
                  {
                    backgroundColor: colors.primary,
                    borderRadius: radii.md,
                  },
                ]}
              >
                <Text style={[typography.label, { color: colors.onPrimary, fontWeight: '800' }]}>
                  {agency.placeholder.initials}
                </Text>
              </View>
              <View style={{ flex: 1, marginLeft: spacing.sm }}>
                <Text
                  style={[
                    typography.caption,
                    { color: colors.primaryDark, fontWeight: '700' },
                  ]}
                >
                  {agency.placeholder.departmentLabel}
                </Text>
              </View>
              {agency.verifiedLive ? (
                <View style={styles.verifiedChip}>
                  <ShieldCheck size={14} color={colors.primaryDark} />
                  <Text
                    style={[
                      typography.caption,
                      { color: colors.primaryDark, fontWeight: '700', marginLeft: 4 },
                    ]}
                  >
                    Verified
                  </Text>
                </View>
              ) : null}
            </View>

            <View style={{ padding: spacing.lg, gap: spacing.sm }}>
              <View style={styles.rowCenter}>
                <Text
                  style={[
                    typography.h3,
                    { color: colors.textPrimary, flexShrink: 1, marginRight: 6 },
                  ]}
                >
                  {agency.name}
                </Text>
                {agency.verifiedLive ? <VerificationBadge kind="publisher" compact /> : null}
              </View>

              <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
                {agency.notes}
              </Text>

              <View style={styles.addressRow}>
                <MapPin size={14} color={colors.primaryDark} style={{ marginTop: 2 }} />
                <Text
                  style={[
                    typography.caption,
                    { color: colors.textPrimary, flex: 1, marginLeft: 6 },
                  ]}
                >
                  {agency.officeAddress}
                </Text>
              </View>

              <View style={styles.actionsRow}>
                <View style={{ flex: 1 }}>
                  <AppButton
                    title="Official portal"
                    variant="primary"
                    size="sm"
                    fullWidth
                    leftIcon={<ExternalLink size={14} color={colors.onPrimary} />}
                    onPress={() => {
                      void Linking.openURL(agency.websiteUrl).catch(() => undefined);
                    }}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <AppButton
                    title="Directions"
                    variant="secondary"
                    size="sm"
                    fullWidth
                    leftIcon={<Navigation size={14} color={colors.primary} />}
                    onPress={() => {
                      void Linking.openURL(agency.directionsUrl).catch(() => undefined);
                    }}
                  />
                </View>
              </View>
            </View>
          </View>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  noticeCard: { borderWidth: 1 },
  card: { borderWidth: 1 },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  avatarBadge: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  verifiedChip: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  rowCenter: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  addressRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
});
