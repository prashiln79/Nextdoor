import type { ExpoPushMessage, ExpoSendBatchResult, ExpoTicketResult } from './types.js';

export const EXPO_PUSH_SEND_URL = 'https://exp.host/--/api/v2/push/send';
export const EXPO_PUSH_RECEIPTS_URL = 'https://exp.host/--/api/v2/push/getReceipts';
export const EXPO_MAX_BATCH_SIZE = 100;
export const EXPO_MAX_RECEIPTS_BATCH = 300;

const PERMANENT_EXPO_ERROR_CODES = new Set([
  'DeviceNotRegistered',
  'MessageTooBig',
  'InvalidCredentials',
  'MismatchSenderId',
]);

export function isValidExpoPushToken(token: string): boolean {
  const clean = token.trim();
  return (
    clean.startsWith('ExponentPushToken[') ||
    clean.startsWith('ExpoPushToken[')
  ) && clean.endsWith(']');
}

export async function sendExpoPushBatch(params: {
  messages: ExpoPushMessage[];
  expoAccessToken?: string;
  fetchFn?: typeof fetch;
}): Promise<ExpoSendBatchResult> {
  const fetchImpl = params.fetchFn ?? fetch;
  const result: ExpoSendBatchResult = {
    okTickets: [],
    permanentErrors: [],
    transientErrors: [],
    ambiguousNetworkError: null,
  };

  for (let i = 0; i < params.messages.length; i += EXPO_MAX_BATCH_SIZE) {
    const batch = params.messages.slice(i, i + EXPO_MAX_BATCH_SIZE);
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Accept-Encoding': 'gzip, deflate',
      'Content-Type': 'application/json',
    };
    if (params.expoAccessToken?.trim()) {
      headers.Authorization = `Bearer ${params.expoAccessToken.trim()}`;
    }

    let res: Response;
    try {
      res = await fetchImpl(EXPO_PUSH_SEND_URL, {
        method: 'POST',
        headers,
        body: JSON.stringify(batch),
      });
    } catch (err) {
      // Network timeout/reset after sending: delivery outcome is ambiguous,
      // so callers must NOT blindly re-send without checking idempotency.
      result.ambiguousNetworkError = err instanceof Error ? err.message : String(err);
      return result;
    }

    if (res.status === 429 || res.status >= 500) {
      const msg = `Expo Push API HTTP ${res.status}`;
      for (const item of batch) {
        result.transientErrors.push({ token: item.to, error: msg });
      }
      continue;
    }

    if (!res.ok) {
      const msg = `Expo Push API HTTP ${res.status}`;
      for (const item of batch) {
        result.permanentErrors.push({ token: item.to, error: msg });
      }
      continue;
    }

    const body = (await res.json().catch(() => null)) as { data?: ExpoTicketResult[] } | null;
    const tickets = Array.isArray(body?.data) ? body.data : [];
    for (let j = 0; j < batch.length; j += 1) {
      const token = batch[j]!.to;
      const ticket = tickets[j];
      if (ticket?.status === 'ok' && ticket.id) {
        result.okTickets.push({ token, ticketId: ticket.id });
      } else {
        const errCode = ticket?.details?.error ?? ticket?.message ?? 'UnknownExpoError';
        if (PERMANENT_EXPO_ERROR_CODES.has(errCode)) {
          result.permanentErrors.push({ token, error: errCode });
        } else {
          result.transientErrors.push({ token, error: errCode });
        }
      }
    }
  }

  return result;
}

export async function fetchExpoReceipts(params: {
  ticketIds: string[];
  expoAccessToken?: string;
  fetchFn?: typeof fetch;
}): Promise<Record<string, ExpoTicketResult>> {
  const fetchImpl = params.fetchFn ?? fetch;
  const out: Record<string, ExpoTicketResult> = {};
  for (let i = 0; i < params.ticketIds.length; i += EXPO_MAX_RECEIPTS_BATCH) {
    const chunk = params.ticketIds.slice(i, i + EXPO_MAX_RECEIPTS_BATCH);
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
    });
    if (!res.ok) continue;
    const body = (await res.json().catch(() => null)) as {
      data?: Record<string, ExpoTicketResult>;
    } | null;
    if (body?.data && typeof body.data === 'object') {
      Object.assign(out, body.data);
    }
  }
  return out;
}

export function isPermanentReceiptError(errorCode: string): boolean {
  return PERMANENT_EXPO_ERROR_CODES.has(errorCode);
}
