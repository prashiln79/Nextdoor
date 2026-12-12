import type {
  AuthAccountState,
  RestrictedActionKind,
} from '../../../shared';

export interface RateLimitStorageAdapter {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
}

const GUEST_RATE_STORAGE_PREFIX = 'goaconnect_guest_rl_v1_';
const memoryRateWindow = new Map<string, number[]>();

export async function checkSlidingWindowRateLimit(params: {
  uid: string;
  bucketKey: string;
  maxCount: number;
  windowMs: number;
  nowMs?: number;
  storage?: RateLimitStorageAdapter;
}): Promise<{ allowed: boolean; remaining: number; resetInSeconds: number }> {
  const now = params.nowMs ?? Date.now();
  const cutoff = now - params.windowMs;
  const fullKey = `${GUEST_RATE_STORAGE_PREFIX}${params.uid}_${params.bucketKey}`;

  let history = memoryRateWindow.get(fullKey) ?? [];
  if (history.length === 0 && params.storage) {
    try {
      const raw = await params.storage.getItem(fullKey);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          history = parsed.filter((v): v is number => typeof v === 'number');
        }
      }
    } catch {
      // Fall back to in-memory window if storage unavailable
    }
  }

  const active = history.filter((t) => t > cutoff);
  if (active.length >= params.maxCount) {
    const oldest = active[0] ?? now;
    const resetInSeconds = Math.max(1, Math.ceil((oldest + params.windowMs - now) / 1000));
    memoryRateWindow.set(fullKey, active);
    return {
      allowed: false,
      remaining: 0,
      resetInSeconds,
    };
  }

  const next = [...active, now];
  memoryRateWindow.set(fullKey, next);
  if (params.storage) {
    try {
      await params.storage.setItem(fullKey, JSON.stringify(next));
    } catch {
      // Non-fatal
    }
  }

  return {
    allowed: true,
    remaining: Math.max(0, params.maxCount - next.length),
    resetInSeconds: Math.ceil(params.windowMs / 1000),
  };
}

export type AuthAnalyticsEventName =
  | 'guest_session_created'
  | 'guest_to_email_converted'
  | 'guest_to_google_converted'
  | 'registration_prompt_shown'
  | 'registration_prompt_converted'
  | 'account_link_failed'
  | 'guest_activity'
  | 'guest_email_verification_sent'
  | 'guest_account_conflict_resolved';

export type AnalyticsDispatcher = (
  eventName: AuthAnalyticsEventName,
  params?: Record<string, string | number | boolean>
) => Promise<void> | void;

let analyticsDispatcher: AnalyticsDispatcher = () => undefined;

export function setAuthAnalyticsDispatcher(fn: AnalyticsDispatcher): void {
  analyticsDispatcher = fn;
}

export function setAuthAnalyticsDispatcherForTests(fn: AnalyticsDispatcher): void {
  analyticsDispatcher = fn;
}

export function trackAuthAnalyticsEvent(
  eventName: AuthAnalyticsEventName,
  params?: Record<string, string | number | boolean>
): void {
  void Promise.resolve(analyticsDispatcher(eventName, params)).catch(() => undefined);
}

export function trackGuestActivityIfApplicable(params: {
  accountState: AuthAccountState;
  activityType: string;
  localityId?: string;
}): void {
  if (params.accountState !== 'GUEST') return;
  trackAuthAnalyticsEvent('guest_activity', {
    activity_type: params.activityType,
    locality_id: params.localityId ?? 'unknown',
  });
}

export function trackPromptShownAndConverted(params: {
  action: RestrictedActionKind;
  sourceScreen: string;
  accountState: AuthAccountState;
  method?: 'google' | 'email';
  converted: boolean;
}): void {
  if (params.converted) {
    trackAuthAnalyticsEvent('registration_prompt_converted', {
      action: params.action,
      source_screen: params.sourceScreen,
      method: params.method ?? 'unknown',
    });
  } else {
    trackAuthAnalyticsEvent('registration_prompt_shown', {
      action: params.action,
      source_screen: params.sourceScreen,
      account_state: params.accountState,
    });
  }
}
