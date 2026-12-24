#!/usr/bin/env node
/**
 * Idempotent migration script for existing Goa Connect Marketplace & Local Faves docs.
 *
 * Backfills:
 *  - `nextdoor/data/businesses/*`: claimedStatus, verificationStatus, authorizedRepresentatives,
 *    services, gallery, address (preserving existing status/isVerified values without auto-verifying).
 *  - `nextdoor/data/marketplaceListings/*`: expiresAt (createdAt + 30 days), contactPreference.
 *
 * Usage:
 *   FIREBASE_SERVICE_ACCOUNT_JSON='...' node scripts/migrate-marketplace-and-businesses.mjs --dry-run
 *   FIREBASE_SERVICE_ACCOUNT_JSON='...' node scripts/migrate-marketplace-and-businesses.mjs --apply
 */
import crypto from 'node:crypto';

const DEFAULT_EXPIRY_MS = 30 * 86_400_000;
const applyMode = process.argv.includes('--apply');
const saRaw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;

if (!saRaw) {
  console.error('FIREBASE_SERVICE_ACCOUNT_JSON is required to run migration against Firestore.');
  process.exit(1);
}

const sa = JSON.parse(saRaw);

function base64Url(input) {
  return Buffer.from(input).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function getAccessToken() {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64Url(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/datastore',
      aud: 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );
  const sign = crypto.createSign('RSA-SHA256');
  sign.update(`${header}.${claim}`);
  const assertion = `${header}.${claim}.${sign.sign(sa.private_key, 'base64url')}`;
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!res.ok) throw new Error(`OAuth failed: ${res.status}`);
  const json = await res.json();
  return json.access_token;
}

function readNum(fields, key, fallback = 0) {
  const v = fields?.[key];
  if (!v) return fallback;
  if (v.integerValue !== undefined) return Number(v.integerValue);
  if (v.doubleValue !== undefined) return Number(v.doubleValue);
  return fallback;
}

function toFirestoreField(val) {
  if (val === null) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') return { integerValue: String(Math.round(val)) };
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) return { arrayValue: { values: val.map(toFirestoreField) } };
  throw new Error(`Unsupported value: ${typeof val}`);
}

async function listDocs(token, collectionName) {
  const out = [];
  let pageToken = '';
  while (true) {
    const qs = pageToken ? `?pageSize=200&pageToken=${encodeURIComponent(pageToken)}` : '?pageSize=200';
    const url = `https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/(default)/documents/nextdoor/data/${collectionName}${qs}`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`List ${collectionName} failed: ${res.status}`);
    const data = await res.json();
    if (Array.isArray(data.documents)) out.push(...data.documents);
    if (!data.nextPageToken) break;
    pageToken = data.nextPageToken;
  }
  return out;
}

async function patchDoc(token, collectionName, docId, patch) {
  const keys = Object.keys(patch);
  if (!keys.length) return;
  const mask = keys.map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&');
  const url = `https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/(default)/documents/nextdoor/data/${collectionName}/${encodeURIComponent(docId)}?${mask}`;
  const fields = {};
  for (const k of keys) fields[k] = toFirestoreField(patch[k]);
  const res = await fetch(url, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) {
    throw new Error(`Patch ${collectionName}/${docId} failed: ${res.status} ${await res.text()}`);
  }
}

async function main() {
  const token = await getAccessToken();
  const businesses = await listDocs(token, 'businesses');
  let bizUpdated = 0;

  for (const doc of businesses) {
    const id = doc.name.split('/').pop();
    const fields = doc.fields ?? {};
    const patch = {};
    if (!fields.claimedStatus) patch.claimedStatus = 'unclaimed';
    if (!fields.verificationStatus) {
      patch.verificationStatus = fields.isVerified?.booleanValue === true ? 'verified' : 'unverified';
    }
    if (!fields.authorizedRepresentatives) patch.authorizedRepresentatives = [];
    if (!fields.services) patch.services = [];
    if (!fields.gallery) patch.gallery = [];
    if (Object.keys(patch).length > 0) {
      bizUpdated += 1;
      if (applyMode) await patchDoc(token, 'businesses', id, patch);
    }
  }

  const listings = await listDocs(token, 'marketplaceListings');
  let listingUpdated = 0;

  for (const doc of listings) {
    const id = doc.name.split('/').pop();
    const fields = doc.fields ?? {};
    const patch = {};
    if (!fields.expiresAt) {
      const createdAt = readNum(fields, 'createdAt', Date.now());
      patch.expiresAt = createdAt + DEFAULT_EXPIRY_MS;
    }
    if (!fields.contactPreference) {
      patch.contactPreference = 'in_app_inquiry';
    }
    if (Object.keys(patch).length > 0) {
      listingUpdated += 1;
      if (applyMode) await patchDoc(token, 'marketplaceListings', id, patch);
    }
  }

  console.log(
    JSON.stringify({
      mode: applyMode ? 'apply' : 'dry-run',
      businessesScanned: businesses.length,
      businessesBackfilled: bizUpdated,
      listingsScanned: listings.length,
      listingsBackfilled: listingUpdated,
    })
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
