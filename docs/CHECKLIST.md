# Goa Connect — Implementation Checklist

## Step 0: Monorepo, Tooling, Shared Core & CI Foundation
- [x] Root workspace (`package.json`, `tsconfig.base.json`, `.gitignore`, `.easignore`)
- [x] `mobile/src/shared` & `admin/src/app/shared`: strict TypeScript types, Zod schemas, state-machine validators, Goa locality seed hierarchy, `en-IN` formatters, unit tests
- [x] `mobile`: Android-only Expo Dev Build (`app.config.ts`, `eas.json`, `@react-native-firebase/*` plugins, Play Store compliance plugin, design-system tokens)
- [x] `admin`: Angular + TypeScript + Angular Material standalone app scaffold configured for GitHub Pages (`--base-href`)
- [x] GitHub Actions CI (`ts:check`, mobile/shared tests, Angular build) + GitHub Pages deploy workflow for `admin`

## Step 1: Database Design, Goa Seed & Console Rules
- [x] Firebase Console rules configured for shared `money-manager-b394e` project under `nextdoor/` namespace
- [x] Full 474-node Goa locality seed hierarchy bundled in `mobile/src/shared` (`India -> Goa -> North/South Goa -> 12 Talukas -> Cities/Towns/Villages/Wards`)

## Step 2: Mobile Design System & 5-Tab Navigation Shell
- [x] Central theme provider (Light primary + Dark mode) & typography/spacing tokens
- [x] Reusable components (`AppHeader`, `LocalitySelector`, `BottomTabBar`, `CreateActionSheet`, `SocialPostCard`, `NewsCard`, `AlertCard`, `ProfileHeader`, `UserAvatar`, `VerificationBadge`, `FeedFilter`, `EmptyState`, `LoadingSkeleton`, `ErrorState`)
- [x] `i18next` setup (`en` complete + localization-ready structure for Konkani, Marathi, Hindi)
- [x] React Navigation v7 shell (Auth, Onboarding, 5-tab bar: Home, News, Explore, Marketplace placeholder gated by `marketplace_enabled` Remote Config flag, Profile, plus floating green Create FAB)

## Step 3: Spark-Plan Backend Foundation (Console Rules)
*Note: Firebase project is on the Spark (Basic) plan with rules managed directly in Firebase Console (`nextdoor/` namespace); Cloud Functions are omitted.*
- [ ] *(Deferred for Blaze Upgrade)* Full server-side Cloud Functions triggers (FCM push fan-out, Sharp thumbnails, RSS ingestion, scheduled `analyticsDaily`, account deletion cascade)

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

## Step 7: Angular Admin Dashboard (`admin`)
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
