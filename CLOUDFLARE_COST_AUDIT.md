# Cloudflare Cost Audit

Audit date: 2026-12-13

## Current Cloudflare services

| Service | Current use | Free status and quota | Billing risk / action |
|---|---|---|---|
| Workers | `worker/src/index.ts` serves media authorization, news and CMS admin APIs, and daily RSS ingestion. Scheduled community post processing is disabled by default and shares the daily Cron only when enabled in Publishing Settings. `worker/wrangler.toml` defines one Cron expression. | Workers Free currently includes 100,000 inbound requests/day and 10 ms CPU per invocation. | Requests are account-wide. Use Dashboard usage analytics. No plan setting is represented in this repository; verify the account remains Free and disable any automatic upgrade/billing arrangement in the account. |
| Workers KV | `RATE_LIMIT_KV` binding used for upload and guest-report limits. | Free currently includes 100,000 reads/day, 1,000 writes/day and 1 GB storage. | Per-request writes may exhaust the daily write allowance. The current get-then-put counter is not atomic under concurrency. Keep usage under the free limits and monitor KV analytics. |
| R2 Standard | Public and private media buckets via bindings and S3-compatible presigned URLs. | Standard free tier currently includes 10 GB-month, 1M Class A ops/month, 10M Class B ops/month and internet egress free. | Storage/operations beyond allowance, Infrequent Access storage, and other R2 features can cost money. Public `r2.dev` URL is configured; check bucket exposure, usage and domain settings in Dashboard. |
| Cloudflare CDN/cache | Public media uses the R2 `r2.dev` URL with immutable cache headers. No Worker cache configuration found. | No paid cache feature is configured in this repository. | Do not enable paid image transformations or other add-ons without approval. Confirm account-level product settings. |

No D1, Durable Objects, Queues, Workers AI, Images, Stream, Browser Rendering, Hyperdrive or other Cloudflare product binding was found in the checked-in Worker configuration/source. This is a repository audit, not an account inventory.

## Current usage assumptions and findings

- One bounded Cron expression is configured: `0 0 * * *` runs news ingestion daily. Community post scheduling defaults off; if enabled in Publishing Settings, up to ten due posts share that daily invocation and may publish up to one day late.
- The cycle loads up to 200 publishers and 300 sources, then can sequentially process every due, active source. There is no per-execution source cap, article cap below each publisher's configured value (capped at 100), global invocation budget, cursor/resume mechanism, or stop-before-budget control.
- A source sync fetches external content, may perform robots/feed discovery requests, queries up to 150 publisher articles, hashes/parses samples, then writes articles, public projection, source/publisher stats, job/log records and possibly alerts. Some feeds are capped in parser output, but the total Cron workload remains source-count-dependent.
- Ingestion currently performs an unconditional GET. No ETag or Last-Modified conditional request is passed by the sync path.
- Firebase auth caches JWKS in isolate memory. The Firebase REST admin helper similarly caches a Google access token in isolate memory. Both caches are best-effort and can miss after isolate eviction.
- Firestore collection REST listing is page-size bounded but ignores `nextPageToken`; it silently returns only the first page. Query-by-field has a result limit but no `orderBy`/cursor support. Many API routes issue fixed-size collection reads; some operational/admin routes load up to 500 records and CMS clustering reads multiple collections.
- R2 cleanup-by-prefix loops over every page until exhausted, and cleanup-by-account can list whole user prefixes and process all matching Firestore records in one request. These workloads are not bounded by a page/work cap.
- Current application rate limiting is only on upload presigning and guest reports. Many authenticated CMS/news admin routes have no Worker-level request limit. Memory fallback is per-isolate and not globally reliable.
- Request JSON bodies have no explicit byte cap before `request.json()`. CMS/news responses may serialize substantial article/list data. `fetchBoundedExternalText` caps external bytes and redirect count, but default feed body cap is 2 MiB and source validation/discovery can issue several requests.
- Retry loops are not evident in the scheduled sync path. Source failures are recorded with exponential `backoffUntil` (capped at 12 hours), but current `nextSyncAt` is set to normal frequency and processing does not retry within the same sync. Feed discovery has bounded loops and redirect hops.
- Structured Cron logs exist, but per-invocation CPU, account-wide request usage, and precise Firestore/R2 usage are not measured by application counters.

## Required developer/account actions

1. In Cloudflare Dashboard, verify Workers plan is Free, no paid Workers subscription or automatic upgrade is enabled, and billing settings have no auto-upgrade behavior. This cannot be proven or enforced by Worker source code.
2. Use Workers & Pages Analytics/Usage to monitor account-wide requests, CPU, Cron runs and failures. Application counters must not be presented as account-wide totals.
3. Monitor Workers KV and R2 usage in their product analytics/billing views. Keep R2 on Standard storage and avoid paid add-ons.
4. Set an account-level notification/alert (where available) at the requested 70k/85k daily request warning thresholds. Dashboard alert availability/configuration is account-dependent.
5. Review R2 public bucket access and `r2.dev` domain exposure. Private verification media must remain in the private bucket and must not be served from the public base URL.

## Verified current published limits

- Workers Free: 100,000 inbound requests/day and 10 ms CPU/invocation.
- Workers KV Free: 100,000 reads/day, 1,000 writes/day, 1 GB storage.
- R2 Standard free tier: 10 GB-month, 1 million Class A operations/month, 10 million Class B operations/month, free internet egress.
- These are changeable service limits, not promises of zero cost for the whole Goa Connect application. Firebase, domains, mobile distribution and external providers may bill separately.

Sources checked 2026-12-13: [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/), [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [Workers KV limits](https://developers.cloudflare.com/kv/platform/limits/), [R2 pricing](https://developers.cloudflare.com/r2/pricing/).
