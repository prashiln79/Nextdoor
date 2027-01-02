import fs from 'node:fs';

export interface PushServerConfig {
  workerBaseUrl: string;
  workerId: string;
  notificationServerSecret: string;
  healthHost: string;
  healthPort: number;
  healthToken: string;
  sqliteDbPath: string;
  firebaseProjectId: string;
  firebaseServiceAccountJson: string;
  expoAccessToken: string | undefined;
  pollIntervalMs: number;
  maxClaimBatch: number;
  maxConcurrentJobs: number;
  maxRetryAttempts: number;
  receiptPollIntervalMs: number;
  jobLeaseMs: number;
}

function readServiceAccountJson(): string {
  const inline = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (inline) return inline;
  const filePath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH?.trim();
  if (!filePath) {
    throw new Error('Set FIREBASE_SERVICE_ACCOUNT_PATH or FIREBASE_SERVICE_ACCOUNT_JSON.');
  }
  return fs.readFileSync(filePath, 'utf8');
}

export function loadConfig(): PushServerConfig {
  const workerBaseUrl = (process.env.WORKER_BASE_URL ?? '').trim().replace(/\/+$/, '');
  if (!workerBaseUrl) {
    throw new Error('WORKER_BASE_URL is required.');
  }
  const notificationServerSecret = (process.env.NOTIFICATION_SERVER_SECRET ?? '').trim();
  if (notificationServerSecret.length < 16) {
    throw new Error('NOTIFICATION_SERVER_SECRET must be at least 16 characters.');
  }
  const healthToken = (process.env.HEALTH_TOKEN ?? '').trim();
  if (healthToken.length < 12) {
    throw new Error('HEALTH_TOKEN must be at least 12 characters.');
  }

  return {
    workerBaseUrl,
    workerId: (process.env.WORKER_ID ?? 'mac-mini-m4').trim().slice(0, 80),
    notificationServerSecret,
    healthHost: (process.env.HEALTH_HOST ?? '127.0.0.1').trim(),
    healthPort: Math.max(1, Number(process.env.HEALTH_PORT ?? 4090)),
    healthToken,
    sqliteDbPath: (process.env.SQLITE_DB_PATH ?? './data/push-queue.sqlite').trim(),
    firebaseProjectId: (process.env.FIREBASE_PROJECT_ID ?? 'money-manager-b394e').trim(),
    firebaseServiceAccountJson: readServiceAccountJson(),
    expoAccessToken: process.env.EXPO_ACCESS_TOKEN?.trim() || undefined,
    pollIntervalMs: Math.max(500, Number(process.env.POLL_INTERVAL_MS ?? 3000)),
    maxClaimBatch: Math.max(1, Math.min(25, Number(process.env.MAX_CLAIM_BATCH ?? 10))),
    maxConcurrentJobs: Math.max(1, Math.min(10, Number(process.env.MAX_CONCURRENT_JOBS ?? 3))),
    maxRetryAttempts: Math.max(1, Math.min(10, Number(process.env.MAX_RETRY_ATTEMPTS ?? 5))),
    receiptPollIntervalMs: Math.max(5000, Number(process.env.RECEIPT_POLL_INTERVAL_MS ?? 30_000)),
    jobLeaseMs: Math.max(30_000, Number(process.env.JOB_LEASE_MS ?? 120_000)),
  };
}
