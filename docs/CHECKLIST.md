# Goa Connect — Implementation Checklist

## Step 0: Monorepo, Tooling, Shared Core & CI Foundation
- [x] Root workspace (`package.json`, `tsconfig.base.json`, `.gitignore`, `firebase.json`, `.firebaserc.example`)
- [x] `packages/shared`: strict TypeScript types, Zod schemas, state-machine validators, Goa locality seed hierarchy, `en-IN` formatters, unit tests
- [x] `apps/mobile`: Android-only Expo Dev Build (`app.config.ts`, `eas.json`, `@react-native-firebase/*` plugins, Play Store compliance plugin, design-system tokens)
- [x] `apps/admin`: Angular + TypeScript + Angular Material standalone app scaffold configured for GitHub Pages (`--base-href`)
- [x] `functions`: Firebase Cloud Functions v2 TypeScript scaffold
- [x] GitHub Actions CI (`ts:check`, shared tests, Angular build, emulator rules tests) + GitHub Pages deploy workflow for `apps/admin`

## Step 1: Database Design, Goa Seed, Security Rules & Rules Tests
- [x] `firebase/firestore.indexes.json` (composite indexes for feeds, news, citizen reports, localities, notifications)
- [x] `firebase/storage.rules` (authenticated path-scoped rules + MIME/size validation)
- [x] `firebase/firestore.rules` (authored via `firestore-rules-author`: default deny, Custom Claims RBAC, zero PII exposure, strict field validators, private group protection)
- [x] Goa locality seed runner (`India -> Goa -> North/South Goa -> 12 Talukas -> Cities/Towns/Villages`)
- [x] Automated `@firebase/rules-unit-testing` suite passing against Firebase Emulator Suite

## Step 2: Mobile Design System & 5-Tab Navigation Shell
- [x] Central theme provider (Light primary + Dark mode) & typography/spacing tokens
- [x] Reusable components (`AppHeader`, `LocalitySelector`, `BottomTabBar`, `CreateActionSheet`, `SocialPostCard`, `NewsCard`, `AlertCard`, `ProfileHeader`, `UserAvatar`, `VerificationBadge`, `FeedFilter`, `EmptyState`, `LoadingSkeleton`, `ErrorState`)
- [x] `i18next` setup (`en` complete + localization-ready structure for Konkani, Marathi, Hindi)
- [x] React Navigation v7 shell (Auth, Onboarding, 5-tab bar: Home, News, Explore, Marketplace placeholder gated by `marketplace_enabled` Remote Config flag, Profile, plus floating green Create FAB)

## Step 3: Spark-Plan Backend Foundation (Deferred Cloud Functions)
*Note: Firebase project is on the Spark (Basic) plan during development; deployable Cloud Functions (`functions/`) are deferred until Blaze upgrade while keeping all flows secure via Firestore Rules + atomic batches + local Admin Claim bootstrap.*
- [x] Update `firestore.rules` for Spark-safe `getAfter()` atomic counters, `isAdmin()`/`isStaff()` direct Angular Admin operations, immutable `moderationLogs` creates, and actor-verified `notifications`
- [x] Local Admin SDK bootstrap script (`functions/src/seeds/setAdminClaim.ts`) to grant initial `admin` / `moderator` custom claims on Spark plan or Emulator
- [x] Emulator rules tests expanded for atomic counters, staff report transitions, and audit logs
- [ ] *(Deferred for Blaze Upgrade)* Full `functions/` Cloud Functions triggers (FCM push fan-out, Sharp thumbnails, RSS ingestion, scheduled `analyticsDaily`, account deletion cascade)

## Step 4: Auth, Onboarding & Profile (Mobile)
- [x] Welcome, Email/Password, Google Sign-In, Phone OTP
- [x] Cascading Goa locality picker (manual selection first, privacy disclosure)
- [x] Follow localities & locality switcher sheet
- [x] Profile, Edit Profile, Follow/Unfollow atomic batch, Resident/Publisher verification request upload, Settings, Delete Account

## Step 5: Home Feed & Social Posts (Mobile)
- [x] Home feed filters (`For You`, `Nearby`, `Following`, `Latest`, `My Locality`) + Today's local news carousel
- [x] Cursor pagination, pull-to-refresh, offline banner, optimistic likes/bookmarks
- [x] Post composer (Text, Photo, Multi-photo compressed, Question, Recommendation, Announcement), Edit/Delete own post
- [x] PostDetail with threaded comments, replies, share, follow author, content reporting, plus Search & Author posts views

## Step 6: News, Citizen Reports & Notifications (Mobile)
- [ ] News tab (12 categories, label badges, publisher attribution, excerpt + Read Article link, correction log, follow publisher)
- [ ] Citizen reporting (9 categories, photos, locality, optional pin, disclaimer, 7-stage timeline, comments, subscribe)
- [ ] Explore hub (Citizen alerts, localities, local people, Phase 2 feature-flagged sections)
- [ ] Marketplace Phase 1 feature-flagged preview screen (Tab 4)
- [ ] Notifications inbox, category settings, FCM deep linking

## Step 7: Angular Admin Dashboard (`apps/admin`)
- [ ] Auth login + Custom Claims guard (`admin` / `moderator`)
- [ ] Responsive Angular Material light-theme shell
- [ ] Dashboard KPIs & active localities analytics
- [ ] Locality hierarchy CRUD
- [ ] User search, resident & publisher verification review, suspension
- [ ] News publishing/approval/corrections & citizen report 7-stage triage
- [ ] Content moderation queue, emergency alerts, audit logs, Remote Config guidance
- [ ] Verified GitHub Pages production build & Actions deployment workflow

## Step 8: End-to-End QA & Hardening
- [ ] Full emulator integration run (Mobile + Admin + Functions + Rules)
- [ ] Rules Devil's Advocate review & zero-error test run
- [ ] Android EAS development/preview APK build readiness check
