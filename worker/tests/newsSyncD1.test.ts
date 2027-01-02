import assert from 'node:assert/strict';
import {
  DEFAULT_PUBLISHING_SETTINGS,
  syncPublisherSource,
  type PublisherRecord,
  type PublisherSourceRecord,
} from '../src/lib/newsEngine';
import type { D1DatabaseBinding } from '../src/types/env';

function createMockNewsD1(opts?: { failOnInsertArticle?: boolean; failOnInsertLog?: boolean }) {
  const tables = {
    news_articles: new Map<string, string>(),
    news_published: new Map<string, string>(),
    news_sources: new Map<string, string>(),
    news_publishers: new Map<string, string>(),
    news_fetch_logs: new Map<string, string>(),
  };

  const db = {
    prepare(sql: string) {
      let args: unknown[] = [];
      const stmt = {
        bind(...values: unknown[]) {
          args = values;
          return stmt;
        },
        async run() {
          if (sql.includes('INSERT INTO news_articles')) {
            if (opts?.failOnInsertArticle) throw new Error('D1 write failed: news_articles');
            tables.news_articles.set(String(args[0]), String(args[14]));
          } else if (sql.includes('INSERT INTO news_published')) {
            tables.news_published.set(String(args[0]), String(args[13]));
          } else if (sql.includes('INSERT INTO news_sources')) {
            tables.news_sources.set(String(args[0]), String(args[9]));
          } else if (sql.includes('INSERT INTO news_publishers')) {
            tables.news_publishers.set(String(args[0]), String(args[5]));
          } else if (sql.includes('INSERT INTO news_fetch_logs')) {
            if (opts?.failOnInsertLog) throw new Error('D1 write failed: news_fetch_logs');
            tables.news_fetch_logs.set(String(args[0]), String(args[5]));
          }
          return { success: true };
        },
        async first<T>() {
          if (sql.includes('FROM news_sources WHERE id = ?')) {
            const raw = tables.news_sources.get(String(args[0]));
            return (raw ? { data_json: raw } : null) as T | null;
          }
          if (sql.includes('FROM news_publishers WHERE id = ?')) {
            const raw = tables.news_publishers.get(String(args[0]));
            return (raw ? { data_json: raw } : null) as T | null;
          }
          return null;
        },
        async all<T>() {
          if (sql.includes('FROM news_articles WHERE id IN')) {
            const results = args
              .map((id) => {
                const raw = tables.news_articles.get(String(id));
                return raw ? { id: String(id), data_json: raw } : null;
              })
              .filter(Boolean);
            return { results: results as T[] };
          }
          if (sql.includes('FROM news_articles') && sql.includes('WHERE publisher_id = ?')) {
            const pubId = String(args[0]);
            const results = Array.from(tables.news_articles.values())
              .filter((raw) => {
                try {
                  return JSON.parse(raw).publisherId === pubId;
                } catch {
                  return false;
                }
              })
              .map((data_json) => ({ data_json }));
            return { results: results as T[] };
          }
          return { results: [] as T[] };
        },
      };
      return stmt;
    },
  } as unknown as D1DatabaseBinding;

  return { db, tables };
}

function makePublisher(): PublisherRecord {
  return {
    id: 'pub_test',
    name: 'Goa Test Herald',
    type: 'news_media',
    status: 'approved',
    isActive: true,
    isVerified: true,
    verificationStatus: 'verified',
    autoPublishEnabled: true,
    publishingMode: 'AUTO_PUBLISH',
    allowedCategories: ['goa_news', 'local_news'],
    allowedLocalities: ['loc_in_ga'],
    importedArticleCount: 0,
    publishedArticleCount: 0,
    trustScore: 90,
    createdAt: Date.now() - 86_400_000,
    updatedAt: Date.now() - 86_400_000,
  } as unknown as PublisherRecord;
}

function makeSource(checkpoints?: Record<string, string>): PublisherSourceRecord {
  return {
    id: 'src_test_rss',
    publisherId: 'pub_test',
    sourceType: 'rss',
    feedUrl: 'https://example.com/goa-news.xml',
    contentClassification: 'news',
    isActive: true,
    autoSyncEnabled: true,
    syncFrequencyMinutes: 30,
    consecutiveFailures: 0,
    articleSampleCount: 0,
    recentArticleCheckpoints: checkpoints ?? {},
    discoveryStatus: 'confirmed',
    overrideRobotsTxt: true,
    createdAt: Date.now() - 86_400_000,
    updatedAt: Date.now() - 86_400_000,
  } as unknown as PublisherSourceRecord;
}

const SAMPLE_RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Goa Test Herald</title>
    <description>Latest Goa updates</description>
    <item>
      <title>Panaji riverfront walkway opens for morning visitors</title>
      <link>https://example.com/articles/panaji-riverfront-walkway</link>
      <description>The newly upgraded Panaji promenade in North Goa welcomes residents.</description>
      <pubDate>${new Date().toUTCString()}</pubDate>
      <guid>panaji-riverfront-1</guid>
    </item>
  </channel>
</rss>`;

async function run() {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('firestore.googleapis.com')) {
      throw new Error(`Unexpected Firestore request during D1 news sync: ${url}`);
    }
    return new Response(SAMPLE_RSS, {
      status: 200,
      headers: { 'content-type': 'application/rss+xml; charset=utf-8' },
    });
  }) as typeof fetch;

  try {
    // 1. Successful sync writes to D1 with zero Firestore calls
    const mock1 = createMockNewsD1();
    const res1 = await syncPublisherSource({
      saJson: '{}',
      publisher: makePublisher(),
      source: makeSource(),
      settings: { ...DEFAULT_PUBLISHING_SETTINGS, pauseAllAutoPublishing: false, respectRobotsTxt: false },
      triggerType: 'manual_source',
      triggeredBy: 'admin_test',
      skipLock: true,
      d1: mock1.db,
    });
    assert.equal(res1.errors.length, 0, `expected 0 errors, got: ${res1.errors.join('; ')}`);
    assert.equal(res1.discovered, 1);
    assert.equal(res1.imported, 1);
    assert.equal(mock1.tables.news_articles.size, 1);
    assert.equal(mock1.tables.news_sources.size, 1);
    assert.equal(mock1.tables.news_publishers.size, 1);
    assert.equal(mock1.tables.news_fetch_logs.size, 1);
    assert.equal(res1.telemetry.reads, 0, 'expected 0 Firestore reads');
    assert.equal(res1.telemetry.writes, 0, 'expected 0 Firestore writes');
    console.log('PASS 1: Successful D1 sync (0 Firestore reads/writes)');

    // 2. Duplicate article skipped on second sync using updated D1 source checkpoint
    const savedSource = JSON.parse(Array.from(mock1.tables.news_sources.values())[0]!) as PublisherSourceRecord;
    const res2 = await syncPublisherSource({
      saJson: '{}',
      publisher: makePublisher(),
      source: savedSource,
      settings: { ...DEFAULT_PUBLISHING_SETTINGS, pauseAllAutoPublishing: false, respectRobotsTxt: false },
      triggerType: 'manual_source',
      triggeredBy: 'admin_test',
      skipLock: true,
      d1: mock1.db,
    });
    assert.equal(res2.errors.length, 0);
    assert.equal(res2.imported, 0);
    assert.equal(res2.duplicates, 1);
    assert.equal(mock1.tables.news_articles.size, 1);
    assert.equal(mock1.tables.news_fetch_logs.size, 2);
    console.log('PASS 2: Duplicate article skipped via D1 checkpoint');

    // 3. Duplicate article skipped via D1 news_articles table even without checkpoint
    const res3 = await syncPublisherSource({
      saJson: '{}',
      publisher: makePublisher(),
      source: makeSource({}),
      settings: { ...DEFAULT_PUBLISHING_SETTINGS, pauseAllAutoPublishing: false, respectRobotsTxt: false },
      triggerType: 'manual_source',
      triggeredBy: 'admin_test',
      skipLock: true,
      d1: mock1.db,
    });
    assert.equal(res3.errors.length, 0);
    assert.equal(res3.imported, 0);
    assert.equal(res3.duplicates, 1);
    console.log('PASS 3: Duplicate article skipped via D1 lookup');

    // 4. D1 article write error is recorded and surfaced (not silently reported as success)
    const mockFailArt = createMockNewsD1({ failOnInsertArticle: true });
    const res4 = await syncPublisherSource({
      saJson: '{}',
      publisher: makePublisher(),
      source: makeSource(),
      settings: { ...DEFAULT_PUBLISHING_SETTINGS, pauseAllAutoPublishing: false, respectRobotsTxt: false },
      triggerType: 'manual_source',
      triggeredBy: 'admin_test',
      skipLock: true,
      d1: mockFailArt.db,
    });
    assert.ok(
      res4.errors.some((e) => e.includes('D1 write failed: news_articles')),
      `expected D1 write error, got: ${JSON.stringify(res4.errors)}`
    );
    console.log('PASS 4: D1 article write error surfaced cleanly');

    // 5. D1 fetch log write error throws cleanly instead of silently succeeding
    const mockFailLog = createMockNewsD1({ failOnInsertLog: true });
    await assert.rejects(
      () =>
        syncPublisherSource({
          saJson: '{}',
          publisher: makePublisher(),
          source: makeSource(),
          settings: { ...DEFAULT_PUBLISHING_SETTINGS, pauseAllAutoPublishing: false, respectRobotsTxt: false },
          triggerType: 'manual_source',
          triggeredBy: 'admin_test',
          skipLock: true,
          d1: mockFailLog.db,
        }),
      /D1 write failed: news_fetch_logs/
    );
    console.log('PASS 5: D1 fetch log write error throws cleanly');

    console.log('\nAll 5 D1 news sync tests PASSED.');
  } finally {
    globalThis.fetch = originalFetch;
  }
}

run().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
