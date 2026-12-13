import assert from 'node:assert/strict';
import {
  CMS_ROLE_PERMISSIONS,
  VERIFIED_GOA_SOURCE_SEED_LIST,
  assertCmsPermission,
  buildDefaultCmsCategories,
  canAssignCmsRole,
  hasCmsPermission,
  mapCmsRoleToLegacyUserRole,
  resolveEffectiveCmsRoleForUser,
} from '../src/lib/cmsFoundation';
import { extractVerifiedUserFromClaims, type VerifiedFirebaseUser } from '../src/lib/firebaseAuth';
import { handleWorkerRequest } from '../src/index';
import type { WorkerEnv } from '../src/types/env';

const TEST_ENV: WorkerEnv = {
  FIREBASE_PROJECT_ID: 'money-manager-b394e',
  R2_ACCOUNT_ID: 'test-account-id',
  R2_ACCESS_KEY_ID: 'test-access-key',
  R2_SECRET_ACCESS_KEY: 'test-secret-key',
  R2_PUBLIC_BUCKET_NAME: 'goa-connect-media-public',
  R2_PRIVATE_BUCKET_NAME: 'goa-connect-media-private',
  R2_PUBLIC_BASE_URL: 'https://media.goaconnect.app',
  ALLOWED_ORIGINS: 'https://prashiln79.github.io',
};

async function runTests(): Promise<void> {
  console.log('--- RUNNING @goa-connect/worker CMS PHASE 1 TESTS ---');

  // 1. 8-Role RBAC boundaries & claim resolution
  {
    const modUser: VerifiedFirebaseUser = {
      uid: 'staff_mod_1',
      email: 'mod@goaconnect.in',
      phoneNumber: null,
      role: 'moderator',
      cmsRole: 'moderator',
      accountStatus: 'active',
      verifiedResident: true,
      verifiedLocalityId: 'loc_in_ga_sg_ponda',
      verifiedPublisher: false,
      verifiedBusiness: false,
      isAnonymous: false,
    };

    assert.equal(resolveEffectiveCmsRoleForUser(modUser), 'moderator');
    assert.equal(hasCmsPermission('moderator', 'moderate_community'), true);
    assert.equal(hasCmsPermission('moderator', 'publish_official_notice'), false);
    assert.throws(() => assertCmsPermission(modUser, 'publish_official_notice'), /403|lacks required/);

    const srcMgr: VerifiedFirebaseUser = {
      ...modUser,
      uid: 'staff_src_1',
      cmsRole: 'source_manager',
    };
    assert.equal(hasCmsPermission('source_manager', 'manage_sources'), true);
    assert.equal(hasCmsPermission('source_manager', 'approve_news_content'), false);
    assert.throws(() => assertCmsPermission(srcMgr, 'approve_news_content'), /lacks required/);

    assert.equal(canAssignCmsRole('admin', 'news_editor'), true);
    assert.equal(canAssignCmsRole('admin', 'super_admin'), false);
    assert.equal(canAssignCmsRole('super_admin', 'super_admin'), true);
    assert.equal(mapCmsRoleToLegacyUserRole('editor_in_chief'), 'moderator');
    assert.equal(mapCmsRoleToLegacyUserRole('admin'), 'admin');

    const now = Math.floor(Date.now() / 1000);
    const anonSpoof = extractVerifiedUserFromClaims(
      {
        iss: 'https://securetoken.google.com/money-manager-b394e',
        aud: 'money-manager-b394e',
        sub: 'guest_anon',
        exp: now + 3600,
        iat: now - 5,
        role: 'admin',
        cmsRole: 'super_admin',
        firebase: { sign_in_provider: 'anonymous' },
      },
      'money-manager-b394e',
      now
    );
    assert.equal(anonSpoof.isAnonymous, true);
    assert.equal(anonSpoof.role, 'user');
    assert.equal(anonSpoof.cmsRole, null);
    console.log('PASS 1: 8-role CMS RBAC permissions & anonymous downgrade verified');
  }

  // 2. Default Categories, Multilingual support & Verified Goa Source Directory
  {
    const cats = buildDefaultCmsCategories(1700000000000);
    assert.ok(cats.some((c) => c.id === 'cat_govt_notices' && c.requiresHumanVerification));
    assert.ok(cats.some((c) => c.id === 'cat_power_water' && c.localizedNames.kok));

    const pondaDistrictSource = VERIFIED_GOA_SOURCE_SEED_LIST.find(
      (s) => s.id === 'src_south_goa_collectorate'
    );
    assert.ok(pondaDistrictSource, 'Expected South Goa Collectorate covering Ponda');
    assert.ok(pondaDistrictSource.localityIds.includes('loc_in_ga_sg_ponda'));

    const kushavatiSource = VERIFIED_GOA_SOURCE_SEED_LIST.find(
      (s) => s.id === 'src_kushavati_district'
    );
    assert.ok(kushavatiSource && kushavatiSource.localityIds.includes('loc_in_ga_kv'));

    for (const src of VERIFIED_GOA_SOURCE_SEED_LIST) {
      assert.equal(src.feedUrl, null, `Source ${src.name} must not hardcode unverified feedUrl`);
    }
    console.log('PASS 2: CMS categories & Verified Goa Source Directory verified without invented URLs');
  }

  // 3. Worker HTTP /v1/admin/cms/* authorization & SSRF enforcement
  {
    const editorUser: VerifiedFirebaseUser = {
      uid: 'editor_1',
      email: 'editor@goaconnect.in',
      phoneNumber: null,
      role: 'moderator',
      cmsRole: 'news_editor',
      accountStatus: 'active',
      verifiedResident: false,
      verifiedLocalityId: null,
      verifiedPublisher: false,
      verifiedBusiness: false,
      isAnonymous: false,
    };

    const meRes = await handleWorkerRequest(
      new Request('https://worker.test/v1/admin/cms/me', {
        method: 'GET',
        headers: { Authorization: 'Bearer fake.jwt.token' },
      }),
      TEST_ENV,
      async () => editorUser
    );
    assert.equal(meRes.status, 200);
    const meJson = (await meRes.json()) as { cmsRole: string; permissions: string[] };
    assert.equal(meJson.cmsRole, 'news_editor');
    assert.deepEqual(meJson.permissions, [...CMS_ROLE_PERMISSIONS.news_editor]);

    // news_editor lacks manage_sources
    const createSrcDenied = await handleWorkerRequest(
      new Request('https://worker.test/v1/admin/cms/sources', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer fake.jwt.token',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ name: 'Test', websiteUrl: 'https://example.com' }),
      }),
      TEST_ENV,
      async () => editorUser
    );
    assert.equal(createSrcDenied.status, 403);

    // source_manager trying SSRF private IP should fail with 400
    const sourceMgr: VerifiedFirebaseUser = {
      ...editorUser,
      uid: 'srcmgr_1',
      cmsRole: 'source_manager',
    };
    const ssrfRes = await handleWorkerRequest(
      new Request('https://worker.test/v1/admin/cms/sources', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer fake.jwt.token',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: 'Internal SSRF',
          websiteUrl: 'http://127.0.0.1:8080/internal',
        }),
      }),
      TEST_ENV,
      async () => sourceMgr
    );
    assert.equal(ssrfRes.status, 400);
    console.log('PASS 3: Worker /v1/admin/cms/* HTTP RBAC & SSRF guards verified');
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
