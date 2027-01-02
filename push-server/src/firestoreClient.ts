import crypto from 'node:crypto';
import type { DeviceRecord } from './types.js';

interface ServiceAccount {
  client_email: string;
  private_key: string;
  project_id?: string;
  token_uri?: string;
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function toFirestoreValue(val: unknown): Record<string, unknown> {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map(toFirestoreValue) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) fields[k] = toFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function fromFirestoreValue(val: Record<string, unknown> | undefined): unknown {
  if (!val) return undefined;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('stringValue' in val) return String(val.stringValue);
  if ('arrayValue' in val) {
    const arr = (val.arrayValue as { values?: Record<string, unknown>[] } | undefined)?.values ?? [];
    return arr.map(fromFirestoreValue);
  }
  if ('mapValue' in val) {
    const fields = (val.mapValue as { fields?: Record<string, Record<string, unknown>> } | undefined)?.fields ?? {};
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = fromFirestoreValue(v);
    }
    return out;
  }
  return undefined;
}

function decodeFirestoreDoc<T>(doc: { name?: string; fields?: Record<string, Record<string, unknown>> }): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(doc.fields ?? {})) {
    out[k] = fromFirestoreValue(v);
  }
  if (doc.name && !out.id) {
    out.id = doc.name.split('/').pop();
  }
  return out as T;
}

export class FirestorePushClient {
  private readonly sa: ServiceAccount;
  private readonly projectId: string;
  private readonly fetchImpl: typeof fetch;
  private cachedToken: { token: string; expiresAt: number } | null = null;

  constructor(params: { serviceAccountJson: string; projectId?: string; fetchFn?: typeof fetch }) {
    this.sa = JSON.parse(params.serviceAccountJson) as ServiceAccount;
    this.projectId = params.projectId || this.sa.project_id || '';
    this.fetchImpl = params.fetchFn ?? fetch;
    if (!this.projectId || !this.sa.client_email || !this.sa.private_key) {
      throw new Error('Invalid Firebase service account configuration.');
    }
  }

  private get docPrefix(): string {
    return `projects/${this.projectId}/databases/(default)/documents/nextdoor/data`;
  }

  private get baseUrl(): string {
    return `https://firestore.googleapis.com/v1/projects/${this.projectId}/databases/(default)/documents`;
  }

  private async getAccessToken(): Promise<string> {
    if (this.cachedToken && this.cachedToken.expiresAt > Date.now() + 60_000) {
      return this.cachedToken.token;
    }
    const nowSec = Math.floor(Date.now() / 1000);
    const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claims = base64UrlEncode(
      JSON.stringify({
        iss: this.sa.client_email,
        scope: 'https://www.googleapis.com/auth/datastore',
        aud: this.sa.token_uri || 'https://oauth2.googleapis.com/token',
        iat: nowSec,
        exp: nowSec + 3600,
      })
    );
    const signingInput = `${header}.${claims}`;
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(signingInput);
    const sig = base64UrlEncode(signer.sign(this.sa.private_key));
    const res = await this.fetchImpl(this.sa.token_uri || 'https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${signingInput}.${sig}`,
    });
    if (!res.ok) {
      throw new Error(`Firebase OAuth2 token exchange failed (${res.status})`);
    }
    const data = (await res.json()) as { access_token: string; expires_in: number };
    this.cachedToken = {
      token: data.access_token,
      expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
    };
    return data.access_token;
  }

  async batchGetUserPrefs(uids: string[]): Promise<Map<string, Record<string, unknown>>> {
    const out = new Map<string, Record<string, unknown>>();
    if (uids.length === 0) return out;
    const token = await this.getAccessToken();
    const docNames = uids.map((uid) => `${this.docPrefix}/users/${uid}/private/profile`);
    const res = await this.fetchImpl(`${this.baseUrl}:batchGet`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ documents: docNames }),
    });
    if (!res.ok) {
      throw new Error(`Firestore batchGet prefs failed (${res.status})`);
    }
    const rows = (await res.json()) as Array<{
      found?: { name: string; fields?: Record<string, Record<string, unknown>> };
    }>;
    for (const row of rows) {
      if (!row.found?.name) continue;
      const parts = row.found.name.split('/');
      const uid = parts[parts.length - 3];
      const data = decodeFirestoreDoc<{ notificationPrefs?: Record<string, unknown> }>(row.found);
      if (uid && data.notificationPrefs) {
        out.set(uid, data.notificationPrefs);
      }
    }
    return out;
  }

  /**
   * Queries canonical top-level `notificationDevices` collection ONLY.
   * Never reads legacy `users/{uid}/devices`.
   */
  async getActiveDevicesForUsers(uids: string[]): Promise<Map<string, DeviceRecord[]>> {
    const out = new Map<string, DeviceRecord[]>();
    if (uids.length === 0) return out;
    const token = await this.getAccessToken();
    for (let i = 0; i < uids.length; i += 30) {
      const chunk = uids.slice(i, i + 30);
      const res = await this.fetchImpl(`${this.baseUrl}/nextdoor/data:runQuery`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'notificationDevices' }],
            where: {
              compositeFilter: {
                op: 'AND',
                filters: [
                  {
                    fieldFilter: {
                      field: { fieldPath: 'userId' },
                      op: 'IN',
                      value: { arrayValue: { values: chunk.map((u) => ({ stringValue: u })) } },
                    },
                  },
                  {
                    fieldFilter: {
                      field: { fieldPath: 'active' },
                      op: 'EQUAL',
                      value: { booleanValue: true },
                    },
                  },
                ],
              },
            },
            limit: 500,
          },
        }),
      });
      if (!res.ok) {
        throw new Error(`Firestore notificationDevices query failed (${res.status})`);
      }
      const rows = (await res.json()) as Array<{
        document?: { name?: string; fields?: Record<string, Record<string, unknown>> };
      }>;
      for (const r of rows) {
        if (!r.document) continue;
        const dev = decodeFirestoreDoc<DeviceRecord>(r.document);
        if (!dev.userId || !dev.active) continue;
        const list = out.get(dev.userId) ?? [];
        list.push(dev);
        out.set(dev.userId, list);
      }
    }
    return out;
  }

  async writeUserNotificationInbox(uid: string, notifId: string, record: Record<string, unknown>): Promise<void> {
    const token = await this.getAccessToken();
    const fields: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(record)) {
      if (v !== undefined) fields[k] = toFirestoreValue(v);
    }
    const res = await this.fetchImpl(
      `${this.baseUrl}/nextdoor/data/users/${encodeURIComponent(uid)}/notifications/${encodeURIComponent(notifId)}?currentDocument.exists=false`,
      {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields }),
      }
    );
    if (!res.ok && res.status !== 409 && res.status !== 400) {
      throw new Error(`Firestore inbox write failed (${res.status})`);
    }
  }

  async writeDeliveryAudit(deliveryId: string, record: Record<string, unknown>): Promise<void> {
    const token = await this.getAccessToken();
    const fields: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(record)) {
      if (v !== undefined) fields[k] = toFirestoreValue(v);
    }
    const res = await this.fetchImpl(
      `${this.baseUrl}/nextdoor/data/notificationDeliveries/${encodeURIComponent(deliveryId)}`,
      {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields }),
      }
    );
    if (!res.ok) {
      throw new Error(`Firestore delivery audit write failed (${res.status})`);
    }
  }

  async deactivateDevice(deviceId: string, reason: string): Promise<void> {
    const token = await this.getAccessToken();
    const res = await this.fetchImpl(
      `${this.baseUrl}/nextdoor/data/notificationDevices/${encodeURIComponent(deviceId)}?updateMask.fieldPaths=active&updateMask.fieldPaths=disabledReason&updateMask.fieldPaths=updatedAt`,
      {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fields: {
            active: { booleanValue: false },
            disabledReason: { stringValue: reason.slice(0, 120) },
            updatedAt: { integerValue: String(Date.now()) },
          },
        }),
      }
    );
    if (!res.ok && res.status !== 404) {
      throw new Error(`Firestore deactivateDevice failed (${res.status})`);
    }
  }
}
