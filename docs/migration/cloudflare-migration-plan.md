# Goa Connect — Safe Cloudflare Migration & Optimisation Plan

**Strategy:** Audit → Baseline → Optimise → Migrate → Verify → Switch → Monitor → Clean up.  
**Rule:** One authoritative writer per domain. Never delete Firestore source records until D1/R2 parity and rollback are verified.

---

## 1. Collection Inventory & Migration Status

| Collection (`nextdoor/data/*`) | Current Source of Truth | Target | Phase | Status | Rollback Procedure |
|---|---|---|---|---|---|
| Firebase Auth / Claims | Firebase Auth | **Retained (Firebase)** | — | Retained | N/A |
| `news`, `newsArticles`, `publishers`, `publisherSources` | **Cloudflare D1 (`NEWS_DB`) + R2** *(old Firestore archived)* | **Cloudflare D1 + R2** | Phase 2 | **Revised Phase 2 LIVE**: new/updated News writes go to D1 (`goa-connect-news`, APAC); read endpoints & snapshot rebuild use D1-first; historical Firestore backfill skipped (kept as archive) | Disable `NEWS_DB` binding or restore previous Worker version |
| `businesses`, `businesses/*/recommendations` | **Cloudflare D1 + R2** *(Firestore fallback retained)* | **Cloudflare D1 + R2** | Phase 3 | **BACKFILL & LIVE R2 VERIFIED (`8ab0c9ef`)**: `367/367` active businesses & `2` recommendation rows in D1, `errors: []`, `snapshots/businesses-active.json` serving `count: 367` (`X-Cache: R2-HIT`, `ETag`/`304`), Mobile/Web/Admin routed through D1/R2 first, Admin mutations await D1 sync | Keep Firestore intact & fallback enabled until post-rollout monitoring completes |
| Admin Overview aggregates | Firestore + **D1 + 5-min KV Cache** | **D1 aggregate endpoint + cache** | Phase 4 | **LIVE**: `0003_admin_overview_d1.sql` applied, `GET /v1/admin/overview/stats` (`KV-HIT` / `D1-FRESH`, daily snapshots) wired into `AdminDataService.fetchOverviewStats` with Firestore fallback | Revert to `fetchOverviewStats(true)` Firestore counts |
| `cmsContent`, `cmsEvents`, `cmsEventOccurrences`, `marketplaceListings` | **Cloudflare D1 + R2** *(Firestore fallback retained)* | **Cloudflare D1 + R2** | Phase 5 | **BACKFILL & LIVE R2 VERIFIED (`0a20f48c`)**: `cmsContent: 139`, `cmsEvents: 41`, `cmsOccurrences: 41`, `marketplaceListings: 51` (`41` active), `errors: []`, R2 snapshots live (`X-Cache: R2-HIT`) — UI cutover next | Per-domain backup + Worker version rollback |
| `posts`, `comments`, `likes`, `bookmarks`, `follows`, `notifications` | **Cloudflare D1 + R2** *(posts backfilled; engagement fallback retained)* | **Cloudflare D1** (retain Firebase Auth & push) | Phase 6 | **POSTS BACKFILL & LIVE R2 VERIFIED (`e45c428f`)**: `39/39` posts (`35` active), `errors: []`, `snapshots/posts-recent.json` serving `count: 35` (`X-Cache: R2-HIT`). Auth & push retained on Firebase/Expo; engagement writes still on Firestore pending cutover | Keep Firebase Auth, push delivery, and Firestore fallback intact |
| `appIssues`, `verificationRequests`, `citizenReports`, `contentReports` | Firestore | Retain initially / D1 later | Phase 6+ | Active | Rules-guarded in `docs/firestore-security.rules` |

---

## 2. Measured Baseline (Pre-Phase 2)

### Top Firestore READ Consumers
1. **Admin Overview (`fetchOverviewStats`)**: ~900–1,000 reads per load (`users:100`, `localities:250`, `posts:200`, `news:100`, `citizenReports:100`, `contentReports:100`, `verificationRequests:100`, `localityAlerts:50`, `moderationLogs:15`).
2. **Admin Content Management**: ~1,200–1,700 reads (`businesses:500`, `cmsContent:300`, `cmsEvents:150`, `cmsEventOccurrences:200`, `cmsSources:200`, `cmsModerationCases:150`, `cmsLocationAliases:300`).
3. **Admin News & Publishers**: ~500–1,100 reads (`publishers:500`, `newsArticles:500`, `news:300`).
4. **Web & Mobile Local Faves / Search**: ~377 reads per cold load (`limit(500)`).
5. **Save / Remove Fave (`recommendations`)**: up to 300 reads per tap (`limit(300)` recount fallback).
6. **Mobile News Fallback & Home Carousel**: 120–200 reads on R2 snapshot miss.
7. **Real-time Listeners (`onSnapshot`)**: 3 mobile listeners (feed/post + notifications) + 1 web app-settings listener.

### Top Firestore WRITE Consumers
1. **Worker Scheduled News Sync**: multiple docs per article (`newsArticles` + `news` + sync logs + snapshot metadata).
2. **Admin Bulk Import / Data Discovery**: 1 doc/item + audit log.
3. **Local Faves Save/Remove**: recommendation doc + parent stats update.
4. **User Engagement**: like doc + parent counter update + notification doc (2–3 writes/tap).

---

## 3. Phase 0 & Phase 1 Completed Optimisations

- [x] Persistent TanStack Query cache (`gcTime: 24h`, `networkMode: 'offlineFirst'`) expanded to 14 additional prefixes (`homeCmsFeed`, `businesses`, `exploreBusinesses`, `business`, `businessRecommendations`, `exploreEvents`, `events`, `groups`, `localNeighbours`, `marketplaceListings`, `searchBusinessesBase`, `publisherProfile`, `publisherNews`, `myAppIssues`).
- [x] Offline outbox quota backoff (`30 min` retry, 48 retries / ~24h window) for `RESOURCE_EXHAUSTED`.
- [x] Mobile-only central Zustand engagement store (`mobile/src/store/engagementStore.ts`) unifying likes, comments, bookmarks, in-flight locks, rollback snapshots, stale-listener rejection, and logout/account-switch cleanup across `SocialPostCard`, `NewsStorySlide`, `PostDetailScreen`, `NewsDetailScreen`, `usePostFeed`, and `useNewsFeed`. Angular Web/Admin untouched; Firestore remains authoritative.
- [x] Phase 7 local remediation complete (awaiting deploy approval): fixed silent `.catch(() => undefined)` in Web `syncSavedListingCloud` with rollback + concurrency guard; added authenticated owner-scoped Worker routes (`POST /v1/community/businesses/sync`, `POST /v1/community/marketplace/sync`, `DELETE /v1/community/marketplace/:listingId`) with strict ownership & status-escalation guards; added KV dirty-flag cron reconciliation (`reconcileDirtySnapshots`). Verified locally with `worker`/`admin` `ts:check`, all 9 existing Worker suites, and `ownerMutations.test.ts` (8/8 scenarios).
- [x] Data Discovery `existingIndex` 5-minute TTL cache & Worker snapshot rebuild 30s cooldown.
- [x] Admin Overview `fetchOverviewStats()` 2-minute in-memory TTL cache (bypassed on manual **Refresh** button).
- [x] Local Faves Quality Check (`Duplicates` / `Incomplete Data`) runs 100% client-side on already-loaded rows (0 extra reads).
- [x] Users by Locality + Analytics modal & KPI daily diff highlighting run with 0 extra Firestore reads.

---

## 4. Phase 3 QA Verification Snapshot (Read-Only, 2027-01-01)

- **Live Worker Version ID:** `1dcaaa25-79be-4f0d-8d64-aac3f6feb297` (updated after `e3db734e-cbc9-4194-9902-214ec2ffaba7` to include bulk `rebuild: false`).
- **Endpoint & Cache:** `GET /v1/public/businesses` → `200 OK`, `X-Cache: R2-HIT`, `Cache-Control: public, max-age=120, s-maxage=300`, `source: "d1"`, `count: 0` (awaiting backfill). No `ETag` / `If-None-Match` (`304`) support yet. All 5 `/v1/admin/businesses/*` endpoints return `401` unauthenticated.
- **D1 Schema (`0002_businesses_d1.sql`):** Isolated SQLite verification **PASS** for upsert, duplicate-ID idempotency, active filter, nullable `rating_average`, composite PK on `business_recommendations`, and index usage (`idx_biz_status_locality`, `idx_biz_status_category`). Gaps: no `FOREIGN KEY ... ON DELETE CASCADE` on `business_recommendations`, and no covering index for unfiltered `ORDER BY recommendation_count DESC, updated_at DESC`.
- **Key Pre-Backfill Findings:**
  1. `POST /v1/admin/businesses/d1/backfill` caps `firestoreListCollection` at `500` docs (safe for current ~377, risky if collection grows >500) and does not backfill `business_recommendations`.
  2. `rebuildBusinessesSnapshotR2` caps `listActiveBusinessesD1` at `500` items.
  3. `GET /v1/public/businesses` returns raw `obj.text()` without JSON validation; when `R2_PUBLIC` is missing, fallback returns `{ items: [], count }` without `version`/`source`/`updatedAt`.
  4. `POST /v1/public/businesses` returns `401` instead of `405`.
  5. `POST /v1/admin/businesses/d1/upsert` accepts blank `id` silently (returns `200`) and allows `moderator` role; `DELETE` does not check row existence.
  6. Mobile still reads Firestore directly in `fetchBusinessesForExploreScope` (`businessesService.ts:97`), `fetchBusinessesForLocality` (`exploreService.ts:219`), `fetchBusinessByIdMobile`, recommendations, updates, and `submit/removeBusinessRecommendationMobile` fallback.
  7. Admin `fetchBusinesses` still reads Firestore (`cms-foundation.service.ts:1167`). All 7 Admin mutation sites now best-effort sync to D1 + R2.
- **Remediation Pass (Local, Awaiting Deploy Approval):**
  - **Worker ([index.ts](file:///Users/prashilwadkar/Documents/Project/Nextdoor/worker/src/index.ts), [businessesD1Repository.ts](file:///Users/prashilwadkar/Documents/Project/Nextdoor/worker/src/lib/businessesD1Repository.ts)):** Non-GET `/v1/public/businesses` → `405`; R2 JSON validation + auto-rebuild on corrupt payload; `ETag` + `If-None-Match` (`304`); full payload returned when `R2_PUBLIC` is missing; `upsert` returns `400` on invalid JSON or blank `business.id`; `deleteBusinessD1` checks existence (`404`) and cascades deletion to `business_recommendations`; added `GET /v1/admin/businesses/d1/list` (all statuses); raised snapshot limit from `500` → `1000`.
  - **Admin ([cms-foundation.service.ts](file:///Users/prashilwadkar/Documents/Project/Nextdoor/admin/src/app/core/services/cms-foundation.service.ts)):** `fetchBusinessesForCms` uses `/v1/admin/businesses/d1/list` first (Firestore fallback); all single/bulk mutations now `await` D1 sync and surface explicit errors instead of failing silently.
  - **Mobile ([businessesService.ts](file:///Users/prashilwadkar/Documents/Project/Nextdoor/mobile/src/features/explore/services/businessesService.ts), [exploreService.ts](file:///Users/prashilwadkar/Documents/Project/Nextdoor/mobile/src/features/explore/services/exploreService.ts)):** `fetchBusinessesForExploreScope` and `fetchBusinessesForLocality` now reuse the in-memory / R2 snapshot cache first before falling back to Firestore.
  - **Verified locally:** `worker`, `mobile`, `admin` `ts:check` + 9 Worker test suites + 10 Mobile test suites passed. **Not deployed yet; production backfill not run.**
- **Next Gate:**
  1. Approve deploying the remediated Worker (and rebuilt Admin/Mobile).
  2. **Backfill existing businesses** (after Firestore quota reset ~1:30 PM IST): `POST /v1/admin/businesses/d1/backfill` with Admin bearer token.
  3. Reconcile `sourceCount === counts.total` and `errors: []`, and confirm `X-Cache: R2-HIT` + `ETag` / `304` with non-zero `count`.
  4. Migrate `business_recommendations` in a separate approved step before removing Firestore fallbacks.
