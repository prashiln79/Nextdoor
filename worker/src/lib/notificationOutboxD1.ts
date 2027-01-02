import type { D1DatabaseBinding, KVNamespaceBinding, WorkerEnv } from '../types/env';
import type { NotificationQueueJobPayload } from './notifications';

export const HMAC_TIMESTAMP_HEADER = 'x-gc-timestamp';
export const HMAC_NONCE_HEADER = 'x-gc-nonce';
export const HMAC_SIGNATURE_HEADER = 'x-gc-signature';
export const MAX_HMAC_SKEW_MS = 5 * 60_000;
export const DEFAULT_JOB_LEASE_MS = 2 * 60_000;
export const DEFAULT_JOB_MAX_ATTEMPTS = 5;

const seenNonces = new Map<string, number>();

function pruneExpiredNonces(now: number): void {
  if (seenNonces.size < 500) return;
  for (const [key, expiresAt] of seenNonces.entries()) {
    if (expiresAt <= now) seenNonces.delete(key);
  }
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function computeHmacSha256Hex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function buildCanonicalSignatureInput(params: {
  method: string;
  pathname: string;
  timestamp: string;
  nonce: string;
  bodyText: string;
}): string {
  return [
    params.method.toUpperCase(),
    params.pathname,
    params.timestamp,
    params.nonce,
    params.bodyText,
  ].join('\n');
}

export async function verifyNotificationServerHmac(params: {
  request: Request;
  pathname: string;
  bodyText: string;
  secret: string | undefined;
  kv?: KVNamespaceBinding;
  now?: number;
}): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const secret = params.secret?.trim() ?? '';
  if (!secret) {
    return { ok: false, status: 503, error: 'NOTIFICATION_SERVER_SECRET is not configured.' };
  }
  const timestamp = params.request.headers.get(HMAC_TIMESTAMP_HEADER)?.trim() ?? '';
  const nonce = params.request.headers.get(HMAC_NONCE_HEADER)?.trim() ?? '';
  const signature = params.request.headers.get(HMAC_SIGNATURE_HEADER)?.trim().toLowerCase() ?? '';
  if (!timestamp || !nonce || !signature) {
    return { ok: false, status: 401, error: 'Missing HMAC authentication headers.' };
  }
  if (nonce.length < 8 || nonce.length > 128) {
    return { ok: false, status: 401, error: 'Invalid request nonce.' };
  }
  const tsMs = Number(timestamp);
  const now = params.now ?? Date.now();
  if (!Number.isFinite(tsMs) || Math.abs(now - tsMs) > MAX_HMAC_SKEW_MS) {
    return { ok: false, status: 401, error: 'Request timestamp expired or invalid.' };
  }

  const canonical = buildCanonicalSignatureInput({
    method: params.request.method,
    pathname: params.pathname,
    timestamp,
    nonce,
    bodyText: params.bodyText,
  });
  const expected = await computeHmacSha256Hex(secret, canonical);
  if (!timingSafeEqualHex(expected, signature)) {
    return { ok: false, status: 401, error: 'Invalid HMAC signature.' };
  }

  // Replay protection
  pruneExpiredNonces(now);
  if (seenNonces.has(nonce)) {
    return { ok: false, status: 409, error: 'Replayed request nonce rejected.' };
  }
  if (params.kv) {
    const kvKey = `gc_notif_nonce:${nonce}`;
    const exists = await params.kv.get(kvKey).catch(() => null);
    if (exists) {
      return { ok: false, status: 409, error: 'Replayed request nonce rejected.' };
    }
    await params.kv.put(kvKey, '1', { expirationTtl: 600 }).catch(() => undefined);
  }
  seenNonces.set(nonce, now + MAX_HMAC_SKEW_MS * 2);
  return { ok: true };
}

export async function enqueueNotificationJobOutboxD1(
  db: D1DatabaseBinding,
  job: NotificationQueueJobPayload,
  options: { maxAttempts?: number; now?: number } = {}
): Promise<{ id: string; inserted: boolean }> {
  const now = options.now ?? Date.now();
  const idempotencyKey = `${job.dedupeKey}:batch:${job.batchIndex}`;
  const id = `njob_${job.jobId}_${job.batchIndex}`.slice(0, 120);
  const maxAttempts = Math.max(1, Math.min(10, options.maxAttempts ?? DEFAULT_JOB_MAX_ATTEMPTS));
  const res = await db
    .prepare(
      `INSERT OR IGNORE INTO notification_job_outbox (
         id, idempotency_key, status, payload_json, attempts, max_attempts,
         next_run_at, lease_until, lock_owner, last_error, created_at, updated_at
       ) VALUES (?, ?, 'pending', ?, 0, ?, ?, NULL, NULL, NULL, ?, ?)`
    )
    .bind(id, idempotencyKey, JSON.stringify(job), maxAttempts, now, now, now)
    .run();
  const inserted = Number(res.meta?.changes ?? 0) > 0;
  return { id, inserted };
}

export interface ClaimedOutboxJobRow {
  id: string;
  idempotencyKey: string;
  payload: NotificationQueueJobPayload;
  attempts: number;
  maxAttempts: number;
  leaseUntil: number;
}

export async function claimNotificationJobsOutboxD1(
  db: D1DatabaseBinding,
  params: { workerId: string; limit?: number; leaseMs?: number; now?: number }
): Promise<ClaimedOutboxJobRow[]> {
  const now = params.now ?? Date.now();
  const limit = Math.max(1, Math.min(25, Math.floor(params.limit ?? 10)));
  const leaseUntil = now + Math.max(15_000, params.leaseMs ?? DEFAULT_JOB_LEASE_MS);
  const workerId = params.workerId.trim().slice(0, 80) || 'mac-mini';

  // Recover expired leases from crashed/restarted workers
  await db
    .prepare(
      `UPDATE notification_job_outbox
       SET status = 'pending', lease_until = NULL, lock_owner = NULL, updated_at = ?
       WHERE status = 'processing' AND lease_until IS NOT NULL AND lease_until <= ?`
    )
    .bind(now, now)
    .run();

  const candidates = await db
    .prepare(
      `SELECT id, idempotency_key, payload_json, attempts, max_attempts
       FROM notification_job_outbox
       WHERE status = 'pending' AND next_run_at <= ?
       ORDER BY next_run_at ASC, created_at ASC
       LIMIT ?`
    )
    .bind(now, limit)
    .all<{
      id: string;
      idempotency_key: string;
      payload_json: string;
      attempts: number;
      max_attempts: number;
    }>();

  const claimed: ClaimedOutboxJobRow[] = [];
  for (const row of candidates.results ?? []) {
    const upd = await db
      .prepare(
        `UPDATE notification_job_outbox
         SET status = 'processing', attempts = attempts + 1, lease_until = ?, lock_owner = ?, updated_at = ?
         WHERE id = ? AND status = 'pending'`
      )
      .bind(leaseUntil, workerId, now, row.id)
      .run();
    if (Number(upd.meta?.changes ?? 0) === 0) continue;
    try {
      const payload = JSON.parse(row.payload_json) as NotificationQueueJobPayload;
      claimed.push({
        id: row.id,
        idempotencyKey: row.idempotency_key,
        payload,
        attempts: Number(row.attempts) + 1,
        maxAttempts: Number(row.max_attempts),
        leaseUntil,
      });
    } catch {
      await db
        .prepare(
          `UPDATE notification_job_outbox
           SET status = 'dead_letter', last_error = 'Invalid payload JSON', lease_until = NULL, updated_at = ?
           WHERE id = ?`
        )
        .bind(now, row.id)
        .run();
    }
  }
  return claimed;
}

export async function ackNotificationJobOutboxD1(
  db: D1DatabaseBinding,
  jobId: string,
  params: {
    outcome: 'completed' | 'retry' | 'dead_letter';
    error?: string;
    retryDelayMs?: number;
    now?: number;
  }
): Promise<{ status: 'completed' | 'pending' | 'dead_letter' } | null> {
  const now = params.now ?? Date.now();
  const row = await db
    .prepare(`SELECT id, attempts, max_attempts FROM notification_job_outbox WHERE id = ? LIMIT 1`)
    .bind(jobId)
    .first<{ id: string; attempts: number; max_attempts: number }>();
  if (!row) return null;

  const cleanError = params.error ? params.error.slice(0, 500) : null;
  if (params.outcome === 'completed') {
    await db
      .prepare(
        `UPDATE notification_job_outbox
         SET status = 'completed', lease_until = NULL, lock_owner = NULL, last_error = NULL, updated_at = ?
         WHERE id = ?`
      )
      .bind(now, jobId)
      .run();
    return { status: 'completed' };
  }

  const exhausted = params.outcome === 'dead_letter' || Number(row.attempts) >= Number(row.max_attempts);
  if (exhausted) {
    await db
      .prepare(
        `UPDATE notification_job_outbox
         SET status = 'dead_letter', lease_until = NULL, lock_owner = NULL, last_error = ?, updated_at = ?
         WHERE id = ?`
      )
      .bind(cleanError ?? 'Max retry attempts exceeded', now, jobId)
      .run();
    return { status: 'dead_letter' };
  }

  const backoffMs =
    params.retryDelayMs ??
    Math.min(30 * 60_000, 30_000 * Math.pow(2, Math.max(0, Number(row.attempts) - 1)));
  await db
    .prepare(
      `UPDATE notification_job_outbox
       SET status = 'pending', next_run_at = ?, lease_until = NULL, lock_owner = NULL, last_error = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(now + backoffMs, cleanError, now, jobId)
    .run();
  return { status: 'pending' };
}

export async function getNotificationOutboxStatsD1(db: D1DatabaseBinding): Promise<{
  pending: number;
  processing: number;
  completed: number;
  deadLetter: number;
}> {
  const row = await db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM notification_job_outbox WHERE status = 'pending') AS pending,
         (SELECT COUNT(*) FROM notification_job_outbox WHERE status = 'processing') AS processing,
         (SELECT COUNT(*) FROM notification_job_outbox WHERE status = 'completed') AS completed,
         (SELECT COUNT(*) FROM notification_job_outbox WHERE status = 'dead_letter') AS deadLetter`
    )
    .first<{ pending: number; processing: number; completed: number; deadLetter: number }>();
  return {
    pending: Number(row?.pending ?? 0),
    processing: Number(row?.processing ?? 0),
    completed: Number(row?.completed ?? 0),
    deadLetter: Number(row?.deadLetter ?? 0),
  };
}

export async function handleInternalNotificationRoutes(params: {
  request: Request;
  env: WorkerEnv;
  pathname: string;
  respond: (status: number, body: unknown) => Response;
}): Promise<Response | null> {
  const { request, env, pathname, respond } = params;
  if (!pathname.startsWith('/v1/internal/notifications/')) {
    return null;
  }

  const bodyText = request.method === 'GET' ? '' : await request.text();
  const auth = await verifyNotificationServerHmac({
    request,
    pathname,
    bodyText,
    secret: env.NOTIFICATION_SERVER_SECRET,
    kv: env.RATE_LIMIT_KV,
  });
  if (!auth.ok) {
    return respond(auth.status, { error: auth.error });
  }

  const db = env.NEWS_DB;
  if (!db) {
    return respond(503, { error: 'NEWS_DB D1 binding is not configured.' });
  }

  if (request.method === 'GET' && pathname === '/v1/internal/notifications/health') {
    const stats = await getNotificationOutboxStatsD1(db);
    return respond(200, {
      ok: true,
      dispatchMode: env.NOTIFICATION_DISPATCH_MODE ?? 'inline',
      outbox: stats,
    });
  }

  if (request.method === 'POST' && pathname === '/v1/internal/notifications/jobs/claim') {
    const body = (bodyText ? JSON.parse(bodyText) : {}) as {
      workerId?: string;
      limit?: number;
      leaseMs?: number;
    };
    const jobs = await claimNotificationJobsOutboxD1(db, {
      workerId: String(body.workerId ?? 'mac-mini'),
      limit: Number(body.limit ?? 10),
      leaseMs: body.leaseMs ? Number(body.leaseMs) : undefined,
    });
    return respond(200, { ok: true, count: jobs.length, jobs });
  }

  const ackMatch = /^\/v1\/internal\/notifications\/jobs\/([^/]+)\/ack$/.exec(pathname);
  if (ackMatch && request.method === 'POST') {
    const jobId = decodeURIComponent(ackMatch[1]!);
    const body = (bodyText ? JSON.parse(bodyText) : {}) as {
      outcome?: 'completed' | 'retry' | 'dead_letter';
      error?: string;
      retryDelayMs?: number;
    };
    if (
      body.outcome !== 'completed' &&
      body.outcome !== 'retry' &&
      body.outcome !== 'dead_letter'
    ) {
      return respond(400, { error: 'outcome must be completed, retry, or dead_letter.' });
    }
    const result = await ackNotificationJobOutboxD1(db, jobId, {
      outcome: body.outcome,
      error: body.error,
      retryDelayMs: body.retryDelayMs,
    });
    if (!result) {
      return respond(404, { error: `Notification job ${jobId} not found.` });
    }
    return respond(200, { ok: true, jobId, status: result.status });
  }

  return respond(404, { error: 'Unknown internal notification endpoint.' });
}
