import assert from 'node:assert/strict';
import { REMOTE_CONFIG_DEFAULTS } from "../src/shared";
import {
  computeKeyboardVerticalOffset,
  computeSafeComposerBottomPadding,
} from '../src/design-system/hooks/composerLayoutHelpers';
import {
  darkColors,
  lightColors,
  radii,
  resolveThemeColors,
  spacing,
  typography,
} from '../src/design-system/tokens';
import en from '../src/i18n/locales/en.json';
import { APP_LINKING_CONFIG } from '../src/navigation/linking';
import { getCategoryFallbackIconName } from '../src/design-system/categoryImageFallbackMap';

console.log('--- RUNNING STEP 2 DESIGN SYSTEM & NAVIGATION TESTS ---');

// Category-image icon lookup is centralized and unknown categories use the image fallback.
{
  assert.equal(
    getCategoryFallbackIconName('government-notice'),
    getCategoryFallbackIconName('official_update')
  );
  assert.equal(getCategoryFallbackIconName('unmapped_category'), getCategoryFallbackIconName('image'));
  assert.notEqual(getCategoryFallbackIconName('roads'), getCategoryFallbackIconName('image'));
  console.log('PASS: Category image fallback mapping and unknown-category default verified');
}

// 1. Verify Nextdoor-inspired theme tokens & light/dark resolution
{
  assert.equal(lightColors.primary, '#16834A');
  assert.equal(lightColors.primaryDark, '#0D6538');
  assert.equal(lightColors.primaryLight, '#E6F4EB');
  assert.equal(lightColors.background, '#F6F8F6');
  assert.equal(lightColors.surface, '#FFFFFF');
  assert.equal(lightColors.textPrimary, '#202720');
  assert.equal(lightColors.textSecondary, '#68736B');
  assert.equal(lightColors.border, '#E8ECE8');
  assert.equal(resolveThemeColors(false), lightColors);
  assert.equal(resolveThemeColors(true), darkColors);
  assert.ok(radii.card >= 12 && radii.card <= 16);
  assert.equal(spacing.lg, 16);
  assert.equal(typography.body.fontSize, 16);
  console.log('PASS 1: Design tokens & light/dark resolution valid');
}

// 2. Verify 5-tab navigation + deep linking configuration
{
  const tabs = APP_LINKING_CONFIG.config?.screens?.MainTabs as {
    screens: Record<string, string>;
  };
  assert.deepEqual(Object.keys(tabs.screens), [
    'HomeTab',
    'NewsTab',
    'ExploreTab',
    'MarketplaceTab',
    'ProfileTab',
  ]);
  assert.equal(APP_LINKING_CONFIG.config?.screens?.PostDetail, 'posts/:postId');
  assert.equal(APP_LINKING_CONFIG.config?.screens?.NewsDetail, 'news/:newsId');
  assert.equal(
    APP_LINKING_CONFIG.config?.screens?.CitizenReportDetail,
    'reports/:reportId'
  );
  assert.equal(
    APP_LINKING_CONFIG.config?.screens?.PublicAgencies,
    'public-agencies'
  );
  console.log('PASS 2: 5-tab navigation & deep-linking routes verified');
}

// 3. Verify Remote Config Phase 1 Marketplace gate defaults & i18n coverage
{
  assert.equal(REMOTE_CONFIG_DEFAULTS.marketplace_enabled, false);
  assert.equal(REMOTE_CONFIG_DEFAULTS.groups_enabled, false);
  assert.equal(REMOTE_CONFIG_DEFAULTS.events_enabled, false);
  assert.equal(REMOTE_CONFIG_DEFAULTS.businesses_enabled, false);
  assert.equal(en.tabs.marketplace, 'Marketplace');
  assert.equal(en.marketplace.title, 'Local Marketplace coming soon');
  assert.ok(en.citizenReports.disclaimer.length > 20);
  console.log('PASS 3: Phase 1 Remote Config gate & i18n copy verified');
}

// 4. Verify safe composer insets & keyboard offset above Android navigation bar
{
  assert.equal(
    computeSafeComposerBottomPadding({
      bottomInset: 48,
      basePadding: 8,
      keyboardVisible: false,
    }),
    56
  );
  assert.equal(
    computeSafeComposerBottomPadding({
      bottomInset: 48,
      basePadding: 8,
      keyboardVisible: true,
    }),
    8
  );
  assert.equal(
    computeSafeComposerBottomPadding({
      bottomInset: 0,
      basePadding: 12,
      keyboardVisible: false,
    }),
    12
  );
  assert.equal(computeKeyboardVerticalOffset({ topInset: 32, platformOS: 'android' }), 88);
  assert.equal(computeKeyboardVerticalOffset({ topInset: 44, platformOS: 'ios' }), 88);
  console.log('PASS 4: Safe composer insets & keyboard offsets verified');
}
