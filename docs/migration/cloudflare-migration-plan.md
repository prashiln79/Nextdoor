# Goa Connect — Safe Cloudflare Migration & Optimisation Plan

**Strategy:** Audit → Baseline → Optimise → Migrate → Verify → Switch → Monitor → Clean up.  
**Rule:** One authoritative writer per domain. Never delete Firestore source records until D1/R2 parity and rollback are verified.

---

## 1. Collection Inventory & Migration Status

| Collection (`nextdoor/data/*`) | Current Source of Truth | Target | Phase | Status | Rollback Procedure |
|---|---|---|---|---|---|
| Firebase Auth / Claims | Firebase Auth | **Retained (Firebase)** | — | Retained | N/A |
| `news`, `newsArticles`, `publishers`, `publisherSources` | **Cloudflare D1 (`NEWS_DB`) + R2** *(old Firestore archived)* | **Cloudflare D1 + R2** | Phase 2 | **Revised Phase 2 LIVE**: new/updated News writes go to D1 (`goa-connect-news`, APAC); read endpoints & snapshot rebuild use D1-first; historical Firestore backfill skipped (kept as archive) | Disable `NEWS_DB` binding or restore previous Worker version |
| `businesses`, `businesses/*/recommendations` | Firestore + **D1 + R2 Snapshot Ready** | **Cloudflare D1 + R2** | Phase 3 | **Schema live (`0002_businesses_d1.sql`), repo & R2 snapshot endpoints deployed (`/v1/public/businesses`, `/v1/admin/businesses/*`)** — ready to backfill/switch reads | Keep Firestore authoritative; switch reads back to Firestore |
| Admin Overview aggregates | Firestore (9 parallel scans) | **D1 aggregate endpoint + cache** | Phase 4 | Phase 1 2-min memory cache added | Revert to `fetchOverviewStats(true)` |
| `cmsContent`, `cmsEvents`, `cmsEventOccurrences`, `cmsSources`, `cmsModerationCases`, `cmsLocationAliases` | Firestore | **Cloudflare D1** | Phase 5 | Not started | Per-domain backup + Worker version rollback |
| `marketplaceListings`, `users/*/savedListings` | Firestore | **Cloudflare D1** | Phase 5 | Not started | Separate from Local Faves; revert independently |
| `posts`, `comments`, `likes`, `bookmarks`, `follows`, `notifications` | Firestore | **Cloudflare D1** (retain push infra) | Phase 6 | Not started (Offline outbox + quota backoff live) | Keep Firebase Auth & push delivery intact |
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
- [x] Bidirectional `likeCount` / `commentCount` / `bookmarkCount` in-memory cache sync.
- [x] Data Discovery `existingIndex` 5-minute TTL cache & Worker snapshot rebuild 30s cooldown.
- [x] Admin Overview `fetchOverviewStats()` 2-minute in-memory TTL cache (bypassed on manual **Refresh** button).
- [x] Local Faves Quality Check (`Duplicates` / `Incomplete Data`) runs 100% client-side on already-loaded rows (0 extra reads).
- [x] Users by Locality + Analytics modal & KPI daily diff highlighting run with 0 extra Firestore reads.

---

## 4. Next Recommended Gate (Phase 2 — News D1 Cutover)
1. Provision & attach `NEWS_DB` D1 binding in `worker/wrangler.toml`.
2. Run `worker/migrations/0001_news_d1.sql` migration.
3. Backfill existing Firestore `publishers`, `publisherSources`, `newsArticles`, and `news` into D1 using an idempotent script.
4. Reconcile counts/IDs/statuses before switching Worker writes to D1.
