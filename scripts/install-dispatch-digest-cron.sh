#!/usr/bin/env bash
# Install the daily 11:00 IST dispatch brief. Safe to run more than once.
set -euo pipefail

DEPLOY_PATH="${DEPLOY_PATH:-/var/www/gms}"
MARKER="gms-dispatch-digest"
LOG_FILE="/var/log/gms-dispatch-digest.log"
PYTHON="${DEPLOY_PATH}/backend/venv/bin/python"
JOB="0 11 * * * cd ${DEPLOY_PATH}/backend && ${PYTHON} manage.py send_dispatch_digest >> ${LOG_FILE} 2>&1 # ${MARKER}"

touch "$LOG_FILE"
chmod 644 "$LOG_FILE"

current="$(crontab -l 2>/dev/null || true)"
filtered="$(printf '%s\n' "$current" | grep -v "$MARKER" || true)"
{
  printf '%s\n' "$filtered" | sed '/^$/d'
  echo "CRON_TZ=Asia/Kolkata # ${MARKER}"
  echo "$JOB"
} | crontab -

echo "==> cron installed: 11:00 Asia/Kolkata send_dispatch_digest"
