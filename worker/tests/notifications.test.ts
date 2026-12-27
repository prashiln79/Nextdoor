import assert from 'node:assert/strict';
import {
  buildNotificationDeepLink,
  dispatchNotificationToRecipients,
  fetchExpoPushReceipts,
  isNotificationAllowedByPrefs,
  isValidExpoPushToken,
  processNotificationQueueBatch,
  resolveChannelForNotificationType,
  sanitizePushText,
  sendExpoPushMessages,
  type ExpoPushMessageInput,
  type NotificationQueueJobPayload,
} from '../src/lib/notifications';
import { handleWorkerRequest } from '../src/index';
import type { VerifiedFirebaseUser } from '../src/lib/firebaseAuth';
import type { QueueBinding, WorkerEnv } from '../src/types/env';

console.log('--- RUNNING EXPO PUSH NOTIFICATIONS & WORKER QUEUE TESTS ---');

const TEST_ENV: WorkerEnv = {
  FIREBASE_PROJECT_ID: 'money-manager-b394e',
  R2_PUBLIC_BUCKET_NAME: 'goa-connect-media-public',
  R2_PRIVATE_BUCKET_NAME: 'goa-connect-media-private',
  R2_PUBLIC_BASE_URL: 'https://media.goaconnect.app',
  R2_ACCOUNT_ID: 'test_acc',
  R2_ACCESS_KEY_ID: 'test_key',
  R2_SECRET_ACCESS_KEY: 'test_secret',
};

const REGULAR_USER: VerifiedFirebaseUser = {
  uid: 'usr_panaji_1',
  email: 'resident@example.com',
  phoneNumber: null,
  role: 'user',
  accountStatus: 'active',
  verifiedResident: true,
  verifiedLocalityId: 'loc_in_ga_ng_tiswadi_panaji',
  verifiedPublisher: false,
  verifiedBusiness: false,
};

const GUEST_USER: VerifiedFirebaseUser = {
  ...REGULAR_USER,
  uid: 'guest_anon_1',
  isAnonymous: true,
  verifiedResident: false,
};

async function run(): Promise<void> {
  // ── PASS 1: Token validation, Android channels, preference gates & deep links ──
  assert.equal(isValidExpoPushToken('ExponentPushToken[abc123_XYZ-99]'), true);
  assert.equal(isValidExpoPushToken('ExpoPushToken[abc123_XYZ]'), true);
  assert.equal(isValidExpoPushToken('fcm-raw-token-invalid'), false);
  assert.equal(isValidExpoPushToken('ExponentPushToken[bad token with spaces]'), false);

  assert.equal(resolveChannelForNotificationType('post_comment'), 'goa-connect-community');
  assert.equal(resolveChannelForNotificationType('locality_post', 'lost_found'), 'goa-connect-community');
  assert.equal(resolveChannelForNotificationType('locality_post', 'water_electricity'), 'goa-connect-emergency');
  assert.equal(resolveChannelForNotificationType('locality_post', 'public_safety'), 'goa-connect-emergency');
  assert.equal(resolveChannelForNotificationType('emergency_alert'), 'goa-connect-emergency');
  assert.equal(resolveChannelForNotificationType('marketplace_inquiry'), 'goa-connect-marketplace');
  assert.equal(resolveChannelForNotificationType('event_reminder'), 'goa-connect-events');

  assert.equal(isNotificationAllowedByPrefs({ pushEnabled: false, emergencyAlerts: true }, 'emergency_alert'), false);
  assert.equal(isNotificationAllowedByPrefs({ pushEnabled: true, marketplaceInquiries: false }, 'marketplace_inquiry'), false);
  assert.equal(isNotificationAllowedByPrefs({ pushEnabled: true, marketplaceInquiries: true }, 'marketplace_inquiry'), true);
  assert.equal(isNotificationAllowedByPrefs({ pushEnabled: true }, 'verification_update'), true);

  assert.equal(buildNotificationDeepLink('post', 'post_1', 'cmt_2'), 'goaconnect://posts/post_1?commentId=cmt_2');
  assert.equal(buildNotificationDeepLink('marketplace', 'lst_9'), 'goaconnect://marketplace/listing/lst_9');
  assert.equal(buildNotificationDeepLink('event', 'evt_5'), 'goaconnect://events/evt_5');
  assert.equal(sanitizePushText('Line 1\n\tLine 2', 12), 'Line 1 Line');
  console.log('PASS 1: Expo tokens, Android channels, prefs & deep links verified');

  // ── PASS 2: Expo push batching (<=100/req), transient retry & DeviceNotRegistered handling ──
  const messages: ExpoPushMessageInput[] = Array.from({ length: 205 }, (_, i) => ({
    to: `ExponentPushToken[token_${i}_0000000000]`,
    title: 'Local Update',
    body: `Message ${i}`,
    data: { targetType: 'post', targetId: `post_${i}` },
    channelId: 'goa-connect-community',
  }));

  const chunkSizes: number[] = [];
  let transient503Count = 0;
  const sendRes = await sendExpoPushMessages({
    messages,
    expoAccessToken: 'expo_secret_server_only',
    sleepFn: async () => undefined,
    fetchFn: async (_url, init) => {
      const batch = JSON.parse(String(init?.body ?? '[]')) as ExpoPushMessageInput[];
      chunkSizes.push(batch.length);
      if (chunkSizes.length === 1 && transient503Count === 0) {
        transient503Count += 1;
        return new Response('Service Unavailable', { status: 503 });
      }
      return new Response(
        JSON.stringify({
          data: batch.map((m, idx) =>
            idx === 2 && chunkSizes.length === 2
              ? { status: 'error', message: 'Not registered', details: { error: 'DeviceNotRegistered' } }
              : { status: 'ok', id: `ticket_${chunkSizes.length}_${idx}_${m.to.slice(-4)}` }
          ),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    },
  });

  assert.deepEqual(chunkSizes, [100, 100, 100, 5]);
  assert.equal(sendRes.tickets.length, 205);
  assert.equal(sendRes.permanentErrors.length, 1);
  assert.equal(sendRes.permanentErrors[0]?.error, 'DeviceNotRegistered');
  assert.equal(sendRes.temporaryFailures, 0);

  const receiptsRes = await fetchExpoPushReceipts({
    ticketIds: ['t_ok', 't_dead', 't_rate'],
    fetchFn: async () =>
      new Response(
        JSON.stringify({
          data: {
            t_ok: { status: 'ok' },
            t_dead: { status: 'error', details: { error: 'DeviceNotRegistered' } },
            t_rate: { status: 'error', details: { error: 'MessageRateExceeded' } },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      ),
  });
  assert.equal(receiptsRes.transientError, false);
  assert.equal(receiptsRes.receipts.t_dead?.details?.error, 'DeviceNotRegistered');
  assert.equal(receiptsRes.receipts.t_rate?.details?.error, 'MessageRateExceeded');
  console.log('PASS 2: Expo <=100 batching, retry backoff, tickets & receipts verified');

  // ── PASS 3: Worker API RBAC & input validation ───────────────────────────────
  const guestRegisterRes = await handleWorkerRequest(
    new Request('https://worker.test/api/notifications/devices/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        expoPushToken: 'ExponentPushToken[valid_token_123456]',
        platform: 'android',
      }),
    }),
    TEST_ENV,
    async () => GUEST_USER
  );
  assert.equal(guestRegisterRes.status, 403);

  const badTokenRes = await handleWorkerRequest(
    new Request('https://worker.test/api/notifications/devices/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        expoPushToken: 'bad-token',
        platform: 'android',
      }),
    }),
    TEST_ENV,
    async () => REGULAR_USER
  );
  assert.equal(badTokenRes.status, 400);

  const nonAdminBroadcastRes = await handleWorkerRequest(
    new Request('https://worker.test/api/admin/notifications/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'emergency_alert',
        targetType: 'alert',
        targetId: 'alert_1',
        title: 'Unauthorized',
        body: 'Should fail RBAC',
      }),
    }),
    TEST_ENV,
    async () => REGULAR_USER
  );
  assert.equal(nonAdminBroadcastRes.status, 403);
  console.log('PASS 3: Notification endpoint RBAC & token validation verified');

  // ── PASS 4: Cloudflare Queue producer chunking & consumer retry/ack lifecycle ─
  const enqueuedPayloads: NotificationQueueJobPayload[] = [];
  const mockQueue: QueueBinding<NotificationQueueJobPayload> = {
    async send(msg) {
      enqueuedPayloads.push(msg);
    },
  };
  const recipients = Array.from({ length: 165 }, (_, i) => `usr_${i}`);
  const queueRes = await dispatchNotificationToRecipients({
    env: { ...TEST_ENV, NOTIFICATION_QUEUE: mockQueue },
    type: 'emergency_alert',
    actorId: 'admin_1',
    actorName: 'Goa Connect',
    targetType: 'alert',
    targetId: 'alert_panaji_1',
    title: 'Road Closure Advisory',
    body: 'Dona Paula jetty road diverted.',
    dedupeKey: 'alert_panaji_1',
    recipientUserIds: [...recipients, 'admin_1', 'usr_0'], // includes self & duplicate
    preferQueue: true,
  });
  // 165 unique recipients excluding actor, chunked at 80 -> 3 queue messages
  assert.equal(queueRes.queued, 165);
  assert.equal(enqueuedPayloads.length, 3);
  assert.equal(enqueuedPayloads[0]?.recipientUserIds.length, 80);
  assert.equal(enqueuedPayloads[1]?.recipientUserIds.length, 80);
  assert.equal(enqueuedPayloads[2]?.recipientUserIds.length, 5);

  let ackedCount = 0;
  let retriedCount = 0;
  await processNotificationQueueBatch(
    {
      queue: 'goa-connect-notifications',
      messages: [
        {
          id: 'm1',
          timestamp: new Date(),
          body: enqueuedPayloads[0]!,
          attempts: 1,
          ack: () => {
            ackedCount += 1;
          },
          retry: () => {
            retriedCount += 1;
          },
        },
        {
          id: 'm2',
          timestamp: new Date(),
          body: enqueuedPayloads[1]!,
          attempts: 3, // max attempts exceeded -> ack poison pill cleanly
          ack: () => {
            ackedCount += 1;
          },
          retry: () => {
            retriedCount += 1;
          },
        },
      ],
    },
    { ...TEST_ENV, FIREBASE_SERVICE_ACCOUNT_JSON: '' }
  );
  assert.equal(retriedCount, 1);
  assert.equal(ackedCount, 1);
  console.log('PASS 4: Queue producer chunking, dedupe & consumer retry/ack verified');
}

void run().catch((err) => {
  console.error(err);
  process.exit(1);
});
