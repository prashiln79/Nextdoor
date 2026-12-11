const encoder = new TextEncoder();

function toHex(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let out = '';
  for (let i = 0; i < arr.length; i += 1) {
    out += arr[i]!.toString(16).padStart(2, '0');
  }
  return out;
}

function toArrayBuffer(view: ArrayBuffer | Uint8Array): ArrayBuffer {
  if (view instanceof ArrayBuffer) return view;
  const copy = new Uint8Array(new ArrayBuffer(view.byteLength));
  copy.set(view);
  return copy.buffer;
}

async function sha256Hex(value: string | Uint8Array): Promise<string> {
  const data = typeof value === 'string' ? encoder.encode(value) : toArrayBuffer(value);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return toHex(digest);
}

async function hmacSha256(key: ArrayBuffer | Uint8Array | string, data: string): Promise<ArrayBuffer> {
  const rawKey =
    typeof key === 'string'
      ? encoder.encode(key)
      : toArrayBuffer(key);
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    rawKey,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  return crypto.subtle.sign('HMAC', cryptoKey, encoder.encode(data));
}

async function deriveSigningKey(
  secretAccessKey: string,
  dateStamp: string,
  region = 'auto',
  service = 's3'
): Promise<ArrayBuffer> {
  const kDate = await hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = await hmacSha256(kDate, region);
  const kService = await hmacSha256(kRegion, service);
  return hmacSha256(kService, 'aws4_request');
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

function encodePathSegments(key: string): string {
  return key
    .split('/')
    .map((segment) => encodeRfc3986(segment))
    .join('/');
}

function formatAmzDate(date: Date): { amzDate: string; dateStamp: string } {
  const iso = date.toISOString();
  const dateStamp = iso.slice(0, 10).replace(/-/g, '');
  const timeStamp = iso.slice(11, 19).replace(/:/g, '');
  return { amzDate: `${dateStamp}T${timeStamp}Z`, dateStamp };
}

export interface PresignR2UrlParams {
  method: 'PUT' | 'GET';
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
  objectKey: string;
  expiresInSeconds: number;
  contentType?: string;
  cacheControl?: string;
  now?: Date;
}

/**
 * Generates an AWS Signature Version 4 presigned URL for Cloudflare R2 S3-compatible endpoint
 * using Web Crypto API (compatible with Cloudflare Workers runtime with zero Node polyfills).
 */
export async function createR2PresignedUrl(params: PresignR2UrlParams): Promise<string> {
  const ttl = Math.max(30, Math.min(600, Math.round(params.expiresInSeconds)));
  const now = params.now ?? new Date();
  const { amzDate, dateStamp } = formatAmzDate(now);
  const region = 'auto';
  const service = 's3';

  const host = `${params.accountId}.r2.cloudflarestorage.com`;
  const cleanKey = params.objectKey.replace(/^\/+/, '');
  const canonicalUri = `/${encodeRfc3986(params.bucketName)}/${encodePathSegments(cleanKey)}`;
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;

  const signedHeaderMap: Record<string, string> = { host };
  if (params.method === 'PUT' && params.contentType) {
    signedHeaderMap['content-type'] = params.contentType;
  }
  if (params.method === 'PUT' && params.cacheControl) {
    signedHeaderMap['cache-control'] = params.cacheControl;
  }

  const sortedHeaderKeys = Object.keys(signedHeaderMap).sort();
  const canonicalHeaders = sortedHeaderKeys
    .map((k) => `${k}:${signedHeaderMap[k]!.trim()}\n`)
    .join('');
  const signedHeaders = sortedHeaderKeys.join(';');

  const queryParams: Array<[string, string]> = [
    ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
    ['X-Amz-Credential', `${params.accessKeyId}/${credentialScope}`],
    ['X-Amz-Date', amzDate],
    ['X-Amz-Expires', String(ttl)],
    ['X-Amz-SignedHeaders', signedHeaders],
  ];
  queryParams.sort((a, b) => a[0].localeCompare(b[0]));

  const canonicalQueryString = queryParams
    .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
    .join('&');

  const canonicalRequest = [
    params.method,
    canonicalUri,
    canonicalQueryString,
    canonicalHeaders,
    signedHeaders,
    'UNSIGNED-PAYLOAD',
  ].join('\n');

  const canonicalRequestHash = await sha256Hex(canonicalRequest);
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    canonicalRequestHash,
  ].join('\n');

  const signingKey = await deriveSigningKey(
    params.secretAccessKey,
    dateStamp,
    region,
    service
  );
  const signature = toHex(await hmacSha256(signingKey, stringToSign));

  return `https://${host}${canonicalUri}?${canonicalQueryString}&X-Amz-Signature=${signature}`;
}
