interface ServiceAccountConfig {
  project_id: string;
  client_email: string;
  private_key: string;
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
  const sa = JSON.parse(rawJson) as ServiceAccountConfig;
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
