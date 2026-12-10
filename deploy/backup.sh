#!/usr/bin/env bash
set -euo pipefail

# Creates a self-contained backup of the primary/project PostgreSQL databases
# and host-managed workspace/published storage. Intended for cron/systemd use.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"
BACKUP_ROOT="${CODEART_BACKUP_DIR:-${ROOT_DIR}/data/backups}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DEST="${BACKUP_ROOT}/${STAMP}"
mkdir -p "$DEST"
chmod 700 "$DEST"

compose=(docker compose --env-file "${CODEART_ENV_FILE:-${ROOT_DIR}/.env.production}" -f docker-compose.production.yml)

dump_database() {
  local service="$1" output="$2"
  "${compose[@]}" exec -T "$service" sh -c 'pg_dump --format=custom --no-owner --no-acl -U "$POSTGRES_USER" "$POSTGRES_DB"' > "$output"
}

dump_database postgres "$DEST/primary.dump"
dump_database project-db "$DEST/project.dump"

tar --sort=name --mtime='UTC 1970-01-01' --owner=0 --group=0 --numeric-owner \
  -czf "$DEST/storage.tar.gz" \
  -C "$ROOT_DIR/data" workspaces published 2>/dev/null || true

cat > "$DEST/manifest.txt" <<EOF
created_at=${STAMP}
primary_dump=primary.dump
project_dump=project.dump
storage_archive=storage.tar.gz
git_revision=$(git rev-parse HEAD 2>/dev/null || echo unknown)
EOF

sha256sum "$DEST"/* > "$DEST/SHA256SUMS"
ln -sfn "$DEST" "$BACKUP_ROOT/latest"
echo "Backup created at $DEST"