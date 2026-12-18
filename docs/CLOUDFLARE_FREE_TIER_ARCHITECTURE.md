# Goa Connect — Cloudflare Workers Free-Tier Architecture

## 1. Free-Plan Quotas & Safety Thresholds

Goa Connect's Worker backend (`goa-connect-media-worker`) is configured for the **Cloudflare Workers Free plan ($0/month)** with no automatic paid upgrades:

| Quota | Free Plan Ceiling | Warning Threshold | Critical Threshold |
|---|---|---|---|
| **Daily Worker Requests** | 100,000 / day | 70,000 / day | 85,000 / day |
| **CPU Time per Invocation** | 10 ms | 7 ms | 9 ms |
| **Memory** | 128 MB | — | — |
| **Cron Triggers** | 5 / account | 1 active (`0 */2 * * *`, 12 runs/day) | — |

> **Note:** Cloudflare Workers Free covers **$0/month for Workers**. Firebase (Spark/Blaze), domain registration, or external services have separate quotas.

---

## 2. Cloudflare Product Usage

- **Workers (`worker/`)**: Firebase RS256 JWT verification, R2 SigV4 presigning, CMS RBAC & content APIs, and bounded Cron dispatcher.
- **R2 (`R2_PUBLIC`, `R2_PRIVATE`)**: Direct mobile-to-R2 uploads via presigned PUT URLs, 480px feed thumbnails, and cleanup on post/account deletion. No paid Cloudflare Images or Stream enabled.
- **Workers KV (`RATE_LIMIT_KV`)**: Used strictly for upload/report rate limiting and duplicate Cron execution locks (avoiding KV writes on `GET` requests to stay well within the 1,000 writes/day Free limit).
- **Primary Database**: **Firebase Firestore (`nextdoor/data/...`)** remains the primary database.

---

## 3. Optimization & Fallback Strategy

- **Pagination & Payload Limits**: `paginateArray` caps list responses at `maxPageSize = 50` (`limit` & `offset`).
- **HTTP Caching**: Public-safe metadata (`/v1/admin/cms/roles`, `/v1/admin/cms/categories`) returns `Cache-Control: public, max-age=300`; privileged/private endpoints return `Cache-Control: no-store`.
- **Bounded Cron & Duplicate Lock**: Single Cron Trigger (`0 */2 * * *` — 12 runs/day out of 100,000) acquires a KV lock (`acquireCronExecutionLock`), bounds `maxSources` (3, rotated oldest-first) and `maxArticlesPerSource` (10), tracks elapsed ms via `ExecutionBudgetTracker`, and calls `controller.noRetry()` on failure to prevent retry storms.
- **Fallback Behaviour**: Under load or approaching limits, authentication/security, official public alerts, and government notices take priority over nonessential background ingestion.

---

## 4. Deployment & Monitoring

- **Deploy Worker**: `npm run deploy --workspace=@goa-connect/worker` (uses `worker/wrangler.toml`).
- **Monitoring**: Check `/v1/admin/cms/cost-status` (or **Clusters, AI & Analytics -> Free-Tier Cost & Quotas** in Admin) and verify account-wide totals in **Cloudflare Dashboard -> Workers & Pages -> Metrics**.
