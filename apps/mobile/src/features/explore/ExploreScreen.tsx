import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { AlertTriangle, Building2, Calendar, Compass, MapPin, Users } from 'lucide-react-native';
import { StatusPill, useTheme } from '../../design-system';
import { getCachedFeatureFlags } from '../../config/remoteConfig';
import { useLocalityStore } from '../../store/localityStore';

export function ExploreScreen({
  onOpenLocalityPicker,
}: {
  onOpenLocalityPicker: () => void;
}): React.JSX.Element {
  const { colors, radii, shadows, spacing, typography } = useTheme();
  const navigation = useNavigation();
  const activeLocality = useLocalityStore((s) => s.activeLocality);
  const flags = getCachedFeatureFlags();

  const sections = [
    {
      title: 'Citizen Reports & Local Alerts',
      subtitle: `View road, water, power & civic reports in ${activeLocality.name}`,
      icon: AlertTriangle,
      badge: 'Active',
      onPress: () => navigation.navigate('CreateCitizenReport'),
    },
    {
      title: 'Browse Goa Localities',
      subtitle: 'Switch between North Goa, South Goa, Talukas & Villages',
      icon: MapPin,
      badge: 'Active',
      onPress: onOpenLocalityPicker,
    },
    {
      title: 'Community Groups',
      subtitle: 'Join village, apartment & hobby groups',
      icon: Users,
      badge: flags.groupsEnabled ? 'Active' : 'Phase 2',
      onPress: () => undefined,
    },
    {
      title: 'Local Events',
      subtitle: 'Discover festivals, workshops & community meetings',
      icon: Calendar,
      badge: flags.eventsEnabled ? 'Active' : 'Phase 2',
      onPress: () => undefined,
    },
    {
      title: 'Trusted Local Businesses',
      subtitle: 'Find neighbour-recommended electricians, plumbers & cafes',
      icon: Building2,
      badge: flags.businessesEnabled ? 'Active' : 'Phase 2',
      onPress: () => undefined,
    },
  ];

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={{
        padding: spacing.lg,
        paddingBottom: spacing.xxxl + 64,
        gap: spacing.md,
      }}
    >
      <View style={styles.titleRow}>
        <Compass size={20} color={colors.primary} />
        <Text style={[typography.h2, { color: colors.textPrimary, marginLeft: spacing.sm }]}>
          Explore {activeLocality.name}
        </Text>
      </View>

      {sections.map((item) => {
        const Icon = item.icon;
        const isPhase2 = item.badge === 'Phase 2';
        return (
          <Pressable
            key={item.title}
            onPress={item.onPress}
            style={[
              styles.card,
              shadows.subtle,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                borderRadius: radii.card,
                padding: spacing.lg,
              },
            ]}
          >
            <View style={[styles.iconBox, { backgroundColor: colors.primaryLight }]}>
              <Icon size={20} color={colors.primary} />
            </View>
            <View style={{ flex: 1, marginLeft: spacing.md }}>
              <View style={styles.cardTop}>
                <Text style={[typography.h3, { color: colors.textPrimary, flex: 1 }]}>
                  {item.title}
                </Text>
                <StatusPill
                  label={item.badge}
                  tone={isPhase2 ? 'neutral' : 'brand'}
                />
              </View>
              <Text style={[typography.caption, { color: colors.textSecondary, marginTop: 4 }]}>
                {item.subtitle}
              </Text>
            </View>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
  },
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
});
