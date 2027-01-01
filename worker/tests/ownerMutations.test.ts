import assert from 'node:assert/strict';
import {
  DIRTY_BUSINESSES_KV_KEY,
  DIRTY_MARKETPLACE_KV_KEY,
  handleOwnerMutationRoutes,
  reconcileDirtySnapshots,
} from '../src/lib/ownerMutationRoutes';
import type { D1DatabaseBinding, WorkerEnv } from '../src/types/env';
import type { VerifiedFirebaseUser } from '../src/lib/firebaseAuth';

function createMockEnv(opts?: { failR2Put?: boolean }) {
  const kv = new Map<string, string>();
  const r2 = new Map<string, string>();
  const env = {
    RATE_LIMIT_KV: {
      get: async (k: string) => kv.get(k) ?? null,
      put: async (k: string, v: string) => {
        kv.set(k, v);
      },
      delete: async (k: string) => {
        kv.delete(k);
      },
    },
    R2_PUBLIC: {
      get: async (k: string) => {
        const val = r2.get(k);
        return val ? { text: async () => val } : null;
      },
      put: async (k: string, v: string) => {
        if (opts?.failR2Put) throw new Error('R2 unavailable');
        r2.set(k, String(v));
      },
    },
  } as unknown as WorkerEnv;
  return { env, kv, r2 };
}

function createMockDb() {
  const businesses = new Map<string, string>();
  const listings = new Map<string, string>();
  const db = {
    prepare(sql: string) {
      let args: unknown[] = [];
      const stmt = {
        bind(...values: unknown[]) {
          args = values;
          return stmt;
        },
        async run() {
          if (sql.includes('INSERT INTO businesses')) {
            businesses.set(String(args[0]), String(args[10]));
          } else if (sql.includes('INSERT INTO marketplace_listings')) {
            listings.set(String(args[0]), String(args[7]));
          } else if (sql.includes('DELETE FROM marketplace_listings')) {
            listings.delete(String(args[0]));
          }
          return { success: true };
        },
        async first<T>() {
          if (sql.includes('FROM businesses WHERE id = ?')) {
            const raw = businesses.get(String(args[0]));
            return raw ? ({ data_json: raw } as T) : null;
          }
          if (sql.includes('SELECT id FROM marketplace_listings WHERE id = ?')) {
            return listings.has(String(args[0])) ? ({ id: String(args[0]) } as T) : null;
          }
          if (sql.includes('FROM marketplace_listings WHERE id = ?')) {
            const raw = listings.get(String(args[0]));
            return raw ? ({ data_json: raw } as T) : null;
          }
          return null;
        },
        async all<T>() {
          if (sql.includes('FROM businesses')) {
            const results = Array.from(businesses.values()).map((data_json) => ({ data_json })) as T[];
            return { results, success: true };
          }
          if (sql.includes('FROM marketplace_listings')) {
            const results = Array.from(listings.values()).map((data_json) => ({ data_json })) as T[];
            return { results, success: true };
          }
          return { results: [] as T[], success: true };
        },
      };
      return stmt;
    },
  } as unknown as D1DatabaseBinding;
  return { db, businesses, listings };
}

const ownerUser = {
  uid: 'owner_1',
  role: 'user',
  isAnonymous: false,
  emailVerified: true,
  email: 'owner@example.com',
} as unknown as VerifiedFirebaseUser;
const otherUser: VerifiedFirebaseUser = {
  ...ownerUser,
  uid: 'other_2',
};
const guestUser: VerifiedFirebaseUser = {
  ...ownerUser,
  uid: 'guest_3',
  isAnonymous: true,
};

async function run(): Promise<void> {
  console.log('--- RUNNING PHASE 7 OWNER MUTATION & RECONCILIATION TESTS ---');
  const { env, kv, r2 } = createMockEnv();
  const { db, businesses, listings } = createMockDb();
  const cors = {};

  const call = (method: string, pathname: string, user: VerifiedFirebaseUser, body?: unknown) =>
    handleOwnerMutationRoutes({
      request: new Request(`https://example.com${pathname}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      }),
      env,
      db,
      user,
      pathname,
      corsHeaders: cors,
    });

  // 1. Anonymous guest blocked (403)
  let res = await call('POST', '/v1/community/businesses/sync', guestUser, {
    business: { id: 'b1', name: 'Test Cafe' },
  });
  assert.equal(res?.status, 403);

  // 2. Owner creates business -> forced pending & unverified even if client tries escalation
  res = await call('POST', '/v1/community/businesses/sync', ownerUser, {
    business: { id: 'b1', name: 'Agonda Cafe', status: 'active', isVerified: true },
  });
  assert.equal(res?.status, 200);
  const savedBiz = JSON.parse(businesses.get('b1')!) as Record<string, unknown>;
  assert.equal(savedBiz['status'], 'pending');
  assert.equal(savedBiz['isVerified'], false);
  assert.equal(savedBiz['ownerId'], 'owner_1');
  assert.equal(kv.get(DIRTY_BUSINESSES_KV_KEY), ''); // cleared on successful R2 rebuild

  // 3. Non-owner update rejected (403)
  res = await call('POST', '/v1/community/businesses/sync', otherUser, {
    business: { id: 'b1', name: 'Hijacked Cafe' },
  });
  assert.equal(res?.status, 403);

  // 4. Owner updates own business -> status remains pending (no escalation)
  res = await call('POST', '/v1/community/businesses/sync', ownerUser, {
    business: { id: 'b1', name: 'Agonda Cafe Updated', status: 'active', isVerified: true },
  });
  assert.equal(res?.status, 200);
  assert.equal(JSON.parse(businesses.get('b1')!)['name'], 'Agonda Cafe Updated');
  assert.equal(JSON.parse(businesses.get('b1')!)['status'], 'pending');

  // 5. Invalid payload rejected (400)
  res = await call('POST', '/v1/community/marketplace/sync', ownerUser, {
    listing: { id: 'm1', title: 'Desk', priceInr: -50 },
  });
  assert.equal(res?.status, 400);

  // 6. Marketplace create / non-owner update 403 / owner delete / missing 404
  res = await call('POST', '/v1/community/marketplace/sync', ownerUser, {
    listing: { id: 'm1', title: 'Teak Desk', priceInr: 4500 },
  });
  assert.equal(res?.status, 200);
  assert.equal(listings.has('m1'), true);

  res = await call('POST', '/v1/community/marketplace/sync', otherUser, {
    listing: { id: 'm1', title: 'Stolen Desk', priceInr: 10 },
  });
  assert.equal(res?.status, 403);

  res = await call('DELETE', '/v1/community/marketplace/m1', otherUser);
  assert.equal(res?.status, 403);

  res = await call('DELETE', '/v1/community/marketplace/m1', ownerUser);
  assert.equal(res?.status, 200);
  assert.equal(listings.has('m1'), false);

  res = await call('DELETE', '/v1/community/marketplace/m1', ownerUser);
  assert.equal(res?.status, 404);

  // 7. R2 failure keeps D1 write and leaves dirty flag set for cron reconciliation
  const failR2 = createMockEnv({ failR2Put: true });
  res = await handleOwnerMutationRoutes({
    request: new Request('https://example.com/v1/community/marketplace/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ listing: { id: 'm2', title: 'Chair', priceInr: 900 } }),
    }),
    env: failR2.env,
    db,
    user: ownerUser,
    pathname: '/v1/community/marketplace/sync',
    corsHeaders: cors,
  });
  assert.equal(res?.status, 200);
  const json2 = (await res!.json()) as { snapshotRebuilt: boolean };
  assert.equal(json2.snapshotRebuilt, false);
  assert.ok(failR2.kv.get(DIRTY_MARKETPLACE_KV_KEY));

  // 8. Cron reconciliation rebuilds ONLY dirty snapshots and clears flag
  failR2.env.R2_PUBLIC = env.R2_PUBLIC;
  const recon = await reconcileDirtySnapshots(failR2.env, db);
  assert.equal(recon.businessesRebuilt, false);
  assert.equal(recon.marketplaceRebuilt, true);
  assert.equal(recon.errors.length, 0);
  assert.equal(failR2.kv.get(DIRTY_MARKETPLACE_KV_KEY), '');
  assert.ok(r2.get('snapshots/marketplace-active.json'));

  console.log('PASS: All 8 Phase 7 owner mutation & reconciliation scenarios verified');
}

void run();
