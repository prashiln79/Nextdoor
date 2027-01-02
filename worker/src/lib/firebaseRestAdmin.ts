interface ServiceAccountConfig {
  project_id: string;
  client_email: string;
  private_key: string;
}

interface FirebaseUserTokenAuth {
  __firebaseUserToken: string;
  projectId: string;
}

export function buildUserTokenFirestoreAuth(projectId: string, idToken: string): string {
  const payload: FirebaseUserTokenAuth = {
    __firebaseUserToken: idToken,
    projectId,
  };
  return JSON.stringify(payload);
}

let cachedGoogleToken: { token: string; expiresAtMs: number } | null = null;

function base64UrlEncode(input: string | Uint8Array): string {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const body = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

async function getServiceAccountAccessToken(rawJson: string): Promise<{
  accessToken: string;
  projectId: string;
}> {
  const parsed = JSON.parse(rawJson) as Partial<ServiceAccountConfig & FirebaseUserTokenAuth>;
  if (parsed.__firebaseUserToken && parsed.projectId) {
    return {
      accessToken: parsed.__firebaseUserToken,
      projectId: parsed.projectId,
    };
  }
  const sa = parsed as ServiceAccountConfig;
  const nowMs = Date.now();
  if (cachedGoogleToken && nowMs < cachedGoogleToken.expiresAtMs - 60_000) {
    return { accessToken: cachedGoogleToken.token, projectId: sa.project_id };
  }

  const nowSec = Math.floor(nowMs / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iss: sa.client_email,
      scope: [
        'https://www.googleapis.com/auth/datastore',
        'https://www.googleapis.com/auth/identitytoolkit',
      ].join(' '),
      aud: 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );

  const privateKey = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(sa.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    privateKey,
    new TextEncoder().encode(`${header}.${payload}`)
  );
  const assertion = `${header}.${payload}.${base64UrlEncode(new Uint8Array(sig))}`;

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!tokenRes.ok) {
    throw new Error(`Google OAuth token exchange failed (${tokenRes.status}).`);
  }

  const tokenData = (await tokenRes.json()) as { access_token: string; expires_in?: number };
  cachedGoogleToken = {
    token: tokenData.access_token,
    expiresAtMs: nowMs + (tokenData.expires_in ?? 3600) * 1000,
  };
  return { accessToken: tokenData.access_token, projectId: sa.project_id };
}

export interface FirestoreMediaMetadataRecord {
  mediaId: string;
  ownerId: string;
  postId: string | null;
  objectKey: string;
  thumbnailObjectKey: string | null;
}

function readStringField(
  fields: Record<string, { stringValue?: string; nullValue?: unknown }> | undefined,
  key: string
): string | null {
  const val = fields?.[key]?.stringValue;
  return typeof val === 'string' && val.length > 0 ? val : null;
}

export async function fetchMediaMetadataRecord(
  serviceAccountJson: string,
  mediaId: string
): Promise<FirestoreMediaMetadataRecord | null> {
  const { accessToken, projectId } = await getServiceAccountAccessToken(serviceAccountJson);
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/nextdoor/data/media/${encodeURIComponent(mediaId)}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error(`Failed to fetch Firestore media doc (${res.status}).`);
  }

  const doc = (await res.json()) as {
    fields?: Record<string, { stringValue?: string; nullValue?: unknown }>;
  };
  const ownerId = readStringField(doc.fields, 'ownerId');
  const objectKey = readStringField(doc.fields, 'objectKey');
  if (!ownerId || !objectKey) return null;

  return {
    mediaId,
    ownerId,
    postId: readStringField(doc.fields, 'postId'),
    objectKey,
    thumbnailObjectKey: readStringField(doc.fields, 'thumbnailObjectKey'),
  };
}

export async function listMediaRecordsByField(
  serviceAccountJson: string,
  fieldPath: 'postId' | 'ownerId',
  value: string
): Promise<FirestoreMediaMetadataRecord[]> {
  const { accessToken, projectId } = await getServiceAccountAccessToken(serviceAccountJson);
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/nextdoor/data:runQuery`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'media' }],
        where: {
          fieldFilter: {
            field: { fieldPath },
            op: 'EQUAL',
            value: { stringValue: value },
          },
        },
        limit: 100,
      },
    }),
  });
  if (!res.ok) {
    throw new Error(`Firestore media query failed (${res.status}).`);
  }

  const rows = (await res.json()) as Array<{
    document?: {
      name: string;
      fields?: Record<string, { stringValue?: string; nullValue?: unknown }>;
    };
  }>;

  const out: FirestoreMediaMetadataRecord[] = [];
  for (const row of rows) {
    const doc = row.document;
    if (!doc) continue;
    const id = doc.name.split('/').pop() ?? '';
    const ownerId = readStringField(doc.fields, 'ownerId');
    const objectKey = readStringField(doc.fields, 'objectKey');
    if (id && ownerId && objectKey) {
      out.push({
        mediaId: id,
        ownerId,
        postId: readStringField(doc.fields, 'postId'),
        objectKey,
        thumbnailObjectKey: readStringField(doc.fields, 'thumbnailObjectKey'),
      });
    }
  }
  return out;
}

export async function markMediaDeletedInFirestore(
  serviceAccountJson: string,
  mediaId: string
): Promise<void> {
  const { accessToken, projectId } = await getServiceAccountAccessToken(serviceAccountJson);
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/nextdoor/data/media/${encodeURIComponent(mediaId)}?updateMask.fieldPaths=uploadStatus`;
  await fetch(url, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      fields: {
        uploadStatus: { stringValue: 'deleted' },
      },
    }),
  });
}

/**
 * Spark-plan external replacement for Firebase Cloud Functions custom-claim assignment.
 * Updates custom user claims via Google Identity Toolkit Admin REST API.
 */
export async function setFirebaseCustomClaimsViaRest(
  serviceAccountJson: string,
  targetUid: string,
  customClaims: Record<string, unknown>
): Promise<void> {
  const { accessToken, projectId } = await getServiceAccountAccessToken(serviceAccountJson);
  const url = `https://identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts:update`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      localId: targetUid,
      customAttributes: JSON.stringify(customClaims),
    }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Identity Toolkit setCustomClaims failed (${res.status}): ${errText}`);
  }
}

export type FirestoreRestValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { nullValue: null }
  | { arrayValue: { values?: FirestoreRestValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreRestValue> } };

export function toFirestoreValue(value: unknown): FirestoreRestValue {
  if (value === null || value === undefined) {
    return { nullValue: null };
  }
  if (typeof value === 'string') {
    return { stringValue: value };
  }
  if (typeof value === 'boolean') {
    return { booleanValue: value };
  }
  if (typeof value === 'number') {
    if (Number.isInteger(value)) {
      return { integerValue: String(value) };
    }
    return { doubleValue: Number.isFinite(value) ? value : 0 };
  }
  if (Array.isArray(value)) {
    return {
      arrayValue: {
        values: value.map((item) => toFirestoreValue(item)),
      },
    };
  }
  if (typeof value === 'object') {
    const fields: Record<string, FirestoreRestValue> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = toFirestoreValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(value) };
}

export function fromFirestoreValue(val: FirestoreRestValue | undefined): unknown {
  if (!val) return null;
  if ('nullValue' in val) return null;
  if ('stringValue' in val) return val.stringValue;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return val.doubleValue;
  if ('arrayValue' in val) {
    return (val.arrayValue.values ?? []).map((item) => fromFirestoreValue(item));
  }
  if ('mapValue' in val) {
    return fromFirestoreFields(val.mapValue.fields);
  }
  return null;
}

export function fromFirestoreFields<T = Record<string, unknown>>(
  fields: Record<string, FirestoreRestValue> | undefined
): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields ?? {})) {
    out[k] = fromFirestoreValue(v);
  }
  return out as T;
}

function encodeFieldsObject(data: Record<string, unknown>): Record<string, FirestoreRestValue> {
  const fields: Record<string, FirestoreRestValue> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined) {
      fields[k] = toFirestoreValue(v);
    }
  }
  return fields;
}

export interface FirestoreBatchSetDocument {
  collectionPath: string;
  docId: string;
  data: object;
}

export type FirestoreQueryOp =
  | 'EQUAL'
  | 'LESS_THAN'
  | 'LESS_THAN_OR_EQUAL'
  | 'GREATER_THAN'
  | 'GREATER_THAN_OR_EQUAL';

export interface FirestoreRequestHooks {
  on429?: () => void;
}

export class FirestoreQuotaError extends Error {
  readonly status = 429;
  constructor(
    message: string,
    public readonly isDailyQuotaExceeded: boolean,
    public readonly retryAfterSeconds = isDailyQuotaExceeded ? 3600 : 30
  ) {
    super(message);
    this.name = 'FirestoreQuotaError';
  }
}

function isDailyQuotaText(errText: string): boolean {
  return /quota exceeded|daily limit|free tier quota|resource_exhausted/i.test(errText) &&
    !/too many requests|rate limit/i.test(errText);
}

async function sleepJitteredMs(baseMs: number): Promise<void> {
  const jitter = Math.floor(Math.random() * 140);
  await new Promise((resolve) => setTimeout(resolve, baseMs + jitter));
}

async function fetchWithFirestoreRetry(
  url: string,
  init: RequestInit,
  label: string,
  hooks?: FirestoreRequestHooks
): Promise<Response> {
  const maxRetries = 2;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const res = await fetch(url, init);
    if (res.status !== 429 && res.status !== 503) {
      return res;
    }

    const errText = await res.text();
    if (res.status === 429) {
      hooks?.on429?.();
      const daily = isDailyQuotaText(errText);
      if (daily || attempt >= maxRetries) {
        throw new FirestoreQuotaError(
          `Firestore ${label} failed (429): ${errText}`,
          daily,
          daily ? 3600 : 15
        );
      }
      await sleepJitteredMs(220 * 2 ** attempt);
      continue;
    }

    // HTTP 503 transient service unavailable
    if (attempt >= maxRetries) {
      return new Response(errText, { status: 503, statusText: res.statusText });
    }
    await sleepJitteredMs(220 * 2 ** attempt);
  }
  throw new FirestoreQuotaError(`Firestore ${label} exhausted transient retries (429).`, false, 15);
}

/** Commits a small set of full-document writes atomically in one Firestore request. */
export async function firestoreBatchSetDocs(
  serviceAccountJson: string,
  documents: readonly FirestoreBatchSetDocument[],
  hooks?: FirestoreRequestHooks
): Promise<void> {
  if (documents.length === 0) return;
  if (documents.length > 20) throw new Error('Firestore batch is limited to 20 documents.');

  const { accessToken, projectId } = await getServiceAccountAccessToken(serviceAccountJson);
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents:commit`;
  const writes = documents.map(({ collectionPath, docId, data }) => {
    const resourcePath = `nextdoor/data/${collectionPath}/${encodeURIComponent(docId)}`;
    return {
      update: {
        name: `projects/${projectId}/databases/(default)/documents/${resourcePath}`,
        fields: encodeFieldsObject(data as Record<string, unknown>),
      },
    };
  });
  const res = await fetchWithFirestoreRetry(
    url,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ writes }),
    },
    'batch write',
    hooks
  );
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Firestore batch write failed (${res.status}): ${errText}`);
  }
}

export async function firestoreBatchDeleteDocs(
  serviceAccountJson: string,
  documents: readonly { collectionPath: string; docId: string }[],
  hooks?: FirestoreRequestHooks
): Promise<void> {
  if (documents.length === 0) return;
  if (documents.length > 20) throw new Error('Firestore batch is limited to 20 documents.');

  const { accessToken, projectId } = await getServiceAccountAccessToken(serviceAccountJson);
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents:commit`;
  const writes = documents.map(({ collectionPath, docId }) => ({
    delete: `projects/${projectId}/databases/(default)/documents/nextdoor/data/${collectionPath}/${encodeURIComponent(docId)}`,
  }));
  const res = await fetchWithFirestoreRetry(
    url,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ writes }),
    },
    'batch delete',
    hooks
  );
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Firestore batch delete failed (${res.status}): ${errText}`);
  }
}

export async function firestoreGetDoc<T>(
  serviceAccountJson: string,
  collectionPath: string,
  docId: string,
  hooks?: FirestoreRequestHooks
): Promise<T | null> {
  const { accessToken, projectId } = await getServiceAccountAccessToken(serviceAccountJson);
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/nextdoor/data/${collectionPath}/${encodeURIComponent(docId)}`;
  const res = await fetchWithFirestoreRetry(
    url,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
    `GET ${collectionPath}/${docId}`,
    hooks
  );
  if (res.status === 404) return null;
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Firestore GET ${collectionPath}/${docId} failed (${res.status}): ${errText}`);
  }
  const doc = (await res.json()) as { fields?: Record<string, FirestoreRestValue> };
  return fromFirestoreFields<T>(doc.fields);
}

export async function firestoreBatchGetDocs<T>(
  serviceAccountJson: string,
  collectionPath: string,
  docIds: readonly string[],
  hooks?: FirestoreRequestHooks
): Promise<Array<T | null>> {
  if (!docIds.length) return [];
  const { accessToken, projectId } = await getServiceAccountAccessToken(serviceAccountJson);
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents:batchGet`;
  const uniqueIds = Array.from(new Set(docIds.filter(Boolean)));
  const byId = new Map<string, T>();

  // Firestore :batchGet accepts up to 100 document paths per request.
  for (let offset = 0; offset < uniqueIds.length; offset += 100) {
    const chunk = uniqueIds.slice(offset, offset + 100);
    const names = chunk.map(
      (id) =>
        `projects/${projectId}/databases/(default)/documents/nextdoor/data/${collectionPath}/${encodeURIComponent(id)}`
    );
    const res = await fetchWithFirestoreRetry(
      url,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ documents: names }),
      },
      `batchGet ${collectionPath}`,
      hooks
    );
    if (!res.ok) {
      const error = await res.text();
      throw new Error(`Firestore batch get ${collectionPath} failed (${res.status}): ${error}`);
    }
    const results = (await res.json()) as Array<{
      found?: { name?: string; fields?: Record<string, FirestoreRestValue> };
    }>;
    for (const result of results) {
      if (!result.found?.name || !result.found.fields) continue;
      const foundId = decodeURIComponent(result.found.name.split('/').at(-1) ?? '');
      byId.set(foundId, fromFirestoreFields<T>(result.found.fields));
    }
  }

  return docIds.map((id) => byId.get(id) ?? null);
}

/**
 * Batch-fetches arbitrary document paths relative to `nextdoor/data/` in chunks of 100
 * so cross-group membership lookups use 1 HTTP call instead of N+1 subrequests.
 */
export async function firestoreBatchGetPaths<T>(
  serviceAccountJson: string,
  relativePaths: readonly string[],
  hooks?: FirestoreRequestHooks
): Promise<Array<T | null>> {
  if (!relativePaths.length) return [];
  const { accessToken, projectId } = await getServiceAccountAccessToken(serviceAccountJson);
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents:batchGet`;
  const prefix = `projects/${projectId}/databases/(default)/documents/nextdoor/data/`;
  const uniquePaths = Array.from(new Set(relativePaths.filter(Boolean)));
  const byPath = new Map<string, T>();

  for (let offset = 0; offset < uniquePaths.length; offset += 100) {
    const chunk = uniquePaths.slice(offset, offset + 100);
    const names = chunk.map((rel) => `${prefix}${rel}`);
    const res = await fetchWithFirestoreRetry(
      url,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ documents: names }),
      },
      'batchGet paths',
      hooks
    );
    if (!res.ok) {
      const error = await res.text();
      throw new Error(`Firestore batchGet paths failed (${res.status}): ${error}`);
    }
    const results = (await res.json()) as Array<{
      found?: { name?: string; fields?: Record<string, FirestoreRestValue> };
    }>;
    for (const result of results) {
      if (!result.found?.name || !result.found.fields) continue;
      const rel = result.found.name.startsWith(prefix)
        ? result.found.name.slice(prefix.length)
        : result.found.name;
      byPath.set(rel, fromFirestoreFields<T>(result.found.fields));
    }
  }

  return relativePaths.map((rel) => byPath.get(rel) ?? null);
}

export async function firestoreSetDoc(
  serviceAccountJson: string,
  collectionPath: string,
  docId: string,
  data: object,
  hooks?: FirestoreRequestHooks
): Promise<void> {
  const { accessToken, projectId } = await getServiceAccountAccessToken(serviceAccountJson);
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/nextdoor/data/${collectionPath}/${encodeURIComponent(docId)}`;
  const res = await fetchWithFirestoreRetry(
    url,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        fields: encodeFieldsObject(data as Record<string, unknown>),
      }),
    },
    `SET ${collectionPath}/${docId}`,
    hooks
  );
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Firestore SET ${collectionPath}/${docId} failed (${res.status}): ${errText}`);
  }
}

export async function firestoreCreateDocIfAbsent(
  serviceAccountJson: string,
  collectionPath: string,
  docId: string,
  data: object
): Promise<boolean> {
  const { accessToken, projectId } = await getServiceAccountAccessToken(serviceAccountJson);
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/nextdoor/data/${collectionPath}?documentId=${encodeURIComponent(docId)}`;
  const res = await fetchWithFirestoreRetry(
    url,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: encodeFieldsObject(data as Record<string, unknown>) }),
    },
    `CREATE ${collectionPath}/${docId}`
  );
  if (res.ok) return true;
  const error = await res.text();
  if (res.status === 409 || error.includes('ALREADY_EXISTS')) return false;
  throw new Error(`Firestore conditional create ${collectionPath}/${docId} failed (${res.status}): ${error}`);
}

export async function firestoreDeleteDoc(
  serviceAccountJson: string,
  collectionPath: string,
  docId: string,
  hooks?: FirestoreRequestHooks
): Promise<void> {
  const { accessToken, projectId } = await getServiceAccountAccessToken(serviceAccountJson);
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/nextdoor/data/${collectionPath}/${encodeURIComponent(docId)}`;
  const res = await fetchWithFirestoreRetry(
    url,
    { method: 'DELETE', headers: { Authorization: `Bearer ${accessToken}` } },
    `DELETE ${collectionPath}/${docId}`,
    hooks
  );
  if (!res.ok && res.status !== 404) {
    const error = await res.text();
    throw new Error(`Firestore DELETE ${collectionPath}/${docId} failed (${res.status}): ${error}`);
  }
}

export async function firestorePatchDoc(
  serviceAccountJson: string,
  collectionPath: string,
  docId: string,
  partial: Record<string, unknown>,
  hooks?: FirestoreRequestHooks
): Promise<void> {
  const cleanKeys = Object.keys(partial).filter((k) => partial[k] !== undefined);
  if (cleanKeys.length === 0) return;

  const { accessToken, projectId } = await getServiceAccountAccessToken(serviceAccountJson);
  const maskParams = cleanKeys
    .map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`)
    .join('&');
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/nextdoor/data/${collectionPath}/${encodeURIComponent(docId)}?${maskParams}`;
  const res = await fetchWithFirestoreRetry(
    url,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        fields: encodeFieldsObject(partial),
      }),
    },
    `PATCH ${collectionPath}/${docId}`,
    hooks
  );
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Firestore PATCH ${collectionPath}/${docId} failed (${res.status}): ${errText}`);
  }
}

export async function firestoreListCollection<T>(
  serviceAccountJson: string,
  collectionPath: string,
  limitCount = 150,
  hooks?: FirestoreRequestHooks
): Promise<T[]> {
  const { accessToken, projectId } = await getServiceAccountAccessToken(serviceAccountJson);
  const target = Math.max(1, limitCount);
  const collected: T[] = [];
  let pageToken: string | undefined;

  while (collected.length < target) {
    const pageSize = Math.min(target - collected.length, 300);
    const tokenParam = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
    const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/nextdoor/data/${collectionPath}?pageSize=${pageSize}${tokenParam}`;
    const res = await fetchWithFirestoreRetry(
      url,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      },
      `LIST ${collectionPath}`,
      hooks
    );
    if (!res.ok) {
      if (res.status === 404) return collected;
      const errText = await res.text();
      throw new Error(`Firestore LIST ${collectionPath} failed (${res.status}): ${errText}`);
    }
    const json = (await res.json()) as {
      documents?: Array<{ fields?: Record<string, FirestoreRestValue> }>;
      nextPageToken?: string;
    };
    const docs = (json.documents ?? []).map((d) => fromFirestoreFields<T>(d.fields));
    collected.push(...docs);
    if (!json.nextPageToken || docs.length === 0) break;
    pageToken = json.nextPageToken;
  }

  return collected.slice(0, target);
}

export async function firestoreQueryFieldOp<T>(
  serviceAccountJson: string,
  collectionId: string,
  fieldPath: string,
  op: FirestoreQueryOp,
  value: unknown,
  limitCount = 100,
  hooks?: FirestoreRequestHooks
): Promise<T[]> {
  const { accessToken, projectId } = await getServiceAccountAccessToken(serviceAccountJson);
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/nextdoor/data:runQuery`;
  const res = await fetchWithFirestoreRetry(
    url,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId }],
          where: {
            fieldFilter: {
              field: { fieldPath },
              op,
              value: toFirestoreValue(value),
            },
          },
          limit: limitCount,
        },
      }),
    },
    `QUERY ${collectionId}`,
    hooks
  );
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Firestore QUERY ${collectionId} failed (${res.status}): ${errText}`);
  }
  const rows = (await res.json()) as Array<{
    document?: { fields?: Record<string, FirestoreRestValue> };
  }>;
  return rows
    .filter((r) => Boolean(r.document?.fields))
    .map((r) => fromFirestoreFields<T>(r.document!.fields));
}

export async function firestoreQueryByField<T>(
  serviceAccountJson: string,
  collectionId: string,
  fieldPath: string,
  value: unknown,
  limitCount = 100,
  hooks?: FirestoreRequestHooks
): Promise<T[]> {
  return firestoreQueryFieldOp<T>(
    serviceAccountJson,
    collectionId,
    fieldPath,
    'EQUAL',
    value,
    limitCount,
    hooks
  );
}

export async function firestoreQueryScheduledPosts<T>(
  serviceAccountJson: string,
  dueAt: number,
  limitCount = 10
): Promise<T[]> {
  const { accessToken, projectId } = await getServiceAccountAccessToken(serviceAccountJson);
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/nextdoor/data:runQuery`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'posts' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'scheduledAt' },
            op: 'LESS_THAN_OR_EQUAL',
            value: toFirestoreValue(dueAt),
          },
        },
        orderBy: [{ field: { fieldPath: 'scheduledAt' }, direction: 'ASCENDING' }],
        limit: Math.min(Math.max(1, limitCount), 10),
      },
    }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Firestore scheduled post query failed (${res.status}): ${errText}`);
  }
  const rows = (await res.json()) as Array<{ document?: { fields?: Record<string, FirestoreRestValue> } }>;
  return rows.filter((row) => row.document?.fields).map((row) => fromFirestoreFields<T>(row.document!.fields));
}
