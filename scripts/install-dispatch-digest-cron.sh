#!/usr/bin/env bash
# Install the daily 11:00 IST morning emails. Safe to run more than once.
# The server cron is UTC and does not honor CRON_TZ. 05:30 UTC is 11:00 IST,
# and India does not observe daylight saving, so this stays put all year.
set -euo pipefail

DEPLOY_PATH="${DEPLOY_PATH:-/var/www/gms}"
MARKER="gms-dispatch-digest"
SUPPLIER_MARKER="gms-supplier-delivery"
LOG_FILE="/var/log/gms-dispatch-digest.log"
SUPPLIER_LOG="/var/log/gms-supplier-delivery.log"
PYTHON="${DEPLOY_PATH}/backend/venv/bin/python"
JOB="30 5 * * * cd ${DEPLOY_PATH}/backend && ${PYTHON} manage.py send_dispatch_digest >> ${LOG_FILE} 2>&1 # ${MARKER}"
SUPPLIER_JOB="30 5 * * * cd ${DEPLOY_PATH}/backend && ${PYTHON} manage.py send_supplier_delivery_digest >> ${SUPPLIER_LOG} 2>&1 # ${SUPPLIER_MARKER}"

touch "$LOG_FILE" "$SUPPLIER_LOG"
chmod 644 "$LOG_FILE" "$SUPPLIER_LOG"

current="$(crontab -l 2>/dev/null || true)"
filtered="$(printf '%s\n' "$current" | grep -v "$MARKER" | grep -v "$SUPPLIER_MARKER" || true)"
{
  printf '%s\n' "$filtered" | sed '/^$/d'
  echo "$JOB"
  echo "$SUPPLIER_JOB"
} | crontab -

echo "==> cron installed: 05:30 UTC (11:00 IST) dispatch brief and supplier deliveries"
