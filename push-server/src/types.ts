export interface NotificationJobPayload {
  jobId: string;
  batchIndex: number;
  dedupeKey: string;
  type: string;
  actorId: string;
  actorName: string;
  actorAvatarUrl: string | null;
  targetType: string;
  targetId: string;
  commentId?: string | null;
  deepLink: string;
  title: string;
  body: string;
  channelId: string;
  priority: 'default' | 'high';
  recipientUserIds: string[];
  createdAt: number;
}

export interface ClaimedWorkerJob {
  id: string;
  idempotencyKey: string;
  payload: NotificationJobPayload;
  attempts: number;
  maxAttempts: number;
  leaseUntil: number;
}

export type LocalJobStatus = 'pending' | 'processing' | 'completed' | 'dead_letter';

export interface LocalJobRow {
  id: string;
  idempotency_key: string;
  status: LocalJobStatus;
  payload_json: string;
  attempts: number;
  max_attempts: number;
  next_run_at: number;
  locked_at: number | null;
  lock_owner: string | null;
  last_error: string | null;
  created_at: number;
  updated_at: number;
}

export interface DeviceRecord {
  id: string;
  userId: string;
  token: string;
  platform: 'android' | 'ios' | 'web';
  active: boolean;
  localityIds?: string[];
}

export interface ExpoPushMessage {
  to: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  channelId?: string;
  sound?: 'default';
  priority?: 'default' | 'high';
}

export interface ExpoTicketResult {
  status: 'ok' | 'error';
  id?: string;
  message?: string;
  details?: { error?: string };
}

export interface ExpoSendBatchResult {
  okTickets: Array<{ token: string; ticketId: string }>;
  permanentErrors: Array<{ token: string; error: string }>;
  transientErrors: Array<{ token: string; error: string }>;
  ambiguousNetworkError: string | null;
}

export interface PushServerHealthStats {
  ok: boolean;
  workerId: string;
  uptimeSeconds: number;
  queueDepth: number;
  pendingJobs: number;
  processingJobs: number;
  deadLetterJobs: number;
  successfulDeliveries: number;
  failedDeliveries: number;
  totalRetries: number;
  lastSuccessfulDeliveryAt: number | null;
  lastPollAt: number | null;
  lastWorkerError: string | null;
  recentExpoErrorCount: number;
}
