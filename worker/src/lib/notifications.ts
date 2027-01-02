import {
  buildUserTokenFirestoreAuth,
  firestoreBatchGetDocs,
  firestoreCreateDocIfAbsent,
  firestoreGetDoc,
  firestoreListCollection,
  firestorePatchDoc,
  firestoreQueryByField,
  firestoreSetDoc,
} from './firebaseRestAdmin';
import { extractBearerToken, type VerifiedFirebaseUser } from './firebaseAuth';
import { PolicyError } from './mediaPolicy';
import { enqueueNotificationJobOutboxD1 } from './notificationOutboxD1';
import type { QueueMessageBatch, WorkerEnv } from '../types/env';

export const NOTIFICATION_TYPES_LIST = [
  'post_like',
  'post_comment',
  'comment_reply',
  'new_follower',
  'locality_post',
  'local_news',
  'emergency_alert',
  'citizen_report_update',
  'verification_update',
  'event_reminder',
  'group_activity',
  'marketplace_inquiry',
] as const;

export type WorkerNotificationType = (typeof NOTIFICATION_TYPES_LIST)[number];

export const NOTIFICATION_TARGET_TYPES = [
  'post',
  'news',
  'citizenReport',
  'user',
  'alert',
  'verification',
  'marketplace',
  'event',
] as const;

export type WorkerNotificationTargetType = (typeof NOTIFICATION_TARGET_TYPES)[number];

export type AndroidNotificationChannelId =
  | 'goa-connect-community'
  | 'goa-connect-emergency'
  | 'goa-connect-marketplace'
  | 'goa-connect-events';

export interface NotificationPrefsDoc {
  postLikes: boolean;
  postComments: boolean;
  commentReplies: boolean;
  newFollowers: boolean;
  localityPosts: boolean;
  localNews: boolean;
  citizenReportUpdates: boolean;
  emergencyAlerts: boolean;
  eventReminders: boolean;
  groupActivity: boolean;
  marketplaceInquiries: boolean;
  pushEnabled: boolean;
  updatedAt?: number;
}

export const DEFAULT_NOTIFICATION_PREFS_DOC: NotificationPrefsDoc = {
  postLikes: true,
  postComments: true,
  commentReplies: true,
  newFollowers: true,
  localityPosts: true,
  localNews: true,
  citizenReportUpdates: true,
  emergencyAlerts: true,
  eventReminders: true,
  groupActivity: true,
  marketplaceInquiries: true,
  pushEnabled: true,
};

export interface NotificationDeviceDoc {
  id: string;
  userId: string;
  token: string;
  platform: 'android' | 'ios' | 'web';
  deviceId: string;
  deviceName?: string | null;
  appVersion?: string | null;
  localityIds: string[];
  active: boolean;
  disabledReason: string | null;
  lastRegisteredAt: number;
  updatedAt: number;
  createdAt: number;
}

export interface NotificationDeliveryRecord {
  id: string;
  jobId: string;
  dedupeKey: string;
  type: WorkerNotificationType;
  targetType: WorkerNotificationTargetType;
  targetId: string;
  recipientCount: number;
  tokenCount: number;
  sentCount: number;
  ticketIds: string[];
  ticketTokens: Record<string, string>;
  status: 'queued' | 'sent' | 'partial_error' | 'retrying' | 'failed_permanent';
  receiptStatus: 'pending' | 'checked' | 'retrying' | 'failed_permanent' | 'none';
  receiptAttempts: number;
  errors: string[];
  createdAt: number;
  updatedAt: number;
}

export interface ExpoPushMessageInput {
  to: string;
  title: string;
  body: string;
  data: Record<string, string>;
  channelId: AndroidNotificationChannelId;
  sound?: 'default';
  priority?: 'default' | 'normal' | 'high';
  ttl?: number;
}

export interface ExpoPushTicket {
  status: 'ok' | 'error';
  id?: string;
  message?: string;
  details?: { error?: string };
}

export interface ExpoReceiptResult {
  status: 'ok' | 'error';
  message?: string;
  details?: { error?: string };
}

export interface NotificationQueueJobPayload {
  jobId: string;
  batchIndex: number;
  dedupeKey: string;
  type: WorkerNotificationType;
  actorId: string;
  actorName: string;
  actorAvatarUrl: string | null;
  targetType: WorkerNotificationTargetType;
  targetId: string;
  commentId: string | null;
  deepLink: string;
  title: string;
  body: string;
  channelId: AndroidNotificationChannelId;
  priority: 'default' | 'high';
  recipientUserIds: string[];
  createdAt: number;
}

export const EXPO_PUSH_SEND_URL = 'https://exp.host/--/api/v2/push/send';
export const EXPO_PUSH_RECEIPTS_URL = 'https://exp.host/--/api/v2/push/getReceipts';
export const MAX_EXPO_BATCH_SIZE = 100;
const MAX_EXPO_RECEIPT_BATCH = 1000;
const PERMANENT_EXPO_ERRORS = new Set([
  'DeviceNotRegistered',
  'InvalidCredentials',
  'MessageTooBig',
  'MismatchSenderId',
]);
const TRANSIENT_HTTP_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504]);
const USER_DAILY_PUSH_CAP = 30;
const QUEUE_RECIPIENT_CHUNK_SIZE = 80;
const BULK_QUEUE_THRESHOLD = 20;

export function isValidExpoPushToken(token: string): boolean {
  const clean = token.trim();
  if (clean.length < 18 || clean.length > 256) return false;
  return /^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_+\-/=.:]+\]$/.test(clean);
}

export function resolveChannelForNotificationType(
  type: WorkerNotificationType,
  categoryTag?: string | null
): AndroidNotificationChannelId {
  if (
    type === 'emergency_alert' ||
    categoryTag === 'public_safety' ||
    categoryTag === 'water_electricity'
  ) {
    return 'goa-connect-emergency';
  }
  if (type === 'marketplace_inquiry') return 'goa-connect-marketplace';
  if (type === 'event_reminder') return 'goa-connect-events';
  return 'goa-connect-community';
}

export function resolvePrefKeyForNotificationType(
  type: WorkerNotificationType
): keyof NotificationPrefsDoc | null {
  switch (type) {
    case 'post_like':
      return 'postLikes';
    case 'post_comment':
      return 'postComments';
    case 'comment_reply':
      return 'commentReplies';
    case 'new_follower':
      return 'newFollowers';
    case 'locality_post':
      return 'localityPosts';
    case 'local_news':
      return 'localNews';
    case 'citizen_report_update':
      return 'citizenReportUpdates';
    case 'emergency_alert':
      return 'emergencyAlerts';
    case 'event_reminder':
      return 'eventReminders';
    case 'group_activity':
      return 'groupActivity';
    case 'marketplace_inquiry':
      return 'marketplaceInquiries';
    case 'verification_update':
      return null;
  }
}

export function isNotificationAllowedByPrefs(
  prefs: Partial<NotificationPrefsDoc> | null | undefined,
  type: WorkerNotificationType
): boolean {
  const merged = { ...DEFAULT_NOTIFICATION_PREFS_DOC, ...(prefs ?? {}) };
  if (!merged.pushEnabled) return false;
  const prefKey = resolvePrefKeyForNotificationType(type);
  if (!prefKey) return true;
  return Boolean(merged[prefKey]);
}

export function sanitizePushText(input: string, maxLen: number, fallback = 'Update from Goa Connect'): string {
  const cleaned = String(input ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen)
    .trim();
  if (!cleaned) return fallback;
  return cleaned;
}

export function buildNotificationDeepLink(
  targetType: WorkerNotificationTargetType,
  targetId: string,
  commentId?: string | null
): string {
  const cleanId = encodeURIComponent(targetId);
  switch (targetType) {
    case 'post':
      return commentId
        ? `goaconnect://posts/${cleanId}?commentId=${encodeURIComponent(commentId)}`
        : `goaconnect://posts/${cleanId}`;
    case 'news':
      return `goaconnect://news/${cleanId}`;
    case 'citizenReport':
      return `goaconnect://reports/${cleanId}`;
    case 'marketplace':
      return `goaconnect://marketplace/listing/${cleanId}`;
    case 'event':
      return `goaconnect://events/${cleanId}`;
    case 'user':
      return `goaconnect://users/${cleanId}`;
    case 'alert':
      return `goaconnect://explore?alertId=${cleanId}`;
    case 'verification':
      return 'goaconnect://profile/verification';
  }
}

export function chunkArray<T>(items: readonly T[], chunkSize: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    out.push(items.slice(i, i + chunkSize));
  }
  return out;
}

export async function sha256HexShort(input: string, hexLen = 24): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, hexLen);
}

export function buildDeterministicNotificationDocId(
  type: WorkerNotificationType,
  dedupeKey: string,
  recipientId: string
): string {
  const safe = `${type}_${dedupeKey}_${recipientId}`
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 136);
  return `ntf_${safe}`.slice(0, 140);
}

async function sleepMs(ms: number): Promise<void> {
  if (ms <= 0) return;
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export async function sendExpoPushMessages(params: {
  messages: readonly ExpoPushMessageInput[];
  expoAccessToken?: string;
  fetchFn?: typeof fetch;
  sleepFn?: (ms: number) => Promise<void>;
}): Promise<{
  tickets: ExpoPushTicket[];
  temporaryFailures: number;
  permanentErrors: Array<{ token: string; error: string }>;
  tokenForTicketId: Record<string, string>;
}> {
  const fetchImpl = params.fetchFn ?? fetch;
  const pause = params.sleepFn ?? sleepMs;
  const batches = chunkArray(params.messages, MAX_EXPO_BATCH_SIZE);
  const allTickets: ExpoPushTicket[] = [];
  const permanentErrors: Array<{ token: string; error: string }> = [];
  const tokenForTicketId: Record<string, string> = {};
  let temporaryFailures = 0;

  for (let idx = 0; idx < batches.length; idx += 1) {
    const batch = batches[idx]!;
    let sentBatch = false;
    let lastStatus = 0;

    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (attempt > 0) {
        const backoff = Math.min(1500, 150 * Math.pow(2, attempt - 1));
        await pause(backoff);
      }
      try {
        const headers: Record<string, string> = {
          Accept: 'application/json',
          'Accept-Encoding': 'gzip, deflate',
          'Content-Type': 'application/json',
        };
        if (params.expoAccessToken?.trim()) {
          headers.Authorization = `Bearer ${params.expoAccessToken.trim()}`;
        }
        const res = await fetchImpl(EXPO_PUSH_SEND_URL, {
          method: 'POST',
          headers,
          body: JSON.stringify(batch),
          signal: AbortSignal.timeout(10_000),
        });
        lastStatus = res.status;
        if (TRANSIENT_HTTP_STATUSES.has(res.status)) {
          continue;
        }
        if (!res.ok) {
          // Permanent client error (e.g. 400 malformed payload or 401 bad token)
          for (const msg of batch) {
            allTickets.push({
              status: 'error',
              message: `Expo HTTP ${res.status}`,
              details: { error: res.status === 401 ? 'InvalidCredentials' : 'InvalidPayload' },
            });
            if (res.status === 401) {
              permanentErrors.push({ token: msg.to, error: 'InvalidCredentials' });
            }
          }
          sentBatch = true;
          break;
        }

        const json = (await res.json()) as { data?: ExpoPushTicket[] };
        const tickets = Array.isArray(json.data) ? json.data : [];
        for (let i = 0; i < batch.length; i += 1) {
          const ticket = tickets[i] ?? { status: 'error', message: 'Missing ticket' };
          const token = batch[i]!.to;
          allTickets.push(ticket);
          if (ticket.status === 'ok' && ticket.id) {
            tokenForTicketId[ticket.id] = token;
          } else if (ticket.status === 'error') {
            const errCode = ticket.details?.error ?? 'UnknownError';
            if (PERMANENT_EXPO_ERRORS.has(errCode)) {
              permanentErrors.push({ token, error: errCode });
            } else {
              temporaryFailures += 1;
            }
          }
        }
        sentBatch = true;
        break;
      } catch {
        // Network error / timeout -> retry up to 3 attempts
      }
    }

    if (!sentBatch) {
      temporaryFailures += batch.length;
      for (let i = 0; i < batch.length; i += 1) {
        allTickets.push({
          status: 'error',
          message: `Transient Expo delivery failure (${lastStatus || 'network'})`,
          details: { error: 'MessageRateExceeded' },
        });
      }
    }

    if (idx < batches.length - 1) {
      await pause(80);
    }
  }

  return {
    tickets: allTickets,
    temporaryFailures,
    permanentErrors,
    tokenForTicketId,
  };
}

export async function fetchExpoPushReceipts(params: {
  ticketIds: readonly string[];
  expoAccessToken?: string;
  fetchFn?: typeof fetch;
}): Promise<{
  receipts: Record<string, ExpoReceiptResult>;
  transientError: boolean;
}> {
  const fetchImpl = params.fetchFn ?? fetch;
  const receipts: Record<string, ExpoReceiptResult> = {};
  let transientError = false;

  for (const chunk of chunkArray(params.ticketIds, MAX_EXPO_RECEIPT_BATCH)) {
    let ok = false;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (attempt > 0) await sleepMs(150 * Math.pow(2, attempt - 1));
      try {
        const headers: Record<string, string> = {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        };
        if (params.expoAccessToken?.trim()) {
          headers.Authorization = `Bearer ${params.expoAccessToken.trim()}`;
        }
        const res = await fetchImpl(EXPO_PUSH_RECEIPTS_URL, {
          method: 'POST',
          headers,
          body: JSON.stringify({ ids: chunk }),
          signal: AbortSignal.timeout(10_000),
        });
        if (TRANSIENT_HTTP_STATUSES.has(res.status)) continue;
        if (!res.ok) {
          transientError = res.status >= 500;
          ok = true;
          break;
        }
        const json = (await res.json()) as { data?: Record<string, ExpoReceiptResult> };
        Object.assign(receipts, json.data ?? {});
        ok = true;
        break;
      } catch {
        // retry transient error
      }
    }
    if (!ok) transientError = true;
  }

  return { receipts, transientError };
}

function normalizePrefsPayload(raw: Record<string, unknown>): NotificationPrefsDoc {
  return {
    postLikes:
      typeof raw.postLikes === 'boolean' ? raw.postLikes : DEFAULT_NOTIFICATION_PREFS_DOC.postLikes,
    postComments:
      typeof raw.postComments === 'boolean'
        ? raw.postComments
        : DEFAULT_NOTIFICATION_PREFS_DOC.postComments,
    commentReplies:
      typeof raw.commentReplies === 'boolean'
        ? raw.commentReplies
        : DEFAULT_NOTIFICATION_PREFS_DOC.commentReplies,
    newFollowers:
      typeof raw.newFollowers === 'boolean'
        ? raw.newFollowers
        : DEFAULT_NOTIFICATION_PREFS_DOC.newFollowers,
    localityPosts:
      typeof raw.localityPosts === 'boolean'
        ? raw.localityPosts
        : DEFAULT_NOTIFICATION_PREFS_DOC.localityPosts,
    localNews:
      typeof raw.localNews === 'boolean' ? raw.localNews : DEFAULT_NOTIFICATION_PREFS_DOC.localNews,
    citizenReportUpdates:
      typeof raw.citizenReportUpdates === 'boolean'
        ? raw.citizenReportUpdates
        : DEFAULT_NOTIFICATION_PREFS_DOC.citizenReportUpdates,
    emergencyAlerts:
      typeof raw.emergencyAlerts === 'boolean'
        ? raw.emergencyAlerts
        : DEFAULT_NOTIFICATION_PREFS_DOC.emergencyAlerts,
    eventReminders:
      typeof raw.eventReminders === 'boolean'
        ? raw.eventReminders
        : DEFAULT_NOTIFICATION_PREFS_DOC.eventReminders,
    groupActivity:
      typeof raw.groupActivity === 'boolean'
        ? raw.groupActivity
        : DEFAULT_NOTIFICATION_PREFS_DOC.groupActivity,
    marketplaceInquiries:
      typeof raw.marketplaceInquiries === 'boolean'
        ? raw.marketplaceInquiries
        : DEFAULT_NOTIFICATION_PREFS_DOC.marketplaceInquiries,
    pushEnabled:
      typeof raw.pushEnabled === 'boolean'
        ? raw.pushEnabled
        : DEFAULT_NOTIFICATION_PREFS_DOC.pushEnabled,
  };
}

function resolveRouteAuth(
  request: Request,
  env: WorkerEnv,
  allowUserFallback = true
): string {
  if (env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim()) {
    return env.FIREBASE_SERVICE_ACCOUNT_JSON;
  }
  if (!allowUserFallback) {
    throw new PolicyError(
      503,
      'FIREBASE_SERVICE_ACCOUNT_JSON secret is required for cross-user push notification delivery.'
    );
  }
  const token = extractBearerToken(request);
  return buildUserTokenFirestoreAuth(env.FIREBASE_PROJECT_ID, token);
}

async function parseJson<T>(request: Request): Promise<T> {
  try {
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > 64 * 1024) {
      throw new PolicyError(413, 'Request body exceeds 64 KB.');
    }
    return JSON.parse(raw) as T;
  } catch (err) {
    if (err instanceof PolicyError) throw err;
    throw new PolicyError(400, 'Invalid JSON body.');
  }
}

async function checkAndIncrementUserDailyPushQuota(
  uid: string,
  env: WorkerEnv,
  nowMs: number,
  isEmergency: boolean
): Promise<boolean> {
  if (isEmergency) return true;
  if (!env.RATE_LIMIT_KV) return true;
  const day = new Date(nowMs).toISOString().slice(0, 10);
  const key = `notif_daily:${uid}:${day}`;
  const currentRaw = await env.RATE_LIMIT_KV.get(key).catch(() => null);
  const count = currentRaw ? Number(currentRaw) || 0 : 0;
  if (count >= USER_DAILY_PUSH_CAP) return false;
  await env.RATE_LIMIT_KV.put(key, String(count + 1), { expirationTtl: 90_000 }).catch(() => undefined);
  return true;
}

async function disableTokensOnPermanentFailure(
  saJson: string,
  failures: Array<{ token: string; error: string }>,
  nowMs: number
): Promise<void> {
  const seen = new Set<string>();
  for (const failure of failures) {
    if (!failure.token || seen.has(failure.token)) continue;
    seen.add(failure.token);
    if (failure.error !== 'DeviceNotRegistered') continue;
    const tokenHash = await sha256HexShort(failure.token, 24);
    const deviceDocId = `dev_${tokenHash}`;
    await firestorePatchDoc(saJson, 'notificationDevices', deviceDocId, {
      active: false,
      disabledReason: 'DeviceNotRegistered',
      updatedAt: nowMs,
    }).catch(() => undefined);
  }
}

async function loadUserNotificationPrefs(
  authStr: string,
  uid: string
): Promise<NotificationPrefsDoc> {
  const prefDoc = await firestoreGetDoc<Record<string, unknown>>(
    authStr,
    'notificationPreferences',
    uid
  ).catch(() => null);
  if (prefDoc) return normalizePrefsPayload(prefDoc);

  const privateProfile = await firestoreGetDoc<{ notificationPrefs?: Record<string, unknown> }>(
    authStr,
    `users/${uid}/private`,
    'profile'
  ).catch(() => null);
  if (privateProfile?.notificationPrefs) {
    return normalizePrefsPayload(privateProfile.notificationPrefs);
  }
  return { ...DEFAULT_NOTIFICATION_PREFS_DOC };
}

export async function deliverNotificationJobBatch(params: {
  job: NotificationQueueJobPayload;
  env: WorkerEnv;
  fetchFn?: typeof fetch;
}): Promise<{
  skippedDuplicate: boolean;
  inboxWritten: number;
  tokensTargeted: number;
  ticketsCreated: number;
  permanentDisabled: number;
}> {
  const saJson = params.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!saJson?.trim()) {
    throw new PolicyError(503, 'FIREBASE_SERVICE_ACCOUNT_JSON is required for push delivery.');
  }
  const { job } = params;
  const deliveryId = `dlv_${await sha256HexShort(`${job.jobId}:${job.batchIndex}:${job.dedupeKey}`, 28)}`;

  // Idempotency lock: skip if this batch has already been recorded
  const now = Date.now();
  const createdLock = await firestoreCreateDocIfAbsent(
    saJson,
    'notificationDeliveries',
    deliveryId,
    {
      id: deliveryId,
      jobId: job.jobId,
      dedupeKey: job.dedupeKey,
      type: job.type,
      targetType: job.targetType,
      targetId: job.targetId,
      recipientCount: job.recipientUserIds.length,
      tokenCount: 0,
      sentCount: 0,
      ticketIds: [],
      ticketTokens: {},
      status: 'queued',
      receiptStatus: 'none',
      receiptAttempts: 0,
      errors: [],
      createdAt: now,
      updatedAt: now,
    } satisfies NotificationDeliveryRecord
  );
  if (!createdLock) {
    return {
      skippedDuplicate: true,
      inboxWritten: 0,
      tokensTargeted: 0,
      ticketsCreated: 0,
      permanentDisabled: 0,
    };
  }

  const eligibleRecipients: string[] = [];
  const messages: ExpoPushMessageInput[] = [];
  let inboxWritten = 0;

  const recipients = Array.from(new Set(job.recipientUserIds)).filter(
    (uid) => uid && uid !== job.actorId
  );

  // Batch fetch user preferences cleanly in chunks of 10
  const prefMap = new Map<string, Record<string, unknown>>();
  for (const uidChunk of chunkArray(recipients, 10)) {
    const chunkDocs = await firestoreBatchGetDocs<Record<string, unknown>>(
      saJson,
      'notificationPreferences',
      uidChunk
    ).catch(() => uidChunk.map(() => null));
    for (let i = 0; i < uidChunk.length; i += 1) {
      const uid = uidChunk[i]!;
      const doc = chunkDocs[i];
      if (doc) prefMap.set(uid, doc);
    }
  }

  for (const uid of recipients) {
    let prefsObj = prefMap.get(uid);
    if (!prefsObj) {
      const priv = await firestoreGetDoc<{ notificationPrefs?: Record<string, unknown> }>(
        saJson,
        `users/${uid}/private`,
        'profile'
      ).catch(() => null);
      prefsObj = priv?.notificationPrefs;
    }
    const normalizedPrefs = normalizePrefsPayload(prefsObj ?? {});
    if (!isNotificationAllowedByPrefs(normalizedPrefs, job.type)) {
      continue;
    }
    const withinQuota = await checkAndIncrementUserDailyPushQuota(
      uid,
      params.env,
      now,
      job.type === 'emergency_alert'
    );
    if (!withinQuota) continue;

    const notifId = buildDeterministicNotificationDocId(job.type, job.dedupeKey, uid);
    const notifRecord = {
      id: notifId,
      type: job.type,
      actorId: job.actorId,
      actorName: sanitizePushText(job.actorName, 100, 'Goa Connect'),
      actorAvatarUrl: job.actorAvatarUrl ?? null,
      targetType: job.targetType,
      targetId: job.targetId,
      ...(job.commentId ? { commentId: job.commentId } : {}),
      deepLink: job.deepLink,
      title: sanitizePushText(job.title, 160),
      body: sanitizePushText(job.body, 500, ''),
      readAt: null,
      createdAt: job.createdAt || now,
    };

    // Idempotent user inbox write (never overwrites read status if already delivered)
    const insertedInbox = await firestoreCreateDocIfAbsent(
      saJson,
      `users/${uid}/notifications`,
      notifId,
      notifRecord
    ).catch(() => false);
    if (insertedInbox) {
      inboxWritten += 1;
    }

    eligibleRecipients.push(uid);
    const devices = await firestoreQueryByField<NotificationDeviceDoc>(
      saJson,
      'notificationDevices',
      'userId',
      uid,
      20
    ).catch(() => []);
    for (const dev of devices) {
      if (!dev.active || !isValidExpoPushToken(dev.token)) continue;
      messages.push({
        to: dev.token,
        title: sanitizePushText(job.title, 100),
        body: sanitizePushText(job.body, 180, 'Open Goa Connect to view'),
        data: {
          type: job.type,
          targetType: job.targetType,
          targetId: job.targetId,
          ...(job.commentId ? { commentId: job.commentId } : {}),
          url: job.deepLink,
          notificationId: notifId,
        },
        channelId: job.channelId,
        sound: 'default',
        priority: job.priority,
      });
    }
  }

  if (messages.length === 0) {
    await firestorePatchDoc(saJson, 'notificationDeliveries', deliveryId, {
      recipientCount: eligibleRecipients.length,
      tokenCount: 0,
      sentCount: 0,
      status: 'sent',
      receiptStatus: 'none',
      updatedAt: Date.now(),
    }).catch(() => undefined);
    return {
      skippedDuplicate: false,
      inboxWritten,
      tokensTargeted: 0,
      ticketsCreated: 0,
      permanentDisabled: 0,
    };
  }

  const pushRes = await sendExpoPushMessages({
    messages,
    expoAccessToken: params.env.EXPO_ACCESS_TOKEN,
    fetchFn: params.fetchFn,
  });

  if (pushRes.permanentErrors.length > 0) {
    await disableTokensOnPermanentFailure(saJson, pushRes.permanentErrors, Date.now());
  }

  const ticketIds = Object.keys(pushRes.tokenForTicketId);
  const status: NotificationDeliveryRecord['status'] =
    pushRes.temporaryFailures === messages.length && ticketIds.length === 0
      ? 'retrying'
      : pushRes.permanentErrors.length > 0 || pushRes.temporaryFailures > 0
        ? 'partial_error'
        : 'sent';

  await firestorePatchDoc(saJson, 'notificationDeliveries', deliveryId, {
    recipientCount: eligibleRecipients.length,
    tokenCount: messages.length,
    sentCount: ticketIds.length,
    ticketIds,
    ticketTokens: pushRes.tokenForTicketId,
    status,
    receiptStatus: ticketIds.length > 0 ? 'pending' : 'none',
    errors: pushRes.permanentErrors.map((e) => `${e.error}:${e.token.slice(-10)}`).slice(0, 25),
    updatedAt: Date.now(),
  }).catch(() => undefined);

  if (pushRes.temporaryFailures > 0 && ticketIds.length === 0) {
    throw new Error('All Expo push messages suffered transient failures.');
  }

  return {
    skippedDuplicate: false,
    inboxWritten,
    tokensTargeted: messages.length,
    ticketsCreated: ticketIds.length,
    permanentDisabled: pushRes.permanentErrors.filter((e) => e.error === 'DeviceNotRegistered').length,
  };
}

export async function dispatchNotificationToRecipients(params: {
  env: WorkerEnv;
  type: WorkerNotificationType;
  actorId: string;
  actorName: string;
  actorAvatarUrl?: string | null;
  targetType: WorkerNotificationTargetType;
  targetId: string;
  commentId?: string | null;
  title: string;
  body: string;
  categoryTag?: string | null;
  dedupeKey: string;
  recipientUserIds: readonly string[];
  preferQueue?: boolean;
  fetchFn?: typeof fetch;
}): Promise<{ queued: number; deliveredDirect: number }> {
  const uniqueRecipients = Array.from(new Set(params.recipientUserIds)).filter(
    (uid) => uid && uid !== params.actorId
  );
  if (uniqueRecipients.length === 0) {
    return { queued: 0, deliveredDirect: 0 };
  }
  const now = Date.now();
  const jobId = `njob_${await sha256HexShort(`${params.type}:${params.dedupeKey}`, 20)}`;
  const deepLink = buildNotificationDeepLink(
    params.targetType,
    params.targetId,
    params.commentId
  );
  const channelId = resolveChannelForNotificationType(params.type, params.categoryTag);
  const priority: 'default' | 'high' =
    channelId === 'goa-connect-emergency' ? 'high' : 'default';

  const chunks = chunkArray(uniqueRecipients, QUEUE_RECIPIENT_CHUNK_SIZE);

  // Mac mini dedicated push server handoff: persist durably in D1 outbox.
  // Never fall back to large inline fan-out when Mac mini is temporarily offline.
  if (params.env.NOTIFICATION_DISPATCH_MODE === 'mac_mini') {
    if (!params.env.NEWS_DB) {
      throw new PolicyError(503, 'NEWS_DB D1 binding is required when NOTIFICATION_DISPATCH_MODE=mac_mini.');
    }
    let queued = 0;
    for (let idx = 0; idx < chunks.length; idx += 1) {
      const msg: NotificationQueueJobPayload = {
        jobId,
        batchIndex: idx,
        dedupeKey: params.dedupeKey,
        type: params.type,
        actorId: params.actorId,
        actorName: params.actorName,
        actorAvatarUrl: params.actorAvatarUrl ?? null,
        targetType: params.targetType,
        targetId: params.targetId,
        commentId: params.commentId ?? null,
        deepLink,
        title: params.title,
        body: params.body,
        channelId,
        priority,
        recipientUserIds: chunks[idx]!,
        createdAt: now,
      };
      await enqueueNotificationJobOutboxD1(params.env.NEWS_DB, msg);
      queued += chunks[idx]!.length;
    }
    return { queued, deliveredDirect: 0 };
  }

  const shouldUseQueue =
    Boolean(params.env.NOTIFICATION_QUEUE) &&
    (params.preferQueue || uniqueRecipients.length > BULK_QUEUE_THRESHOLD);

  if (shouldUseQueue && params.env.NOTIFICATION_QUEUE) {
    let queued = 0;
    for (let idx = 0; idx < chunks.length; idx += 1) {
      const msg: NotificationQueueJobPayload = {
        jobId,
        batchIndex: idx,
        dedupeKey: params.dedupeKey,
        type: params.type,
        actorId: params.actorId,
        actorName: params.actorName,
        actorAvatarUrl: params.actorAvatarUrl ?? null,
        targetType: params.targetType,
        targetId: params.targetId,
        commentId: params.commentId ?? null,
        deepLink,
        title: params.title,
        body: params.body,
        channelId,
        priority,
        recipientUserIds: chunks[idx]!,
        createdAt: now,
      };
      await params.env.NOTIFICATION_QUEUE.send(msg);
      queued += chunks[idx]!.length;
    }
    return { queued, deliveredDirect: 0 };
  }

  let deliveredDirect = 0;
  for (let idx = 0; idx < chunks.length; idx += 1) {
    const res = await deliverNotificationJobBatch({
      env: params.env,
      fetchFn: params.fetchFn,
      job: {
        jobId,
        batchIndex: idx,
        dedupeKey: params.dedupeKey,
        type: params.type,
        actorId: params.actorId,
        actorName: params.actorName,
        actorAvatarUrl: params.actorAvatarUrl ?? null,
        targetType: params.targetType,
        targetId: params.targetId,
        commentId: params.commentId ?? null,
        deepLink,
        title: params.title,
        body: params.body,
        channelId,
        priority,
        recipientUserIds: chunks[idx]!,
        createdAt: now,
      },
    });
    deliveredDirect += res.tokensTargeted;
  }

  return { queued: 0, deliveredDirect };
}

const LEGACY_LOCALITY_ID_MAP: Record<string, string> = {
  loc_in_ga_ng_ponda: 'loc_in_ga_sg_ponda',
};

function canonicalizeLocalityId(id: string): string {
  const clean = id.trim();
  return LEGACY_LOCALITY_ID_MAP[clean] ?? clean;
}

function localityMatchesScope(devLocRaw: string, targetLocRaw: string): boolean {
  const devLoc = canonicalizeLocalityId(devLocRaw);
  const targetLoc = canonicalizeLocalityId(targetLocRaw);
  if (!devLoc || !targetLoc) return false;
  if (targetLoc === 'loc_in_ga') return true;
  if (devLoc === targetLoc) return true;
  // Hierarchical prefix match: e.g. dev=loc_in_ga_sg_ponda_town matches target=loc_in_ga_sg_ponda
  if (devLoc.startsWith(`${targetLoc}_`)) return true;
  // Parent taluka device matches town-level target (but not state-wide 'loc_in_ga' unless exact)
  if (targetLoc.startsWith(`${devLoc}_`) && devLoc !== 'loc_in_ga') return true;
  return false;
}

export async function findActiveLocalityRecipients(
  saJson: string,
  localityIds: readonly string[],
  excludeUid?: string
): Promise<string[]> {
  const targets = localityIds.map(canonicalizeLocalityId).filter(Boolean);
  if (targets.length === 0) targets.push('loc_in_ga');
  const activeDevices = await firestoreQueryByField<NotificationDeviceDoc>(
    saJson,
    'notificationDevices',
    'active',
    true,
    300
  ).catch((err) => {
    console.warn(
      JSON.stringify({
        event: 'notification_recipients_query_failed',
        message: err instanceof Error ? err.message : String(err),
      })
    );
    return [] as NotificationDeviceDoc[];
  });

  const recipientIds = new Set<string>();
  for (const dev of activeDevices) {
    if (!dev.userId || dev.userId === excludeUid) continue;
    const devLocs = Array.isArray(dev.localityIds) ? dev.localityIds : [];
    const matches =
      targets.includes('loc_in_ga') ||
      devLocs.some((devLoc) => targets.some((target) => localityMatchesScope(devLoc, target)));
    if (matches) {
      recipientIds.add(dev.userId);
    }
  }
  return Array.from(recipientIds);
}

export async function processNotificationQueueBatch(
  batch: QueueMessageBatch<NotificationQueueJobPayload>,
  env: WorkerEnv
): Promise<{ acked: number; retried: number }> {
  let acked = 0;
  let retried = 0;
  for (const msg of batch.messages) {
    try {
      await deliverNotificationJobBatch({ job: msg.body, env });
      msg.ack();
      acked += 1;
    } catch {
      if (msg.attempts < 3) {
        msg.retry({ delaySeconds: Math.min(300, 30 * Math.pow(2, msg.attempts)) });
        retried += 1;
      } else {
        // Exceeded max retries — ack to avoid infinite poison-pill loop
        msg.ack();
        acked += 1;
      }
    }
  }
  return { acked, retried };
}

export async function processPendingExpoReceipts(
  env: WorkerEnv,
  fetchFn?: typeof fetch
): Promise<{ checkedDeliveries: number; disabledTokens: number; transientErrors: number }> {
  const saJson = env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!saJson?.trim()) {
    return { checkedDeliveries: 0, disabledTokens: 0, transientErrors: 0 };
  }
  const pending = await firestoreQueryByField<NotificationDeliveryRecord>(
    saJson,
    'notificationDeliveries',
    'receiptStatus',
    'pending',
    30
  ).catch(() => [] as NotificationDeliveryRecord[]);

  let checkedDeliveries = 0;
  let disabledTokens = 0;
  let transientErrors = 0;

  for (const record of pending) {
    if (!Array.isArray(record.ticketIds) || record.ticketIds.length === 0) {
      await firestorePatchDoc(saJson, 'notificationDeliveries', record.id, {
        receiptStatus: 'checked',
        updatedAt: Date.now(),
      }).catch(() => undefined);
      continue;
    }
    const res = await fetchExpoPushReceipts({
      ticketIds: record.ticketIds,
      expoAccessToken: env.EXPO_ACCESS_TOKEN,
      fetchFn,
    });
    const permanentFailures: Array<{ token: string; error: string }> = [];
    let hasTransient = res.transientError;

    for (const ticketId of record.ticketIds) {
      const receipt = res.receipts[ticketId];
      if (!receipt) {
        hasTransient = true;
        continue;
      }
      if (receipt.status === 'error') {
        const errCode = receipt.details?.error ?? 'UnknownError';
        const token = record.ticketTokens?.[ticketId] ?? '';
        if (PERMANENT_EXPO_ERRORS.has(errCode)) {
          if (token) permanentFailures.push({ token, error: errCode });
        } else {
          hasTransient = true;
        }
      }
    }

    if (permanentFailures.length > 0) {
      await disableTokensOnPermanentFailure(saJson, permanentFailures, Date.now());
      disabledTokens += permanentFailures.filter((f) => f.error === 'DeviceNotRegistered').length;
    }
    if (hasTransient) transientErrors += 1;

    const attempts = (record.receiptAttempts ?? 0) + 1;
    const nextStatus =
      !hasTransient || attempts >= 5 ? 'checked' : 'pending';
    await firestorePatchDoc(saJson, 'notificationDeliveries', record.id, {
      receiptStatus: nextStatus,
      receiptAttempts: attempts,
      ...(permanentFailures.length > 0
        ? {
            errors: [
              ...(record.errors ?? []),
              ...permanentFailures.map((f) => `receipt:${f.error}`),
            ].slice(0, 25),
          }
        : {}),
      updatedAt: Date.now(),
    }).catch(() => undefined);
    checkedDeliveries += 1;
  }

  return { checkedDeliveries, disabledTokens, transientErrors };
}

export async function runScheduledEventRemindersCycle(
  env: WorkerEnv
): Promise<{ eventsChecked: number; queuedOrSent: number }> {
  const saJson = env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!saJson?.trim()) return { eventsChecked: 0, queuedOrSent: 0 };

  const now = Date.now();
  const windowEnd = now + 24 * 3_600_000;
  const events = await firestoreListCollection<Record<string, unknown>>(saJson, 'events', 100).catch(
    () => []
  );

  let eventsChecked = 0;
  let queuedOrSent = 0;

  for (const evt of events) {
    const startAt = typeof evt['startAt'] === 'number' ? evt['startAt'] : 0;
    const status = String(evt['status'] ?? 'upcoming');
    if (status === 'cancelled' || startAt < now || startAt > windowEnd) continue;
    eventsChecked += 1;
    const evtId = String(evt['id'] ?? '');
    if (!evtId) continue;

    const localityIds = Array.isArray(evt['localityAncestors'])
      ? (evt['localityAncestors'] as string[])
      : typeof evt['localityId'] === 'string'
        ? [evt['localityId']]
        : ['loc_in_ga'];

    const recipients = await findActiveLocalityRecipients(saJson, localityIds);
    if (recipients.length === 0) continue;

    const title = sanitizePushText(`Upcoming event: ${String(evt['title'] ?? 'Goa Event')}`, 100);
    const venue = sanitizePushText(String(evt['venue'] ?? 'Goa'), 60, 'Goa');
    const res = await dispatchNotificationToRecipients({
      env,
      type: 'event_reminder',
      actorId: 'goa_connect_events',
      actorName: 'Goa Connect Events',
      targetType: 'event',
      targetId: evtId,
      title,
      body: `Starting soon at ${venue}. Tap to view details.`,
      dedupeKey: `event_24h_${evtId}`,
      recipientUserIds: recipients,
      preferQueue: true,
    });
    queuedOrSent += res.queued + res.deliveredDirect;
  }

  return { eventsChecked, queuedOrSent };
}

function isAdminUser(user: VerifiedFirebaseUser): boolean {
  return (
    user.role === 'admin' ||
    user.cmsRole === 'super_admin' ||
    user.cmsRole === 'admin'
  );
}

export async function handleNotificationRoutes(params: {
  request: Request;
  env: WorkerEnv;
  user: VerifiedFirebaseUser;
  pathname: string;
  respond: (status: number, body: unknown, extraHeaders?: Record<string, string>) => Response;
}): Promise<Response | null> {
  const { request, env, user, pathname, respond } = params;

  if (
    !pathname.startsWith('/api/notifications/') &&
    pathname !== '/api/notifications' &&
    pathname !== '/api/admin/notifications/send'
  ) {
    return null;
  }

  if (user.accountStatus !== 'active') {
    throw new PolicyError(403, 'Account is suspended or inactive.');
  }

  const now = Date.now();

  // 1. POST /api/notifications/devices/register
  if (request.method === 'POST' && pathname === '/api/notifications/devices/register') {
    if (user.isAnonymous) {
      throw new PolicyError(403, 'Sign in to register a device for push notifications.');
    }
    const body = await parseJson<{
      expoPushToken?: string;
      platform?: string;
      deviceId?: string;
      deviceName?: string;
      appVersion?: string;
      localityIds?: string[];
    }>(request);

    const token = typeof body.expoPushToken === 'string' ? body.expoPushToken.trim() : '';
    if (!isValidExpoPushToken(token)) {
      throw new PolicyError(400, 'Valid Expo push token is required.');
    }
    const platform =
      body.platform === 'ios' || body.platform === 'android' || body.platform === 'web'
        ? body.platform
        : null;
    if (!platform) {
      throw new PolicyError(400, 'Valid device platform (android | ios | web) is required.');
    }

    const authStr = resolveRouteAuth(request, env, true);
    const tokenHash = await sha256HexShort(token, 24);
    const docId = `dev_${tokenHash}`;
    const cleanDeviceId =
      typeof body.deviceId === 'string' && body.deviceId.trim()
        ? body.deviceId.trim().slice(0, 80)
        : docId;
    const localityIds = Array.isArray(body.localityIds)
      ? body.localityIds
          .filter((l): l is string => typeof l === 'string' && Boolean(l.trim()))
          .slice(0, 20)
      : [];

    const existing = await firestoreGetDoc<NotificationDeviceDoc>(
      authStr,
      'notificationDevices',
      docId
    ).catch(() => null);

    const deviceRecord: NotificationDeviceDoc = {
      id: docId,
      userId: user.uid,
      token,
      platform,
      deviceId: cleanDeviceId,
      deviceName: typeof body.deviceName === 'string' ? body.deviceName.trim().slice(0, 80) : null,
      appVersion: typeof body.appVersion === 'string' ? body.appVersion.trim().slice(0, 32) : null,
      localityIds: localityIds.length > 0 ? localityIds : ['loc_in_ga'],
      active: true,
      disabledReason: null,
      lastRegisteredAt: now,
      updatedAt: now,
      createdAt: existing?.createdAt ?? now,
    };

    await firestoreSetDoc(authStr, 'notificationDevices', docId, deviceRecord);
    return respond(200, { ok: true, device: { id: docId, platform, active: true } });
  }

  // 1b. POST /api/notifications/test (0 Firestore reads/writes — returns exact Expo ticket/error)
  if (request.method === 'POST' && pathname === '/api/notifications/test') {
    if (user.isAnonymous) {
      throw new PolicyError(403, 'Sign in with Google or Email to send a test push notification.');
    }
    const body = await parseJson<{ expoPushToken?: string }>(request);
    const token = typeof body.expoPushToken === 'string' ? body.expoPushToken.trim() : '';
    if (!token || !isValidExpoPushToken(token)) {
      throw new PolicyError(400, 'A valid ExponentPushToken[...] is required.');
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (env.EXPO_ACCESS_TOKEN?.trim()) {
      headers.Authorization = `Bearer ${env.EXPO_ACCESS_TOKEN.trim()}`;
    }

    const expoRes = await fetch(EXPO_PUSH_SEND_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify([
        {
          to: token,
          title: 'Goa Connect Test Push',
          body: 'Push notifications are working on this device!',
          sound: 'default',
          channelId: 'goa-connect-emergency',
          priority: 'high',
          data: { type: 'local_news', url: 'goaconnect://notifications' },
        },
      ]),
    });

    const rawText = await expoRes.text().catch(() => '');
    let parsed: { data?: Array<{ status?: string; id?: string; message?: string; details?: Record<string, unknown> }>; errors?: unknown[] } | null = null;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      // keep rawText for debugging
    }
    const ticket = parsed?.data?.[0] ?? null;
    const isOk = expoRes.ok && ticket?.status === 'ok';
    return respond(isOk ? 200 : 502, {
      ok: isOk,
      httpStatus: expoRes.status,
      ticket,
      error: isOk
        ? null
        : ticket?.message ||
          (ticket?.details?.error ? String(ticket.details.error) : null) ||
          rawText.slice(0, 300) ||
          'Expo Push API returned an error.',
    });
  }

  // 2. POST /api/notifications/devices/unregister
  if (request.method === 'POST' && pathname === '/api/notifications/devices/unregister') {
    const body = await parseJson<{
      expoPushToken?: string;
      deviceId?: string;
    }>(request);

    const token = typeof body.expoPushToken === 'string' ? body.expoPushToken.trim() : '';
    const authStr = resolveRouteAuth(request, env, true);
    let disabledCount = 0;

    if (token && isValidExpoPushToken(token)) {
      const tokenHash = await sha256HexShort(token, 24);
      const docId = `dev_${tokenHash}`;
      const existing = await firestoreGetDoc<NotificationDeviceDoc>(
        authStr,
        'notificationDevices',
        docId
      ).catch(() => null);
      if (existing && existing.userId === user.uid) {
        await firestorePatchDoc(authStr, 'notificationDevices', docId, {
          active: false,
          disabledReason: 'user_logout',
          updatedAt: now,
        });
        disabledCount += 1;
      }
    }

    if (disabledCount === 0 && env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim()) {
      const userDevices = await firestoreQueryByField<NotificationDeviceDoc>(
        env.FIREBASE_SERVICE_ACCOUNT_JSON,
        'notificationDevices',
        'userId',
        user.uid,
        25
      ).catch(() => []);
      for (const dev of userDevices) {
        if (
          dev.active &&
          (!body.deviceId || dev.deviceId === body.deviceId || dev.id === body.deviceId)
        ) {
          await firestorePatchDoc(env.FIREBASE_SERVICE_ACCOUNT_JSON, 'notificationDevices', dev.id, {
            active: false,
            disabledReason: 'user_logout',
            updatedAt: now,
          });
          disabledCount += 1;
        }
      }
    }

    return respond(200, { ok: true, disabledCount });
  }

  // 3. GET /api/notifications/preferences
  if (request.method === 'GET' && pathname === '/api/notifications/preferences') {
    const authStr = resolveRouteAuth(request, env, true);
    const preferences = await loadUserNotificationPrefs(authStr, user.uid);
    return respond(200, { preferences });
  }

  // 4. PATCH /api/notifications/preferences
  if (request.method === 'PATCH' && pathname === '/api/notifications/preferences') {
    if (user.isAnonymous) {
      throw new PolicyError(403, 'Sign in to customize notification preferences.');
    }
    const body = await parseJson<Partial<NotificationPrefsDoc>>(request);
    const authStr = resolveRouteAuth(request, env, true);
    const current = await loadUserNotificationPrefs(authStr, user.uid);
    const next: NotificationPrefsDoc = {
      postLikes: typeof body.postLikes === 'boolean' ? body.postLikes : current.postLikes,
      postComments:
        typeof body.postComments === 'boolean' ? body.postComments : current.postComments,
      commentReplies:
        typeof body.commentReplies === 'boolean' ? body.commentReplies : current.commentReplies,
      newFollowers:
        typeof body.newFollowers === 'boolean' ? body.newFollowers : current.newFollowers,
      localityPosts:
        typeof body.localityPosts === 'boolean' ? body.localityPosts : current.localityPosts,
      localNews: typeof body.localNews === 'boolean' ? body.localNews : current.localNews,
      citizenReportUpdates:
        typeof body.citizenReportUpdates === 'boolean'
          ? body.citizenReportUpdates
          : current.citizenReportUpdates,
      emergencyAlerts:
        typeof body.emergencyAlerts === 'boolean' ? body.emergencyAlerts : current.emergencyAlerts,
      eventReminders:
        typeof body.eventReminders === 'boolean' ? body.eventReminders : current.eventReminders,
      groupActivity:
        typeof body.groupActivity === 'boolean' ? body.groupActivity : current.groupActivity,
      marketplaceInquiries:
        typeof body.marketplaceInquiries === 'boolean'
          ? body.marketplaceInquiries
          : current.marketplaceInquiries,
      pushEnabled: typeof body.pushEnabled === 'boolean' ? body.pushEnabled : current.pushEnabled,
      updatedAt: now,
    };

    await firestoreSetDoc(authStr, 'notificationPreferences', user.uid, next);
    await firestorePatchDoc(authStr, `users/${user.uid}/private`, 'profile', {
      notificationPrefs: {
        postLikes: next.postLikes,
        postComments: next.postComments,
        commentReplies: next.commentReplies,
        newFollowers: next.newFollowers,
        localityPosts: next.localityPosts,
        localNews: next.localNews,
        citizenReportUpdates: next.citizenReportUpdates,
        emergencyAlerts: next.emergencyAlerts,
        eventReminders: next.eventReminders,
        groupActivity: next.groupActivity,
        marketplaceInquiries: next.marketplaceInquiries,
        pushEnabled: next.pushEnabled,
      },
      updatedAt: now,
    }).catch(() => undefined);

    return respond(200, { preferences: next });
  }

  // 5. GET /api/notifications
  if (request.method === 'GET' && pathname === '/api/notifications') {
    const url = new URL(request.url);
    const limitParam = Math.min(Math.max(1, Number(url.searchParams.get('limit') ?? 50) || 50), 100);
    const unreadOnly = url.searchParams.get('unreadOnly') === 'true';
    const authStr = resolveRouteAuth(request, env, true);

    const items = await firestoreListCollection<Record<string, unknown>>(
      authStr,
      `users/${user.uid}/notifications`,
      limitParam
    ).catch(() => []);

    const sorted = items
      .filter((item) => (unreadOnly ? item['readAt'] == null : true))
      .sort((a, b) => Number(b['createdAt'] ?? 0) - Number(a['createdAt'] ?? 0));
    const unreadCount = items.filter((item) => item['readAt'] == null).length;

    return respond(200, { items: sorted.slice(0, limitParam), unreadCount });
  }

  // 6. POST /api/notifications/read
  if (request.method === 'POST' && pathname === '/api/notifications/read') {
    const body = await parseJson<{
      notificationId?: string;
      notificationIds?: string[];
      markAll?: boolean;
    }>(request);
    const authStr = resolveRouteAuth(request, env, true);
    let updated = 0;

    if (body.markAll) {
      const items = await firestoreListCollection<{ id: string; readAt: number | null }>(
        authStr,
        `users/${user.uid}/notifications`,
        100
      ).catch(() => []);
      for (const item of items) {
        if (item.readAt === null && item.id) {
          await firestorePatchDoc(authStr, `users/${user.uid}/notifications`, item.id, {
            readAt: now,
          }).catch(() => undefined);
          updated += 1;
        }
      }
      return respond(200, { ok: true, updated });
    }

    const ids = Array.from(
      new Set([
        ...(typeof body.notificationId === 'string' && body.notificationId.trim()
          ? [body.notificationId.trim()]
          : []),
        ...(Array.isArray(body.notificationIds)
          ? body.notificationIds
              .filter((id): id is string => typeof id === 'string' && Boolean(id.trim()))
              .slice(0, 100)
          : []),
      ])
    );

    for (const id of ids) {
      await firestorePatchDoc(authStr, `users/${user.uid}/notifications`, id, {
        readAt: now,
      }).catch(() => undefined);
      updated += 1;
    }

    return respond(200, { ok: true, updated });
  }

  // 7. POST /api/notifications/events (Authoritative Firestore-backed domain event fan-out)
  if (request.method === 'POST' && pathname === '/api/notifications/events') {
    if (user.isAnonymous) {
      throw new PolicyError(403, 'Sign in required.');
    }
    const saJson = resolveRouteAuth(request, env, false);
    const body = await parseJson<{
      eventKind?: 'post_comment' | 'comment_reply' | 'post_like' | 'locality_post' | 'marketplace_inquiry';
      targetId?: string;
      commentId?: string;
      inquiryId?: string;
    }>(request);

    if (!body.eventKind || !body.targetId?.trim()) {
      throw new PolicyError(400, 'eventKind and targetId are required.');
    }
    const targetId = body.targetId.trim();

    if (body.eventKind === 'post_comment' || body.eventKind === 'comment_reply') {
      const commentId = body.commentId?.trim();
      if (!commentId) throw new PolicyError(400, 'commentId is required.');
      const [post, comment] = await Promise.all([
        firestoreGetDoc<Record<string, unknown>>(saJson, 'posts', targetId),
        firestoreGetDoc<Record<string, unknown>>(saJson, `posts/${targetId}/comments`, commentId),
      ]);
      if (!post || !comment || String(comment['authorId'] ?? '') !== user.uid) {
        throw new PolicyError(403, 'Comment authorship could not be verified.');
      }
      const actorSnap = (comment['authorSnapshot'] ?? {}) as { displayName?: string; avatarUrl?: string | null };
      const actorName = actorSnap.displayName || 'Neighbour';
      const parentId = typeof comment['parentCommentId'] === 'string' ? comment['parentCommentId'] : null;
      let recipientId = String(post['authorId'] ?? '');
      if (body.eventKind === 'comment_reply' && parentId) {
        const parentComment = await firestoreGetDoc<Record<string, unknown>>(
          saJson,
          `posts/${targetId}/comments`,
          parentId
        ).catch(() => null);
        if (parentComment?.['authorId']) {
          recipientId = String(parentComment['authorId']);
        }
      }
      const result = await dispatchNotificationToRecipients({
        env,
        type: body.eventKind,
        actorId: user.uid,
        actorName,
        actorAvatarUrl: actorSnap.avatarUrl ?? null,
        targetType: 'post',
        targetId,
        commentId,
        title:
          body.eventKind === 'comment_reply'
            ? `${actorName} replied to your comment`
            : `${actorName} commented on your post`,
        body: sanitizePushText(String(comment['body'] ?? ''), 120, 'Tap to read reply'),
        dedupeKey: commentId,
        recipientUserIds: recipientId ? [recipientId] : [],
      });
      return respond(200, { ok: true, ...result });
    }

    if (body.eventKind === 'post_like') {
      const [post, reaction] = await Promise.all([
        firestoreGetDoc<Record<string, unknown>>(saJson, 'posts', targetId),
        firestoreGetDoc<Record<string, unknown>>(saJson, `posts/${targetId}/reactions`, user.uid),
      ]);
      if (!post || !reaction) {
        throw new PolicyError(403, 'Post reaction could not be verified.');
      }
      const actorUser = await firestoreGetDoc<Record<string, unknown>>(saJson, 'users', user.uid).catch(
        () => null
      );
      const actorName = String(actorUser?.['displayName'] ?? 'A neighbour');
      const recipientId = String(post['authorId'] ?? '');
      const result = await dispatchNotificationToRecipients({
        env,
        type: 'post_like',
        actorId: user.uid,
        actorName,
        actorAvatarUrl:
          typeof actorUser?.['avatarUrl'] === 'string' ? actorUser['avatarUrl'] : null,
        targetType: 'post',
        targetId,
        title: `${actorName} liked your post`,
        body: sanitizePushText(String(post['body'] ?? ''), 100, 'View community reaction'),
        dedupeKey: `like_${targetId}_${user.uid}`,
        recipientUserIds: recipientId ? [recipientId] : [],
      });
      return respond(200, { ok: true, ...result });
    }

    if (body.eventKind === 'marketplace_inquiry') {
      const inquiryId = body.inquiryId?.trim() || targetId;
      const inquiry = await firestoreGetDoc<Record<string, unknown>>(
        saJson,
        'marketplaceInquiries',
        inquiryId
      );
      const participants = Array.isArray(inquiry?.['participants'])
        ? (inquiry['participants'] as string[])
        : [];
      if (!inquiry || !participants.includes(user.uid)) {
        throw new PolicyError(403, 'Marketplace inquiry participant verification failed.');
      }
      const recipients = participants.filter((p) => p !== user.uid);
      const isBuyer = String(inquiry['buyerId'] ?? '') === user.uid;
      const senderSnap = (isBuyer ? inquiry['buyerSnapshot'] : inquiry['sellerSnapshot']) as
        | { displayName?: string; avatarUrl?: string | null }
        | undefined;
      const actorName = senderSnap?.displayName || 'Neighbour';
      const listingId = String(inquiry['listingId'] ?? targetId);
      const listingTitle = sanitizePushText(
        String(inquiry['listingTitle'] ?? 'Marketplace Listing'),
        80
      );
      const result = await dispatchNotificationToRecipients({
        env,
        type: 'marketplace_inquiry',
        actorId: user.uid,
        actorName,
        actorAvatarUrl: senderSnap?.avatarUrl ?? null,
        targetType: 'marketplace',
        targetId: listingId,
        title: `${actorName} messaged about ${listingTitle}`,
        body: 'Tap to reply in Marketplace chat.',
        dedupeKey: `inq_${inquiryId}_${Number(inquiry['lastMessageAt'] ?? now)}`,
        recipientUserIds: recipients,
      });
      return respond(200, { ok: true, ...result });
    }

    if (body.eventKind === 'locality_post') {
      const post = await firestoreGetDoc<Record<string, unknown>>(saJson, 'posts', targetId);
      if (!post || (String(post['authorId'] ?? '') !== user.uid && !isAdminUser(user))) {
        throw new PolicyError(403, 'Post authorship could not be verified.');
      }
      const categoryTag = String(post['categoryTag'] ?? 'general_community');
      const eligibleCategoryTags = new Set([
        'lost_found',
        'water_electricity',
        'public_safety',
        'local_updates',
        'community_announcements',
        'public_information',
      ]);
      if (!eligibleCategoryTags.has(categoryTag)) {
        return respond(200, { ok: true, skipped: true, reason: 'Category not eligible for push fan-out' });
      }
      const localityId = String(post['localityId'] ?? 'loc_in_ga');
      const ancestors = Array.isArray(post['localityAncestors'])
        ? (post['localityAncestors'] as string[])
        : [localityId];
      const locName = String(
        (post['localitySnapshot'] as { name?: string } | undefined)?.name ?? 'your locality'
      );
      const isEmergencyCategory = categoryTag === 'public_safety' || categoryTag === 'water_electricity';
      const notifType: WorkerNotificationType =
        categoryTag === 'public_safety' ? 'emergency_alert' : 'locality_post';
      const labelPrefix =
        categoryTag === 'lost_found'
          ? 'Lost & Found'
          : categoryTag === 'water_electricity'
            ? 'Water & Power Update'
            : categoryTag === 'public_safety'
              ? 'Public Safety Alert'
              : 'Locality Update';
      const recipients = await findActiveLocalityRecipients(
        saJson,
        [localityId, ...ancestors],
        user.uid
      );
      const result = await dispatchNotificationToRecipients({
        env,
        type: notifType,
        actorId: user.uid,
        actorName: String(
          (post['authorSnapshot'] as { displayName?: string } | undefined)?.displayName ?? 'Neighbour'
        ),
        targetType: 'post',
        targetId,
        categoryTag,
        title: `${labelPrefix} in ${locName}`,
        body: sanitizePushText(String(post['body'] ?? ''), 120, `New ${labelPrefix} posted`),
        dedupeKey: `${categoryTag}_${targetId}`,
        recipientUserIds: recipients,
        preferQueue: isEmergencyCategory || recipients.length > BULK_QUEUE_THRESHOLD,
      });
      return respond(200, { ok: true, ...result });
    }

    throw new PolicyError(400, 'Unsupported eventKind.');
  }

  // 8. POST /api/admin/notifications/send (Admin-only broadcast or targeted notification)
  if (request.method === 'POST' && pathname === '/api/admin/notifications/send') {
    if (!isAdminUser(user)) {
      throw new PolicyError(403, 'Administrator privileges are required to send notifications.');
    }
    const saJson = resolveRouteAuth(request, env, false);
    const body = await parseJson<{
      type?: WorkerNotificationType;
      targetType?: WorkerNotificationTargetType;
      targetId?: string;
      title?: string;
      body?: string;
      localityId?: string;
      userIds?: string[];
      dedupeKey?: string;
    }>(request);

    if (!body.type || !(NOTIFICATION_TYPES_LIST as readonly string[]).includes(body.type)) {
      throw new PolicyError(400, 'Valid notification type is required.');
    }
    if (
      !body.targetType ||
      !(NOTIFICATION_TARGET_TYPES as readonly string[]).includes(body.targetType)
    ) {
      throw new PolicyError(400, 'Valid notification targetType is required.');
    }
    if (!body.targetId?.trim()) {
      throw new PolicyError(400, 'targetId is required.');
    }
    if (!body.title?.trim() || !body.body?.trim()) {
      throw new PolicyError(400, 'title and body are required.');
    }

    let recipients = Array.isArray(body.userIds)
      ? body.userIds.filter((id): id is string => typeof id === 'string' && Boolean(id.trim()))
      : [];
    if (recipients.length === 0) {
      recipients = await findActiveLocalityRecipients(
        saJson,
        [body.localityId?.trim() || 'loc_in_ga']
      );
    }

    const result = await dispatchNotificationToRecipients({
      env,
      type: body.type,
      actorId: user.uid,
      actorName: 'Goa Connect Admin',
      targetType: body.targetType,
      targetId: body.targetId.trim(),
      title: sanitizePushText(body.title, 100),
      body: sanitizePushText(body.body, 220),
      dedupeKey: body.dedupeKey?.trim() || `admin_${now}`,
      recipientUserIds: recipients,
      preferQueue: true,
    });

    return respond(200, { ok: true, recipientCount: recipients.length, ...result });
  }

  return respond(404, { error: 'Notification route not found.' });
}
