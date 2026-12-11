# Cloudflare R2 + Workers Deployment & Testing Guide

Goa Connect uses **Cloudflare R2** for all user-generated media and **Cloudflare Workers** (`worker/`) for upload authorization, SigV4 presigned URLs, private proof access, upload rate limiting, and deletion cleanup—keeping Firebase on the **Spark (Basic)** plan with zero Blaze Cloud Functions or Firebase Storage usage.

---

## 1. Create Cloudflare R2 Buckets

In the Cloudflare Dashboard -> **R2 Object Storage -> Create bucket** (select **APAC / South Asia** automatic location hint when creating):

1. **Public Media Bucket:** `goa-connect-media-public`
   - Stores public CDN assets under structured server-generated keys:
     - `users/{userId}/avatar/{fileId}.jpg` (+ `thumb_{fileId}.jpg`)
     - `posts/{postId}/images/{fileId}.jpg` (+ `thumb_{fileId}.jpg`)
     - `posts/{postId}/videos/{fileId}.mp4` (+ `posts/{postId}/images/thumb_{fileId}.jpg`)
     - `news/{newsId}/images/{fileId}.jpg`
     - `businesses/{businessId}/images/{fileId}.jpg`
     - `events/{eventId}/images/{fileId}.jpg`
     - `reports/{reportId}/images/{fileId}.jpg`
2. **Private Proof Bucket:** `goa-connect-media-private`
   - **Never attach a public domain or `r2.dev` URL.**
   - Stores verification proofs under `private/verifications/{userId}/{requestId}/{fileId}.jpg`.
   - Reads are allowed solely via short-lived (120s) Worker-signed `GET` URLs after validating the requester owns `{userId}` or holds `role: 'admin' | 'moderator'`.

---

## 2. Configure R2 CORS Policy

Add this CORS policy to **both** `goa-connect-media-public` and `goa-connect-media-private` (**Bucket -> Settings -> CORS Policy**) so Android Web/Expo Web and Angular Admin can perform direct presigned uploads/reads cleanly:

```json
{
  "rules": [
    {
      "id": "Goa Connect Uploads",
      "allowed": {
        "origins": [
          "https://prashiln79.github.io",
          "http://localhost:8081",
          "http://localhost:4200"
        ],
        "methods": ["PUT", "GET", "HEAD"],
        "headers": ["Content-Type", "Cache-Control"]
      },
      "exposeHeaders": ["ETag"],
      "maxAgeSeconds": 3600
    }
  ]
}
```

*(Native Android `XMLHttpRequest` direct `PUT` calls do not send a browser `Origin` header, while browsers/Expo Web/Admin require the explicit `AllowedOrigins` above.)*

---

## 3. Configure Custom CDN Domain (`goa-connect-media-public` Only)

1. Open `goa-connect-media-public` -> **Settings -> Public Access -> Custom Domains**.
2. Connect a subdomain on your Cloudflare-managed DNS zone (e.g. `media.goaconnect.app`) or, strictly for quick dev testing only, enable the managed `r2.dev` public URL.
3. Add a Cloudflare Cache Rule on `media.goaconnect.app/*`:
   - **Cache eligibility:** Eligible for cache
   - **Edge TTL:** Respect origin headers (Worker presigned PUT enforces `Cache-Control: public, max-age=31536000, immutable` on content-addressed `fileId` keys).
4. Set `R2_PUBLIC_BASE_URL` in `worker/wrangler.toml` to your custom domain (e.g. `https://media.goaconnect.app`).

---

## 4. Create R2 S3 API Credentials & Cloudflare Secrets

1. In Cloudflare Dashboard -> **R2 Object Storage -> Manage R2 API Tokens -> Create API Token**:
   - **Permissions:** `Object Read & Write`
   - **Apply to specific buckets:** `goa-connect-media-public`, `goa-connect-media-private`
   - Copy **Account ID**, **Access Key ID**, and **Secret Access Key**.
2. Configure Worker secrets via Wrangler (never commit secrets to git):

```bash
cd worker
npx wrangler login
npx wrangler secret put R2_ACCOUNT_ID
npx wrangler secret put R2_ACCESS_KEY_ID
npx wrangler secret put R2_SECRET_ACCESS_KEY
```

3. *(Optional for Spark-plan post/account Firestore media cleanup & custom claim admin updates)*:
   - Create a minimal Firebase Service Account JSON (Project Settings -> Service Accounts) and store it strictly in Cloudflare Secrets:

```bash
npx wrangler secret put FIREBASE_SERVICE_ACCOUNT_JSON
```

4. *(Recommended for production multi-POP rate limiting)*:
   - Create a Cloudflare KV namespace (`npx wrangler kv namespace create RATE_LIMIT_KV`), uncomment `[[kv_namespaces]]` in `worker/wrangler.toml`, and set its ID.

---

## 5. Deploy Cloudflare Worker & Connect Mobile / Admin

1. Update `[vars]` in `worker/wrangler.toml` (`FIREBASE_PROJECT_ID`, `R2_PUBLIC_BASE_URL`, `ALLOWED_ORIGINS`) and deploy:

```bash
npm run worker:deploy
```

2. Note the deployed Worker URL (e.g. `https://goa-connect-media-worker.<subdomain>.workers.dev`) or attach a custom API route (e.g. `https://api.goaconnect.app`).
3. Configure clients:
   - **Mobile (`mobile/.env`):**
     ```env
     EXPO_PUBLIC_R2_WORKER_URL=https://goa-connect-media-worker.<subdomain>.workers.dev
     ```
   - **Admin (`admin/src/environments/environment.prod.ts`):**
     ```ts
     r2WorkerUrl: 'https://goa-connect-media-worker.<subdomain>.workers.dev',
     ```
   - *(Note: After removing `@react-native-firebase/storage` and `@react-native-firebase/functions`, run a fresh native build `npm run build:apk` / `npm run build:aab` before distributing a new Android binary.)*

---

## 6. Testing Strategy

### Automated Unit & Security Tests
- **Worker tests (`npm run test:worker`):**
  - Verifies structured R2 object keys for all scopes (`users/`, `posts/`, `news/`, `businesses/`, `events/`, `reports/`, `private/verifications/`).
  - Verifies MIME allowlists (`jpeg/png/webp/mp4/mov/pdf`), byte limits (`5 MB` avatar, `10 MB` image, `50 MB` video, `1 MB` thumb), suspended-account denial, and publisher-role enforcement on `news_image`.
  - Verifies AWS SigV4 presigned PUT/GET URL signing and Firebase RS256 ID token claim verification.
  - Verifies unauthenticated (`401`), unauthorized private proof read (`403`), unauthorized delete (`403`), and upload rate-limit throttling (`429`).
- **Mobile & Schema tests (`npm run test:mobile`):**
  - Validates R2 structured key helpers, `MediaAsset` Firestore metadata Zod schema (`mediaAssetSchema`), `MediaAttachment` post attachment schema, Goa locality seed coverage, feed helpers, and build version script.
- **Typecheck & Admin build (`npm run ts:check && npm run admin:build`):**
  - Verifies strict TypeScript across `mobile`, `admin`, and `worker` plus production Angular bundling.

### Local Dev & End-to-End Manual QA Matrix
1. **Local Worker + R2 Dev:** Run `npm run worker:dev` alongside `worker/.dev.vars` containing dev secrets (`http://10.0.2.2:8787` in Android Emulator).
2. **Avatar & Post Upload:** Pick multi-photos in `CreatePostScreen`, observe compressed upload progress percentage (`0–100%`), and verify both full (`1280px`) and thumbnail (`480px`) objects arrive in `goa-connect-media-public` plus `nextdoor/data/media/{mediaId}` in Firestore (`uploadStatus: 'uploaded'`).
3. **Feed Thumbnail Optimization:** Scroll Home Feed and confirm cards request `thumbUrl` while tapping into `PostDetail` / `MediaGalleryViewer` loads full-resolution `url`.
4. **Retry Handling:** Temporarily disable network mid-upload -> verify retry banner preserves draft text/photos and retry recovers cleanly.
5. **Private Proof Isolation:** Upload proof in `VerificationRequestScreen` -> verify unauthenticated HTTP GET to `goa-connect-media-private` fails, while authenticated owner/staff `POST /v1/media/presign-read` returns a working 120s signed URL.
6. **Deletion Cleanup:** Remove an image in `Edit post`, delete a post, and test account deletion -> confirm R2 objects and Firestore `media` records clean up cleanly.
