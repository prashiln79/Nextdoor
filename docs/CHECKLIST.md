# Goa Connect — Implementation Checklist

## Step 0: Monorepo, Tooling, Shared Core & CI Foundation
- [x] Root workspace (`package.json`, `tsconfig.base.json`, `.gitignore`, `.easignore`)
- [x] `mobile/src/shared` & `admin/src/app/shared`: strict TypeScript types, Zod schemas, state-machine validators, Goa locality seed hierarchy, `en-IN` formatters, unit tests
- [x] `mobile`: Android-only Expo Dev Build (`app.config.ts`, `eas.json`, `@react-native-firebase/*` plugins without Firebase Storage or Cloud Functions)
- [x] `admin`: Angular + TypeScript + Angular Material standalone app scaffold configured for GitHub Pages (`--base-href`)
- [x] `worker`: Cloudflare Worker backend (`wrangler.toml`, Web Crypto JWKS Firebase Auth verifier, AWS SigV4 R2 presigner, upload rate limiter, cleanup endpoints)
- [x] GitHub Actions CI (`ts:check`, `test:mobile`, `test:worker`, `admin:build`) + GitHub Pages deploy workflow for `admin`

## Step 1: Database Design, Goa Seed & Console Rules
- [x] Firebase Console rules & composite indexes documented for shared `money-manager-b394e` project under `nextdoor/data/`
- [x] Full 474-node Goa locality seed hierarchy bundled in `mobile/src/shared` (`India -> Goa -> North/South Goa -> 12 Talukas -> Cities/Towns/Villages/Wards`)

## Step 2: Mobile Design System & 5-Tab Navigation Shell
- [x] Central theme provider (Light primary + Dark mode) & typography/spacing tokens
- [x] Reusable components (`AppHeader`, `LocalitySelector`, `BottomTabBar`, `CreateActionSheet`, `SocialPostCard`, `NewsCard`, `AlertCard`, `ProfileHeader`, `UserAvatar`, `VerificationBadge`, `FeedFilter`, `EmptyState`, `LoadingSkeleton`, `ErrorState`)
- [x] `i18next` setup (`en` complete + localization-ready structure for Konkani, Marathi, Hindi)
- [x] React Navigation v7 shell (Auth, Onboarding, 5-tab bar: Home, News, Explore, Marketplace placeholder gated by `marketplace_enabled` Remote Config flag, Profile, plus floating green Create FAB)

## Step 3: Spark-Plan External Backend (`worker/` + Cloudflare R2)
*Note: Firebase stays on the Spark (Basic) plan with zero Cloud Functions; Cloudflare Workers handle R2 media authorization/presigning, private media reads, R2 deletion cleanup, and external Firebase Admin REST custom-claim updates.*
- [x] Remove `@react-native-firebase/storage`, `@react-native-firebase/functions`, `firebase/storage`, and `firebase/functions` across `mobile` & `admin`
- [x] Cloudflare Worker R2 SigV4 presigned PUT/GET URL generator + Firebase RS256 ID token verifier (`worker/src/lib/r2SigV4.ts`, `worker/src/lib/firebaseAuth.ts`)
- [x] Public vs private R2 bucket separation (`users/`, `posts/`, `news/`, `businesses/`, `events/`, `reports/` public vs `private/verifications/` signed-read-only)
- [x] Upload rate limiting (`checkUploadRateLimit`) & MIME/size/RBAC policy enforcement (`validateAndPlanUpload`)
- [x] Structured Firestore `MediaAsset` metadata model under `nextdoor/data/media/{mediaId}`
- [x] Client direct R2 upload with compression, 480px feed thumbnail variant, progress reporting, retry backoff, and post/account cleanup (`mobile/src/services/r2MediaClient.ts`)
- [x] Configure Cloudflare R2 buckets, CORS, public `.r2.dev` / CDN delivery, and deploy `worker/` via Wrangler (`https://goa-connect-media-worker.prashiln79.workers.dev`)

## Step 4: Auth, Onboarding & Profile (Mobile)
- [x] Welcome, Email/Password, Google Sign-In, Phone OTP
- [x] Optimized Step 2 Goa locality picker (auto-selected Goa, cross-Goa search, 474 settlements)
- [x] Privacy disclosure, follow localities, and locality switcher sheet
- [x] Profile, Edit Profile (R2 avatar upload + progress), Follow/Unfollow atomic batch, Resident/Publisher private proof upload to R2, Settings, Delete Account + R2 media cleanup

## Step 5: Home Feed & Social Posts (Mobile)
- [x] Home feed filters (`For You`, `Nearby`, `Following`, `Latest`, `My Locality`) + Today's local news carousel
- [x] Cursor pagination, pull-to-refresh, offline banner, optimistic likes/bookmarks
- [x] Feed cards lazy-load 480px R2 thumbnails (`thumbUrl`); detail/gallery loads full resolution (`url`)
- [x] Post composer (compressed photos + thumbnails via R2 presigned PUT, upload progress bar, retry banner, Edit/Delete with R2 media cleanup)
- [x] PostDetail with threaded comments, replies, share, follow author, content reporting, plus Search & Author posts views

## Step 6: News, Citizen Reports & Notifications (Mobile)
- [x] News tab (12 categories, 5 verification label badges, publisher attribution, excerpt + Read Article link, correction log, follow publisher, comments & flag)
- [x] Citizen reporting (9 categories, compressed photos via R2 `reports/{reportId}/images/`, locality, optional civic pin, disclaimer, 7-stage timeline, comments, subscribe)
- [x] Explore hub (Citizen alerts, locality alerts, local people discovery, Phase 2 feature-flagged sections)
- [x] Marketplace Phase 1 feature-flagged preview screen (Tab 4)
- [x] Notifications inbox, 11-item category settings synced with private profile, FCM token registration & deep linking

## Step 7: Angular Admin Dashboard (`admin`)
- [x] Auth login (Email/Password & Google Sign-In) + Custom Claims guard (`admin` / `moderator`)
- [x] Responsive Angular Material light-theme shell
- [x] Dashboard KPIs, active localities metrics & recent audit log
- [x] Locality hierarchy CRUD & one-click Goa seed sync
- [x] User search, resident & publisher verification review (via `FirebaseService.getPrivateMediaSignedUrl`), suspension & external custom claims (`setUserClaimsViaWorker`)
- [x] News publishing/approval/corrections & citizen report 7-stage triage
- [x] Content moderation queue, emergency alerts, audit logs, AppSettings flag mirror & Remote Config guidance
- [x] Verified GitHub Pages production build (`npm run admin:build:gh-pages`) & Actions deployment workflow

## Step 8: End-to-End QA & Hardening
- [x] TypeScript verification (`npm run ts:check` across `mobile`, `admin`, `worker`) & Metro Android bundle export
- [x] Worker & mobile unit test regression run (`npm test`: `test:mobile` + `test:worker`)
- [x] Offline-first caching architecture (`@tanstack/react-query-persist-client`, `expo-image`, transaction-safe likes/follows, offline outbox, session cleanup, `cachingArchitecture.test.ts`)
- [ ] Live device E2E QA (Firestore composite indexes in Console, R2 upload + signed private read + post/account cleanup, `FIREBASE_SERVICE_ACCOUNT_JSON` Worker secret & GitHub Pages Auth domain)
- [ ] Android EAS production `.aab` / preview `.apk` build (`npm run build:prod` in EAS cloud or local Gradle after freeing macOS disk space)
