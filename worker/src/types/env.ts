export interface R2ObjectSummary {
  key: string;
  size: number;
  etag: string;
}

export interface R2ListedObjects {
  objects: R2ObjectSummary[];
  truncated: boolean;
  cursor?: string;
}

export interface R2ObjectBody {
  text(): Promise<string>;
  json<T = unknown>(): Promise<T>;
  etag?: string;
  size?: number;
}

export interface R2BucketBinding {
  delete(keys: string | string[]): Promise<void>;
  list(options?: { prefix?: string; limit?: number; cursor?: string }): Promise<R2ListedObjects>;
  head(key: string): Promise<R2ObjectSummary | null>;
  get?(key: string): Promise<R2ObjectBody | null>;
  put?(
    key: string,
    value: string | ArrayBuffer | ArrayBufferView | ReadableStream | Blob | null,
    options?: {
      httpMetadata?: { contentType?: string; cacheControl?: string };
      customMetadata?: Record<string, string>;
    }
  ): Promise<R2ObjectSummary | null>;
}

export interface KVNamespaceBinding {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

export interface QueueBinding<T = unknown> {
  send(message: T): Promise<void>;
  sendBatch?(messages: Array<{ body: T }>): Promise<void>;
}

export interface QueueMessage<T = unknown> {
  id: string;
  timestamp: Date;
  body: T;
  attempts: number;
  ack: () => void;
  retry: (options?: { delaySeconds?: number }) => void;
}

export interface QueueMessageBatch<T = unknown> {
  queue: string;
  messages: QueueMessage<T>[];
  ackAll?: () => void;
  retryAll?: (options?: { delaySeconds?: number }) => void;
}

export interface WorkerScheduledController {
  cron: string;
  scheduledTime: number;
  noRetry: () => void;
}

export interface WorkerExecutionContext {
  waitUntil: (promise: Promise<unknown>) => void;
  passThroughOnException: () => void;
}

export interface WorkerEnv {
  FIREBASE_PROJECT_ID: string;
  R2_PUBLIC_BUCKET_NAME: string;
  R2_PRIVATE_BUCKET_NAME: string;
  R2_PUBLIC_BASE_URL: string;
  ALLOWED_ORIGINS?: string;
  NEWS_BOT_USER_AGENT?: string;
  DAILY_REQUEST_WARNING?: string;
  DAILY_REQUEST_CRITICAL?: string;
  CPU_MS_WARNING?: string;
  CPU_MS_CRITICAL?: string;
  CRON_MAX_SOURCES?: string;
  CRON_MAX_ARTICLES_PER_SOURCE?: string;

  // R2 S3 API credentials stored exclusively in Cloudflare Worker Secrets
  R2_ACCOUNT_ID: string;
  R2_ACCESS_KEY_ID: string;
  R2_SECRET_ACCESS_KEY: string;

  // Service Account JSON secret for Firebase REST Admin operations & Push fan-out
  FIREBASE_SERVICE_ACCOUNT_JSON?: string;

  // Optional Expo Push Access Token (only needed if Enhanced Security is enabled in Expo)
  EXPO_ACCESS_TOKEN?: string;

  // Cloudflare R2 bucket bindings
  R2_PUBLIC?: R2BucketBinding;
  R2_PRIVATE?: R2BucketBinding;

  // Optional KV store for multi-POP rate limiting
  RATE_LIMIT_KV?: KVNamespaceBinding;

  // Optional Cloudflare Queue binding for bulk notification fan-out
  NOTIFICATION_QUEUE?: QueueBinding;
}
