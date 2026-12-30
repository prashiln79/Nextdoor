import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import {
  Compass,
  Home,
  Newspaper,
  Plus,
  ShoppingBag,
  User,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../ThemeContext';

export interface CustomBottomTabBarProps extends BottomTabBarProps {
  onPressCreate: () => void;
}

const TAB_ICONS: Record<string, typeof Home> = {
  HomeTab: Home,
  NewsTab: Newspaper,
  ExploreTab: Compass,
  MarketplaceTab: ShoppingBag,
  ProfileTab: User,
};

export function BottomTabBar({
  state,
  descriptors,
  navigation,
  onPressCreate,
}: CustomBottomTabBarProps): React.JSX.Element {
  const { colors, shadows, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const bottomPad = Math.max(insets.bottom + spacing.sm, spacing.lg);
  const activeRouteName = state.routes[state.index]?.name;
  const showCreateFab = activeRouteName !== 'NewsTab';

  return (
    <View pointerEvents="box-none" style={styles.host}>
      {/* Floating green Create action button anchored cleanly above bottom bar (hidden on News tab) */}
      {showCreateFab ? (
        <Pressable
          onPress={onPressCreate}
          accessibilityRole="button"
          accessibilityLabel="Create post, question, or local report"
          style={({ pressed }) => [
            styles.createFab,
            shadows.floating,
            {
              bottom: bottomPad + 72,
              right: spacing.lg,
              backgroundColor: pressed ? colors.primaryDark : colors.primary,
            },
          ]}
        >
          <Plus size={26} color={colors.onPrimary} strokeWidth={2.4} />
        </Pressable>
      ) : null}

      {/* Persistent 5-destination bar */}
      <View
        style={[
          styles.bar,
          {
            backgroundColor: colors.surface,
            borderTopColor: colors.border,
            paddingBottom: bottomPad,
            paddingTop: spacing.sm,
          },
        ]}
      >
        {state.routes.map((route, index) => {
          const descriptor = descriptors[route.key];
          const options = descriptor?.options;
          const label =
            typeof options?.tabBarLabel === 'string'
              ? options.tabBarLabel
              : options?.title ?? route.name;
          const isFocused = state.index === index;
          const Icon = TAB_ICONS[route.name] ?? Home;

          const onPress = () => {
            const event = navigation.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });
            if (!isFocused && !event.defaultPrevented) {
              navigation.navigate(route.name);
            }
          };

          return (
            <Pressable
              key={route.key}
              onPress={onPress}
              accessibilityRole="tab"
              accessibilityState={{ selected: isFocused }}
              accessibilityLabel={label}
              style={styles.tabItem}
            >
              <View
                style={[
                  styles.iconIndicator,
                  isFocused ? { backgroundColor: colors.primaryLight } : null,
                ]}
              >
                <Icon
                  size={21}
                  color={isFocused ? colors.primary : colors.textSecondary}
                  strokeWidth={isFocused ? 2.2 : 1.75}
                />
              </View>
              <Text
                style={[
                  typography.caption,
                  {
                    color: isFocused ? colors.primaryDark : colors.textSecondary,
                    fontWeight: isFocused ? '600' : '500',
                    marginTop: 2,
                  },
                ]}
                numberOfLines={1}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  host: {
    position: 'relative',
  },
  bar: {
    flexDirection: 'row',
    borderTopWidth: 1,
    paddingHorizontal: 6,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 52,
  },
  iconIndicator: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
  },
  createFab: {
    position: 'absolute',
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
});
