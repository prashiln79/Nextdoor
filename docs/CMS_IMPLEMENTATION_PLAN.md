# Goa Connect — Admin CMS & Content Management Implementation Plan

## 1. Repository Baseline & Reusable Foundations

Inspection of the existing monorepo shows substantial foundation already built that will be extended (not duplicated):

- **Admin Dashboard (`admin/`)**: Angular 20 + Angular Material standalone app deployed to GitHub Pages ([app.routes.ts](../admin/src/app/app.routes.ts), [dashboard-shell.component.ts](../admin/src/app/features/dashboard/dashboard-shell.component.ts)) with existing sections for `Overview & KPIs`, `Users & Verifications`, `News Management` (`Publishers`, `News Sources`, `Import Queue`, `Published News`, `Publishing Settings`, `Import Logs`), `Citizen Reports`, `Moderation & Alerts`, and `Localities & Flags`.
- **Cloudflare Worker Backend (`worker/`)**: TypeScript Worker (`goa-connect-media-worker`, [wrangler.toml](../worker/wrangler.toml)) with RS256 Firebase Auth verification ([firebaseAuth.ts](../worker/src/lib/firebaseAuth.ts)), R2 SigV4 object storage, KV rate limiting, SSRF-guarded URL utilities, live RSS/Atom/Sitemap/HTML/JSON discovery & parsing ([feedDiscoveryAndParser.ts](../worker/src/lib/feedDiscoveryAndParser.ts)), ingestion/trust/dedupe engine ([newsEngine.ts](../worker/src/lib/newsEngine.ts)), REST API routes ([newsRoutes.ts](../worker/src/lib/newsRoutes.ts)), and a 15-minute Cron trigger.
- **Mobile App (`mobile/`)**: Android-only React Native + Expo Dev Build reading `nextdoor/data/...` in Cloud Firestore with TanStack Query offline caching and R2 media URLs.

---

## 2. Architecture Alignment

- **Normalized Firestore Collections under `nextdoor/data/` (Approved Stack — No SQL Database) + Backward-Compatible Mobile Feeds**:
  - Model normalized relational entities as strictly typed Firestore collections under `nextdoor/data/` with foreign-key IDs, junction/mapping fields (`content_locations` / `localityIds`, `clusterId`), and Worker-enforced referential/permission checks: `cmsRoles`, `cmsAdminUsers`, `cmsLocations`, `cmsLocationAliases`, `cmsContentCategories`, `cmsContentTags`, `cmsSources`, `cmsSourceFetchLogs`, `cmsSourceItems`, `cmsContent`, `cmsContentVersions`, `cmsStoryClusters`, `cmsEvents`, `cmsEventOccurrences`, `cmsEventOrganizers`, `mediaAssets` (`media`), `cmsModerationCases`, `cmsVerificationRecords`, `cmsPublicationHistory`, `cmsDistributionRules`, `cmsNotificationJobs`, `cmsContributors`, `cmsAuditLogs`.
  - Keep the existing `mobile/` app **100% backward compatible**: whenever content, alerts, localities, or events are published/archived/corrected in CMS workflows, the Worker/Admin syncs normalized read projections into existing mobile Firestore collections (`nextdoor/data/news`, `nextdoor/data/posts`, `nextdoor/data/localities`, etc.) while keeping raw `source_items`, drafts, version history, and internal moderation/audit records separated.
- **Geography Update (PDF Section C — Goa Gazette Dec 2025 & 2015 Ponda Realignment)**:
  - Upgrade the Goa locality hierarchy (`goaLocalitiesSeed.ts` + D1 `locations` / `location_aliases`) from 2 districts to Goa's **3 official districts** while preserving backward-compatible IDs or aliases for mobile users:
    - **North Goa (HQ Panaji — 5 talukas)**: Tiswadi, Bardez, Pernem, Bicholim, Sattari.
    - **South Goa (HQ Margao — 3 talukas)**: **Ponda** (pilot focus), Mormugao, Salcete.
    - **Kushavati (HQ Quepem — 4 talukas)**: Quepem, Canacona, Sanguem, Dharbandora.
  - Support distinct entity modelling for **Revenue Villages/Towns** vs **Village Panchayats / Municipalities / Wards / Important Places**, Konkani/Marathi/English aliases, geo-coordinates/polygons, administrative boundary versioning, and multi-location tagging (`content_locations`).

---

## 3. Phased Implementation Plan

### Phase 1 — Foundation (Active)
1. **Normalized Firestore Data Model & Bootstrap (`nextdoor/data/cms*`)**:
   - Normalized collections for RBAC (`cmsRoles`, `cmsAdminUsers`), Geo (`cmsLocations`, `cmsLocationAliases`, `cmsLocationHistory` + `localities` mirror), Categories/Tags (`cmsContentCategories`, `cmsContentTags`), Sources (`newsPublishers`, `newsSources`, `cmsSources`, `sourceFetchLogs`, `cmsSourceItems`), Editorial Content (`cmsContent`, `cmsContentVersions`, `cmsStoryClusters`, `cmsPublicationHistory`), Events (`cmsEvents`, `cmsEventOccurrences`, `cmsEventOrganizers`), Moderation/Audit (`cmsContributors`, `cmsVerificationRecords`, `cmsModerationCases`, `cmsDistributionRules`, `cmsNotificationJobs`, `cmsAuditLogs`), and `media`.
   - Idempotent Worker bootstrap endpoint + seed helpers for the 8 CMS roles, capability matrix, default categories/languages (`en`, `kok`, `mr`), and the **3-district / 12-taluka Goa geography hierarchy** (North Goa, South Goa with Ponda, and Kushavati).
2. **Granular 8-Role RBAC & Security Middleware (`worker/` & `admin/`)**:
   - Support `super_admin`, `admin`, `editor_in_chief`, `news_editor`, `content_editor`, `moderator`, `source_manager`, and `analyst` while maintaining compatibility with existing Firebase Auth `admin` / `moderator` claims.
   - Enforce action-level permissions server-side in `worker/` (e.g., moderators cannot publish official government notices; source managers cannot approve sensitive safety items; only `super_admin`/`admin` can alter roles/system settings) and mirror permission checks cleanly in `admin/` navigation/UI.
3. **Goa Geography Upgrade & Admin Locality Manager**:
   - Update `admin` and `mobile` shared seeds (`goaLocalitiesSeed.ts`) to 3 districts (`North Goa`, `South Goa`, `Kushavati` with `Ponda` under `South Goa`, plus legacy ID alias helpers so existing Ponda/South Goa profiles remain valid).
   - Expand `admin/` Locality Management view for multi-tier hierarchy (District, Taluka, Village/Town, Panchayat/Municipality, Ward/Neighbourhood, Important Places), multilingual names (`en`, `kok`, `mr`), and aliases.
4. **Source Registry Upgrade & Admin Shell Restructuring**:
   - Expand Source Registry types (News publisher, Government department, District administration, Police, Weather dept, Electricity dept, Tourism dept, Event organizer, Community organization, Manual source) and Verified Goa Source presets (`northgoa.gov.in`, `southgoa.nic.in`, `kushavati.goa.gov.in`, `ceogoa.nic.in`, `citizen.goapolice.gov.in`, `goaelectricity.gov.in`, `pwd.goa.gov.in`, `wrd.goa.gov.in`, `gomantaktimes.com`, etc. — strictly preserving verified/unverified status and never inventing RSS URLs).
   - Reorganize `DashboardShellComponent` navigation into the CMS Information Architecture (`Dashboard`, `Content Management`, `News Sources`, `Events & Festivals`, `Locality Management`, `Community Management`, `Content Distribution`, `Analytics`, `System Settings`) while keeping all existing routes/pages functional.
5. **Phase 1 API Contracts, Schema Docs & Automated Tests**:
   - Document Firestore collections, indexes, and `/v1/cms/*` Worker API contracts; add `mobile/` and `worker/` tests covering RBAC permission boundaries, 3-district Goa hierarchy + legacy aliases, and CMS foundation endpoints.

### Phase 2 — Content Management & Content Studio
- Unified Content Studio supporting reusable typed templates (`News Article`, `Government Notice`, `Public Alert`, `Community Update`, `Event`, `Guide / Informational Content`, `Sponsored Content`) with shared draft/version/approval engine.
- 11-state editorial workflow (`new`, `processing`, `needs_verification`, `draft`, `pending_approval`, `approved`, `scheduled`, `published`, `rejected`, `archived`, `expired`) + human verification checklist for safety/emergency notices.
- Multi-location tagging (`content_locations`), content version diffs/history (`content_versions`), Content Management sub-views (All, Notices, Alerts, Community Updates, Guides, Sponsored, Drafts, Scheduled, Archived), and automatic Firestore mobile projection on publish/archive/expire.

### Phase 3 — Ingestion, Source Health & Story Clustering
- Persist fetched external items into relational `source_items` first (never auto-publish bypassed without policy); idempotent keys, exponential backoff retries, fetch logs, and source failure alerts.
- Story clustering (`story_clusters`) & merge/canonical UI in Import Queue so multiple outlets covering the same Goa story group cleanly without duplicate publishing.
- Strict AI-assistance guardrails (suggested category/summary/locality/translation clearly tagged as AI draft; never fabricating official notices/dates or bypassing human sign-off on safety alerts).

### Phase 4 — Goa Events & Festivals + Locality Distribution Engine
- Dedicated `Events & Festivals` module separating recurring festival series (`events`: Goa Carnival, Shigmo, Sao Joao, Chavoth, Bonderam, Chikhal Kalo, Feast of St Francis Xavier, etc.) from yearly dated occurrences (`confirmed` vs `tentative` vs `organizer_confirmed`) and monthly/locality calendar filters.
- Location-aware feed distribution & ranking engine prioritizing official/emergency alerts above popularity clicks, plus notification caps and Ponda pilot alert rules.

### Phase 5 — Community Moderation & Contributors
- Community Desk (`moderation_cases`), sensitive-category escalation rules (crime allegations, medical, child safety, political/elections, emergencies), contributor trust scores, field-reporter onboarding, and audit trail.

### Phase 6 — Editorial Analytics & System Governance
- Actionable pilot dashboards (Ponda ward/village coverage, alert latency `< 15 min`, accuracy/correction rate, source health, notification fatigue), admin role management UI, and full audit log explorer.
