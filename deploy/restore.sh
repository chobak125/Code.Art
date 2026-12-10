#!/usr/bin/env bash
set -euo pipefail

# Restores a backup created by deploy/backup.sh. This is intentionally explicit
# and non-interactive only when RESTORE_CONFIRM=YES is supplied.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"
BACKUP_DIR="${1:-${CODEART_BACKUP_DIR:-${ROOT_DIR}/data/backups}/latest}"

if [[ "${RESTORE_CONFIRM:-}" != "YES" ]]; then
  echo "Refusing destructive restore. Set RESTORE_CONFIRM=YES to continue." >&2
  exit 2
fi

[[ -d "$BACKUP_DIR" && -f "$BACKUP_DIR/primary.dump" && -f "$BACKUP_DIR/project.dump" ]] || {
  echo "Invalid backup directory: $BACKUP_DIR" >&2
  exit 1
}

sha256sum -c "$BACKUP_DIR/SHA256SUMS"
compose=(docker compose --env-file "${CODEART_ENV_FILE:-${ROOT_DIR}/.env.production}" -f docker-compose.production.yml)

"${compose[@]}" stop app-prod nginx caddy 2>/dev/null || true
"${compose[@]}" exec -T postgres sh -c 'dropdb --if-exists -U "$POSTGRES_USER" "$POSTGRES_DB" && createdb -U "$POSTGRES_USER" "$POSTGRES_DB"'
"${compose[@]}" exec -T postgres sh -c 'pg_restore --clean --if-exists --no-owner --no-acl -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < "$BACKUP_DIR/primary.dump"
"${compose[@]}" exec -T project-db sh -c 'dropdb --if-exists -U "$POSTGRES_USER" "$POSTGRES_DB" && createdb -U "$POSTGRES_USER" "$POSTGRES_DB"'
"${compose[@]}" exec -T project-db sh -c 'pg_restore --clean --if-exists --no-owner --no-acl -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < "$BACKUP_DIR/project.dump"

if [[ -f "$BACKUP_DIR/storage.tar.gz" ]]; then
  mkdir -p "$ROOT_DIR/data"
  tar -xzf "$BACKUP_DIR/storage.tar.gz" -C "$ROOT_DIR/data"
fi

"${compose[@]}" up -d app-prod nginx
echo "Restore completed from $BACKUP_DIR"