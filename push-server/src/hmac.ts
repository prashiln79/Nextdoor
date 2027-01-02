import crypto from 'node:crypto';

export const HMAC_TIMESTAMP_HEADER = 'x-gc-timestamp';
export const HMAC_NONCE_HEADER = 'x-gc-nonce';
export const HMAC_SIGNATURE_HEADER = 'x-gc-signature';
export const MAX_HMAC_SKEW_MS = 5 * 60_000;

export function sha256ShortHex(input: string, length = 24): string {
  return crypto.createHash('sha256').update(input).digest('hex').slice(0, length);
}

export function buildCanonicalSignatureInput(params: {
  method: string;
  pathname: string;
  timestamp: string;
  nonce: string;
  bodyText: string;
}): string {
  return [
    params.method.toUpperCase(),
    params.pathname,
    params.timestamp,
    params.nonce,
    params.bodyText,
  ].join('\n');
}

export function signRequestHeaders(params: {
  secret: string;
  method: string;
  pathname: string;
  bodyText: string;
  timestamp?: string;
  nonce?: string;
}): Record<string, string> {
  const timestamp = params.timestamp ?? String(Date.now());
  const nonce = params.nonce ?? crypto.randomBytes(16).toString('hex');
  const canonical = buildCanonicalSignatureInput({
    method: params.method,
    pathname: params.pathname,
    timestamp,
    nonce,
    bodyText: params.bodyText,
  });
  const signature = crypto
    .createHmac('sha256', params.secret)
    .update(canonical)
    .digest('hex');
  return {
    [HMAC_TIMESTAMP_HEADER]: timestamp,
    [HMAC_NONCE_HEADER]: nonce,
    [HMAC_SIGNATURE_HEADER]: signature,
  };
}

export function verifyConstantTimeToken(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
