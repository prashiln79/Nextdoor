# Goa Connect — Dedicated Push Notification Server (Mac mini M4)

Standalone Node.js + TypeScript + built-in SQLite (`node:sqlite`) push processor managed by PM2.
Uses outbound HTTPS polling with HMAC-SHA256 + timestamp + nonce signatures to Cloudflare Worker — **no port forwarding, no public IP, no Redis, no paid queue**.

## Architecture

```
Mobile / Admin → Cloudflare Worker (auth + validation + D1 outbox write)
                       ↑  HMAC-signed outbound polling every 3s
                 Mac mini M4 (Node 24 + SQLite WAL + PM2)
                       ├── Firestore REST (batched prefs + top-level notificationDevices + inbox + audit)
                       └── Expo Push API (<=100/batch + ticket/receipt polling)
```

## Setup on Mac mini M4

1. Install Node.js 22.5+ (tested on Node 24.14) and PM2:
   ```bash
   npm install -g pm2
   ```
2. Create persistent data directory (outside Git):
   ```bash
   mkdir -p /Users/Shared/goa-connect-push/logs
   chmod 700 /Users/Shared/goa-connect-push
   ```
3. Copy `.env.example` to `.env`, set secrets, and place your Firebase service account JSON at `FIREBASE_SERVICE_ACCOUNT_PATH`.
4. Build and start with PM2:
   ```bash
   cd push-server
   npm install
   chmod +x scripts/start.sh scripts/stop.sh
   ./scripts/start.sh
   ```
5. Enable launch-at-login & auto-recovery after reboot on macOS:
   ```bash
   pm2 startup launchd
   # Run the exact sudo command PM2 prints, then:
   pm2 save
   ```
6. Check authenticated health endpoint:
   ```bash
   curl -H "Authorization: Bearer $HEALTH_TOKEN" http://127.0.0.1:4090/health
   ```

## Cloudflare Worker Rollout (When Approved)

1. Apply D1 migration `worker/migrations/0007_notification_jobs_d1.sql` to `goa-connect-news`.
2. Set Worker secret: `npx wrangler secret put NOTIFICATION_SERVER_SECRET`.
3. Deploy Worker (default `NOTIFICATION_DISPATCH_MODE` stays `inline` until ready).
4. Start Mac mini server and verify `/health` shows successful polls.
5. Set Worker var `NOTIFICATION_DISPATCH_MODE = "mac_mini"` to switch dispatch to the D1 outbox.

## Rollback

Set `NOTIFICATION_DISPATCH_MODE = "inline"` (or remove the var) and redeploy Worker. Existing inline/queue code paths remain intact.
