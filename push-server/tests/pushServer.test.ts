import assert from 'node:assert/strict';
import { PushQueueDb } from '../src/db.js';
import { signRequestHeaders } from '../src/hmac.js';
import { PushProcessor, type FirestoreAdapter } from '../src/processor.js';
import type { NotificationJobPayload } from '../src/types.js';
import {
  verifyNotificationServerHmac,
} from '../../worker/src/lib/notificationOutboxD1.js';

function makePayload(overrides: Partial<NotificationJobPayload> = {}): NotificationJobPayload {
  return {
    jobId: 'job_1',
    batchIndex: 0,
    dedupeKey: 'news_pub_1',
    type: 'local_news',
    actorId: 'admin_1',
    actorName: 'Goa Connect News',
    actorAvatarUrl: null,
    targetType: 'post',
    targetId: 'post_1',
    deepLink: 'goaconnect://news/post_1',
    title: 'Heavy rain alert in Panaji',
    body: 'IMD issued a yellow alert for North Goa.',
    channelId: 'goa-connect-news',
    priority: 'default',
    recipientUserIds: ['u1', 'u2'],
    createdAt: Date.now(),
    ...overrides,
  };
}

function makeMockFirestore(options: {
  prefs?: Map<string, Record<string, unknown>>;
  devices?: Map<string, Array<{ id: string; userId: string; token: string; platform: 'android'; active: boolean }>>;
  failPrefs?: boolean;
} = {}): FirestoreAdapter & {
  inboxWrites: Array<{ uid: string; notifId: string }>;
  audits: Array<Record<string, unknown>>;
  deactivated: Array<{ deviceId: string; reason: string }>;
} {
  const inboxWrites: Array<{ uid: string; notifId: string }> = [];
  const audits: Array<Record<string, unknown>> = [];
  const deactivated: Array<{ deviceId: string; reason: string }> = [];
  return {
    inboxWrites,
    audits,
    deactivated,
    async batchGetUserPrefs() {
      if (options.failPrefs) throw new Error('Firestore 503 unavailable');
      return options.prefs ?? new Map();
    },
    async getActiveDevicesForUsers(uids) {
      const out = new Map();
      for (const uid of uids) {
        out.set(uid, options.devices?.get(uid) ?? []);
      }
      return out;
    },
    async writeUserNotificationInbox(uid, notifId) {
      inboxWrites.push({ uid, notifId });
    },
    async writeDeliveryAudit(_deliveryId, record) {
      audits.push(record);
    },
    async deactivateDevice(deviceId, reason) {
      deactivated.push({ deviceId, reason });
    },
  };
}

async function testJobCreationAndDedupe() {
  const db = new PushQueueDb(':memory:');
  const payload = makePayload();
  const a = db.enqueueJob({ id: 'njob_1', idempotencyKey: 'dedupe_1:batch:0', payload });
  const b = db.enqueueJob({ id: 'njob_2', idempotencyKey: 'dedupe_1:batch:0', payload });
  assert.equal(a.inserted, true);
  assert.equal(b.inserted, false, 'duplicate idempotency key must be ignored');
  db.close();
}

async function testRestartRecoveryAndConcurrentClaim() {
  const db = new PushQueueDb(':memory:');
  for (let i = 1; i <= 4; i++) {
    db.enqueueJob({
      id: `njob_${i}`,
      idempotencyKey: `k_${i}`,
      payload: makePayload({ jobId: `j_${i}`, dedupeKey: `k_${i}` }),
    });
  }
  const c1 = db.claimJobs({ owner: 'worker-a', limit: 2 });
  const c2 = db.claimJobs({ owner: 'worker-b', limit: 2 });
  assert.equal(c1.length, 2);
  assert.equal(c2.length, 2);
  const ids = new Set([...c1.map((r) => r.id), ...c2.map((r) => r.id)]);
  assert.equal(ids.size, 4, 'concurrent claims must never double-claim');

  // Simulate restart: interrupted processing jobs return to pending
  const recovered = db.recoverInterruptedJobs();
  assert.equal(recovered, 4);
  assert.equal(db.getStats().pendingJobs, 4);
  db.close();
}

async function testHmacAuthAndReplayRejection() {
  const secret = 'test-secret-0123456789abcdef';
  const pathname = '/v1/internal/notifications/jobs/claim';
  const bodyText = JSON.stringify({ workerId: 'mac-mini', limit: 5 });
  const now = Date.now();
  const headers = signRequestHeaders({
    secret,
    method: 'POST',
    pathname,
    bodyText,
    timestamp: String(now),
  });
  const req = new Request(`https://worker.test${pathname}`, {
    method: 'POST',
    headers,
    body: bodyText,
  });

  const ok = await verifyNotificationServerHmac({ request: req, pathname, bodyText, secret, now });
  assert.equal(ok.ok, true);

  // Replay with same nonce must fail with 409
  const replay = await verifyNotificationServerHmac({ request: req, pathname, bodyText, secret, now });
  assert.equal(replay.ok, false);
  if (!replay.ok) assert.equal(replay.status, 409);

  // Expired timestamp must fail with 401
  const oldHeaders = signRequestHeaders({
    secret,
    method: 'POST',
    pathname,
    bodyText,
    timestamp: String(now - 10 * 60_000),
  });
  const oldReq = new Request(`https://worker.test${pathname}`, {
    method: 'POST',
    headers: oldHeaders,
    body: bodyText,
  });
  const expired = await verifyNotificationServerHmac({ request: oldReq, pathname, bodyText, secret, now });
  assert.equal(expired.ok, false);
  if (!expired.ok) assert.equal(expired.status, 401);
}

async function testExpoSuccessInvalidTokenAndPrefs() {
  const db = new PushQueueDb(':memory:');
  const fsMock = makeMockFirestore({
    prefs: new Map([
      ['u1', { pushEnabled: true, localNews: true }],
      ['u2', { pushEnabled: true, localNews: false }], // opted out
    ]),
    devices: new Map([
      [
        'u1',
        [
          { id: 'dev_ok', userId: 'u1', token: 'ExponentPushToken[valid111]', platform: 'android', active: true },
          { id: 'dev_bad', userId: 'u1', token: 'ExponentPushToken[gone222]', platform: 'android', active: true },
        ],
      ],
    ]),
  });

  const mockFetch = (async (url: string | URL | Request) => {
    const s = String(url);
    if (s.includes('/push/send')) {
      return new Response(
        JSON.stringify({
          data: [
            { status: 'ok', id: 'ticket_ok_1' },
            { status: 'error', details: { error: 'DeviceNotRegistered' }, message: 'Not registered' },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as typeof fetch;

  db.enqueueJob({ id: 'job_mix', idempotencyKey: 'mix:0', payload: makePayload() });
  const processor = new PushProcessor({
    db,
    firestore: fsMock,
    workerBaseUrl: 'https://worker.test',
    workerId: 'test-mac',
    notificationServerSecret: 'secret-0123456789abcdef',
    pollIntervalMs: 1000,
    maxClaimBatch: 5,
    maxConcurrentJobs: 2,
    maxRetryAttempts: 3,
    receiptPollIntervalMs: 60_000,
    jobLeaseMs: 60_000,
    fetchFn: mockFetch,
    logger: () => undefined,
  });

  const [row] = db.claimJobs({ owner: 'test-mac', limit: 1 });
  await processor.processJob(row!);

  assert.equal(fsMock.inboxWrites.length, 1, 'opted-out u2 should not receive inbox write');
  assert.equal(fsMock.deactivated.length, 1);
  assert.equal(fsMock.deactivated[0]!.deviceId, 'dev_bad');
  assert.equal(db.getStats().successfulDeliveries, 1);
  assert.equal(db.getStats().failedDeliveries, 1);
  assert.equal(db.getStats().pendingJobs, 0);
  db.close();
}

async function testRetryDeadLetterAndFirestoreError() {
  const db = new PushQueueDb(':memory:');
  const fsMock = makeMockFirestore({ failPrefs: true });
  const mockFetch = (async () => new Response('{}', { status: 200 })) as typeof fetch;

  db.enqueueJob({
    id: 'job_fail',
    idempotencyKey: 'fail:0',
    payload: makePayload({ jobId: 'job_fail', dedupeKey: 'fail' }),
    maxAttempts: 2,
  });

  const processor = new PushProcessor({
    db,
    firestore: fsMock,
    workerBaseUrl: 'https://worker.test',
    workerId: 'test-mac',
    notificationServerSecret: 'secret-0123456789abcdef',
    pollIntervalMs: 1000,
    maxClaimBatch: 5,
    maxConcurrentJobs: 1,
    maxRetryAttempts: 2,
    receiptPollIntervalMs: 60_000,
    jobLeaseMs: 60_000,
    fetchFn: mockFetch,
    logger: () => undefined,
  });

  const [first] = db.claimJobs({ owner: 'test-mac', limit: 1 });
  await processor.processJob(first!);
  assert.equal(db.getStats().pendingJobs, 1, 'first failure must schedule retry');
  assert.equal(db.getStats().totalRetries, 1);

  // Force next_run_at due and exhaust max attempts
  db.markRetryOrDeadLetter({ jobId: 'job_fail', reason: 'Firestore 503', forceDeadLetter: true });
  assert.equal(db.getStats().deadLetterJobs, 1);
  db.close();
}

async function testWorkerOutageAndGracefulShutdown() {
  const db = new PushQueueDb(':memory:');
  const fsMock = makeMockFirestore();
  const failingFetch = (async () => {
    throw new Error('ECONNREFUSED');
  }) as typeof fetch;

  const processor = new PushProcessor({
    db,
    firestore: fsMock,
    workerBaseUrl: 'https://worker.test',
    workerId: 'test-mac',
    notificationServerSecret: 'secret-0123456789abcdef',
    pollIntervalMs: 60_000,
    maxClaimBatch: 5,
    maxConcurrentJobs: 1,
    maxRetryAttempts: 3,
    receiptPollIntervalMs: 60_000,
    jobLeaseMs: 60_000,
    fetchFn: failingFetch,
    logger: () => undefined,
  });

  const pulled = await processor.pullJobsFromWorker();
  assert.equal(pulled, 0);
  assert.match(processor.getHealthStats().lastWorkerError ?? '', /ECONNREFUSED/);

  await processor.stop();
  assert.equal(processor.getHealthStats().ok, false);
  db.close();
}

async function testAmbiguousNetworkErrorPreventsDuplicateResend() {
  const db = new PushQueueDb(':memory:');
  const fsMock = makeMockFirestore({
    devices: new Map([
      ['u1', [{ id: 'dev_1', userId: 'u1', token: 'ExponentPushToken[abc123]', platform: 'android', active: true }]],
    ]),
  });
  let sendCalls = 0;
  const mockFetch = (async (url: string | URL | Request) => {
    if (String(url).includes('/push/send')) {
      sendCalls += 1;
      throw new Error('socket hang up');
    }
    return new Response('{}', { status: 200 });
  }) as typeof fetch;

  db.enqueueJob({
    id: 'job_amb',
    idempotencyKey: 'amb:0',
    payload: makePayload({ recipientUserIds: ['u1'] }),
  });

  const processor = new PushProcessor({
    db,
    firestore: fsMock,
    workerBaseUrl: 'https://worker.test',
    workerId: 'test-mac',
    notificationServerSecret: 'secret-0123456789abcdef',
    pollIntervalMs: 1000,
    maxClaimBatch: 5,
    maxConcurrentJobs: 1,
    maxRetryAttempts: 3,
    receiptPollIntervalMs: 60_000,
    jobLeaseMs: 60_000,
    fetchFn: mockFetch,
    logger: () => undefined,
  });

  const [row] = db.claimJobs({ owner: 'test-mac', limit: 1 });
  await processor.processJob(row!);
  assert.equal(sendCalls, 1);
  assert.equal(db.getStats().pendingJobs, 0, 'ambiguous send must not blindly retry/duplicate');
  db.close();
}

async function main() {
  const tests: Array<[string, () => Promise<void>]> = [
    ['job creation & duplicate prevention', testJobCreationAndDedupe],
    ['restart recovery & concurrent claiming', testRestartRecoveryAndConcurrentClaim],
    ['HMAC auth & replay rejection', testHmacAuthAndReplayRejection],
    ['Expo success, invalid token deactivation & prefs', testExpoSuccessInvalidTokenAndPrefs],
    ['retry, dead-letter & Firestore errors', testRetryDeadLetterAndFirestoreError],
    ['Worker outage & graceful shutdown', testWorkerOutageAndGracefulShutdown],
    ['ambiguous network error prevents duplicate resend', testAmbiguousNetworkErrorPreventsDuplicateResend],
  ];

  for (const [name, fn] of tests) {
    await fn();
    console.log(`PASS: ${name}`);
  }
  console.log(`\n${tests.length}/${tests.length} push-server tests passed.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
