import type { PushQueueDb } from './db.js';
import {
  fetchExpoReceipts,
  isPermanentReceiptError,
  isValidExpoPushToken,
  sendExpoPushBatch,
} from './expoClient.js';
import { sha256ShortHex, signRequestHeaders } from './hmac.js';
import type {
  ClaimedWorkerJob,
  ExpoPushMessage,
  LocalJobRow,
  NotificationJobPayload,
  PushServerHealthStats,
} from './types.js';

export interface FirestoreAdapter {
  batchGetUserPrefs(uids: string[]): Promise<Map<string, Record<string, unknown>>>;
  getActiveDevicesForUsers(uids: string[]): Promise<Map<string, Array<{
    id: string;
    userId: string;
    token: string;
    platform: 'android' | 'ios' | 'web';
    active: boolean;
  }>>>;
  writeUserNotificationInbox(uid: string, notifId: string, record: Record<string, unknown>): Promise<void>;
  writeDeliveryAudit(deliveryId: string, record: Record<string, unknown>): Promise<void>;
  deactivateDevice(deviceId: string, reason: string): Promise<void>;
}

const PREF_BY_TYPE: Record<string, string> = {
  post_like: 'postLikes',
  post_comment: 'postComments',
  comment_reply: 'commentReplies',
  new_follower: 'newFollowers',
  locality_post: 'localityPosts',
  local_news: 'localNews',
  emergency_alert: 'emergencyAlerts',
  citizen_report_update: 'reportUpdates',
  verification_update: 'verificationUpdates',
  event_reminder: 'eventReminders',
  marketplace_inquiry: 'marketplaceInquiries',
};

function isAllowedByPrefs(prefs: Record<string, unknown> | undefined, type: string): boolean {
  if (!prefs) return true;
  if (prefs.pushEnabled === false) return false;
  const key = PREF_BY_TYPE[type];
  if (key && prefs[key] === false) return false;
  return true;
}

export class PushProcessor {
  private readonly startedAt = Date.now();
  private stopping = false;
  private pollTimer: NodeJS.Timeout | null = null;
  private receiptTimer: NodeJS.Timeout | null = null;
  private inFlight = new Set<Promise<void>>();
  private lastPollAt: number | null = null;
  private lastWorkerError: string | null = null;

  constructor(
    private readonly params: {
      db: PushQueueDb;
      firestore: FirestoreAdapter;
      workerBaseUrl: string;
      workerId: string;
      notificationServerSecret: string;
      expoAccessToken?: string;
      pollIntervalMs: number;
      maxClaimBatch: number;
      maxConcurrentJobs: number;
      maxRetryAttempts: number;
      receiptPollIntervalMs: number;
      jobLeaseMs: number;
      fetchFn?: typeof fetch;
      logger?: (entry: Record<string, unknown>) => void;
    }
  ) {}

  private log(entry: Record<string, unknown>): void {
    const fn = this.params.logger ?? ((e) => console.log(JSON.stringify({ ts: new Date().toISOString(), ...e })));
    fn(entry);
  }

  private get fetchImpl(): typeof fetch {
    return this.params.fetchFn ?? fetch;
  }

  start(): void {
    const recovered = this.params.db.recoverInterruptedJobs();
    if (recovered > 0) {
      this.log({ event: 'recovered_interrupted_jobs', count: recovered });
    }
    this.stopping = false;
    this.scheduleNextPoll(0);
    this.receiptTimer = setInterval(() => {
      if (!this.stopping) {
        void this.pollReceiptsOnce();
      }
    }, this.params.receiptPollIntervalMs);
  }

  async stop(): Promise<void> {
    this.stopping = true;
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.receiptTimer) {
      clearInterval(this.receiptTimer);
      this.receiptTimer = null;
    }
    if (this.inFlight.size > 0) {
      await Promise.allSettled(Array.from(this.inFlight));
    }
    this.log({ event: 'push_processor_stopped' });
  }

  private scheduleNextPoll(delayMs: number): void {
    if (this.stopping) return;
    this.pollTimer = setTimeout(() => {
      void this.tickOnce().finally(() => {
        this.scheduleNextPoll(this.params.pollIntervalMs);
      });
    }, delayMs);
  }

  async pullJobsFromWorker(): Promise<number> {
    const pathname = '/v1/internal/notifications/jobs/claim';
    const bodyText = JSON.stringify({
      workerId: this.params.workerId,
      limit: this.params.maxClaimBatch,
      leaseMs: this.params.jobLeaseMs,
    });
    const headers = {
      'Content-Type': 'application/json',
      ...signRequestHeaders({
        secret: this.params.notificationServerSecret,
        method: 'POST',
        pathname,
        bodyText,
      }),
    };
    this.lastPollAt = Date.now();
    try {
      const res = await this.fetchImpl(`${this.params.workerBaseUrl}${pathname}`, {
        method: 'POST',
        headers,
        body: bodyText,
      });
      if (!res.ok) {
        this.lastWorkerError = `Claim failed HTTP ${res.status}`;
        this.log({ event: 'worker_claim_error', status: res.status });
        return 0;
      }
      this.lastWorkerError = null;
      const data = (await res.json()) as { jobs?: ClaimedWorkerJob[] };
      const jobs = Array.isArray(data.jobs) ? data.jobs : [];
      let inserted = 0;
      for (const j of jobs) {
        const out = this.params.db.enqueueJob({
          id: j.id,
          idempotencyKey: j.idempotencyKey,
          payload: j.payload,
          maxAttempts: j.maxAttempts || this.params.maxRetryAttempts,
        });
        if (out.inserted) inserted += 1;
      }
      if (inserted > 0) {
        this.log({ event: 'jobs_pulled', received: jobs.length, inserted });
      }
      return inserted;
    } catch (err) {
      this.lastWorkerError = err instanceof Error ? err.message : String(err);
      this.log({ event: 'worker_claim_unreachable', error: this.lastWorkerError });
      return 0;
    }
  }

  async ackWorkerJob(
    jobId: string,
    outcome: 'completed' | 'retry' | 'dead_letter',
    error?: string
  ): Promise<void> {
    const pathname = `/v1/internal/notifications/jobs/${encodeURIComponent(jobId)}/ack`;
    const bodyText = JSON.stringify({ outcome, ...(error ? { error: error.slice(0, 400) } : {}) });
    const headers = {
      'Content-Type': 'application/json',
      ...signRequestHeaders({
        secret: this.params.notificationServerSecret,
        method: 'POST',
        pathname,
        bodyText,
      }),
    };
    try {
      await this.fetchImpl(`${this.params.workerBaseUrl}${pathname}`, {
        method: 'POST',
        headers,
        body: bodyText,
      });
    } catch (err) {
      this.log({
        event: 'worker_ack_failed',
        jobId,
        outcome,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  async tickOnce(): Promise<void> {
    if (this.stopping) return;
    await this.pullJobsFromWorker();
    if (this.stopping) return;

    const availableSlots = Math.max(0, this.params.maxConcurrentJobs - this.inFlight.size);
    if (availableSlots === 0) return;

    const claimed = this.params.db.claimJobs({
      owner: this.params.workerId,
      limit: availableSlots,
    });
    for (const row of claimed) {
      const p = this.processJob(row).finally(() => {
        this.inFlight.delete(p);
      });
      this.inFlight.add(p);
    }
    if (claimed.length > 0 && this.inFlight.size > 0) {
      await Promise.allSettled(Array.from(this.inFlight));
    }
  }

  async processJob(row: LocalJobRow): Promise<void> {
    const started = Date.now();
    let payload: NotificationJobPayload;
    try {
      payload = JSON.parse(row.payload_json) as NotificationJobPayload;
    } catch {
      this.params.db.markRetryOrDeadLetter({
        jobId: row.id,
        reason: 'Invalid job payload JSON',
        forceDeadLetter: true,
      });
      this.params.db.recordAttempt({
        jobId: row.id,
        attemptNo: row.attempts,
        outcome: 'dead_letter',
        error: 'Invalid job payload JSON',
        durationMs: Date.now() - started,
      });
      await this.ackWorkerJob(row.id, 'dead_letter', 'Invalid job payload JSON');
      return;
    }

    try {
      const recipients = Array.from(new Set(payload.recipientUserIds)).filter(Boolean);
      const prefsMap = await this.params.firestore.batchGetUserPrefs(recipients);
      const allowedUsers = recipients.filter((uid) => isAllowedByPrefs(prefsMap.get(uid), payload.type));
      const devicesByUser = await this.params.firestore.getActiveDevicesForUsers(allowedUsers);

      const messages: ExpoPushMessage[] = [];
      const metaByToken = new Map<string, { uid: string; deviceId: string; deliveryId: string; tokenHash: string }>();

      for (const uid of allowedUsers) {
        const notifId = `notif_${sha256ShortHex(`${payload.type}:${payload.dedupeKey}:${uid}`, 24)}`;
        await this.params.firestore.writeUserNotificationInbox(uid, notifId, {
          id: notifId,
          type: payload.type,
          actorId: payload.actorId,
          actorName: payload.actorName,
          actorAvatarUrl: payload.actorAvatarUrl ?? null,
          targetType: payload.targetType,
          targetId: payload.targetId,
          ...(payload.commentId ? { commentId: payload.commentId } : {}),
          deepLink: payload.deepLink,
          title: payload.title,
          body: payload.body,
          readAt: null,
          createdAt: payload.createdAt || Date.now(),
        });

        const devices = devicesByUser.get(uid) ?? [];
        for (const dev of devices) {
          if (!dev.active || !isValidExpoPushToken(dev.token)) continue;
          const tokenHash = sha256ShortHex(dev.token, 20);
          const deliveryId = `dlv_${sha256ShortHex(`${row.idempotency_key}:${uid}:${dev.id}`, 24)}`;
          // Idempotency guard: never re-send to a device already sent or in ambiguous state
          if (this.params.db.hasDelivery(deliveryId)) continue;
          metaByToken.set(dev.token, { uid, deviceId: dev.id, deliveryId, tokenHash });
          messages.push({
            to: dev.token,
            title: payload.title,
            body: payload.body,
            data: {
              type: payload.type,
              targetType: payload.targetType,
              targetId: payload.targetId,
              ...(payload.commentId ? { commentId: payload.commentId } : {}),
              url: payload.deepLink,
              notificationId: notifId,
            },
            channelId: payload.channelId,
            sound: 'default',
            priority: payload.priority,
          });
        }
      }

      if (messages.length > 0) {
        const pushRes = await sendExpoPushBatch({
          messages,
          expoAccessToken: this.params.expoAccessToken,
          fetchFn: this.params.fetchFn,
        });

        if (pushRes.ambiguousNetworkError) {
          // Hold deliveries as 'ambiguous' so we never blindly send duplicate pushes
          for (const msg of messages) {
            const meta = metaByToken.get(msg.to);
            if (!meta) continue;
            this.params.db.recordDelivery({
              id: meta.deliveryId,
              jobId: row.id,
              userId: meta.uid,
              deviceId: meta.deviceId,
              tokenHash: meta.tokenHash,
              status: 'ambiguous',
              receiptStatus: 'none',
              error: pushRes.ambiguousNetworkError,
            });
          }
          this.params.db.markCompleted(row.id);
          this.params.db.recordAttempt({
            jobId: row.id,
            attemptNo: row.attempts,
            outcome: 'ambiguous_hold',
            error: pushRes.ambiguousNetworkError,
            durationMs: Date.now() - started,
          });
          await this.ackWorkerJob(row.id, 'completed');
          this.log({
            event: 'job_ambiguous_hold',
            jobId: row.id,
            tokens: messages.length,
            error: pushRes.ambiguousNetworkError,
          });
          return;
        }

        for (const ok of pushRes.okTickets) {
          const meta = metaByToken.get(ok.token);
          if (!meta) continue;
          this.params.db.recordDelivery({
            id: meta.deliveryId,
            jobId: row.id,
            userId: meta.uid,
            deviceId: meta.deviceId,
            tokenHash: meta.tokenHash,
            status: 'sent',
            ticketId: ok.ticketId,
            receiptStatus: 'pending',
          });
        }

        for (const perm of pushRes.permanentErrors) {
          const meta = metaByToken.get(perm.token);
          if (!meta) continue;
          this.params.db.recordDelivery({
            id: meta.deliveryId,
            jobId: row.id,
            userId: meta.uid,
            deviceId: meta.deviceId,
            tokenHash: meta.tokenHash,
            status: 'invalid_token',
            receiptStatus: 'error',
            error: perm.error,
          });
          if (perm.error === 'DeviceNotRegistered') {
            await this.params.firestore.deactivateDevice(meta.deviceId, perm.error).catch(() => undefined);
          }
        }

        for (const tr of pushRes.transientErrors) {
          const meta = metaByToken.get(tr.token);
          if (!meta) continue;
          this.params.db.recordDelivery({
            id: meta.deliveryId,
            jobId: row.id,
            userId: meta.uid,
            deviceId: meta.deviceId,
            tokenHash: meta.tokenHash,
            status: 'failed',
            receiptStatus: 'none',
            error: tr.error,
          });
        }

        await this.params.firestore.writeDeliveryAudit(row.id, {
          id: row.id,
          jobId: payload.jobId,
          dedupeKey: payload.dedupeKey,
          type: payload.type,
          targetType: payload.targetType,
          targetId: payload.targetId,
          recipientCount: allowedUsers.length,
          tokenCount: messages.length,
          sentCount: pushRes.okTickets.length,
          ticketIds: pushRes.okTickets.map((t) => t.ticketId),
          status: pushRes.transientErrors.length > 0 && pushRes.okTickets.length === 0 ? 'failed' : 'sent',
          receiptStatus: pushRes.okTickets.length > 0 ? 'pending' : 'none',
          errors: [
            ...pushRes.permanentErrors.map((e) => e.error),
            ...pushRes.transientErrors.map((e) => e.error),
          ].slice(0, 20),
          updatedAt: Date.now(),
        });

        if (pushRes.transientErrors.length > 0) {
          const reason = `Transient Expo errors (${pushRes.transientErrors.length}): ${pushRes.transientErrors[0]!.error}`;
          const next = this.params.db.markRetryOrDeadLetter({ jobId: row.id, reason });
          this.params.db.recordAttempt({
            jobId: row.id,
            attemptNo: row.attempts,
            outcome: next,
            error: reason,
            durationMs: Date.now() - started,
          });
          await this.ackWorkerJob(row.id, next === 'dead_letter' ? 'dead_letter' : 'retry', reason);
          return;
        }
      }

      this.params.db.markCompleted(row.id);
      this.params.db.recordAttempt({
        jobId: row.id,
        attemptNo: row.attempts,
        outcome: 'completed',
        durationMs: Date.now() - started,
      });
      await this.ackWorkerJob(row.id, 'completed');
      this.log({
        event: 'job_completed',
        jobId: row.id,
        recipients: allowedUsers.length,
        tokensTargeted: messages.length,
        durationMs: Date.now() - started,
      });
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      const next = this.params.db.markRetryOrDeadLetter({ jobId: row.id, reason });
      this.params.db.recordAttempt({
        jobId: row.id,
        attemptNo: row.attempts,
        outcome: next,
        error: reason,
        durationMs: Date.now() - started,
      });
      await this.ackWorkerJob(row.id, next === 'dead_letter' ? 'dead_letter' : 'retry', reason);
      this.log({ event: 'job_failed', jobId: row.id, outcome: next, error: reason });
    }
  }

  async pollReceiptsOnce(): Promise<void> {
    const pending = this.params.db.listPendingReceiptDeliveries(200);
    if (pending.length === 0) return;
    const receipts = await fetchExpoReceipts({
      ticketIds: pending.map((p) => p.ticket_id),
      expoAccessToken: this.params.expoAccessToken,
      fetchFn: this.params.fetchFn,
    });
    for (const item of pending) {
      const receipt = receipts[item.ticket_id];
      if (!receipt) continue;
      if (receipt.status === 'ok') {
        this.params.db.updateReceiptStatus({ id: item.id, receiptStatus: 'ok' });
      } else {
        const errCode = receipt.details?.error ?? receipt.message ?? 'ReceiptError';
        const isPerm = isPermanentReceiptError(errCode);
        this.params.db.updateReceiptStatus({
          id: item.id,
          receiptStatus: 'error',
          status: isPerm ? 'invalid_token' : 'failed',
          error: errCode,
        });
        if (errCode === 'DeviceNotRegistered') {
          await this.params.firestore.deactivateDevice(item.device_id, errCode).catch(() => undefined);
        }
      }
    }
  }

  getHealthStats(): PushServerHealthStats {
    const dbStats = this.params.db.getStats();
    return {
      ok: !this.stopping,
      workerId: this.params.workerId,
      uptimeSeconds: Math.floor((Date.now() - this.startedAt) / 1000),
      queueDepth: dbStats.pendingJobs + dbStats.processingJobs,
      pendingJobs: dbStats.pendingJobs,
      processingJobs: dbStats.processingJobs,
      deadLetterJobs: dbStats.deadLetterJobs,
      successfulDeliveries: dbStats.successfulDeliveries,
      failedDeliveries: dbStats.failedDeliveries,
      totalRetries: dbStats.totalRetries,
      lastSuccessfulDeliveryAt: dbStats.lastSuccessfulDeliveryAt,
      lastPollAt: this.lastPollAt,
      lastWorkerError: this.lastWorkerError,
      recentExpoErrorCount: dbStats.recentExpoErrorCount,
    };
  }
}
