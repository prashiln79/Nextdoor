# Goa Connect — Configurable News Publisher Integration & Automated Publishing System

## 1. Architecture Overview

Goa Connect separates external news ingestion, verification, deduplication, and publishing decisions across four layers without hardcoding any publisher-specific integration or introducing Firebase Blaze Cloud Functions:

1. **Cloudflare Worker (`worker/`) — Trusted Ingestion, Discovery, Validation & Cron Sync**
   - Scheduled every 15 minutes via Cloudflare Cron Triggers (`crons = ["*/15 * * * *"]` in `worker/wrangler.toml`) executing `runScheduledNewsSyncCycle`.
   - Enforces Firebase Authentication RS256 ID token verification (`verifyFirebaseIdToken`) and custom-claim role-based access control (`admin` vs `moderator`) on all `/v1/admin/news/*` routes (`worker/src/lib/newsRoutes.ts`).
   - Uses Firestore REST API with `FIREBASE_SERVICE_ACCOUNT_JSON` (Spark-plan compatible) under `nextdoor/data/`.
2. **Firestore Collections (`nextdoor/data/*`)**
   - `publishers/{publisherId}` — Publisher metadata, verification status, independent `trustLevel`, `publishingMode`, `autoPublishEnabled`, allowed categories/localities, and quality metrics.
   - `publisherSources/{sourceId}` — Registered RSS 2.0, Atom 1.0, JSON API, XML sitemap/index, manual URL, or `podcast_rss` sources with sync schedules and exponential backoff fields.
   - `newsArticles/{articleId}` — Normalized editorial record (`canonicalUrlHash`, `contentFingerprint`, `validationStatus`, `publishingStatus`, `imageRightsStatus`, `isWithdrawn`, `revisionCount`).
   - `news/{newsId}` — Public feed projection synced whenever an article is published/corrected; marked `status: 'removed'` and `isWithdrawn: true` when unpublished, archived, or withdrawn.
   - `newsImportJobs/{jobId}` & `newsImportLogs/{logId}` — Per-run and per-source execution audit metrics and error arrays.
   - `newsPublishingSettings/global` — Global `pauseAllAutoPublishing` (`PAUSE_ALL_AUTO_PUBLISHING`) kill switch, cron master toggle, `robots.txt` compliance toggle, and trust deterioration thresholds.
   - `newsCategories/{categoryId}` — Admin-configurable editorial categories mapped onto mobile `NewsCategory` feed buckets.
   - `publisherAuditLogs/{id}` & `publisherNotifications/{id}` — Immutable administrative audit trail and operational alerts (`connection_failure`, `duplicate_spike`, `trust_deterioration`, `auto_publish_paused`, `review_needed`).
3. **Angular Admin Dashboard (`admin/`) — News Management Section**
   - Located under `dashboard/news/` with 6 Material standalone pages:
     - `Publishers` (`dashboard/news/publishers`) — Table with search/filters/pagination, 5-step onboarding wizard (Info -> Discover Sources -> Test Connection -> Publishing Config -> Categories & Goa Localities), verification & trust editor, quality metrics, suspend/disconnect.
     - `News Sources` (`dashboard/news/sources`) — Connect RSS/Atom/Sitemap/JSON API adapters, test sample articles, submit manual article URLs, trigger per-source or scheduled due sync.
     - `Import Queue` (`dashboard/news/queue`) — Article preview, validation error badges, inline metadata/category/Goa locality editor, Approve & Publish, Reject, Ignore, Mark Duplicate, Flag Source, and Bulk Approve/Reject with inline confirmation.
     - `Published News` (`dashboard/news/published`) — Attribution view (publisher logo, original URL, original vs Goa Connect timestamps), edit metadata, issue corrections (`news/{id}/corrections`), unpublish, archive, mark withdrawn, republish, and manual official story publishing.
     - `Publishing Settings` (`dashboard/news/settings`) — Global `PAUSE_ALL_AUTO_PUBLISHING` kill switch, Cron sync defaults, automatic trust deterioration thresholds, and configurable categories.
     - `Import Logs` (`dashboard/news/logs`) — Operational alerts (with Mark Read), filterable import logs, import jobs, and publisher audit trail.
4. **React Native Mobile App (`mobile/`) — Hyperlocal News Feed**
   - Reads `nextdoor/data/news` via `fetchNewsFeedPage`, `fetchNewsById`, and `fetchLocalNewsCarousel`.
   - Filters `!item.isWithdrawn && (item.status === 'published' || item.status === 'corrected')` uniformly in `shouldShowNewsInPublicFeed` (`mobile/src/features/news/services/newsHelpers.ts`), `fetchNewsById` (`newsService.ts`), and `fetchLocalNewsCarousel` (`postService.ts`).
   - Refreshes active news on screen focus when online (`useFocusEffect` in `NewsScreen.tsx`) and displays `categoryLabel` alongside locality and relative time on `NewsCard`.

---

## 2. Safeguards & Trust Model

- **SSRF & Bounded Network I/O (`worker/src/lib/urlSecurity.ts`)**
  - Blocks non-HTTP(S) schemes, embedded credentials, non-standard ports, `localhost`, `.localhost`/`.local`/`.internal`/`.home`/`.lan`, single-label hosts, cloud metadata hosts (`metadata.google.internal`), RFC1918/loopback/link-local/carrier-grade IPv4 (`127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`, `100.64.0.0/10`), and private/reserved/IPv4-mapped IPv6 (`::1`, `fc00::/7`, `fe80::/10`, `::ffff:...`).
  - Validates every redirect hop manually (`redirect: 'manual'`, up to 4 hops) and streams external bodies with a 2 MB byte limit and timeout guard.
- **`robots.txt` Respect**
  - Evaluates `Allow` and `Disallow` path specificity and `Crawl-delay` before discovering, testing, or importing sources.
- **Podcast vs News Classification (`classifyFeedSource`)**
  - Detects `<itunes:*>`, `<podcast:*>`, `audio/*` enclosures (`mp3`, `m4a`, `aac`, `ogg`, `wav`, `opus`), and podcast domains/titles so podcast RSS feeds are classified as `podcast_rss` / `podcast_audio` and never silently published as written news articles.
- **Independent Verification, Trust Level, and Publishing Mode**
  - All new publishers default to `verificationStatus: 'unverified'`, `trustLevel: 'UNVERIFIED'`, `publishingMode: 'REVIEW_REQUIRED'`, and `autoPublishEnabled: false`.
  - Auto-publishing requires explicit admin configuration (`publishingMode === 'AUTO_PUBLISH' && autoPublishEnabled === true`), verified status, `VERIFIED` or `TRUSTED` trust level, valid source/article checks, AND `pauseAllAutoPublishing === false`.
  - Automated reliability scoring (`evaluatePublisherReliability`) can automatically downgrade/pause unreliable publishers (`AUTO_PUBLISH -> REVIEW_REQUIRED`, `autoPublishEnabled: false`, alert + audit log) when failure, invalid, broken-URL, or malformed rates breach thresholds, and NEVER automatically grants `AUTO_PUBLISH`.
- **Duplicate Prevention & Attribution**
  - Checks SHA-256 `canonicalUrlHash` (after stripping `utm_*`, `fbclid`, `gclid`, fragments, and trailing slashes), normalized `canonicalUrl`, `publisherId + externalArticleId`, and `publisherId + contentFingerprint`.
  - Stores short copyright-safe excerpts (max 420 chars) and links to `originalUrl`; does not scrape/copy full article bodies or blindly rehost external images (`imageRightsStatus: 'source_link_only'` default).

---

## 3. Worker REST API Routes (`worker/src/lib/newsRoutes.ts`)

All routes require `Authorization: Bearer <Firebase ID Token>`. Staff (`admin` or `moderator`) may inspect, discover, test, review, and trigger syncs; publisher creation/verification/publishing-config/deletion, global settings, and category configuration require `admin`.

| Method | Path | Role | Purpose |
|---|---|---|---|
| `POST` | `/v1/admin/news/sources/discover` | admin / moderator | Discover RSS/Atom/Sitemap feeds & `robots.txt` status for a website |
| `POST` | `/v1/admin/news/sources/test` | admin / moderator | Fetch & validate sample articles without saving |
| `GET` | `/v1/admin/news/publishers` | admin / moderator | List configured publishers |
| `POST` | `/v1/admin/news/publishers` | admin | Create publisher (defaults to unverified + `REVIEW_REQUIRED`) |
| `PATCH` | `/v1/admin/news/publishers/:id` | admin | Update publisher metadata or active state |
| `POST` | `/v1/admin/news/publishers/:id/verify` | admin | Set verification status & independent `trustLevel` |
| `POST` | `/v1/admin/news/publishers/:id/publishing-config` | admin | Configure `publishingMode`, `autoPublishEnabled`, categories & localities |
| `DELETE` | `/v1/admin/news/publishers/:id` | admin | Disconnect/deactivate publisher and its sources |
| `GET` | `/v1/admin/news/sources` | admin / moderator | List registered news & podcast sources |
| `POST` | `/v1/admin/news/sources` | admin / moderator | Register a feed, sitemap, or JSON API source |
| `PATCH` | `/v1/admin/news/sources/:id` | admin / moderator | Toggle active/auto-sync or update adapter/schedule |
| `POST` | `/v1/admin/news/sources/:id/sync` | admin / moderator | Run immediate synchronization for one source |
| `POST` | `/v1/admin/news/sync-due` | admin / moderator | Execute scheduled sync loop on due sources |
| `POST` | `/v1/admin/news/articles/manual-url` | admin / moderator | Fetch article metadata from a manual URL & run policy |
| `GET` | `/v1/admin/news/articles` | admin / moderator | List imported/queued/published/rejected articles |
| `POST` | `/v1/admin/news/articles/bulk-decision` | admin / moderator | Bulk approve/publish or reject queue items |
| `POST` | `/v1/admin/news/articles/:id/decision` | admin / moderator | Approve, reject, ignore, mark duplicate, unpublish, archive, withdraw, correct, edit metadata, or flag source |
| `GET` | `/v1/admin/news/settings` | admin / moderator | Fetch global `newsPublishingSettings/global` |
| `PATCH` | `/v1/admin/news/settings` | admin | Toggle `PAUSE_ALL_AUTO_PUBLISHING`, cron master switch & thresholds |
| `GET` | `/v1/admin/news/categories` | admin / moderator | List configurable editorial categories |
| `POST` | `/v1/admin/news/categories` | admin | Create/update category mapping |
| `GET` | `/v1/admin/news/logs` | admin / moderator | Fetch import logs, jobs, audit logs, and admin alerts |
| `POST` | `/v1/admin/news/notifications/read` | admin / moderator | Mark an operational alert as read |

---

## 4. Security & Firestore Rules Status

- Because this project runs on Firebase Spark with Admin rules managed directly in Firebase Console (and the `firestore-rules-author` subagent hit API quota `429`), no local `firestore.rules` file was authored by the main agent.
- All privileged ingestion, verification, trust updates, publishing state transitions, and global kill-switch operations run server-side inside the Cloudflare Worker (`handleNewsAdminRoutes`) with Firebase JWT signature verification and `admin`/`moderator` custom-claim enforcement.
- In production Firestore Console rules under `match /nextdoor/data`, keep `news/{id}` publicly readable only where `resource.data.status in ['published', 'corrected'] && resource.data.isWithdrawn != true`, and restrict writes on `publishers`, `publisherSources`, `newsArticles`, `newsImportJobs`, `newsImportLogs`, `newsPublishingSettings`, `publisherAuditLogs`, and `publisherNotifications` exclusively to verified `admin`/`moderator` claims or Worker service-account writes.

---

## 5. Deployment Notes

1. **Worker Secrets & Deploy:**
   - Ensure `FIREBASE_SERVICE_ACCOUNT_JSON` is configured in `worker/`:
     `npx wrangler secret put FIREBASE_SERVICE_ACCOUNT_JSON`
   - Deploy Worker + Cron Trigger (`*/15 * * * *`):
     `npm run worker:deploy`
2. **Admin Dashboard:**
   - Build for GitHub Pages (`GH_PAGES_BASE_HREF=/Nextdoor/ npm run admin:build:gh-pages`) or push to trigger GitHub Actions deployment.
