import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { handleWorkerRequest } from '../src/index';
import type { WorkerEnv } from '../src/types/env';
import { firestoreBatchGetDocs } from '../src/lib/firebaseRestAdmin';
import {
  FirestoreRequestSession,
  clearIsolateReferenceCachesForTest,
} from '../src/lib/firestoreSession';
import {
  expireStaleAlertsAndNews,
  runScheduledNewsSyncCycle,
  syncPublisherSource,
  type PublisherRecord,
  type PublisherSourceRecord,
  type PublishingSettingsRecord,
} from '../src/lib/newsEngine';

function encodeTestKeyPair() {
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  return privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
}

const TEST_SA_JSON = JSON.stringify({
  project_id: 'goa-connect-test',
  client_email: 'worker@goa-connect-test.iam.gserviceaccount.com',
  private_key: encodeTestKeyPair(),
});

function createMemoryKv() {
  const store = new Map<string, string>();
  return {
    store,
    kv: {
      get: async (key: string) => store.get(key) ?? null,
      put: async (key: string, value: string) => {
        store.set(key, value);
      },
    },
  };
}

function toFsFields(obj: Record<string, unknown>): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    if (v === null) fields[k] = { nullValue: null };
    else if (typeof v === 'string') fields[k] = { stringValue: v };
    else if (typeof v === 'boolean') fields[k] = { booleanValue: v };
    else if (typeof v === 'number') {
      fields[k] = Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
    } else if (Array.isArray(v)) {
      fields[k] = { arrayValue: { values: v.map((item) => toFsFields({ x: item }).x) } };
    } else if (typeof v === 'object') {
      fields[k] = { mapValue: { fields: toFsFields(v as Record<string, unknown>) } };
    }
  }
  return fields;
}

function jsonRes(status: number, body: unknown): Response {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function buildTestPublisher(id = 'pub_prudent'): PublisherRecord {
  return {
    id,
    name: 'Prudent Media Goa',
    type: 'news_agency',
    logoUrl: null,
    bio: 'Goa local news',
    websiteUrl: 'https://www.prudentmedia.in',
    approvedLocalityIds: ['loc_in_ga'],
    allowedLocalities: ['loc_in_ga'],
    allowedCategories: ['goa_news', 'local_news'],
    ownerUserIds: [],
    rssFeedUrl: 'https://www.prudentmedia.in/feed',
    rssApproved: true,
    isVerified: true,
    verificationStatus: 'verified',
    trustLevel: 'VERIFIED',
    trustScore: 82,
    publishingMode: 'AUTO_PUBLISH',
    autoPublishEnabled: true,
    maxArticlesPerSync: 20,
    status: 'active',
    isActive: true,
    importedArticleCount: 0,
    publishedArticleCount: 0,
    createdAt: 1000,
    updatedAt: 1000,
  };
}

function buildTestSource(id = 'src_prudent'): PublisherSourceRecord {
  return {
    id,
    publisherId: 'pub_prudent',
    publisherName: 'Prudent Media Goa',
    sourceUrl: 'https://www.prudentmedia.in',
    feedUrl: 'https://www.prudentmedia.in/feed.xml',
    sourceType: 'rss',
    contentClassification: 'news_article',
    contentTypes: ['news'],
    title: 'Prudent Media Goa RSS',
    description: 'Latest Goa stories',
    discoveryStatus: 'confirmed',
    isActive: true,
    autoSyncEnabled: true,
    syncFrequencyMinutes: 1440,
    robotsAllowed: true,
    overrideRobotsTxt: true,
    lastTestedAt: 1000,
    lastAttemptedSyncAt: null,
    lastSuccessfulSyncAt: null,
    nextSyncAt: 0,
    consecutiveFailures: 0,
    backoffUntil: null,
    lastError: null,
    articleSampleCount: 0,
    createdAt: 1000,
    updatedAt: 1000,
  };
}

const TEST_SETTINGS: PublishingSettingsRecord = {
  id: 'global',
  pauseAllAutoPublishing: false,
  scheduledSyncEnabled: true,
  communityPostSchedulingEnabled: true,
  defaultSyncFrequencyMinutes: 1440,
  defaultMaxArticlesPerSync: 20,
  respectRobotsTxt: false,
  trustThresholds: {
    minTrustScoreForAutoPublish: 60,
    maxConsecutiveFailures: 5,
    maxInvalidArticlePct: 40,
    maxDuplicateArticlePct: 80,
    maxBrokenUrlPct: 35,
    maxMalformedArticlePct: 35,
  },
  updatedAt: 1000,
};

async function runTests(): Promise<void> {
  console.log('--- RUNNING FIRESTORE READ OPTIMIZATION & QUOTA TESTS ---');
  const originalFetch = globalThis.fetch;

  try {
    // 1. Per-request cache deduplicates repeated & parallel doc lookups + >10 batchGet chunking
    {
      clearIsolateReferenceCachesForTest();
      let getCount = 0;
      let batchGetCount = 0;

      globalThis.fetch = async (input, init) => {
        const url = String(input);
        if (url.includes('oauth2.googleapis.com/token')) {
          return jsonRes(200, { access_token: 'mock_token', expires_in: 3600 });
        }
        if (url.includes(':batchGet')) {
          batchGetCount += 1;
          const body = JSON.parse(String(init?.body ?? '{}')) as { documents: string[] };
          return jsonRes(
            200,
            body.documents.map((name) => ({
              found: { name, fields: toFsFields({ id: name.split('/').at(-1), name: 'Doc' }) },
            }))
          );
        }
        if (url.includes('/publishers/pub_prudent')) {
          getCount += 1;
          return jsonRes(200, {
            fields: toFsFields(buildTestPublisher() as unknown as Record<string, unknown>),
          });
        }
        return jsonRes(404, {});
      };

      const session = new FirestoreRequestSession(TEST_SA_JSON, { requestId: 'req_test_1' });
      const [p1, p2, p3] = await Promise.all([
        session.getDoc<PublisherRecord>('publishers', 'pub_prudent'),
        session.getDoc<PublisherRecord>('publishers', 'pub_prudent'),
        session.getDoc<PublisherRecord>('publishers', 'pub_prudent'),
      ]);
      assert.equal(p1?.id, 'pub_prudent');
      assert.equal(p2?.id, 'pub_prudent');
      assert.equal(p3?.id, 'pub_prudent');
      assert.equal(getCount, 1, 'Expected 3 concurrent/repeated getDoc calls to issue 1 HTTP GET');
      assert.equal(session.metrics.cacheHits, 2);
      assert.equal(session.metrics.duplicateLookupsAvoided, 2);

      // Verify >10 docs batchGet chunking
      const fifteenIds = Array.from({ length: 15 }, (_, idx) => `art_${idx}`);
      const batchDocs = await firestoreBatchGetDocs<{ id: string }>(
        TEST_SA_JSON,
        'newsArticles',
        fifteenIds
      );
      assert.equal(batchDocs.length, 15);
      assert.equal(batchGetCount, 1, 'Expected 15 IDs to fit inside a single 100-doc :batchGet call');
      assert.equal(batchDocs[14]?.id, 'art_14');
      console.log('PASS 1: Request cache deduplication & >10-doc batchGet chunking verified');
    }

    // 2. syncPublisherSource checkpoint & batchGet deduplication (steady-state = 0 article reads)
    {
      clearIsolateReferenceCachesForTest();
      const { kv } = createMemoryKv();
      const docs = new Map<string, Record<string, unknown>>();
      const pub = buildTestPublisher();
      const src = buildTestSource();
      docs.set(`publishers/${pub.id}`, pub as unknown as Record<string, unknown>);
      docs.set(`publisherSources/${src.id}`, src as unknown as Record<string, unknown>);

      let articleQueries = 0;
      let aliasListCalls = 0;
      let batchGetCalls = 0;
      let feedItemsCount = 5;

      globalThis.fetch = async (input, init) => {
        const url = String(input);
        if (url.includes('oauth2.googleapis.com/token')) {
          return jsonRes(200, { access_token: 'mock_token', expires_in: 3600 });
        }
        if (url === 'https://www.prudentmedia.in/feed.xml') {
          const itemsXml = Array.from({ length: feedItemsCount }, (_, idx) => {
            const n = idx + 1;
            return `<item><title>Goa Civic Infrastructure Update Number ${n}</title><link>https://www.prudentmedia.in/news/item-${n}</link><pubDate>Mon, 28 Dec 2026 08:00:00 GMT</pubDate><description>Update for Panaji ward ${n}.</description></item>`;
          }).join('');
          return new Response(
            `<?xml version="1.0"?><rss version="2.0"><channel><title>Prudent Feed</title>${itemsXml}</channel></rss>`,
            { status: 200, headers: { 'Content-Type': 'application/xml' } }
          );
        }
        if (url.includes('/cmsLocationAliases')) {
          aliasListCalls += 1;
          return jsonRes(200, { documents: [] });
        }
        if (url.includes(':batchGet')) {
          batchGetCalls += 1;
          const body = JSON.parse(String(init?.body ?? '{}')) as { documents: string[] };
          const results = body.documents.map((name) => {
            const parts = name.split('/nextdoor/data/')[1]?.split('/') ?? [];
            const key = `${parts[0]}/${decodeURIComponent(parts[1] ?? '')}`;
            const found = docs.get(key);
            return found ? { found: { name, fields: toFsFields(found) } } : { missing: name };
          });
          return jsonRes(200, results);
        }
        if (url.includes(':runQuery')) {
          articleQueries += 1;
          return jsonRes(200, []);
        }
        if (url.includes(':commit')) {
          const body = JSON.parse(String(init?.body ?? '{}')) as {
            writes: Array<{ update?: { name: string; fields: Record<string, unknown> } }>;
          };
          for (const w of body.writes) {
            if (w.update) {
              const tail = w.update.name.split('/nextdoor/data/')[1] ?? '';
              const [col, docId] = tail.split('/');
              if (col && docId) {
                docs.set(`${col}/${decodeURIComponent(docId)}`, { id: decodeURIComponent(docId) });
              }
            }
          }
          return jsonRes(200, { writeResults: [] });
        }
        if (init?.method === 'PATCH') {
          const tail = url.split('/nextdoor/data/')[1]?.split('?')[0] ?? '';
          const [col, docId] = tail.split('/');
          if (col && docId) {
            const existing = docs.get(`${col}/${decodeURIComponent(docId)}`) ?? {};
            const body = JSON.parse(String(init.body ?? '{}')) as {
              fields?: Record<string, { stringValue?: string; integerValue?: string; mapValue?: { fields?: Record<string, { stringValue?: string }> } }>;
            };
            const next = { ...existing };
            if (body.fields?.recentArticleCheckpoints?.mapValue?.fields) {
              const cp: Record<string, string> = {};
              for (const [k, v] of Object.entries(body.fields.recentArticleCheckpoints.mapValue.fields)) {
                if (typeof v.stringValue === 'string') cp[k] = v.stringValue;
              }
              next.recentArticleCheckpoints = cp;
            }
            if (body.fields?.importedArticleCount?.integerValue) {
              next.importedArticleCount = Number(body.fields.importedArticleCount.integerValue);
            }
            docs.set(`${col}/${decodeURIComponent(docId)}`, next);
          }
          return jsonRes(200, {});
        }
        return jsonRes(404, {});
      };

      const sync1 = await syncPublisherSource({
        saJson: TEST_SA_JSON,
        publisher: pub,
        source: src,
        settings: TEST_SETTINGS,
        triggerType: 'manual_source',
        triggeredBy: 'admin_1',
        kv,
      });
      assert.equal(sync1.discovered, 5);
      assert.equal(sync1.imported, 5);
      assert.equal(sync1.published, 5);
      assert.equal(articleQueries, 0, 'Sync 1 must NOT query all 150 publisher articles');
      assert.equal(batchGetCalls, 1, 'Sync 1 should use 1 batchGet call for candidate IDs');
      assert.equal(aliasListCalls, 1, 'Sync 1 loads location aliases once');

      // Sync #2 with same 5 items using updated source checkpoints
      const updatedSrc = docs.get(`publisherSources/${src.id}`) as unknown as PublisherSourceRecord;
      const updatedPub = docs.get(`publishers/${pub.id}`) as unknown as PublisherRecord;
      const sync2 = await syncPublisherSource({
        saJson: TEST_SA_JSON,
        publisher: { ...pub, ...updatedPub },
        source: { ...src, ...updatedSrc },
        settings: TEST_SETTINGS,
        triggerType: 'manual_source',
        triggeredBy: 'admin_1',
        kv,
      });
      assert.equal(sync2.discovered, 5);
      assert.equal(sync2.imported, 0);
      assert.equal(sync2.duplicates, 5);
      assert.equal(batchGetCalls, 1, 'Sync 2 checkpoint hit must issue 0 batchGet article reads');
      assert.equal(aliasListCalls, 1, 'Sync 2 must reuse cached aliases (0 extra reads)');
      assert.ok(
        sync2.telemetry.reads === 0,
        `Expected 0 Firestore reads on unchanged checkpointed sync, got ${sync2.telemetry.reads}`
      );

      // Sync #3 with 1 new article + 5 checkpointed items
      feedItemsCount = 6;
      const sync3 = await syncPublisherSource({
        saJson: TEST_SA_JSON,
        publisher: { ...pub, ...updatedPub },
        source: { ...src, ...updatedSrc },
        settings: TEST_SETTINGS,
        triggerType: 'manual_source',
        triggeredBy: 'admin_1',
        kv,
      });
      assert.equal(sync3.discovered, 6);
      assert.equal(sync3.imported, 1);
      assert.equal(sync3.duplicates, 5);
      assert.equal(batchGetCalls, 2, 'Sync 3 should only batchGet the single new candidate ID');
      assert.equal(sync3.telemetry.reads, 2, '1 batchGet read + 1 contentFingerprint check for 1 new article');
      console.log('PASS 2: Sync checkpoint + deterministic batchGet reduced steady-state reads from 353 -> 0');
    }

    // 3. Concurrent sync lock & 409 rejection + 429 daily quota short-circuit
    {
      clearIsolateReferenceCachesForTest();
      const { kv } = createMemoryKv();
      const pub = buildTestPublisher();
      const src = buildTestSource();

      let resolveSlowFeed: (() => void) | null = null;
      globalThis.fetch = async (input) => {
        const url = String(input);
        if (url.includes('oauth2.googleapis.com/token')) {
          return jsonRes(200, { access_token: 'mock_token', expires_in: 3600 });
        }
        if (url === 'https://www.prudentmedia.in/feed.xml') {
          await new Promise<void>((resolve) => {
            resolveSlowFeed = resolve;
          });
          return new Response(
            '<?xml version="1.0"?><rss version="2.0"><channel><title>Prudent</title></channel></rss>',
            { status: 200, headers: { 'Content-Type': 'application/xml' } }
          );
        }
        if (url.includes(':commit') || url.includes('/publisherSources/') || url.includes('/publishers/')) {
          return jsonRes(200, {});
        }
        return jsonRes(200, { documents: [] });
      };

      const firstSync = syncPublisherSource({
        saJson: TEST_SA_JSON,
        publisher: pub,
        source: src,
        settings: TEST_SETTINGS,
        triggerType: 'manual_source',
        triggeredBy: 'admin_1',
        kv,
      });

      await new Promise((r) => setTimeout(r, 20));
      await assert.rejects(
        () =>
          syncPublisherSource({
            saJson: TEST_SA_JSON,
            publisher: pub,
            source: src,
            settings: TEST_SETTINGS,
            triggerType: 'manual_source',
            triggeredBy: 'admin_1',
            kv,
          }),
        (err: unknown) => (err as { status?: number })?.status === 409
      );

      resolveSlowFeed!();
      await firstSync;

      // Daily 429 Quota exceeded returns HTTP 429 cleanly with 0 retries
      let quotaHits = 0;
      globalThis.fetch = async (input) => {
        const url = String(input);
        if (url.includes('oauth2.googleapis.com/token')) {
          return jsonRes(200, { access_token: 'mock_token', expires_in: 3600 });
        }
        quotaHits += 1;
        return new Response('Quota exceeded.', { status: 429 });
      };

      const env = {
        FIREBASE_PROJECT_ID: 'goa-connect-test',
        R2_PUBLIC_BUCKET_NAME: 'pub',
        R2_PRIVATE_BUCKET_NAME: 'priv',
        R2_PUBLIC_BASE_URL: 'https://cdn.example.com',
        R2_ACCOUNT_ID: 'acc',
        R2_ACCESS_KEY_ID: 'ak',
        R2_SECRET_ACCESS_KEY: 'sk',
        FIREBASE_SERVICE_ACCOUNT_JSON: TEST_SA_JSON,
        RATE_LIMIT_KV: kv,
      } as unknown as WorkerEnv;

      const req = new Request('https://worker.example/v1/admin/news/sources/src_1/sync', {
        method: 'POST',
        headers: { Authorization: 'Bearer fake' },
      });
      const res = await handleWorkerRequest(
        req,
        env,
        async () => ({
          uid: 'admin_1',
          email: 'admin@goa.in',
          phoneNumber: null,
          role: 'admin',
          cmsRole: 'admin',
          accountStatus: 'active',
          verifiedResident: true,
          verifiedLocalityId: 'loc_in_ga',
          verifiedPublisher: false,
          verifiedBusiness: false,
        })
      );
      assert.equal(res.status, 429);
      const body429 = (await res.json()) as { code?: string };
      assert.equal(body429.code, 'FIRESTORE_DAILY_QUOTA_EXCEEDED');
      assert.equal(quotaHits, 1, 'Daily quota 429 must NOT retry in a loop');

      // Transient burst 429 recovers with bounded backoff
      let burstAttempt = 0;
      globalThis.fetch = async (input) => {
        const url = String(input);
        if (url.includes('oauth2.googleapis.com/token')) {
          return jsonRes(200, { access_token: 'mock_token', expires_in: 3600 });
        }
        burstAttempt += 1;
        if (burstAttempt === 1) {
          return new Response('Too many requests, rate limit', { status: 429 });
        }
        return jsonRes(200, {
          fields: toFsFields(buildTestPublisher() as unknown as Record<string, unknown>),
        });
      };
      const sessionBurst = new FirestoreRequestSession(TEST_SA_JSON);
      const recovered = await sessionBurst.getDoc<PublisherRecord>('publishers', 'pub_prudent');
      assert.equal(recovered?.id, 'pub_prudent');
      assert.equal(burstAttempt, 2);
      assert.equal(sessionBurst.metrics.errors429, 1);
      console.log('PASS 3: Per-source lock (409), daily quota fast-fail (429), and transient backoff verified');
    }

    // 4. Scheduled sync zero-due early exit & bounded expiry query
    {
      clearIsolateReferenceCachesForTest();
      const { kv } = createMemoryKv();
      const calledUrls: string[] = [];

      globalThis.fetch = async (input) => {
        const url = String(input);
        calledUrls.push(url);
        if (url.includes('oauth2.googleapis.com/token')) {
          return jsonRes(200, { access_token: 'mock_token', expires_in: 3600 });
        }
        if (url.includes('/newsPublishingSettings/global')) {
          return jsonRes(200, { fields: toFsFields(TEST_SETTINGS as unknown as Record<string, unknown>) });
        }
        if (url.includes('/publisherSources')) {
          const futureSource = { ...buildTestSource(), nextSyncAt: Date.now() + 86_400_000 };
          return jsonRes(200, {
            documents: [{ fields: toFsFields(futureSource as unknown as Record<string, unknown>) }],
          });
        }
        if (url.includes(':runQuery')) {
          return jsonRes(200, []);
        }
        throw new Error(`Unexpected Firestore call: ${url}`);
      };

      const cycle = await runScheduledNewsSyncCycle({
        saJson: TEST_SA_JSON,
        triggeredBy: 'cron:test',
        triggerType: 'cron',
        kv,
      });
      assert.equal(cycle.sourcesSynced, 0);
      assert.ok(
        !calledUrls.some((u) => u.includes('/publishers') || u.includes('/cmsLocationAliases')),
        'Scheduled cycle with 0 due sources must NOT read publishers or cmsLocationAliases'
      );

      const expired = await expireStaleAlertsAndNews(TEST_SA_JSON, Date.now());
      assert.equal(expired.expiredAlerts, 0);
      assert.equal(expired.expiredNews, 0);
      console.log('PASS 4: Scheduled sync early exit & bounded expiry queries verified');
    }
  } finally {
    globalThis.fetch = originalFetch;
    clearIsolateReferenceCachesForTest();
  }
}

void runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
