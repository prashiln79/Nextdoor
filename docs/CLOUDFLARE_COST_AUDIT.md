# Goa Connect — Cloudflare Workers Free-Tier Cost Audit

## 1. Current Cloudflare Services Inventory

| Service | Plan / Tier | Current Binding / Config | Free-Tier Allowance | Billing Risk |
|---|---|---|---|---|
| **Cloudflare Workers** | **Free ($0/mo)** | `goa-connect-media-worker` (`worker/wrangler.toml`) | 100,000 requests/day, 10 ms CPU/invocation, 128 MB RAM | **Medium** if unbounded cron/API polling or heavy XML parsing exceeds 10 ms CPU or 100k req/day. |
| **Cloudflare Cron Triggers** | **Free ($0/mo)** | 1 trigger: daily RSS ingestion (`0 0 * * *`); community post scheduling is disabled by default and shares this run only if enabled in Publishing Settings | Max 5 Cron Triggers per account | **Low** (1 of 5 used), provided each run is strictly bounded. |
| **Cloudflare R2** | **Free Allowance** | `R2_PUBLIC` (`goa-connect-media-public`), `R2_PRIVATE` (`goa-connect-media-private`) | 10 GB/mo storage, 1M Class A ops, 10M Class B ops, $0 egress | **Low** with client-side compression, 480px thumbnails, and cleanup on delete. |
| **Cloudflare Workers KV** | **Free Allowance** | `RATE_LIMIT_KV` (`4c150dfe877240809313618485c6b25d`) | 100,000 reads/day, 1,000 writes/day, 1,000 deletes/day, 1 GB | **High if misused**: KV free tier allows only **1,000 writes/day**; avoid writing KV on every read/GET request. |
| **Paid Add-ons (Images, Stream, Queues, Durable Objects, D1, AI)** | **NOT ENABLED** | None | N/A | **Zero** — must remain disabled unless explicitly approved. |

> **Important Scope Note:** Cloudflare Workers Free targets **$0/month for Cloudflare Workers**, while Firebase (Spark/Blaze), domain registration, or third-party services have their own separate quotas and terms.

---

## 2. Codebase Audit Findings (`worker/src/`)

1. **Unbounded Collection Scans (`cmsRoutes.ts`, `newsRoutes.ts`)**:
   - `GET /v1/admin/cms/content`, `/clusters`, `/events`, `/moderation-cases`, `/audit-logs` called `firestoreListCollection(..., 150–300)` without `limit`/`offset` pagination, increasing Firestore read costs and JSON payload size.
2. **Unbounded Cron Ingestion (`newsEngine.ts` -> `runScheduledNewsSyncCycle`)**:
   - Iterating all active sources in a single `*/15 * * * *` invocation risks exceeding the **10 ms CPU limit** on Workers Free when parsing multiple RSS/Atom XML feeds.
3. **Missing Conditional HTTP Caching (`feedDiscoveryAndParser.ts`)**:
   - External feed fetches did not send `If-None-Match` (`ETag`) or `If-Modified-Since`, causing redundant full-body downloads and XML parsing on unchanged feeds.
4. **KV Write Quota Sensitivity (`RATE_LIMIT_KV`)**:
   - Free-tier KV permits **1,000 writes/day**. Rate-limit writes must only occur on mutating/upload/report-check/cron-lock paths, never on every `GET` request.
5. **Missing Execution Budget & Threshold Telemetry**:
   - No configurable warning/critical thresholds (70k/85k daily requests, 7ms/9ms CPU) or duplicate cron execution lock existed.

---

## 3. Required Developer Actions to Prevent Accidental Upgrades

1. Keep Cloudflare account on **Workers Free** (do not enable Workers Paid $5/mo auto-upgrade).
2. Monitor **Cloudflare Dashboard -> Workers & Pages -> Metrics** and **R2 / KV Usage** weekly; in-app counters only approximate Worker-handled traffic.
3. Do not add paid Cloudflare bindings (`Images`, `Stream`, `Queues`, `Durable Objects`, `Workers AI`) without explicit approval.
