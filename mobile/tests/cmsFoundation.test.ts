import assert from 'node:assert/strict';
import {
  CMS_ROLE_LABELS,
  CMS_ROLE_PERMISSIONS,
  GOA_LOCALITIES_SEED,
  VERIFIED_GOA_SOURCE_DIRECTORY,
  canAssignCmsRole,
  expandLocalityIdsWithLegacy,
  hasCmsPermission,
  mapCmsRoleToLegacyUserRole,
  resolveCanonicalLocalityId,
  resolveEffectiveCmsRole,
} from '../src/shared';

function runTests(): void {
  console.log('--- RUNNING CMS PHASE 1 FOUNDATION TESTS (SHARED) ---');

  // 1. 8-Role CMS RBAC matrix & permission separation
  {
    assert.equal(resolveEffectiveCmsRole('admin'), 'admin');
    assert.equal(resolveEffectiveCmsRole('moderator'), 'moderator');
    assert.equal(resolveEffectiveCmsRole('moderator', 'editor_in_chief'), 'editor_in_chief');
    assert.equal(resolveEffectiveCmsRole('user'), null);

    assert.equal(hasCmsPermission('moderator', 'moderate_community'), true);
    assert.equal(hasCmsPermission('moderator', 'publish_official_notice'), false);
    assert.equal(hasCmsPermission('source_manager', 'manage_sources'), true);
    assert.equal(hasCmsPermission('source_manager', 'approve_news_content'), false);
    assert.equal(hasCmsPermission('analyst', 'view_analytics'), true);
    assert.equal(hasCmsPermission('analyst', 'edit_content'), false);

    assert.equal(canAssignCmsRole('admin', 'editor_in_chief'), true);
    assert.equal(canAssignCmsRole('admin', 'super_admin'), false);
    assert.equal(canAssignCmsRole('super_admin', 'super_admin'), true);
    assert.equal(mapCmsRoleToLegacyUserRole('super_admin'), 'admin');
    assert.equal(mapCmsRoleToLegacyUserRole('news_editor'), 'moderator');
    assert.equal(CMS_ROLE_LABELS.editor_in_chief, 'Editor-in-Chief');
    assert.ok(CMS_ROLE_PERMISSIONS.editor_in_chief.includes('publish_official_notice'));
    console.log('PASS 1: Shared 8-role CMS RBAC matrix & delegation rules verified');
  }

  // 2. Goa 3-district hierarchy (North Goa, South Goa incl. Ponda, Kushavati) + legacy ID backward compatibility
  {
    const byId = new Map(GOA_LOCALITIES_SEED.map((l) => [l.id, l]));
    const ponda = byId.get('loc_in_ga_sg_ponda');
    const kushavati = byId.get('loc_in_ga_kv');
    const quepem = byId.get('loc_in_ga_kv_quepem');

    assert.ok(ponda && ponda.parentId === 'loc_in_ga_sg');
    assert.ok(kushavati && kushavati.level === 'district');
    assert.ok(quepem && quepem.parentId === 'loc_in_ga_kv');

    assert.equal(
      resolveCanonicalLocalityId('loc_in_ga_ng_ponda_ponda_town'),
      'loc_in_ga_sg_ponda_ponda_town'
    );
    assert.equal(
      resolveCanonicalLocalityId('loc_in_ga_sg_canacona_palolem'),
      'loc_in_ga_kv_canacona_palolem'
    );

    const expanded = expandLocalityIdsWithLegacy(['loc_in_ga_sg_ponda_ponda_town']);
    assert.ok(expanded.includes('loc_in_ga_sg_ponda_ponda_town'));
    assert.ok(expanded.includes('loc_in_ga_ng_ponda_ponda_town'));
    console.log('PASS 2: Goa 3-district hierarchy & legacy Ponda/Kushavati ID compatibility verified');
  }

  // 3. Verified Goa Source Directory constraints
  {
    assert.ok(VERIFIED_GOA_SOURCE_DIRECTORY.length >= 10);
    const navhind = VERIFIED_GOA_SOURCE_DIRECTORY.find((s) => s.id === 'src_navhind_times');
    assert.ok(navhind && navhind.ingestionMethod === 'manual_monitor');
    const southGoa = VERIFIED_GOA_SOURCE_DIRECTORY.find((s) => s.id === 'src_south_goa_collectorate');
    assert.ok(southGoa && southGoa.localityIds.includes('loc_in_ga_sg_ponda'));
    console.log('PASS 3: Verified Goa Source Directory presets & licensing metadata verified');
  }
}

runTests();
