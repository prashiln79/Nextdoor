# Goa Connect — Technical Architecture

## 1. Platform & Stack Decisions

| Layer | Technology | Rationale & Scope |
|---|---|---|
| **Mobile App (`apps/mobile`)** | React Native + Expo Development Build (EAS) + TypeScript (`strict: true`) | **Android-only** target. Uses Expo config plugins + EAS Build (not Expo Go) to link native `@react-native-firebase/*` modules. |
| **Mobile Firebase SDK** | `@react-native-firebase/*` (`app`, `auth`, `firestore`, `storage`, `functions`, `messaging`, `app-check`, `analytics`, `crashlytics`, `remote-config`) | Enables Play Integrity App Check, Crashlytics, native Analytics, Remote Config feature flags, and native Android FCM push messaging. |
| **Mobile State & Navigation** | TanStack React Query + Zustand + React Navigation v7 + React Hook Form + Zod | Cursor-based Firestore pagination/caching via React Query; lightweight active locality/theme UI state in Zustand; strict form validation via shared Zod schemas. |
| **Admin Dashboard (`apps/admin`)** | Angular + TypeScript + Angular Material + Firebase JS SDK / AngularFire | Standalone components, Angular Router (hash/SPA GitHub Pages compatible), light theme, deployed to **GitHub Pages** via GitHub Actions. Protected by Firebase Auth Custom Claims (`admin`, `moderator`). |
| **Backend (Firebase Spark Plan Mode)** | Direct Client + Firebase Console Security Rules | Uses the Firebase Spark (Basic) plan without deployed Cloud Functions. Firestore and Storage rules are managed directly in Firebase Console (`money-manager-b394e` shared project under the `nextdoor/` namespace). |
| **Shared Core (`packages/shared`)** | TypeScript + Zod | Single source of truth for Firestore document models, validation schemas, role/status state machines, Goa locality seed hierarchy, and `en-IN` formatters. |

## 2. Monorepo Structure

```text
Nextdoor/
├── apps/
│   ├── mobile/          # React Native + Expo Dev Build (Android-only)
│   └── admin/           # Angular + TypeScript + Angular Material (GitHub Pages)
├── packages/
│   └── shared/          # Shared TypeScript types, Zod schemas, Goa seed & formatters
└── docs/                # Architecture, Design System, and Checklist
```

## 3. Environment & Security Model

- **Environments**: `development` (with optional Firebase Emulator Suite), `staging`, and `production` via isolated Firebase projects (or an existing shared Firebase project).
- **Shared Firebase Project Namespace (`nextdoor/`)**:
  - All Firestore collections live under **`nextdoor/data/<collection>/...`** (e.g., `nextdoor/data/users/{userId}`, `nextdoor/data/posts/{postId}`, `nextdoor/data/localities/{localityId}`) so Goa Connect data stays strictly isolated from sibling apps in the same Firebase project.
  - All Firebase Storage objects live under **`nextdoor/`** (`nextdoor/public/avatars/...`, `nextdoor/public/posts/...`, `nextdoor/public/reports/...`, `nextdoor/public/news/...`, `nextdoor/private/verifications/...`).
  - *Deployment Caution*: Because a Firebase default database has one active `firestore.rules` file, if sharing a single Firebase project with another app (e.g., `splitwiser/`), merge/keep sibling app match blocks before running `firebase deploy --only firestore:rules`.
- **No Admin Secrets in Clients**: Neither `apps/mobile` nor `apps/admin` ever bundles Firebase Admin SDK service accounts or secret keys.
- **Zero Mixed Content (PII Separation)**:
  - `users/{userId}` holds only public profile fields (`displayName`, `avatarUrl`, `bio`, `homeLocalityId`, `homeLocalitySnapshot`, `role`, `badges`, `followerCount`, `followingCount`, `postCount`, `accountStatus`, `createdAt`) — **never email, phone, street address, or coordinates**.
  - `users/{userId}/private/profile` holds sensitive PII (`email`, `phone`, `notificationPrefs`, `preferredLanguage`, `verificationStatus`), readable only by the user and privileged admins/moderators.
- **RBAC via Auth Custom Claims**: `role` (`user | moderator | admin`), `verifiedResident`, `verifiedLocalityId`, `verifiedPublisher`, and `verifiedBusiness` claims are managed exclusively by Admin SDK Cloud Functions. Firestore rules reject any client attempts to alter role, badge, moderation, or counter fields.
- **Location Hierarchy**: Structured non-name IDs (`loc_in`, `loc_in_ga`, `loc_in_ga_ng`, `loc_in_ga_ng_bardez`, `loc_in_ga_ng_bardez_calangute`) with a bounded `ancestors: string[]` array (max 6 IDs) denormalized onto posts, news, and citizen reports for single-query locality/taluka/district filtering with cursor pagination.

## 4. Marketplace Phase 1 vs Phase 2 Boundary

- **Bottom Tab 4 (`Marketplace`)** is registered in `MainBottomTabs` from Day 1 so enabling Marketplace in Phase 2 requires **zero navigation restructuring**.
- Controlled by Firebase Remote Config boolean flag `marketplace_enabled` (default `false` in Phase 1).
- While `false`, Tab 4 renders a polished Nextdoor-inspired **"Local Marketplace coming soon"** preview screen with zero listing creation or marketplace backend writes.

## 5. Manual Firebase Console Prerequisites

Before deploying to staging/production (local development runs immediately on Firebase Emulator Suite):
1. Create Firebase projects for `dev`, `staging`, and `prod` on the Blaze plan.
2. Register the Android application (`com.goaconnect.app.dev` / `.staging` / prod), add SHA-1/SHA-256 keys, and place environment `google-services.<env>.json` files locally (gitignored).
3. Enable Auth providers: **Email/Password**, **Phone (SMS)**, and **Google Sign-In**.
4. Add the **GitHub Pages domain** (`<username>.github.io`) to **Firebase Auth > Settings > Authorized domains** for the Angular Admin Dashboard.
5. Provision Firestore (region `asia-south1` Mumbai) and Firebase Storage.
6. Enable **App Check** (Play Integrity for Android; reCAPTCHA v3 for Admin Web), **Crashlytics**, **Analytics**, **Cloud Messaging**, and **Remote Config** (`marketplace_enabled: false`).
7. Bootstrap the initial `admin` claim using a privileged Admin SDK seed script.
