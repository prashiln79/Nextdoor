import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import {
  EmptyState,
  FeedFilter,
  LoadingSkeleton,
  OfflineBanner,
  useTheme,
} from '../../design-system';
import { useLocalityStore } from '../../store/localityStore';
import { useUiPrefsStore } from '../../store/uiPrefsStore';

export interface HomeScreenProps {
  onOpenCreate?: () => void;
}

/**
 * Step 2 Home feed shell displaying FeedFilter, offline/skeleton/empty states,
 * and locality context. Step 5 wires live Firestore cursor pagination & News carousel.
 */
export function HomeScreen({ onOpenCreate }: HomeScreenProps): React.JSX.Element {
  const { colors, spacing, typography } = useTheme();
  const { t } = useTranslation();
  const navigation = useNavigation();
  const isOffline = useUiPrefsStore((s) => s.isOffline);
  const activeLocality = useLocalityStore((s) => s.activeLocality);
  const activeFeedFilter = useLocalityStore((s) => s.activeFeedFilter);
  const setActiveFeedFilter = useLocalityStore((s) => s.setActiveFeedFilter);

  const isLoading = false;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {isOffline ? <OfflineBanner message={t('feed.offlineBanner')} /> : null}

      <FeedFilter selected={activeFeedFilter} onSelect={setActiveFeedFilter} />

      <ScrollView
        contentContainerStyle={{
          padding: spacing.lg,
          paddingBottom: spacing.xxxl + 64,
          gap: spacing.md,
        }}
      >
        <View style={styles.sectionHeader}>
          <Text style={[typography.h3, { color: colors.textPrimary }]}>
            {t('feed.todaysNews')} · {activeLocality.name}
          </Text>
          <Text
            onPress={() => navigation.navigate('MainTabs', { screen: 'NewsTab' })}
            style={[typography.label, { color: colors.primary }]}
          >
            {t('feed.seeAll')}
          </Text>
        </View>

        {isLoading ? (
          <LoadingSkeleton count={2} />
        ) : (
          <EmptyState
            title={t('feed.emptyTitle')}
            body={t('feed.emptyBody', { locality: activeLocality.name })}
            actionLabel="Share first update"
            onAction={onOpenCreate ?? (() => navigation.navigate('CreatePost'))}
          />
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
});
