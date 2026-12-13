import assert from 'node:assert/strict';
import {
  buildR2ObjectKey,
  canUserDeleteKeyDirectly,
  canUserReadPrivateObject,
  checkUploadRateLimit,
  checkAuthenticatedRequestLimit,
  validateAndPlanUpload,
} from '../src/lib/mediaPolicy';
import {
  extractVerifiedUserFromClaims,
  verifyFirebaseIdToken,
  type VerifiedFirebaseUser,
} from '../src/lib/firebaseAuth';
import { createR2PresignedUrl } from '../src/lib/r2SigV4';
import { handleWorkerRequest } from '../src/index';
import type { WorkerEnv } from '../src/types/env';

console.log('--- RUNNING CLOUDFLARE WORKER & R2 SECURITY TESTS ---');

const TEST_ENV: WorkerEnv = {
  FIREBASE_PROJECT_ID: 'money-manager-b394e',
  R2_PUBLIC_BUCKET_NAME: 'goa-connect-media-public',
  R2_PRIVATE_BUCKET_NAME: 'goa-connect-media-private',
  R2_PUBLIC_BASE_URL: 'https://media.goaconnect.app',
  R2_ACCOUNT_ID: 'testaccount123',
  R2_ACCESS_KEY_ID: 'test_access_key',
  R2_SECRET_ACCESS_KEY: 'test_secret_key_never_in_mobile',
};

const NORMAL_USER: VerifiedFirebaseUser = {
  uid: 'user_123',
  email: 'resident@example.com',
  phoneNumber: null,
  role: 'user',
  accountStatus: 'active',
  verifiedResident: false,
  verifiedLocalityId: null,
  verifiedPublisher: false,
  verifiedBusiness: false,
};

const PUBLISHER_USER: VerifiedFirebaseUser = {
  ...NORMAL_USER,
  uid: 'pub_456',
  verifiedPublisher: true,
};

const ADMIN_USER: VerifiedFirebaseUser = {
  ...NORMAL_USER,
  uid: 'admin_999',
  role: 'admin',
};

async function runTests(): Promise<void> {
  // 1. Structured R2 object key hierarchy matches spec
  {
    assert.equal(
      buildR2ObjectKey('avatar', 'u1', 'u1', 'f1', 'jpg'),
      'users/u1/avatar/f1.jpg'
    );
    assert.equal(
      buildR2ObjectKey('post_image', 'u1', 'post_1', 'f2', 'jpg'),
      'posts/post_1/images/f2.jpg'
    );
    assert.equal(
      buildR2ObjectKey('post_image', 'u1', 'post_1', 'f2', 'jpg', true),
      'posts/post_1/images/thumb_f2.jpg'
    );
    assert.equal(
      buildR2ObjectKey('post_video', 'u1', 'post_1', 'v1', 'mp4'),
      'posts/post_1/videos/v1.mp4'
    );
    assert.equal(
      buildR2ObjectKey('news_image', 'pub_1', 'news_1', 'n1', 'jpg'),
      'news/news_1/images/n1.jpg'
    );
    assert.equal(
      buildR2ObjectKey('business_image', 'u1', 'biz_1', 'b1', 'png'),
      'businesses/biz_1/images/b1.png'
    );
    assert.equal(
      buildR2ObjectKey('event_image', 'u1', 'evt_1', 'e1', 'webp'),
      'events/evt_1/images/e1.webp'
    );
    assert.equal(
      buildR2ObjectKey('verification_proof', 'u1', 'req_1', 'p1', 'jpg'),
      'private/verifications/u1/req_1/p1.jpg'
    );
    console.log('PASS 1: Structured R2 object keys verified');
  }

  // 2. Upload policy validation, public/private separation & authorization
  {
    const plan = validateAndPlanUpload(
      NORMAL_USER,
      {
        scope: 'post_image',
        entityId: 'post_abc',
        mimeType: 'image/jpeg',
        fileSize: 250_000,
        includeThumbnail: true,
        thumbMimeType: 'image/jpeg',
        thumbFileSize: 45_000,
      },
      () => 'fixedfile01'
    );
    assert.equal(plan.bucketKind, 'public');
    assert.equal(plan.objectKey, 'posts/post_abc/images/fixedfile01.jpg');
    assert.equal(plan.thumbnailObjectKey, 'posts/post_abc/images/thumb_fixedfile01.jpg');
    assert.equal(plan.isPrivate, false);

    assert.throws(
      () =>
        validateAndPlanUpload(NORMAL_USER, {
          scope: 'avatar',
          entityId: 'other_user',
          mimeType: 'image/jpeg',
          fileSize: 100_000,
        }),
      /Cannot upload an avatar for another user/
    );

    assert.throws(
      () =>
        validateAndPlanUpload(NORMAL_USER, {
          scope: 'news_image',
          entityId: 'news_1',
          mimeType: 'image/jpeg',
          fileSize: 100_000,
        }),
      /approved publishers/
    );

    const pubPlan = validateAndPlanUpload(PUBLISHER_USER, {
      scope: 'news_image',
      entityId: 'news_1',
      mimeType: 'image/jpeg',
      fileSize: 100_000,
    });
    assert.equal(pubPlan.bucketKind, 'public');

    assert.throws(
      () =>
        validateAndPlanUpload(NORMAL_USER, {
          scope: 'post_image',
          entityId: '../evil',
          mimeType: 'image/jpeg',
          fileSize: 100_000,
        }),
      /Invalid target entityId/
    );

    assert.throws(
      () =>
        validateAndPlanUpload(NORMAL_USER, {
          scope: 'post_image',
          entityId: 'post_abc',
          mimeType: 'application/x-msdownload',
          fileSize: 100_000,
        }),
      /Unsupported MIME type/
    );

    assert.throws(
      () =>
        validateAndPlanUpload(NORMAL_USER, {
          scope: 'post_image',
          entityId: 'post_abc',
          mimeType: 'image/jpeg',
          fileSize: 15 * 1024 * 1024,
        }),
      /exceeds limit/
    );

    const proofPlan = validateAndPlanUpload(
      NORMAL_USER,
      {
        scope: 'verification_proof',
        entityId: 'ver_req_1',
        mimeType: 'image/jpeg',
        fileSize: 400_000,
      },
      () => 'proofid99'
    );
    assert.equal(proofPlan.bucketKind, 'private');
    assert.equal(proofPlan.isPrivate, true);
    assert.equal(proofPlan.objectKey, 'private/verifications/user_123/ver_req_1/proofid99.jpg');
    console.log('PASS 2: Upload policy, RBAC, MIME/size caps & private separation verified');
  }

  // 3. Private read & unauthorized deletion protection
  {
    assert.equal(
      canUserReadPrivateObject(NORMAL_USER, 'private/verifications/user_123/req_1/doc.jpg'),
      true
    );
    assert.equal(
      canUserReadPrivateObject(NORMAL_USER, 'private/verifications/other_uid/req_1/doc.jpg'),
      false
    );
    assert.equal(
      canUserReadPrivateObject(ADMIN_USER, 'private/verifications/other_uid/req_1/doc.jpg'),
      true
    );
    assert.equal(canUserReadPrivateObject(NORMAL_USER, 'posts/post_1/images/x.jpg'), false);

    assert.equal(
      canUserDeleteKeyDirectly(NORMAL_USER, 'users/user_123/avatar/a.jpg'),
      true
    );
    assert.equal(
      canUserDeleteKeyDirectly(NORMAL_USER, 'users/other_uid/avatar/a.jpg'),
      false
    );
    assert.equal(
      canUserDeleteKeyDirectly(NORMAL_USER, 'posts/post_1/images/x.jpg'),
      false
    );
    assert.equal(
      canUserDeleteKeyDirectly(ADMIN_USER, 'posts/post_1/images/x.jpg'),
      true
    );
    console.log('PASS 3: Private signed read & deletion authorization verified');
  }

  // 4. SigV4 Presigned PUT & GET URL generation + Firebase JWT verification
  {
    const putUrl = await createR2PresignedUrl({
      method: 'PUT',
      accountId: TEST_ENV.R2_ACCOUNT_ID,
      accessKeyId: TEST_ENV.R2_ACCESS_KEY_ID,
      secretAccessKey: TEST_ENV.R2_SECRET_ACCESS_KEY,
      bucketName: TEST_ENV.R2_PUBLIC_BUCKET_NAME,
      objectKey: 'posts/post_1/images/photo.jpg',
      expiresInSeconds: 300,
      contentType: 'image/jpeg',
      cacheControl: 'public, max-age=31536000, immutable',
      now: new Date('2026-12-11T10:00:00.000Z'),
    });
    assert.ok(putUrl.startsWith('https://testaccount123.r2.cloudflarestorage.com/goa-connect-media-public/posts/post_1/images/photo.jpg?'));
    assert.ok(putUrl.includes('X-Amz-Algorithm=AWS4-HMAC-SHA256'));
    assert.ok(putUrl.includes('X-Amz-Expires=300'));
    assert.ok(putUrl.includes('X-Amz-Signature='));

    const kp = await crypto.subtle.generateKey(
      {
        name: 'RSASSA-PKCS1-v1_5',
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256',
      },
      true,
      ['sign', 'verify']
    );
    const encB64Url = (s: string | Uint8Array) =>
      Buffer.from(s)
        .toString('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/g, '');
    const nowSec = Math.floor(Date.now() / 1000);
    const header = encB64Url(JSON.stringify({ alg: 'RS256', kid: 'kid_1' }));
    const payload = encB64Url(
      JSON.stringify({
        iss: 'https://securetoken.google.com/money-manager-b394e',
        aud: 'money-manager-b394e',
        sub: 'uid_verified_1',
        role: 'moderator',
        exp: nowSec + 3600,
        iat: nowSec - 10,
      })
    );
    const sig = await crypto.subtle.sign(
      'RSASSA-PKCS1-v1_5',
      kp.privateKey,
      new TextEncoder().encode(`${header}.${payload}`)
    );
    const verified = await verifyFirebaseIdToken(
      `${header}.${payload}.${encB64Url(new Uint8Array(sig))}`,
      'money-manager-b394e',
      async (kid) => (kid === 'kid_1' ? kp.publicKey : null)
    );
    assert.equal(verified.uid, 'uid_verified_1');
    assert.equal(verified.role, 'moderator');

    assert.throws(
      () =>
        extractVerifiedUserFromClaims(
          {
            iss: 'https://securetoken.google.com/wrong-project',
            aud: 'money-manager-b394e',
            sub: 'uid_1',
            exp: nowSec + 60,
            iat: nowSec,
          },
          'money-manager-b394e',
          nowSec
        ),
      /Invalid Firebase token issuer/
    );
    console.log('PASS 4: R2 SigV4 URLs & Firebase RS256 ID token verification verified');
  }

  // 5. Rate limiting & Worker HTTP endpoints (presign-upload, presign-read, unauth rejection)
  {
    for (let i = 0; i < 120; i += 1) {
      assert.equal(checkAuthenticatedRequestLimit('bounded_api_user', 1_000, 120, 60_000).allowed, true);
    }
    assert.equal(checkAuthenticatedRequestLimit('bounded_api_user', 1_000, 120, 60_000).allowed, false);
    const now = Date.now();
    for (let i = 0; i < 3; i += 1) {
      const r = await checkUploadRateLimit('rl_user', undefined, 3, 60_000, now);
      assert.equal(r.allowed, true);
    }
    const blocked = await checkUploadRateLimit('rl_user', undefined, 3, 60_000, now);
    assert.equal(blocked.allowed, false);

    const unauthRes = await handleWorkerRequest(
      new Request('https://worker.test/v1/media/presign-upload', { method: 'POST' }),
      TEST_ENV
    );
    assert.equal(unauthRes.status, 401);

    const presignRes = await handleWorkerRequest(
      new Request('https://worker.test/v1/media/presign-upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scope: 'verification_proof',
          entityId: 'ver_1',
          mimeType: 'image/jpeg',
          fileSize: 200_000,
        }),
      }),
      TEST_ENV,
      async () => NORMAL_USER
    );
    assert.equal(presignRes.status, 200);
    const presignJson = (await presignRes.json()) as {
      bucketKind: string;
      publicUrl: string | null;
      uploadUrl: string;
      objectKey: string;
    };
    assert.equal(presignJson.bucketKind, 'private');
    assert.equal(presignJson.publicUrl, null);
    assert.ok(presignJson.objectKey.startsWith('private/verifications/user_123/ver_1/'));
    assert.ok(presignJson.uploadUrl.includes('X-Amz-Signature='));

    const forbiddenReadRes = await handleWorkerRequest(
      new Request('https://worker.test/v1/media/presign-read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          objectKey: 'private/verifications/someone_else/ver_1/doc.jpg',
        }),
      }),
      TEST_ENV,
      async () => NORMAL_USER
    );
    assert.equal(forbiddenReadRes.status, 403);

    const oversizedRes = await handleWorkerRequest(
      new Request('https://worker.test/v1/media/presign-read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ objectKey: 'x'.repeat(65 * 1024) }),
      }),
      TEST_ENV,
      async () => ({ ...NORMAL_USER, uid: 'oversized_body_user' })
    );
    assert.equal(oversizedRes.status, 413);
    console.log('PASS 5: Upload rate limit & Worker HTTP endpoints verified');
  }

  // 6. Anonymous Guest JWT detection, upload block & report rate limiting
  {
    const nowSec = Math.floor(Date.now() / 1000);
    const anonUser = extractVerifiedUserFromClaims(
      {
        iss: 'https://securetoken.google.com/money-manager-b394e',
        aud: 'money-manager-b394e',
        sub: 'guest_uid_anon_1',
        firebase: { sign_in_provider: 'anonymous' },
        verifiedResident: true, // spoofed claim MUST be stripped for anonymous users
        exp: nowSec + 300,
        iat: nowSec,
      },
      'money-manager-b394e',
      nowSec
    );
    assert.equal(anonUser.isAnonymous, true);
    assert.equal(anonUser.verifiedResident, false);

    assert.throws(
      () =>
        validateAndPlanUpload(anonUser, {
          scope: 'post_image',
          entityId: 'post_guest_1',
          mimeType: 'image/jpeg',
          fileSize: 100_000,
        }),
      /Guest accounts cannot upload media/
    );

    const claimsBlockRes = await handleWorkerRequest(
      new Request('https://worker.test/v1/admin/set-claims', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetUid: anonUser.uid, role: 'admin' }),
      }),
      TEST_ENV,
      async () => anonUser
    );
    assert.equal(claimsBlockRes.status, 403);

    for (let i = 0; i < 2; i += 1) {
      const okRate = await handleWorkerRequest(
        new Request('https://worker.test/v1/guest/report-rate-check', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ maxPerHour: 2 }),
        }),
        TEST_ENV,
        async () => anonUser
      );
      assert.equal(okRate.status, 200);
    }
    const blockedRate = await handleWorkerRequest(
      new Request('https://worker.test/v1/guest/report-rate-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ maxPerHour: 2 }),
      }),
      TEST_ENV,
      async () => anonUser
    );
    assert.equal(blockedRate.status, 429);
    console.log('PASS 6: Anonymous guest JWT restrictions & report rate limits verified');
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
