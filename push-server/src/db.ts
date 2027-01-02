import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { LocalJobRow, NotificationJobPayload } from './types.js';

export interface DbQueueStats {
  pendingJobs: number;
  processingJobs: number;
  completedJobs: number;
  deadLetterJobs: number;
  successfulDeliveries: number;
  failedDeliveries: number;
  totalRetries: number;
  lastSuccessfulDeliveryAt: number | null;
  recentExpoErrorCount: number;
}

export class PushQueueDb {
  private readonly db: DatabaseSync;

  constructor(dbPath: string) {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS notification_jobs (
        id TEXT PRIMARY KEY,
        idempotency_key TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL DEFAULT 'pending',
        payload_json TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        max_attempts INTEGER NOT NULL DEFAULT 5,
        next_run_at INTEGER NOT NULL,
        locked_at INTEGER,
        lock_owner TEXT,
        last_error TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_jobs_status_next
        ON notification_jobs (status, next_run_at);

      CREATE TABLE IF NOT EXISTS notification_deliveries (
        id TEXT PRIMARY KEY,
        job_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        device_id TEXT NOT NULL,
        token_hash TEXT NOT NULL,
        status TEXT NOT NULL,
        ticket_id TEXT,
        receipt_status TEXT NOT NULL DEFAULT 'none',
        error TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_deliveries_ticket
        ON notification_deliveries (receipt_status, ticket_id);

      CREATE TABLE IF NOT EXISTS notification_attempts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_id TEXT NOT NULL,
        attempt_no INTEGER NOT NULL,
        outcome TEXT NOT NULL,
        error TEXT,
        duration_ms INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS notification_dead_letters (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_id TEXT NOT NULL,
        idempotency_key TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        reason TEXT NOT NULL,
        attempts INTEGER NOT NULL,
        failed_at INTEGER NOT NULL
      );
    `);
  }

  close(): void {
    this.db.close();
  }

  /**
   * On startup after crash/restart, return any interrupted processing jobs to pending.
   */
  recoverInterruptedJobs(now = Date.now()): number {
    const res = this.db
      .prepare(
        `UPDATE notification_jobs
         SET status = 'pending', locked_at = NULL, lock_owner = NULL, updated_at = ?
         WHERE status = 'processing'`
      )
      .run(now);
    return Number(res.changes ?? 0);
  }

  enqueueJob(params: {
    id: string;
    idempotencyKey: string;
    payload: NotificationJobPayload;
    maxAttempts?: number;
    now?: number;
  }): { inserted: boolean } {
    const now = params.now ?? Date.now();
    const res = this.db
      .prepare(
        `INSERT OR IGNORE INTO notification_jobs (
           id, idempotency_key, status, payload_json, attempts, max_attempts,
           next_run_at, locked_at, lock_owner, last_error, created_at, updated_at
         ) VALUES (?, ?, 'pending', ?, 0, ?, ?, NULL, NULL, NULL, ?, ?)`
      )
      .run(
        params.id,
        params.idempotencyKey,
        JSON.stringify(params.payload),
        params.maxAttempts ?? 5,
        now,
        now,
        now
      );
    return { inserted: Number(res.changes ?? 0) > 0 };
  }

  /**
   * Atomically claims due pending jobs using SQLite IMMEDIATE transaction.
   */
  claimJobs(params: { owner: string; limit: number; now?: number }): LocalJobRow[] {
    const now = params.now ?? Date.now();
    const limit = Math.max(1, Math.min(50, Math.floor(params.limit)));
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const candidates = this.db
        .prepare(
          `SELECT * FROM notification_jobs
           WHERE status = 'pending' AND next_run_at <= ?
           ORDER BY next_run_at ASC, created_at ASC
           LIMIT ?`
        )
        .all(now, limit) as unknown as LocalJobRow[];

      const claimed: LocalJobRow[] = [];
      const updateStmt = this.db.prepare(
        `UPDATE notification_jobs
         SET status = 'processing', attempts = attempts + 1, locked_at = ?, lock_owner = ?, updated_at = ?
         WHERE id = ? AND status = 'pending'`
      );
      for (const row of candidates) {
        const res = updateStmt.run(now, params.owner, now, row.id);
        if (Number(res.changes ?? 0) === 1) {
          claimed.push({
            ...row,
            status: 'processing',
            attempts: Number(row.attempts) + 1,
            locked_at: now,
            lock_owner: params.owner,
            updated_at: now,
          });
        }
      }
      this.db.exec('COMMIT;');
      return claimed;
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  recordAttempt(params: {
    jobId: string;
    attemptNo: number;
    outcome: 'completed' | 'retry' | 'dead_letter' | 'ambiguous_hold';
    error?: string | null;
    durationMs: number;
    now?: number;
  }): void {
    const now = params.now ?? Date.now();
    this.db
      .prepare(
        `INSERT INTO notification_attempts (job_id, attempt_no, outcome, error, duration_ms, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        params.jobId,
        params.attemptNo,
        params.outcome,
        params.error ? params.error.slice(0, 500) : null,
        Math.max(0, Math.round(params.durationMs)),
        now
      );
  }

  markCompleted(jobId: string, now = Date.now()): void {
    this.db
      .prepare(
        `UPDATE notification_jobs
         SET status = 'completed', locked_at = NULL, lock_owner = NULL, last_error = NULL, updated_at = ?
         WHERE id = ?`
      )
      .run(now, jobId);
  }

  markRetryOrDeadLetter(params: {
    jobId: string;
    reason: string;
    forceDeadLetter?: boolean;
    retryDelayMs?: number;
    now?: number;
  }): 'retry' | 'dead_letter' {
    const now = params.now ?? Date.now();
    const row = this.db
      .prepare(`SELECT * FROM notification_jobs WHERE id = ? LIMIT 1`)
      .get(params.jobId) as unknown as LocalJobRow | undefined;
    if (!row) return 'dead_letter';

    const cleanReason = params.reason.slice(0, 500);
    if (params.forceDeadLetter || Number(row.attempts) >= Number(row.max_attempts)) {
      this.db.exec('BEGIN IMMEDIATE;');
      try {
        this.db
          .prepare(
            `UPDATE notification_jobs
             SET status = 'dead_letter', locked_at = NULL, lock_owner = NULL, last_error = ?, updated_at = ?
             WHERE id = ?`
          )
          .run(cleanReason, now, row.id);
        this.db
          .prepare(
            `INSERT INTO notification_dead_letters (job_id, idempotency_key, payload_json, reason, attempts, failed_at)
             VALUES (?, ?, ?, ?, ?, ?)`
          )
          .run(row.id, row.idempotency_key, row.payload_json, cleanReason, Number(row.attempts), now);
        this.db.exec('COMMIT;');
      } catch (err) {
        this.db.exec('ROLLBACK;');
        throw err;
      }
      return 'dead_letter';
    }

    const backoffMs =
      params.retryDelayMs ??
      Math.min(30 * 60_000, 30_000 * Math.pow(2, Math.max(0, Number(row.attempts) - 1)));
    this.db
      .prepare(
        `UPDATE notification_jobs
         SET status = 'pending', next_run_at = ?, locked_at = NULL, lock_owner = NULL, last_error = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(now + backoffMs, cleanReason, now, row.id);
    return 'retry';
  }

  recordDelivery(params: {
    id: string;
    jobId: string;
    userId: string;
    deviceId: string;
    tokenHash: string;
    status: 'sent' | 'failed' | 'invalid_token' | 'ambiguous';
    ticketId?: string | null;
    receiptStatus?: 'none' | 'pending' | 'ok' | 'error';
    error?: string | null;
    now?: number;
  }): void {
    const now = params.now ?? Date.now();
    this.db
      .prepare(
        `INSERT INTO notification_deliveries (
           id, job_id, user_id, device_id, token_hash, status, ticket_id, receipt_status, error, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           status = excluded.status,
           ticket_id = COALESCE(excluded.ticket_id, notification_deliveries.ticket_id),
           receipt_status = excluded.receipt_status,
           error = excluded.error,
           updated_at = excluded.updated_at`
      )
      .run(
        params.id,
        params.jobId,
        params.userId,
        params.deviceId,
        params.tokenHash,
        params.status,
        params.ticketId ?? null,
        params.receiptStatus ?? 'none',
        params.error ? params.error.slice(0, 400) : null,
        now,
        now
      );
  }

  hasDelivery(id: string): boolean {
    const row = this.db
      .prepare(`SELECT id FROM notification_deliveries WHERE id = ? AND status IN ('sent', 'ambiguous') LIMIT 1`)
      .get(id);
    return Boolean(row);
  }

  listPendingReceiptDeliveries(limit = 200): Array<{
    id: string;
    device_id: string;
    token_hash: string;
    ticket_id: string;
  }> {
    return this.db
      .prepare(
        `SELECT id, device_id, token_hash, ticket_id
         FROM notification_deliveries
         WHERE receipt_status = 'pending' AND ticket_id IS NOT NULL
         ORDER BY created_at ASC
         LIMIT ?`
      )
      .all(limit) as unknown as Array<{
      id: string;
      device_id: string;
      token_hash: string;
      ticket_id: string;
    }>;
  }

  updateReceiptStatus(params: {
    id: string;
    receiptStatus: 'ok' | 'error';
    status?: 'sent' | 'failed' | 'invalid_token';
    error?: string | null;
    now?: number;
  }): void {
    const now = params.now ?? Date.now();
    this.db
      .prepare(
        `UPDATE notification_deliveries
         SET receipt_status = ?, status = COALESCE(?, status), error = COALESCE(?, error), updated_at = ?
         WHERE id = ?`
      )
      .run(params.receiptStatus, params.status ?? null, params.error ?? null, now, params.id);
  }

  getStats(): DbQueueStats {
    const counts = this.db
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM notification_jobs WHERE status = 'pending') AS pendingJobs,
           (SELECT COUNT(*) FROM notification_jobs WHERE status = 'processing') AS processingJobs,
           (SELECT COUNT(*) FROM notification_jobs WHERE status = 'completed') AS completedJobs,
           (SELECT COUNT(*) FROM notification_dead_letters) AS deadLetterJobs,
           (SELECT COUNT(*) FROM notification_deliveries WHERE status = 'sent') AS successfulDeliveries,
           (SELECT COUNT(*) FROM notification_deliveries WHERE status IN ('failed', 'invalid_token')) AS failedDeliveries,
           (SELECT COUNT(*) FROM notification_attempts WHERE outcome = 'retry') AS totalRetries,
           (SELECT MAX(updated_at) FROM notification_deliveries WHERE status = 'sent') AS lastSuccessfulDeliveryAt,
           (SELECT COUNT(*) FROM notification_deliveries WHERE status IN ('failed', 'invalid_token') AND updated_at >= ?) AS recentExpoErrorCount`
      )
      .get(Date.now() - 24 * 60 * 60_000) as unknown as Record<string, number | null>;

    return {
      pendingJobs: Number(counts?.pendingJobs ?? 0),
      processingJobs: Number(counts?.processingJobs ?? 0),
      completedJobs: Number(counts?.completedJobs ?? 0),
      deadLetterJobs: Number(counts?.deadLetterJobs ?? 0),
      successfulDeliveries: Number(counts?.successfulDeliveries ?? 0),
      failedDeliveries: Number(counts?.failedDeliveries ?? 0),
      totalRetries: Number(counts?.totalRetries ?? 0),
      lastSuccessfulDeliveryAt: counts?.lastSuccessfulDeliveryAt ?? null,
      recentExpoErrorCount: Number(counts?.recentExpoErrorCount ?? 0),
    };
  }
}
