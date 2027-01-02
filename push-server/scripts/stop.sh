#!/usr/bin/env bash
set -euo pipefail
pm2 stop goa-connect-push-server || true
pm2 save
