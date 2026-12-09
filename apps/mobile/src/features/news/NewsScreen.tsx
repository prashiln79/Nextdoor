import React, { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Newspaper } from 'lucide-react-native';
import { NEWS_CATEGORIES, type NewsCategory } from '@goa-connect/shared';
import { CategoryChip, EmptyState, useTheme } from '../../design-system';
import { useLocalityStore } from '../../store/localityStore';

function formatCategoryLabel(cat: NewsCategory): string {
  return cat
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export function NewsScreen(): React.JSX.Element {
  const { colors, spacing } = useTheme();
  const activeLocality = useLocalityStore((s) => s.activeLocality);
  const [selectedCategory, setSelectedCategory] = useState<'all' | NewsCategory>('all');

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View
        style={[
          styles.filterBar,
          { backgroundColor: colors.surface, borderBottomColor: colors.border },
        ]}
      >
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{
            paddingHorizontal: spacing.lg,
            paddingVertical: spacing.sm,
            gap: spacing.sm,
          }}
        >
          <CategoryChip
            label="All"
            selected={selectedCategory === 'all'}
            onPress={() => setSelectedCategory('all')}
          />
          {NEWS_CATEGORIES.map((cat) => (
            <CategoryChip
              key={cat}
              label={formatCategoryLabel(cat)}
              selected={selectedCategory === cat}
              onPress={() => setSelectedCategory(cat)}
            />
          ))}
        </ScrollView>
      </View>

      <ScrollView
        contentContainerStyle={{
          padding: spacing.lg,
          paddingBottom: spacing.xxxl + 64,
        }}
      >
        <EmptyState
          title={`Local news for ${activeLocality.name}`}
          body="Verified local news, official updates, and publisher stories will populate here in Step 6."
          icon={<Newspaper size={24} color={colors.primary} />}
        />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  filterBar: {
    borderBottomWidth: 1,
  },
});
