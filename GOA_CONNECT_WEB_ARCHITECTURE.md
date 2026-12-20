# Goa Connect – Web Platform Architecture, Integration & Deployment

## 1. Unified Angular Web + Admin Architecture
Per project architecture decision (*"combine admin and web"*), the public **Goa Connect Web Application** is hosted inside `@goa-connect/admin` (`admin/src/app/web/`), sharing Firebase initialization, authentication, Firestore data contracts (`admin/src/app/shared/`), Cloudflare Worker APIs, and the production build pipeline.

- **Public Web Shell (`WebShellComponent`)**:
  - Sticky top header with Goa Connect branding, locality switcher pill, global search bar, notifications bell with unread badge, messages toggle widget, and account menu.
  - Persistent 9-item Nextdoor-inspired left navigation rail (`Home`, `For Sale & Free`, `Local Faves`, `Local News`, `Public Agencies`, `Ask`, `Alerts`, `Groups`, `Events`), prominent `Post` composer button, `Settings`, `Help Center`, `Invite neighbors`, and conditional `Admin CMS` link (`/dashboard`) for staff custom claims.
  - Collapsible bottom-right `For Sale & Free chats` dock and responsive mobile bottom navigation bar.
- **State Management & Caching (`@ngrx/store`)**:
  - Implemented in `admin/src/app/web/store/` (`web-cache.actions.ts`, `web-cache.reducer.ts`, `web-cache.selectors.ts`).
  - Stale-while-revalidate caching with `localStorage` persistence (`goa-connect-ngrx-cache-v1`), configurable freshness TTLs (`CACHE_STALE_MS`), saved listings/businesses/searches state, and `clearUserCache` on sign-out.
- **Security & RBAC**:
  - Protected `/dashboard/**` routes continue enforcing `adminAuthGuard` (`role: 'admin' | 'moderator'`).
  - Anonymous visitors automatically obtain a scoped Firebase Guest session (`signInAnonymously`) for public reads (`isActiveAccount()`), while mutations (posting, listing, commenting, liking, RSVPs, group joins, R2 uploads) require registered auth (`!user.isAnonymous`).

## 2. Reused Backend Collections & Worker APIs

| Feature | Reused Collection / Worker Endpoint | Notes |
|---|---|---|
| Feed & Ask Q&A | `nextdoor/data/posts` (`type: 'question'` for Ask), `comments`, `likes` | Uses `isValidPost` / `isValidComment` / `isValidReaction` schema |
| Local News & CMS Content | `nextdoor/data/news`, `comments`, `likes` | Attribution-safe summaries + original source links |
| For Sale & Free | `nextdoor/data/marketplaceListings` | Exact 15-field `isValidMarketplaceListing` schema, INR (`₹`), km Haversine estimation |
| R2 Photo Upload | `POST /v1/media/presign-upload` on Cloudflare Worker | Direct PUT to R2 public bucket + CDN URL |
| Local Faves | `nextdoor/data/businesses` | Active verified listings; submissions enter `status: 'pending'` review |
| Public Agencies | `VERIFIED_GOA_SOURCE_DIRECTORY` + `news` (`government`) | Verified external links only; no fabricated contacts |
| Alerts & Reports | `nextdoor/data/localityAlerts` + `nextdoor/data/citizenReports` | Excludes expired alerts; visibly separates official alerts vs citizen reports |
| Groups & Events | `nextdoor/data/groups`, `events`, `cmsEvents`, `rsvps` | Join/leave/RSVP using existing rules |
| Moderation Reports | `nextdoor/data/contentReports` | `isValidContentReport` schema |
| Feature Flags & Notifs | `appSettings/global`, `users/{uid}/notifications`, `bookmarks` | Reads existing notification & bookmark docs |

## 3. Identified Backend Gaps (Pending Explicit Approval)
No unapproved Firestore collections were created. The following capabilities currently operate client-side (`NgRx Store + localStorage`) or display a backend-pending status until Firestore security rules are extended:

1. **Direct 1:1 Messaging (`conversations` & `messages`)**: No participant-scoped chat collections exist in `docs/firestore-security.rules`. Adding them requires `conversations/{convId}` + `messages/{msgId}` rules and participant checks.
2. **Business Reviews & Recommendations (`businessRecommendations` / `businessReviews`)**: Only `businesses/{businessId}` exists today; adding community reviews requires a dedicated subcollection & counter rule.
3. **Marketplace Extended Fields & Server-Side Saved Searches**: `isValidMarketplaceListing` uses `hasOnly(...)` excluding `originalPriceInr`, `condition`, and `savedSearches` collections, plus `isValidContentReport` `targetType` currently does not list `'listing'`.
4. **R2 `marketplace_image` Media Scope**: Worker `MediaScope` supports `post_image`, `business_image`, `event_image`, `avatar`, `report_image`; listings currently upload via `post_image`.

## 4. SEO & Deployment (`web.goaconnect.in` / GitHub Pages)
- **SEO Files**: `admin/public/robots.txt` and `admin/public/sitemap.xml` index public sections and disallow `/dashboard`, `/settings`, `/notifications`, `/messages`, `/login`, `/register`.
- **Dynamic Meta Tags**: `WebDataService.updatePageMeta` updates page `<title>`, `description`, `og:title`, and `og:description`.
- **Build & Deploy**:
  ```bash
  # GitHub Pages
  GH_PAGES_BASE_HREF=/Nextdoor/ npm run admin:build:gh-pages
  # Custom domain root (web.goaconnect.in)
  npm run admin:build
  ```
  Ensure `web.goaconnect.in` is added under **Firebase Console → Authentication → Settings → Authorized domains** and configure SPA fallback (`404.html` -> `index.html` for path routing, or use hash routing). Note: static hosting / GitHub Pages uses client-side CSR + dynamic meta updates + `sitemap.xml`/`robots.txt`; adding full runtime Angular SSR (`@angular/ssr`) requires a Node/Cloudflare runtime host rather than static GitHub Pages.
