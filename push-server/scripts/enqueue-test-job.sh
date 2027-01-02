#!/usr/bin/env bash
set -euo pipefail

if [ $# -lt 1 ] || [ -z "${1// /}" ]; then
  echo "Usage: ./scripts/enqueue-test-job.sh <YOUR_FIREBASE_UID>"
  echo "Safety: Refusing to enqueue without an explicit single user UID."
  exit 1
fi

TEST_UID="$1"
NOW_MS="$(python3 -c 'import time; print(int(time.time()*1000))')"
JOB_ID="njob_e2e_${NOW_MS}"
DEDUPE_KEY="e2e_test_${NOW_MS}"
IDEMPOTENCY_KEY="${DEDUPE_KEY}:batch:0"

PAYLOAD="$(python3 - <<PY
import json
print(json.dumps({
  "jobId": "${JOB_ID}",
  "batchIndex": 0,
  "dedupeKey": "${DEDUPE_KEY}",
  "type": "local_news",
  "actorId": "e2e_test",
  "actorName": "Goa Connect Test",
  "actorAvatarUrl": None,
  "targetType": "post",
  "targetId": "e2e_test_${NOW_MS}",
  "commentId": None,
  "deepLink": "goaconnect://notifications",
  "title": "Goa Connect Mac mini E2E Test",
  "body": "If you see this, D1 outbox -> Mac mini -> Firestore -> Expo worked!",
  "channelId": "goa-connect-news",
  "priority": "high",
  "recipientUserIds": ["${TEST_UID}"],
  "createdAt": ${NOW_MS}
}))
PY
)"

ESCAPED_PAYLOAD="${PAYLOAD//\'/\'\'}"

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT/worker"

echo "Enqueuing ONE isolated test job: ${JOB_ID} (target UID: ${TEST_UID})..."
npx wrangler d1 execute goa-connect-news --remote --command \
  "INSERT INTO notification_job_outbox (id, idempotency_key, status, payload_json, attempts, max_attempts, next_run_at, lease_until, lock_owner, last_error, created_at, updated_at) VALUES ('${JOB_ID}', '${IDEMPOTENCY_KEY}', 'pending', '${ESCAPED_PAYLOAD}', 0, 3, ${NOW_MS}, NULL, NULL, NULL, ${NOW_MS}, ${NOW_MS});"

echo ""
echo "Enqueued! Now verify all 6 stages:"
echo "  1. Watch PM2 logs:  pm2 logs goa-connect-push-server --lines 20"
echo "  2. Check /health:   (set -a; source ../push-server/.env; set +a; curl -sS -H \"Authorization: Bearer \$HEALTH_TOKEN\" http://127.0.0.1:4090/health)"
echo "  3. Check D1 status: npx wrangler d1 execute goa-connect-news --remote --command \"SELECT id, status, attempts, lock_owner, last_error, updated_at FROM notification_job_outbox WHERE id = '${JOB_ID}';\""
echo "  4. Check SQLite receipt (after ~35s): sqlite3 /Users/Shared/goa-connect-push/push-queue.sqlite \"SELECT id, status, ticket_id, receipt_status, error FROM notification_deliveries WHERE job_id = '${JOB_ID}';\""
