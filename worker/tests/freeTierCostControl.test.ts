import assert from 'node:assert/strict';
import {
  DEFAULT_FREE_TIER_THRESHOLDS,
  ExecutionBudgetTracker,
  acquireCronExecutionLock,
  evaluateCostStatus,
  paginateArray,
} from '../src/lib/freeTierGuard';
import { handleWorkerRequest } from '../src/index';
import type { VerifiedFirebaseUser } from '../src/lib/firebaseAuth';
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
  console.log('--- RUNNING @goa-connect/worker FREE-TIER COST CONTROL TESTS ---');

  // 1. Thresholds & NORMAL / WARNING / CRITICAL status evaluation
  {
    assert.equal(
      evaluateCostStatus({ dailyRequests: 10_000, lastCpuMs: 2 }),
      'NORMAL'
    );
    assert.equal(
      evaluateCostStatus({ dailyRequests: 70_000, lastCpuMs: 2 }),
      'WARNING'
    );
    assert.equal(
      evaluateCostStatus({ dailyRequests: 10_000, lastCpuMs: 7 }),
      'WARNING'
    );
    assert.equal(
      evaluateCostStatus({ dailyRequests: 85_000, lastCpuMs: 2 }),
      'CRITICAL'
    );
    assert.equal(
      evaluateCostStatus({ dailyRequests: 10_000, lastCpuMs: 9 }),
      'CRITICAL'
    );
    console.log('PASS 1: Free-tier request & CPU threshold status evaluation verified');
  }

  // 2. ExecutionBudgetTracker & duplicate cron lock
  {
    const tracker = new ExecutionBudgetTracker(DEFAULT_FREE_TIER_THRESHOLDS, 1000);
    assert.equal(tracker.isCpuApproachingLimit(1005), false);
    assert.equal(tracker.isCpuApproachingLimit(1007), true);

    const kvStore = new Map<string, string>();
    const mockKv = {
      get: async (k: string) => kvStore.get(k) ?? null,
      put: async (k: string, v: string) => {
        kvStore.set(k, v);
      },
    };
    const first = await acquireCronExecutionLock(mockKv, 'cron_lock:test:1', 600);
    const second = await acquireCronExecutionLock(mockKv, 'cron_lock:test:1', 600);
    assert.equal(first, true);
    assert.equal(second, false);
    console.log('PASS 2: Execution CPU budget tracker & duplicate cron lock verified');
  }

  // 3. Pagination bounds & /v1/admin/cms/cost-status + Cache-Control headers
  {
    const items = Array.from({ length: 120 }, (_, i) => ({ id: i + 1 }));
    const page = paginateArray(items, '200', '10');
    assert.equal(page.limit, 50, 'Page size must be capped at maxPageSize=50');
    assert.equal(page.items.length, 50);
    assert.equal(page.total, 120);
    assert.equal(page.hasMore, true);

    const adminUser: VerifiedFirebaseUser = {
      uid: 'admin_1',
      email: 'admin@goaconnect.in',
      phoneNumber: null,
      role: 'admin',
      cmsRole: 'admin',
      accountStatus: 'active',
      verifiedResident: true,
      verifiedLocalityId: 'loc_in_ga_sg_ponda',
      verifiedPublisher: false,
      verifiedBusiness: false,
      isAnonymous: false,
    };

    const costRes = await handleWorkerRequest(
      new Request('https://worker.test/v1/admin/cms/cost-status', {
        method: 'GET',
        headers: { Authorization: 'Bearer fake.jwt.token' },
      }),
      TEST_ENV,
      async () => adminUser
    );
    assert.equal(costRes.status, 200);
    assert.equal(costRes.headers.get('Cache-Control'), 'no-store');
    const costJson = (await costRes.json()) as { plan: string; status: string };
    assert.ok(costJson.plan.includes('Free'));
    assert.equal(costJson.status, 'NORMAL');

    const rolesRes = await handleWorkerRequest(
      new Request('https://worker.test/v1/admin/cms/roles', {
        method: 'GET',
        headers: { Authorization: 'Bearer fake.jwt.token' },
      }),
      TEST_ENV,
      async () => adminUser
    );
    assert.equal(rolesRes.status, 200);
    assert.equal(rolesRes.headers.get('Cache-Control'), 'public, max-age=300');
    console.log('PASS 3: Pagination cap, cost-status endpoint & Cache-Control headers verified');
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
