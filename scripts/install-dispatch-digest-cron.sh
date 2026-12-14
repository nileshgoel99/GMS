#!/usr/bin/env bash
# Install the daily 11:00 IST dispatch brief. Safe to run more than once.
set -euo pipefail

DEPLOY_PATH="${DEPLOY_PATH:-/var/www/gms}"
MARKER="gms-dispatch-digest"
SUPPLIER_MARKER="gms-supplier-delivery"
LOG_FILE="/var/log/gms-dispatch-digest.log"
SUPPLIER_LOG="/var/log/gms-supplier-delivery.log"
PYTHON="${DEPLOY_PATH}/backend/venv/bin/python"
JOB="0 11 * * * cd ${DEPLOY_PATH}/backend && ${PYTHON} manage.py send_dispatch_digest >> ${LOG_FILE} 2>&1 # ${MARKER}"
SUPPLIER_JOB="0 11 * * * cd ${DEPLOY_PATH}/backend && ${PYTHON} manage.py send_supplier_delivery_digest >> ${SUPPLIER_LOG} 2>&1 # ${SUPPLIER_MARKER}"

touch "$LOG_FILE" "$SUPPLIER_LOG"
chmod 644 "$LOG_FILE" "$SUPPLIER_LOG"

current="$(crontab -l 2>/dev/null || true)"
filtered="$(printf '%s\n' "$current" | grep -v "$MARKER" | grep -v "$SUPPLIER_MARKER" || true)"
{
  printf '%s\n' "$filtered" | sed '/^$/d'
  echo "CRON_TZ=Asia/Kolkata # ${MARKER}"
  echo "$JOB"
  echo "$SUPPLIER_JOB"
} | crontab -

echo "==> cron installed: 11:00 Asia/Kolkata dispatch brief and supplier deliveries"
