#!/bin/bash
# ════════════════════════════════════════════════════════════════════════════════
# NextGenRecruit — Automated Database Backup Script (ACTION 3.1)
# ════════════════════════════════════════════════════════════════════════════════
#
# Backs up both MySQL databases + uploaded files to a timestamped archive.
# Designed to run as a cron job or in CI/CD pipelines.
#
# USAGE:
#   chmod +x scripts/backup.sh
#   ./scripts/backup.sh
#
# CRON (daily at 2 AM):
#   0 2 * * * /path/to/project/backend/scripts/backup.sh >> /var/log/nextgenrecruit-backup.log 2>&1
#
# ENVIRONMENT VARIABLES:
#   DB_HOST      — MySQL host (default: localhost)
#   DB_USER      — MySQL user (default: nextgenrecruit)
#   DB_PASSWORD  — MySQL password (REQUIRED)
#   BACKUP_DIR   — where to store backups (default: /var/backups/nextgenrecruit)
#   RETENTION_DAYS — days to keep backups (default: 30)
#
# ════════════════════════════════════════════════════════════════════════════════

set -euo pipefail

# ── Configuration ─────────────────────────────────────────────────────────────
DB_HOST="${DB_HOST:-localhost}"
DB_PORT="${DB_PORT:-3306}"
DB_USER="${DB_USER:-nextgenrecruit}"
DB_PASSWORD="${DB_PASSWORD:?ERROR: DB_PASSWORD environment variable is required}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/nextgenrecruit}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"
STORAGE_DIR="${STORAGE_DIR:-$(dirname "$0")/../storage}"

TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
BACKUP_PATH="${BACKUP_DIR}/${TIMESTAMP}"

# ── Setup ──────────────────────────────────────────────────────────────────────
mkdir -p "${BACKUP_PATH}"
echo "[BACKUP] Starting backup at ${TIMESTAMP} → ${BACKUP_PATH}"

# ── Database dumps ────────────────────────────────────────────────────────────
for DB in hiringdatabase examdatabase; do
    DUMP_FILE="${BACKUP_PATH}/${DB}.sql.gz"
    echo "[BACKUP] Dumping ${DB}..."

    mysqldump \
        --host="${DB_HOST}" \
        --port="${DB_PORT}" \
        --user="${DB_USER}" \
        --password="${DB_PASSWORD}" \
        --single-transaction \
        --routines \
        --triggers \
        --set-gtid-purged=OFF \
        "${DB}" | gzip > "${DUMP_FILE}"

    echo "[BACKUP] ✓ ${DB} → ${DUMP_FILE} ($(du -sh "${DUMP_FILE}" | cut -f1))"
done

# ── Storage files backup (resumes + audio) ────────────────────────────────────
if [ -d "${STORAGE_DIR}" ]; then
    STORAGE_ARCHIVE="${BACKUP_PATH}/storage.tar.gz"
    echo "[BACKUP] Archiving storage files..."
    tar -czf "${STORAGE_ARCHIVE}" -C "$(dirname "${STORAGE_DIR}")" "$(basename "${STORAGE_DIR}")"
    echo "[BACKUP] ✓ storage → ${STORAGE_ARCHIVE} ($(du -sh "${STORAGE_ARCHIVE}" | cut -f1))"
fi

# ── Checksum (SHA256) for integrity verification ───────────────────────────────
CHECKSUM_FILE="${BACKUP_PATH}/SHA256SUMS"
sha256sum "${BACKUP_PATH}"/* > "${CHECKSUM_FILE}"
echo "[BACKUP] ✓ checksums written to ${CHECKSUM_FILE}"

# ── Retention: remove backups older than RETENTION_DAYS ───────────────────────
echo "[BACKUP] Cleaning backups older than ${RETENTION_DAYS} days..."
find "${BACKUP_DIR}" -maxdepth 1 -type d -mtime "+${RETENTION_DAYS}" -exec rm -rf {} + 2>/dev/null || true

# ── Summary ───────────────────────────────────────────────────────────────────
TOTAL_SIZE=$(du -sh "${BACKUP_PATH}" | cut -f1)
echo "[BACKUP] ✓ Backup complete | path=${BACKUP_PATH} | total_size=${TOTAL_SIZE}"
echo "[BACKUP] Retention: keeping last ${RETENTION_DAYS} days in ${BACKUP_DIR}"

# ── Optional: sync to remote storage ──────────────────────────────────────────
# Uncomment and configure for your storage provider:
#
# AWS S3:
#   aws s3 cp "${BACKUP_PATH}" "s3://your-bucket/nextgenrecruit-backups/${TIMESTAMP}/" --recursive
#
# Rclone (supports S3, GCS, Azure, etc.):
#   rclone copy "${BACKUP_PATH}" remote:nextgenrecruit-backups/${TIMESTAMP}
#
# SSH/SCP:
#   scp -r "${BACKUP_PATH}" backup-user@remote-host:/backups/nextgenrecruit/
