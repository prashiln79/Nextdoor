import assert from 'node:assert/strict';
import type { D1DatabaseBinding, D1PreparedStatementBinding, WorkerEnv } from '../src/types/env';
import {
  countNewsRowsD1,
  getNewsArticleByIdD1,
  listNewsArticlesD1,
  listPublishedNewsD1,
  upsertNewsArticleD1,
  upsertPublishedNewsD1,
} from '../src/lib/newsD1Repository';
import {
  PUBLISHED_NEWS_SNAPSHOT_KEY,
  rebuildPublishedNewsSnapshot,
} from '../src/lib/newsSnapshotCache';

function createMockD1(): D1DatabaseBinding {
  const published = new Map<string, Record<string, unknown>>();
  const articles = new Map<string, Record<string, unknown>>();

  const makeStmt = (sql: string): D1PreparedStatementBinding => {
    let args: unknown[] = [];
    const stmt: D1PreparedStatementBinding = {
      bind(...values: unknown[]) {
        args = values;
        return stmt;
      },
      async run() {
        if (sql.includes('INSERT INTO news_published')) {
          published.set(String(args[0]), {
            id: args[0],
            status: args[1],
            category: args[2],
            locality_id: args[3],
            source_published_at: Number(args[7]),
            expires_at: args[9] === null ? null : Number(args[9]),
            is_withdrawn: Number(args[10]),
            data_json: String(args[13]),
          });
        } else if (sql.includes('INSERT INTO news_articles')) {
          articles.set(String(args[0]), {
            id: args[0],
            publishing_status: args[5],
            imported_at: Number(args[10]),
            data_json: String(args[14]),
          });
        }
        return { success: true, meta: { changes: 1 } };
      },
      async all<T = Record<string, unknown>>() {
        if (sql.includes('FROM news_published')) {
          const nowMs = Number(args[0]);
          const rows = Array.from(published.values())
            .filter(
              (r) =>
                (r.status === 'published' || r.status === 'corrected') &&
                r.is_withdrawn === 0 &&
                (r.expires_at === null || Number(r.expires_at) > nowMs)
            )
            .sort((a, b) => Number(b.source_published_at) - Number(a.source_published_at))
            .map((r) => ({ data_json: r.data_json }) as T);
          return { results: rows, success: true };
        }
        if (sql.includes('FROM news_articles')) {
          const statusFilter = sql.includes('WHERE publishing_status = ?') ? String(args[0]) : null;
          const rows = Array.from(articles.values())
            .filter((r) => !statusFilter || r.publishing_status === statusFilter)
            .sort((a, b) => Number(b.imported_at) - Number(a.imported_at))
            .map((r) => ({ data_json: r.data_json }) as T);
          return { results: rows, success: true };
        }
        return { results: [], success: true };
      },
      async first<T = Record<string, unknown>>() {
        if (sql.includes('COUNT(*) AS cnt FROM news_published')) {
          return { cnt: published.size } as T;
        }
        if (sql.includes('COUNT(*) AS cnt FROM news_articles')) {
          return { cnt: articles.size } as T;
        }
        if (sql.includes('FROM news_articles WHERE id = ?')) {
          const row = articles.get(String(args[0]));
          return row ? ({ data_json: row.data_json } as T) : null;
        }
        return null;
      },
    };
    return stmt;
  };

  return {
    prepare: makeStmt,
    async batch() {
      return [];
    },
    async exec() {
      return { count: 0, duration: 0 };
    },
  };
}

async function main() {
  console.log('--- RUNNING CLOUDFLARE D1 NEWS REPOSITORY TESTS ---');
  const d1 = createMockD1();
  const now = Date.now();

  await upsertPublishedNewsD1(d1, {
    id: 'n_live',
    headline: 'Live Story',
    status: 'published',
    isWithdrawn: false,
    sourcePublishedAt: now - 1000,
    expiresAt: now + 60_000,
  });
  await upsertPublishedNewsD1(d1, {
    id: 'n_expired',
    headline: 'Expired Story',
    status: 'published',
    isWithdrawn: false,
    sourcePublishedAt: now - 5000,
    expiresAt: now - 1000,
  });
  await upsertPublishedNewsD1(d1, {
    id: 'n_withdrawn',
    headline: 'Withdrawn Story',
    status: 'published',
    isWithdrawn: true,
    sourcePublishedAt: now - 500,
  });

  const live = await listPublishedNewsD1(d1, { nowMs: now });
  assert.deepEqual(live.map((x) => x.id), ['n_live']);

  await upsertNewsArticleD1(d1, {
    id: 'a_queued',
    publisherId: 'pub_1',
    publishingStatus: 'queued',
    importedAt: now - 1000,
  });
  await upsertNewsArticleD1(d1, {
    id: 'a_pub',
    publisherId: 'pub_1',
    publishingStatus: 'published',
    importedAt: now,
  });

  const queued = await listNewsArticlesD1(d1, { publishingStatus: 'queued' });
  assert.deepEqual(queued.map((x) => x.id), ['a_queued']);
  const fetched = await getNewsArticleByIdD1(d1, 'a_pub');
  assert.equal(fetched?.id, 'a_pub');

  const counts = await countNewsRowsD1(d1);
  assert.deepEqual(counts, { published: 3, articles: 2 });

  // Verify snapshot rebuild reads from D1 and writes to R2 without touching Firestore
  const r2Store = new Map<string, string>();
  const env = {
    FIREBASE_PROJECT_ID: 'test',
    R2_PUBLIC_BUCKET_NAME: 'pub',
    R2_PRIVATE_BUCKET_NAME: 'priv',
    R2_PUBLIC_BASE_URL: 'https://example.com',
    R2_ACCOUNT_ID: 'acc',
    R2_ACCESS_KEY_ID: 'key',
    R2_SECRET_ACCESS_KEY: 'sec',
    NEWS_DB: d1,
    R2_PUBLIC: {
      delete: async () => undefined,
      list: async () => ({ objects: [], truncated: false }),
      head: async () => null,
      put: async (k: string, v: unknown) => {
        r2Store.set(k, String(v));
        return { key: k, size: String(v).length, etag: 'test' };
      },
    },
  } as unknown as WorkerEnv;

  const snap = await rebuildPublishedNewsSnapshot(env, '');
  assert.equal(snap.count, 1);
  assert.ok(r2Store.has(PUBLISHED_NEWS_SNAPSHOT_KEY));
  console.log('ALL CLOUDFLARE D1 NEWS REPOSITORY TESTS PASSED!');
}

void main();
