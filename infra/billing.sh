#!/usr/bin/env bash
# Daily finance job, run on the VPS from /opt/molingo (host cron, see infra/README.md): asks the app
# to draft last month's invoices and send due reminders for every teacher. Safe to repeat.
# The secret goes to curl on stdin, so it never shows in the process list.
set -euo pipefail
cd "$(dirname "$0")"

SECRET="$(sed -n 's/^CRON_SECRET=//p' .env)"
[ -n "$SECRET" ] || { echo "CRON_SECRET is missing from .env" >&2; exit 1; }
OUT="$(printf 'header = "Authorization: Bearer %s"\n' "$SECRET" |
  curl -sS --fail-with-body --max-time 600 -K - -X POST http://127.0.0.1:3000/api/cron/billing)" ||
  { echo "$(date -Is) failed: $OUT" >&2; exit 1; }
echo "$(date -Is) $OUT"
