import { PolicyError } from './mediaPolicy';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
  '169.254.169.254',
  '100.100.100.200',
  '0.0.0.0',
  '::1',
  '::',
]);

const TRACKING_QUERY_PARAMS = new Set([
  'fbclid',
  'gclid',
  'dclid',
  'gbraid',
  'wbraid',
  'msclkid',
  'mc_cid',
  'mc_eid',
  'igshid',
  'yclid',
  'ref',
  'ref_src',
  '_ga',
  '_gl',
  'spm',
]);

function parseIpv4Host(hostname: string): [number, number, number, number] | null {
  const parts = hostname.split('.');
  if (parts.length !== 4) {
    // Also reject single integer / hex / octal IPv4 shortcuts such as http://2130706433 or http://0x7f000001
    if (/^\d+$/.test(hostname) || /^0x[0-9a-f]+$/i.test(hostname)) {
      return [127, 0, 0, 1];
    }
    return null;
  }
  const nums: number[] = [];
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    if (part.length > 1 && part.startsWith('0')) {
      // Reject octal ambiguity like 0177.0.0.1
      return [127, 0, 0, 1];
    }
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    nums.push(n);
  }
  return [nums[0]!, nums[1]!, nums[2]!, nums[3]!];
}

function isPrivateOrReservedIpv4([a, b]: [number, number, number, number]): boolean {
  if (a === 0 || a === 10 || a === 127) return true; // Current network, RFC1918, Loopback
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 169 && b === 254) return true; // Link-local & Cloud Metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 0) return true; // IETF protocol / TEST-NET-1
  if (a === 192 && b === 168) return true; // RFC1918
  if (a === 198 && (b === 18 || b === 19 || b === 51)) return true; // Benchmarking / TEST-NET-2
  if (a === 203 && b === 0) return true; // TEST-NET-3
  if (a >= 224) return true; // Multicast & Reserved
  return false;
}

function isPrivateOrReservedIpv6(rawHost: string): boolean {
  const host = rawHost.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host.includes(':')) return false;

  if (host === '::' || host === '::1' || host === '0:0:0:0:0:0:0:1') return true;
  if (host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd') || host.startsWith('ff')) {
    return true;
  }
  if (host.startsWith('::ffff:')) {
    const v4Part = host.slice('::ffff:'.length);
    const v4 = parseIpv4Host(v4Part);
    return v4 ? isPrivateOrReservedIpv4(v4) : true;
  }
  return false;
}

/**
 * Validates that an external publisher/feed/article URL is public HTTP(S),
 * contains no credentials, and does not target localhost or private/metadata IP ranges.
 */
export function assertSafeExternalUrl(rawUrl: string): URL {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) {
    throw new PolicyError(400, 'URL is required and must be under 2048 characters.');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new PolicyError(400, `Malformed URL: ${trimmed}`);
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new PolicyError(400, `Unsupported URL scheme "${parsed.protocol}". Only http(s) allowed.`);
  }
  if (parsed.username || parsed.password) {
    throw new PolicyError(400, 'URLs containing embedded credentials are not permitted.');
  }
  if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
    throw new PolicyError(400, `Non-standard port "${parsed.port}" is blocked for external feeds.`);
  }

  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (!host || BLOCKED_HOSTNAMES.has(host)) {
    throw new PolicyError(403, `Blocked internal or localhost destination: ${host || 'empty'}`);
  }
  if (
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.home') ||
    host.endsWith('.lan')
  ) {
    throw new PolicyError(403, `Blocked private domain suffix: ${host}`);
  }
  if (isPrivateOrReservedIpv6(host)) {
    throw new PolicyError(403, `Blocked private/reserved IPv6 destination: ${host}`);
  }

  const v4 = parseIpv4Host(host);
  if (v4) {
    if (isPrivateOrReservedIpv4(v4)) {
      throw new PolicyError(403, `Blocked private/reserved IPv4 destination: ${host}`);
    }
  } else if (!host.includes('.')) {
    throw new PolicyError(403, `Single-label internal hostnames are not allowed: ${host}`);
  }

  return parsed;
}

/**
 * Produces a deterministic canonical URL by stripping analytics tracking parameters,
 * hash fragments, default ports, and trailing slashes while enforcing SSRF checks.
 */
export function canonicalizeArticleUrl(rawUrl: string): string {
  const parsed = assertSafeExternalUrl(rawUrl);
  parsed.hash = '';
  parsed.hostname = parsed.hostname.toLowerCase();
  if ((parsed.protocol === 'https:' && parsed.port === '443') || (parsed.protocol === 'http:' && parsed.port === '80')) {
    parsed.port = '';
  }

  const cleanParams = new URLSearchParams();
  const entries = Array.from(parsed.searchParams.entries()).sort(([a], [b]) => a.localeCompare(b));
  for (const [key, val] of entries) {
    const lower = key.toLowerCase();
    if (lower.startsWith('utm_') || TRACKING_QUERY_PARAMS.has(lower)) {
      continue;
    }
    cleanParams.append(key, val);
  }
  const queryStr = cleanParams.toString();
  parsed.search = queryStr ? `?${queryStr}` : '';

  let pathname = parsed.pathname.replace(/\/{2,}/g, '/');
  if (pathname.length > 1 && pathname.endsWith('/')) {
    pathname = pathname.slice(0, -1);
  }
  parsed.pathname = pathname || '/';

  return parsed.toString();
}

export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export const TEMPORARY_HTTP_FAILURE_STATUSES = new Set([429, 500, 502, 503, 504]);
export const DEFAULT_FEED_USER_AGENT =
  'GoaConnectFeedBot/1.1 (+https://prashiln79.github.io/Nextdoor/; rss-atom-validator)';

const SENSITIVE_QUERY_KEYS = new Set([
  'token',
  'access_token',
  'api_key',
  'apikey',
  'key',
  'secret',
  'auth',
  'password',
  'sig',
  'signature',
]);

export function isTemporaryHttpStatus(status: number | null | undefined): boolean {
  return typeof status === 'number' && TEMPORARY_HTTP_FAILURE_STATUSES.has(status);
}

export function sanitizeUrlForLog(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    parsed.username = '';
    parsed.password = '';
    const kept = new URLSearchParams();
    parsed.searchParams.forEach((value, key) => {
      if (SENSITIVE_QUERY_KEYS.has(key.toLowerCase())) {
        kept.set(key, '[REDACTED]');
      } else {
        kept.set(key, value);
      }
    });
    const qs = kept.toString();
    return `${parsed.origin}${parsed.pathname}${qs ? `?${qs}` : ''}`;
  } catch {
    return '[invalid-url]';
  }
}

export function calculateBackoffDelayMs(
  attempt: number,
  options?: {
    baseBackoffMs?: number;
    maxBackoffMs?: number;
    retryAfterHeader?: string | null;
    randomFn?: () => number;
  }
): number {
  const baseMs = Math.max(50, options?.baseBackoffMs ?? 350);
  const maxMs = Math.max(baseMs, options?.maxBackoffMs ?? 2500);
  const retryAfterRaw = options?.retryAfterHeader?.trim() ?? '';
  if (/^\d+$/.test(retryAfterRaw)) {
    const headerMs = Number(retryAfterRaw) * 1000;
    if (Number.isFinite(headerMs) && headerMs > 0) {
      return Math.min(maxMs, headerMs);
    }
  }
  const expMs = Math.min(maxMs, baseMs * 2 ** Math.max(0, attempt - 1));
  const jitterRatio = Math.max(0, Math.min(1, (options?.randomFn ?? Math.random)())) * 0.25;
  return Math.min(maxMs, Math.round(expMs * (1 + jitterRatio)));
}

export interface FetchAttemptTelemetry {
  attempt: number;
  status: number | null;
  durationMs: number;
  backoffMs: number;
}

export interface BoundedFetchResult {
  finalUrl: string;
  status: number;
  contentType: string;
  text: string;
  truncated?: boolean;
  responseTimeMs: number;
  retryAttempts: number;
  attemptLogs?: FetchAttemptTelemetry[];
}

async function readStreamBounded(
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number,
  truncateOnLimit = false
): Promise<{ text: string; truncated: boolean }> {
  if (!body) return { text: '', truncated: false };
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  let truncated = false;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      if (totalBytes + value.byteLength > maxBytes) {
        if (truncateOnLimit) {
          const remaining = Math.max(0, maxBytes - totalBytes);
          if (remaining > 0) {
            chunks.push(value.subarray(0, remaining));
            totalBytes += remaining;
          }
          truncated = true;
          await reader.cancel().catch(() => undefined);
          break;
        }
        await reader.cancel().catch(() => undefined);
        throw new PolicyError(413, `Remote response exceeded ${Math.round(maxBytes / 1024)} KB size limit.`);
      }
      totalBytes += value.byteLength;
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return {
    text: new TextDecoder('utf-8', { fatal: false }).decode(merged),
    truncated,
  };
}

/**
 * Performs a bounded HTTP GET with manual redirect verification (blocking SSRF redirects
 * into private/loopback targets), streaming body cap, request timeout, descriptive User-Agent,
 * and optional bounded exponential backoff + jitter for temporary HTTP failures (429/5xx).
 */
export async function fetchBoundedExternalText(params: {
  url: string;
  fetcher?: typeof fetch;
  maxBytes?: number;
  truncateOnLimit?: boolean;
  timeoutMs?: number;
  maxRedirects?: number;
  maxRetries?: number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  retryOnStatuses?: ReadonlySet<number>;
  sleepFn?: (ms: number) => Promise<void>;
  randomFn?: () => number;
  accept?: string;
  userAgent?: string;
  customHeaders?: Record<string, string>;
}): Promise<BoundedFetchResult> {
  const fetcher = params.fetcher ?? fetch;
  const maxBytes = params.maxBytes ?? 2 * 1024 * 1024;
  const timeoutMs = params.timeoutMs ?? 10_000;
  const maxRedirects = params.maxRedirects ?? 4;
  const maxRetries = Math.max(0, Math.min(4, Math.floor(params.maxRetries ?? 0)));
  const retryStatuses = params.retryOnStatuses ?? TEMPORARY_HTTP_FAILURE_STATUSES;
  const sleepFn =
    params.sleepFn ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const userAgent = (params.userAgent?.trim() || DEFAULT_FEED_USER_AGENT);
  const safeLogUrl = sanitizeUrlForLog(params.url);

  const attemptLogs: FetchAttemptTelemetry[] = [];
  const overallStartedAt = Date.now();
  let lastTransientError: PolicyError | null = null;

  for (let attempt = 1; attempt <= maxRetries + 1; attempt += 1) {
    const attemptStartedAt = Date.now();
    let currentUrl = assertSafeExternalUrl(params.url).toString();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      let attemptResult: Omit<BoundedFetchResult, 'responseTimeMs' | 'retryAttempts' | 'attemptLogs'> | null =
        null;
      let retryAfterHeader: string | null = null;

      for (let hop = 0; hop <= maxRedirects; hop += 1) {
        assertSafeExternalUrl(currentUrl);
        const res = await fetcher(currentUrl, {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            Accept:
              params.accept ??
              'application/atom+xml, application/rss+xml, application/xml, text/xml;q=0.9, application/json;q=0.8, text/html;q=0.7',
            'Accept-Language': 'en-US,en;q=0.8',
            'User-Agent': userAgent,
            ...(params.customHeaders ?? {}),
          },
        });

        if (res.status >= 300 && res.status < 400) {
          const location = res.headers.get('location');
          if (!location) {
            throw new PolicyError(502, `Redirect (${res.status}) missing Location header.`);
          }
          const resolved = new URL(location, currentUrl).toString();
          assertSafeExternalUrl(resolved);
          currentUrl = resolved;
          continue;
        }

        retryAfterHeader = res.headers.get('retry-after');
        const contentType = res.headers.get('content-type') ?? '';
        const { text, truncated } = await readStreamBounded(
          res.body,
          maxBytes,
          Boolean(params.truncateOnLimit)
        );
        attemptResult = {
          finalUrl: currentUrl,
          status: res.status,
          contentType,
          text,
          truncated,
        };
        break;
      }

      if (!attemptResult) {
        throw new PolicyError(502, `Exceeded maximum ${maxRedirects} redirects for ${params.url}`);
      }

      const attemptDurationMs = Date.now() - attemptStartedAt;
      const shouldRetry =
        attempt <= maxRetries && retryStatuses.has(attemptResult.status);
      const backoffMs = shouldRetry
        ? calculateBackoffDelayMs(attempt, {
            baseBackoffMs: params.baseBackoffMs,
            maxBackoffMs: params.maxBackoffMs,
            retryAfterHeader,
            randomFn: params.randomFn,
          })
        : 0;

      attemptLogs.push({
        attempt,
        status: attemptResult.status,
        durationMs: attemptDurationMs,
        backoffMs,
      });

      if (shouldRetry) {
        console.warn(
          `[feed-fetch] temporary HTTP ${attemptResult.status} on attempt ${attempt}/${maxRetries + 1} (${attemptDurationMs}ms, backoff=${backoffMs}ms) url=${safeLogUrl}`
        );
        await sleepFn(backoffMs);
        continue;
      }

      const totalDurationMs = Date.now() - overallStartedAt;
      console.info(
        `[feed-fetch] completed status=${attemptResult.status} durationMs=${totalDurationMs} retries=${attempt - 1} url=${safeLogUrl}`
      );
      return {
        ...attemptResult,
        responseTimeMs: totalDurationMs,
        retryAttempts: attempt - 1,
        attemptLogs,
      };
    } catch (err) {
      const attemptDurationMs = Date.now() - attemptStartedAt;
      let policyErr: PolicyError;
      if (err instanceof PolicyError) {
        policyErr = err;
      } else if (err instanceof Error && err.name === 'AbortError') {
        policyErr = new PolicyError(504, `Timed out fetching external URL (${timeoutMs} ms).`);
      } else {
        policyErr = new PolicyError(
          502,
          err instanceof Error ? `External fetch failed: ${err.message}` : 'External fetch failed.'
        );
      }

      const canRetryTransient =
        attempt <= maxRetries && retryStatuses.has(policyErr.status);
      const backoffMs = canRetryTransient
        ? calculateBackoffDelayMs(attempt, {
            baseBackoffMs: params.baseBackoffMs,
            maxBackoffMs: params.maxBackoffMs,
            randomFn: params.randomFn,
          })
        : 0;

      attemptLogs.push({
        attempt,
        status: policyErr.status,
        durationMs: attemptDurationMs,
        backoffMs,
      });

      if (canRetryTransient) {
        lastTransientError = policyErr;
        console.warn(
          `[feed-fetch] transient error (${policyErr.status}) on attempt ${attempt}/${maxRetries + 1} (${attemptDurationMs}ms, backoff=${backoffMs}ms) url=${safeLogUrl}`
        );
        await sleepFn(backoffMs);
        continue;
      }
      throw policyErr;
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastTransientError ?? new PolicyError(503, 'External fetch exhausted retries.');
}

export interface RobotsPolicyResult {
  allowed: boolean;
  sitemaps: string[];
}

function matchRobotsRule(pattern: string, targetPath: string): number {
  if (!pattern) return -1;
  // Convert RFC 9309 robots.txt path pattern (* wildcard, trailing $ end-anchor) to RegExp.
  const endsWithAnchor = pattern.endsWith('$');
  const rawBody = endsWithAnchor ? pattern.slice(0, -1) : pattern;
  const escaped = rawBody
    .replace(/[.+?^{}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*');
  const re = new RegExp(`^${escaped}${endsWithAnchor ? '$' : ''}`);
  return re.test(targetPath) ? pattern.length : -1;
}

export function evaluateRobotsTxt(robotsText: string, targetPath: string): RobotsPolicyResult {
  const lines = robotsText.split(/\r?\n/);
  const sitemaps: string[] = [];
  let currentAgents: string[] = [];
  let inStarOrBot = false;
  const disallowsStar: string[] = [];
  const disallowsBot: string[] = [];
  const allowsBot: string[] = [];
  const allowsStar: string[] = [];
  let sawUserAgent = false;
  let sawGroupRule = false;

  for (const rawLine of lines) {
    const clean = rawLine.split('#')[0]?.trim() ?? '';
    if (!clean) {
      if (sawUserAgent) {
        currentAgents = [];
        inStarOrBot = false;
        sawUserAgent = false;
        sawGroupRule = false;
      }
      continue;
    }
    const colonIdx = clean.indexOf(':');
    if (colonIdx === -1) continue;
    const directive = clean.slice(0, colonIdx).trim().toLowerCase();
    const value = clean.slice(colonIdx + 1).trim();

    if (directive === 'sitemap' && value) {
      try {
        sitemaps.push(assertSafeExternalUrl(value).toString());
      } catch {
        // Ignore unsafe sitemap declarations
      }
      continue;
    }

    if (directive === 'user-agent') {
      // RFC 9309: a User-agent line after non-User-agent rules starts a new group even without a blank line.
      if (sawGroupRule) {
        currentAgents = [];
        inStarOrBot = false;
        sawGroupRule = false;
      }
      const ua = value.toLowerCase();
      currentAgents.push(ua);
      sawUserAgent = true;
      inStarOrBot = currentAgents.some((a) => a === '*' || a.includes('goaconnect'));
      continue;
    }

    if (sawUserAgent) {
      sawGroupRule = true;
    }

    if (!inStarOrBot) continue;
    const targetsBot = currentAgents.some((a) => a.includes('goaconnect'));
    if (directive === 'disallow' && value) {
      if (targetsBot) disallowsBot.push(value);
      else disallowsStar.push(value);
    } else if (directive === 'allow' && value) {
      if (targetsBot) allowsBot.push(value);
      else allowsStar.push(value);
    }
  }

  const applicableDisallow = disallowsBot.length > 0 ? disallowsBot : disallowsStar;
  const applicableAllow = allowsBot.length > 0 ? allowsBot : allowsStar;

  let longestDisallow = -1;
  for (const rule of applicableDisallow) {
    longestDisallow = Math.max(longestDisallow, matchRobotsRule(rule, targetPath));
  }

  let longestAllow = -1;
  for (const rule of applicableAllow) {
    longestAllow = Math.max(longestAllow, matchRobotsRule(rule, targetPath));
  }

  return {
    allowed: longestDisallow === -1 || longestAllow >= longestDisallow,
    sitemaps: Array.from(new Set(sitemaps)),
  };
}

export async function checkRobotsTxtForUrl(params: {
  targetUrl: string;
  fetcher?: typeof fetch;
  userAgent?: string;
  cache?: Map<string, string>;
}): Promise<RobotsPolicyResult> {
  const parsed = assertSafeExternalUrl(params.targetUrl);
  const robotsUrl = `${parsed.protocol}//${parsed.host}/robots.txt`;
  let robotsText = params.cache?.get(robotsUrl);

  if (robotsText === undefined) {
    try {
      const res = await fetchBoundedExternalText({
        url: robotsUrl,
        fetcher: params.fetcher,
        maxBytes: 128 * 1024,
        timeoutMs: 5_000,
        maxRedirects: 2,
        accept: 'text/plain',
        userAgent: params.userAgent,
      });
      robotsText = res.status >= 200 && res.status < 300 ? res.text : '';
    } catch {
      robotsText = '';
    }
    params.cache?.set(robotsUrl, robotsText);
  }

  if (!robotsText) {
    return { allowed: true, sitemaps: [] };
  }
  const pathWithQuery = `${parsed.pathname || '/'}${parsed.search || ''}`;
  return evaluateRobotsTxt(robotsText, pathWithQuery);
}
