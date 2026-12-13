# Goa Connect Cloudflare Free Tier Architecture

Updated: 2026-12-13

## Current architecture

- One Cloudflare Worker (`worker/src/index.ts`) handles authenticated R2 upload/read/delete authorization, Firebase REST admin operations, news administration and CMS APIs.
- Firebase Authentication ID tokens are verified with Firebase public signing keys. Worker admin operations use a service account secret to call Google OAuth and Firestore REST APIs. Firestore remains the primary application database.
- Media remains in separate public and private R2 buckets. The Worker signs short-lived S3-compatible presigned upload/download URLs; media bytes travel directly between the client and R2.
- One Cron Trigger runs daily at 00:00 UTC (05:30 Goa time) and invokes the RSS/news dispatcher. The dispatcher is capped at two sources per invocation and ten articles per source by default (configuration is clamped to safe maxima). Remaining due sources are picked up on later daily executions.
- No D1, Durable Objects, Queues, Workers AI, Images, Stream, Browser Rendering or Hyperdrive is required or configured.

## Free plan limits and safeguards

Current published Workers Free limits are 100,000 inbound requests/day and 10 ms CPU per invocation. Cloudflare enforces the Free plan's CPU ceiling; Wrangler does not accept a custom CPU limit on Free, so no `limits.cpu_ms` override is configured. Runtime safety thresholds are configured in `wrangler.toml`: request warning 70,000/day, critical 85,000/day; CPU warning 7 ms, critical 9 ms. A Worker cannot reliably read account-wide request/CPU totals, so these are policy thresholds for monitoring, not live application measurements. Use Cloudflare Analytics and account alerts.

The request limiter applies a 120 requests/minute per authenticated user best-effort limit in isolate memory. Cloudflare may distribute requests across isolates/locations, and isolates can restart; this is abuse protection rather than a global billing meter. Upload and guest-report routes retain their KV-backed counters. KV has a materially smaller free write allowance than Workers requests, so check its Dashboard usage and avoid treating it as an account-wide rate limiter.

Bodies parsed by Worker JSON handlers are capped at 64 KB. Scheduled ingestion uses bounded source/article counts and existing feed byte, redirect and timeout bounds. R2 prefix cleanup now visits at most five pages of 100 objects per request; repeated cleanup can continue later. No operation should assume a whole account/collection can be processed in a single invocation.

## Cron strategy

There is one trigger: `0 0 * * *` (one invocation/day, at 05:30 Goa time). Do not add publisher-specific triggers. The dispatcher inspects a bounded publisher/source listing, filters active/due sources and processes no more than `CRON_MAX_SOURCES` (default 2) per invocation. Each source imports no more than `CRON_MAX_ARTICLES_PER_SOURCE` (default 10), capped to 25. If more than two sources are due, remaining sources wait for later daily executions; adjust the bounded source cap only after reviewing CPU and request usage. Existing source state records attempt/success timestamps, `nextSyncAt`, consecutive failures and exponential backoff. Per-source job/log documents include execution IDs and processed counts. Cron errors call `noRetry()`; future scheduled executions resume due work.

Firestore REST listing currently returns only its first page; cursor support for every admin collection route remains a limitation. Do not raise collection caps to simulate pagination. For larger datasets, implement route-level cursor pagination and the matching Firestore indexes before increasing reads.

## CPU and request optimization

- Validate identity and request shape before network and storage operations. JSON request bodies have a 64 KB cap.
- Keep CMS/admin endpoints authenticated. Do not publicly cache authenticated responses or user/private media.
- Keep feed parsing bounded by sample count, feed response bytes, timeout and redirect count. Do not fetch article bodies when feed metadata is enough.
- Keep Cloudflare tracing disabled and structured logs concise. Source sync logs are retained in Firestore; Cloudflare logs should be used for runtime diagnosis rather than per-article console output.
- Review CMS clustering and collection-list endpoints before raising their fixed limits. They can combine several Firestore reads and CPU-heavy text matching.

## Firestore

Firestore remains primary. Use current bounded REST reads and selective writes, avoid per-record follow-up reads, and maintain the query indexes needed by news routes. Firestore read/write billing is governed by the Firebase project plan and is not part of the Cloudflare $0 target. Collection REST methods currently have fixed caps; list pagination is an identified follow-up before data grows beyond those caps.

## R2 media

R2 uploads remain direct from mobile using short-lived (five-minute) presigned URLs generated after Firebase identity verification. Object keys are generated server-side, scope/MIME/size are checked, and credentials are Worker secrets. Public media receives immutable cache headers; verification proofs use the private bucket and `private, no-store`. Clients should compress images and send feed thumbnails. There is no paid image transformation or video processing service configured.

Current Standard R2 free allowances are 10 GB-month, 1 million Class A operations/month and 10 million Class B operations/month; internet egress is free. Stay on Standard storage. Confirm public bucket/domain access in the Dashboard, especially the configured `r2.dev` public base URL. Account cleanup is bounded and may require repeated requests.

## Cost risks and limitations

- Workers Free daily request exhaustion can cause Worker requests to fail until reset. Protect essential routes with edge-level abuse controls and keep capacity headroom.
- 10 ms CPU is a hard per-invocation ceiling. The source/article caps reduce work but do not guarantee all feeds fit under 10 ms: network wait is not CPU, while parsing, crypto and synchronous transforms are. Validate CPU percentiles in production analytics and lower caps if needed.
- Worker memory rate limits are not global and do not guarantee billing protection. KV-backed counters have a 1,000 writes/day Free allowance and current counter updates are not atomic under concurrency.
- R2 usage beyond its free allowance can incur charges. Review storage and Class A/B operations monthly.
- Firestore, Firebase Authentication, domains, GitHub Pages and external publisher APIs may have separate costs. This architecture makes no claim that the entire application costs $0.
- Source conditional HTTP requests (ETag/Last-Modified) are not yet wired into ingestion; current feed checks issue a bounded GET. Feed import limits and cadence remain the main protections until validators are persisted and used.
- Per-source-per-day import caps, fully cursor-paginated CMS APIs, and account-wide operational metrics are not implemented by local Worker counters. Dashboard analytics are authoritative for Cloudflare usage.

## Upgrade conditions

Do not change the Workers plan, enable auto-upgrade, or add a paid Cloudflare product without explicit administrator/developer approval. If sustained traffic or feed workload cannot fit within 100,000 requests/day and 10 ms CPU, first reduce optional ingestion, increase cadence intervals, cache public reads at the serving layer, and defer nonessential processing. If those free-compatible options cannot satisfy the product requirement, document measured demand and obtain approval before any paid plan/service change.

## Deployment instructions

1. Confirm Cloudflare account is on Workers Free and automatic paid upgrades are disabled in account billing/plan settings.
2. Ensure the existing R2 buckets and `RATE_LIMIT_KV` namespace are present. This repository does not create paid products.
3. Configure secrets using `npx wrangler secret put R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, and `FIREBASE_SERVICE_ACCOUNT_JSON` as required. Never commit secret values.
4. Review `worker/wrangler.toml`, then deploy with `npm run worker:deploy`. Deployment does not select or upgrade the account plan; confirm the plan in the Dashboard before and after.
5. For local development use the existing Worker package scripts and local bindings/secrets appropriate to the developer environment.

## Monitoring instructions

- Cloudflare Dashboard → Workers & Pages → this Worker → Analytics/Usage: monitor inbound requests, CPU time, Cron executions, errors and limits. Use 70,000/day warning and 85,000/day critical request thresholds; review CPU against 7 ms warning and 9 ms critical.
- Dashboard → Workers KV: monitor daily reads/writes and stored data against Free allowances.
- Dashboard → R2: monitor Standard storage and Class A/B monthly operations. Confirm no paid storage class or add-on was enabled.
- Review Worker structured logs and Firestore `newsImportJobs`/`newsImportLogs` for execution IDs, processed counts and failures. These application records are not account-wide Cloudflare usage metrics.
- Admin users can open [Cloudflare Workers Analytics](https://dash.cloudflare.com/?to=/:account/workers-and-pages/overview) for authoritative usage. If the dashboard route differs for the account, navigate to Workers & Pages → Analytics.
