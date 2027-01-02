#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(dirname "$SCRIPT_DIR")"
mkdir -p /Users/Shared/goa-connect-push/logs
cd "$APP_DIR"
npm run build
set -a
[ -f .env ] && source .env
set +a
pm2 start ecosystem.config.cjs --update-env
pm2 save
