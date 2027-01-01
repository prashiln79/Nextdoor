import type { D1DatabaseBinding, WorkerEnv } from '../types/env';

export const POSTS_SNAPSHOT_R2_KEY = 'snapshots/posts-recent.json';

function safeParse<T>(raw: string): T | null {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function upsertCommunityPostD1(
  db: D1DatabaseBinding,
  post: Record<string, unknown>
): Promise<void> {
  const id = String(post['id'] ?? '').trim();
  if (!id) return;
  const eng = (post['engagement'] ?? {}) as Record<string, unknown>;
  await db
    .prepare(
      `INSERT INTO community_posts (
         id, author_id, type, locality_id, visibility, moderation_status,
         like_count, comment_count, bookmark_count, created_at, updated_at, data_json
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         author_id = excluded.author_id,
         type = excluded.type,
         locality_id = excluded.locality_id,
         visibility = excluded.visibility,
         moderation_status = excluded.moderation_status,
         like_count = excluded.like_count,
         comment_count = excluded.comment_count,
         bookmark_count = excluded.bookmark_count,
         updated_at = excluded.updated_at,
         data_json = excluded.data_json`
    )
    .bind(
      id,
      String(post['authorId'] ?? '').trim(),
      String(post['type'] ?? 'text').trim(),
      String(post['localityId'] ?? 'loc_in_ga').trim() || 'loc_in_ga',
      String(post['visibility'] ?? 'locality').trim(),
      String(post['moderationStatus'] ?? 'active').trim(),
      Number(eng['likeCount'] ?? 0) || 0,
      Number(eng['commentCount'] ?? 0) || 0,
      Number(eng['bookmarkCount'] ?? 0) || 0,
      Number(post['createdAt'] ?? Date.now()) || Date.now(),
      Number(post['updatedAt'] ?? Date.now()) || Date.now(),
      JSON.stringify(post)
    )
    .run();
}

async function safeCount(db: D1DatabaseBinding, sql: string): Promise<number> {
  try {
    const row = await db.prepare(sql).first<{ cnt: number }>();
    return Number(row?.cnt ?? 0);
  } catch {
    return 0;
  }
}

export async function countPhase6D1(db: D1DatabaseBinding) {
  const [postsTotal, postsActive, comments, likes, bookmarks, follows] = await Promise.all([
    safeCount(db, `SELECT COUNT(*) AS cnt FROM community_posts`),
    safeCount(db, `SELECT COUNT(*) AS cnt FROM community_posts WHERE moderation_status = 'active'`),
    safeCount(db, `SELECT COUNT(*) AS cnt FROM community_comments`),
    safeCount(db, `SELECT COUNT(*) AS cnt FROM community_likes`),
    safeCount(db, `SELECT COUNT(*) AS cnt FROM community_bookmarks`),
    safeCount(db, `SELECT COUNT(*) AS cnt FROM community_follows`),
  ]);
  return { postsTotal, postsActive, comments, likes, bookmarks, follows };
}

export async function rebuildPostsSnapshotR2(
  env: WorkerEnv,
  db: D1DatabaseBinding
): Promise<{ key: string; count: number; updatedAt: number; payload: string; etag: string }> {
  const res = await db
    .prepare(
      `SELECT data_json FROM community_posts
       WHERE moderation_status = 'active'
       ORDER BY created_at DESC LIMIT 200`
    )
    .all<{ data_json: string }>();
  const items = (res.results ?? [])
    .map((r) => safeParse<Record<string, unknown>>(r.data_json))
    .filter((v): v is Record<string, unknown> => Boolean(v));
  const updatedAt = Date.now();
  const payload = JSON.stringify({
    version: 1,
    source: 'd1',
    updatedAt,
    count: items.length,
    items,
  });
  const etag = `W/"posts-${updatedAt}-${items.length}"`;
  if (env.R2_PUBLIC?.put) {
    await env.R2_PUBLIC.put(POSTS_SNAPSHOT_R2_KEY, payload, {
      httpMetadata: {
        contentType: 'application/json; charset=utf-8',
        cacheControl: 'public, max-age=60',
      },
    });
  }
  return { key: POSTS_SNAPSHOT_R2_KEY, count: items.length, updatedAt, payload, etag };
}
