export type UserRole = 'user' | 'moderator' | 'admin';
export type CmsRole =
  | 'super_admin'
  | 'admin'
  | 'editor_in_chief'
  | 'news_editor'
  | 'content_editor'
  | 'moderator'
  | 'source_manager'
  | 'analyst';
export type AccountStatus = 'active' | 'suspended' | 'deleted';

export interface VerifiedFirebaseUser {
  uid: string;
  email: string | null;
  phoneNumber: string | null;
  role: UserRole;
  cmsRole?: CmsRole | null;
  accountStatus: AccountStatus;
  verifiedResident: boolean;
  verifiedLocalityId: string | null;
  verifiedPublisher: boolean;
  verifiedBusiness: boolean;
  isAnonymous?: boolean;
  signInProvider?: string | null;
  emailVerified?: boolean;
}

interface JwkKey {
  kid: string;
  kty: string;
  alg?: string;
  use?: string;
  n: string;
  e: string;
}

interface CachedJwks {
  keys: Map<string, CryptoKey>;
  expiresAt: number;
}

const FIREBASE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

let cachedJwks: CachedJwks | null = null;

function decodeBase64UrlToBytes(input: string): Uint8Array<ArrayBuffer> {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(input.length / 4) * 4, '=');
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) {
    bytes[i] = raw.charCodeAt(i);
  }
  return bytes;
}

function decodeBase64UrlJson<T>(segment: string): T {
  const bytes = decodeBase64UrlToBytes(segment);
  return JSON.parse(new TextDecoder().decode(bytes)) as T;
}

function parseMaxAgeSeconds(cacheControl: string | null): number {
  if (!cacheControl) return 300;
  const match = /max-age=(\d+)/i.exec(cacheControl);
  const seconds = match ? Number(match[1]) : 300;
  return Number.isFinite(seconds) && seconds > 30 ? Math.min(seconds, 3600) : 300;
}

async function loadFirebasePublicKey(kid: string): Promise<CryptoKey | null> {
  const now = Date.now();
  if (cachedJwks && now < cachedJwks.expiresAt) {
    const existing = cachedJwks.keys.get(kid);
    if (existing) return existing;
  }

  const res = await fetch(FIREBASE_JWKS_URL);
  if (!res.ok) {
    throw new Error(`Unable to fetch Firebase public JWKS (${res.status}).`);
  }

  const body = (await res.json()) as { keys?: JwkKey[] };
  const map = new Map<string, CryptoKey>();
  for (const jwk of body.keys ?? []) {
    if (jwk.kty !== 'RSA' || !jwk.kid) continue;
    const cryptoKey = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );
    map.set(jwk.kid, cryptoKey);
  }

  const maxAgeSec = parseMaxAgeSeconds(res.headers.get('cache-control'));
  cachedJwks = { keys: map, expiresAt: now + maxAgeSec * 1000 };
  return map.get(kid) ?? null;
}

export interface JwtClaimsPayload {
  iss?: unknown;
  aud?: unknown;
  sub?: unknown;
  user_id?: unknown;
  exp?: unknown;
  iat?: unknown;
  auth_time?: unknown;
  email?: unknown;
  email_verified?: unknown;
  phone_number?: unknown;
  firebase?: unknown;
  role?: unknown;
  cmsRole?: unknown;
  accountStatus?: unknown;
  verifiedResident?: unknown;
  verifiedLocalityId?: unknown;
  verifiedPublisher?: unknown;
  verifiedBusiness?: unknown;
}

export function extractVerifiedUserFromClaims(
  claims: JwtClaimsPayload,
  expectedProjectId: string,
  nowSeconds = Math.floor(Date.now() / 1000)
): VerifiedFirebaseUser {
  const expectedIssuer = `https://securetoken.google.com/${expectedProjectId}`;
  if (claims.iss !== expectedIssuer) {
    throw new AuthError(401, 'Invalid Firebase token issuer.');
  }
  if (claims.aud !== expectedProjectId) {
    throw new AuthError(401, 'Firebase token audience does not match project.');
  }
  const uid =
    typeof claims.sub === 'string' && claims.sub.trim().length > 0
      ? claims.sub.trim()
      : typeof claims.user_id === 'string' && claims.user_id.trim().length > 0
        ? claims.user_id.trim()
        : '';
  if (!uid || uid.length > 128) {
    throw new AuthError(401, 'Missing Firebase subject UID.');
  }
  if (typeof claims.exp !== 'number' || claims.exp <= nowSeconds) {
    throw new AuthError(401, 'Firebase ID token has expired.');
  }
  if (typeof claims.iat !== 'number' || claims.iat > nowSeconds + 300) {
    throw new AuthError(401, 'Firebase ID token issued-at timestamp is invalid.');
  }

  const role: UserRole =
    claims.role === 'admin' || claims.role === 'moderator' ? claims.role : 'user';
  const accountStatus: AccountStatus =
    claims.accountStatus === 'suspended' || claims.accountStatus === 'deleted'
      ? claims.accountStatus
      : 'active';

  const firebaseClaim =
    claims.firebase && typeof claims.firebase === 'object'
      ? (claims.firebase as { sign_in_provider?: unknown })
      : null;
  const signInProvider =
    typeof firebaseClaim?.sign_in_provider === 'string'
      ? firebaseClaim.sign_in_provider
      : null;
  const isAnonymous = signInProvider === 'anonymous';

  const validCmsRoles: readonly CmsRole[] = [
    'super_admin',
    'admin',
    'editor_in_chief',
    'news_editor',
    'content_editor',
    'moderator',
    'source_manager',
    'analyst',
  ];
  const rawCmsRole =
    typeof claims.cmsRole === 'string' && validCmsRoles.includes(claims.cmsRole as CmsRole)
      ? (claims.cmsRole as CmsRole)
      : null;
  const effectiveCmsRole: CmsRole | null = isAnonymous
    ? null
    : rawCmsRole ?? (role === 'admin' ? 'admin' : role === 'moderator' ? 'moderator' : null);

  return {
    uid,
    email: typeof claims.email === 'string' ? claims.email : null,
    phoneNumber: typeof claims.phone_number === 'string' ? claims.phone_number : null,
    role: isAnonymous ? 'user' : role,
    cmsRole: effectiveCmsRole,
    accountStatus,
    verifiedResident: !isAnonymous && claims.verifiedResident === true,
    verifiedLocalityId:
      !isAnonymous && typeof claims.verifiedLocalityId === 'string'
        ? claims.verifiedLocalityId
        : null,
    verifiedPublisher: !isAnonymous && claims.verifiedPublisher === true,
    verifiedBusiness: !isAnonymous && claims.verifiedBusiness === true,
    isAnonymous,
    signInProvider,
    emailVerified: claims.email_verified === true,
  };
}

export class AuthError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message);
    this.name = 'AuthError';
  }
}

export async function verifyFirebaseIdToken(
  token: string,
  expectedProjectId: string,
  keyResolver: (kid: string) => Promise<CryptoKey | null> = loadFirebasePublicKey
): Promise<VerifiedFirebaseUser> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new AuthError(401, 'Malformed JWT bearer token.');
  }
  const [headerSeg, payloadSeg, sigSeg] = parts as [string, string, string];

  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerSeg);
  if (header.alg !== 'RS256' || !header.kid) {
    throw new AuthError(401, 'Unsupported JWT header algorithm or key ID.');
  }

  const publicKey = await keyResolver(header.kid);
  if (!publicKey) {
    throw new AuthError(401, 'Signing key not recognized.');
  }

  const signedBytes = new TextEncoder().encode(`${headerSeg}.${payloadSeg}`);
  const signatureBytes = decodeBase64UrlToBytes(sigSeg);
  const validSig = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    publicKey,
    signatureBytes.buffer,
    signedBytes
  );
  if (!validSig) {
    throw new AuthError(401, 'Invalid Firebase ID token signature.');
  }

  const claims = decodeBase64UrlJson<JwtClaimsPayload>(payloadSeg);
  return extractVerifiedUserFromClaims(claims, expectedProjectId);
}

export function extractBearerToken(request: Request): string {
  const header = request.headers.get('Authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!match?.[1]) {
    throw new AuthError(401, 'Missing Authorization Bearer token.');
  }
  return match[1].trim();
}
