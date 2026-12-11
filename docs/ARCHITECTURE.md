# Goa Connect — Technical Architecture

## 1. Platform & Stack Decisions

| Layer | Technology | Rationale & Scope |
|---|---|---|
| **Mobile App (`mobile/`)** | React Native + Expo Development Build (EAS) + TypeScript (`strict: true`) | **Android-only** target. Uses Expo config plugins + EAS Build (not Expo Go) to link native `@react-native-firebase/*` modules. Shared models, schemas, constants, and 474-node Goa seed live under `mobile/src/shared/`. |
| **Mobile Firebase SDK** | `@react-native-firebase/*` (`app`, `auth`, `firestore`, `messaging`, `app-check`, `analytics`, `crashlytics`, `remote-config`) | Powers Firebase Auth, Firestore (`nextdoor/data`), FCM push messaging, Play Integrity App Check, Analytics, Crashlytics, and Remote Config. **Firebase Storage and Cloud Functions are excluded.** |
| **Mobile State & Navigation** | TanStack React Query + Zustand + React Navigation v7 + React Hook Form + Zod | Cursor-based Firestore pagination/caching via React Query; lightweight active locality/theme UI state in Zustand; strict form validation via shared Zod schemas. |
| **Admin Dashboard (`admin/`)** | Angular + TypeScript + Angular Material + Firebase JS SDK | Standalone components, Angular Router (hash/SPA GitHub Pages compatible), light theme, deployed to **GitHub Pages** via GitHub Actions. Protected by Firebase Auth Custom Claims (`admin`, `moderator`). Calls Worker endpoints for private proof signed reads and staff claim updates. |
| **Object Storage & CDN** | **Cloudflare R2** (`goa-connect-media-public`, `goa-connect-media-private`) | Primary storage for avatars, post photos/videos, news thumbnails, business/event images, civic report photos, and private verification proofs. Zero egress fees, CDN delivery for public assets, and strict isolation for private proofs. |
| **External Serverless Backend (`worker/`)** | **Cloudflare Workers** (TypeScript + Wrangler + Web Crypto API) | Replaces Firebase Storage signing and privileged Cloud Functions on Firebase **Spark (Basic)** plan without requiring a Blaze upgrade. Verifies Firebase ID tokens (JWKS RS256), rate-limits uploads, mints short-lived AWS SigV4 R2 presigned PUT/GET URLs, cleans up deleted media, and handles privileged Admin REST operations. |

## 2. System & Media Architecture Diagram

```mermaid
flowchart LR
  Mobile["Android Mobile App (React Native + Expo)"]
  Admin["Admin Dashboard (Angular on GitHub Pages)"]
  Auth["Firebase Auth (ID Tokens + Claims)"]
  DB["Cloud Firestore (nextdoor/data/...)"]
  FCM["FCM / Analytics / Crashlytics / Remote Config"]
  Worker["Cloudflare Worker (Auth, Rate Limit, SigV4 Presigner, Cleanup)"]
  R2Pub["R2 Public Bucket (CDN Custom Domain)"]
  R2Priv["R2 Private Bucket (No Public Access)"]

  Mobile --> Auth
  Mobile --> DB
  Mobile --> FCM
  Admin --> Auth
  Admin --> DB

  Mobile -- "1. Bearer ID token -> presign / delete / cleanup" --> Worker
  Admin -- "Private proof read / admin claims" --> Worker
  Worker -- "Verify RS256 JWKS" --> Auth
  Worker -- "REST cleanup / custom claims (optional SA secret)" --> DB
  Worker -- "2. Short-lived SigV4 PUT / GET URLs" --> Mobile
  Mobile -- "3. Direct HTTPS PUT (compressed + thumb)" --> R2Pub
  Mobile -- "Direct HTTPS PUT (verification proof)" --> R2Priv
  Mobile -- "4. Public CDN fetch (thumb in feeds, full in viewer)" --> R2Pub
```

## 3. Media Upload Flow (7-Step Presigned R2 Pipeline)

```mermaid
sequenceDiagram
  participant App as Mobile App
  participant Auth as Firebase Auth
  participant Worker as Cloudflare Worker
  participant R2 as Cloudflare R2
  participant FS as Cloud Firestore

  App->>App: 1. Compress image (max 1280px) + feed thumbnail (480px)
  App->>Auth: 2. getIdToken()
  App->>Worker: 3. POST /v1/media/presign-upload (scope, entityId, mimeType, fileSize)
  Worker->>Worker: 4. Verify JWT, check role & rate limit, generate objectKey & mediaId
  Worker-->>App: 5. Return short-lived SigV4 PUT URL(s) + public CDN URL
  App->>R2: 6. Direct HTTP PUT with XHR progress & exponential retry
  App->>FS: 7. Write MediaAsset metadata (nextdoor/data/media/{mediaId}) + Post reference
```

## 4. Structured Cloudflare R2 Object Keys

All object keys are generated server-side inside `worker/src/lib/mediaPolicy.ts` (never trusted from client paths):

- **Public Bucket (`goa-connect-media-public` -> CDN `media.goaconnect.app`)**
  - Avatars: `users/{userId}/avatar/{fileId}.jpg` (+ `thumb_{fileId}.jpg`)
  - Post photos: `posts/{postId}/images/{fileId}.jpg` (+ `thumb_{fileId}.jpg`)
  - Post videos: `posts/{postId}/videos/{fileId}.mp4` (+ poster `posts/{postId}/images/thumb_{fileId}.jpg`)
  - News images: `news/{newsId}/images/{fileId}.jpg` (publisher/staff claim required)
  - Business images: `businesses/{businessId}/images/{fileId}.jpg`
  - Event images: `events/{eventId}/images/{fileId}.jpg`
  - Citizen reports: `reports/{reportId}/images/{fileId}.jpg`
- **Private Bucket (`goa-connect-media-private` -> NO public domain; Worker signed GET only)**
  - Resident/publisher verification proofs: `private/verifications/{userId}/{requestId}/{fileId}.jpg`

## 5. Firestore Media Metadata Schema

Binary media is **never** stored inside Firestore. Each uploaded object stores a lightweight metadata document at `nextdoor/data/media/{mediaId}`:

- `mediaId`, `ownerId`, `postId`
- `objectKey`, `publicUrl` (`null` for private proofs)
- `mediaType` (`'image' | 'video'`), `mimeType`, `fileSize`, `width`, `height`
- `thumbnailUrl`, `thumbnailObjectKey`
- `createdAt`, `uploadStatus` (`'pending' | 'uploaded' | 'failed' | 'deleted'`)

## 6. Cloud Functions Review (Firebase Spark Plan Compatibility)

Because this project remains on the **Firebase Spark (Basic) plan** (without Blaze billing):

- **`functions/` is removed** and zero client code imports `@react-native-firebase/functions` or `firebase/functions`.
- **Media signing, private proof access control, deletion authorization, and post/account media cleanup** run on **Cloudflare Workers** (`worker/`), which verify Firebase ID tokens natively using Google's public JWKS and Web Crypto API.
- **Privileged Firebase operations** (assigning Custom Claims such as `role: 'admin' | 'moderator'`, `verifiedResident`, `verifiedPublisher`, or syncing media cleanup against Firestore) run via Worker endpoints calling Google's **Identity Toolkit REST API** and **Firestore REST API** authenticated with an optional Service Account JSON stored in Cloudflare Secrets (`FIREBASE_SERVICE_ACCOUNT_JSON`) — avoiding any Firebase Blaze dependency.
- Standard client social writes (likes, bookmarks, follow batches, citizen reports) continue using atomic Firestore transactions/batches guarded by Firebase Console rules under `nextdoor/data/...`.

## 7. Monorepo Structure

```text
Nextdoor/
├── mobile/              # React Native + Expo Dev Build (Android-only + mobile/src/shared)
├── admin/               # Angular + TypeScript + Angular Material (GitHub Pages + admin/src/app/shared)
├── worker/              # Cloudflare Worker (R2 SigV4 presigner, auth, rate limit, cleanup)
└── docs/                # Architecture, Design System, Checklist, and R2 Deployment/Testing Guide
```

## 8. Environment & Security Model

- **Shared Firebase Project Namespace (`nextdoor/`)**: All Firestore collections live under `nextdoor/data/<collection>/...` so Goa Connect data stays isolated from sibling apps sharing `money-manager-b394e`. Firestore Security Rules are maintained directly in Firebase Console.
- **No Secrets in Clients**: Neither `mobile/` nor `admin/` contains R2 access keys, S3 secrets, or Firebase Admin private keys. All R2 credentials reside strictly in Cloudflare Worker Secrets (`wrangler secret put`).
- **Zero Mixed Content (PII Separation)**:
  - `users/{userId}` holds only public profile fields (`displayName`, `avatarUrl`, `bio`, `homeLocalityId`, `homeLocalitySnapshot`, `role`, `badges`, `followerCount`, `followingCount`, `postCount`, `accountStatus`, `createdAt`) — never email, phone, street address, or coordinates.
  - `users/{userId}/private/profile` holds sensitive PII (`email`, `phone`, `notificationPrefs`, `preferredLanguage`, `verificationStatus`).
- **Location Hierarchy**: Structured non-name IDs (`loc_in`, `loc_in_ga`, `loc_in_ga_ng`, `loc_in_ga_ng_bardez`, `loc_in_ga_ng_bardez_calangute`) with a bounded `ancestors: string[]` array (max 6 IDs) for locality filtering and cursor pagination.

## 9. Marketplace Phase 1 vs Phase 2 Boundary

- **Bottom Tab 4 (`Marketplace`)** is registered in `MainBottomTabs` from Day 1 so enabling Marketplace in Phase 2 requires **zero navigation restructuring**.
- Controlled by Firebase Remote Config boolean flag `marketplace_enabled` (default `false` in Phase 1).
- While `false`, Tab 4 renders a Nextdoor-inspired **"Local Marketplace coming soon"** preview screen with zero listing creation or marketplace backend writes.
