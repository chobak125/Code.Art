#!/usr/bin/env bash
set -euo pipefail

# One-click installer & updater for CodeArt SaaS on Ubuntu/Debian VPS.
# Usage:
#   bash deploy/install-server.sh
#   bash deploy/install-server.sh --domain codeart.example.com --admin-email admin@example.com

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

DOMAIN_NAME="${CODEART_DOMAIN:-}"
ADMIN_EMAIL="${CODEART_ADMIN_EMAIL:-}"
ADMIN_PASSWORD="${CODEART_ADMIN_PASSWORD:-}"
OPEN_ROUTER_KEY="${OPEN_ROUTER_API_KEY:-}"
OPENAI_KEY="${OPENAI_API_KEY:-}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --domain)
      DOMAIN_NAME="${2:-}"; shift 2 ;;
    --admin-email)
      ADMIN_EMAIL="${2:-}"; shift 2 ;;
    --admin-password)
      ADMIN_PASSWORD="${2:-}"; shift 2 ;;
    *)
      echo "Unknown option: $1"; exit 1 ;;
  esac
done

echo "=========================================="
echo "   CodeArt Server One-Click Installer     "
echo "=========================================="

if [[ "${EUID:-$(id -u)}" -ne 0 ]] && ! command -v docker >/dev/null 2>&1; then
  echo "[!] برای نصب خودکار Docker لطفاً اسکریپت را با sudo اجرا کنید."
  exit 1
fi

# 1. Install Docker Engine & Compose Plugin if missing
if ! command -v docker >/dev/null 2>&1; then
  echo "[*] نصب Docker Engine و Docker Compose Plugin..."
  curl -fsSL https://get.docker.com | sh
  systemctl enable --now docker
fi

if ! docker compose version >/dev/null 2>&1; then
  echo "[!] Docker Compose v2 یافت نشد. لطفاً پکیج docker-compose-plugin را نصب کنید."
  exit 1
fi

# 2. Interactive prompts (only when running in terminal and value not already supplied)
if [[ -t 0 ]]; then
  if [[ -z "$DOMAIN_NAME" ]]; then
    read -r -p "دامنه سرور (برای SSL خودکار وارد کنید، یا Enter برای دسترسی مستقیم با IP/پورت 80): " DOMAIN_NAME || true
  fi
  if [[ -z "$ADMIN_EMAIL" ]]; then
    read -r -p "ایمیل ادمین سیستم [admin@codeart.local]: " ADMIN_EMAIL || true
  fi
  if [[ -z "$ADMIN_PASSWORD" ]]; then
    read -r -s -p "رمز عبور ادمین سیستم [تولید خودکار در صورت Enter]: " ADMIN_PASSWORD || true
    echo ""
  fi
  if [[ -z "$OPEN_ROUTER_KEY" && -z "$OPENAI_KEY" ]]; then
    read -r -s -p "کلید OpenRouter API (اختیاری - Enter برای تنظیم بعدی در .env.production): " OPEN_ROUTER_KEY || true
    echo ""
  fi
fi

ADMIN_EMAIL="${ADMIN_EMAIL:-admin@codeart.local}"

gen_secret() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex 24
  else
    head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n'
  fi
}

if [[ -z "$ADMIN_PASSWORD" ]]; then
  ADMIN_PASSWORD="CA_$(gen_secret | cut -c1-14)"
  GENERATED_ADMIN_PW=1
else
  GENERATED_ADMIN_PW=0
fi

PG_PASS="$(gen_secret)"
PROJECT_PG_PASS="$(gen_secret)"
SESSION_SEC="$(gen_secret)$(gen_secret)"
WORKSPACES_HOST_PATH="${ROOT_DIR}/data/workspaces"
mkdir -p "$WORKSPACES_HOST_PATH"

# Detect docker0 bridge IP on Linux so user sandbox ports never need 0.0.0.0 exposure
DOCKER_BRIDGE_IP="$(ip -4 addr show docker0 2>/dev/null | awk '/inet /{print $2}' | cut -d/ -f1 | head -n1 || true)"
SANDBOX_BIND_IP="${DOCKER_BRIDGE_IP:-172.17.0.1}"

if [[ -n "$DOMAIN_NAME" ]]; then
  APP_BASE="https://${DOMAIN_NAME}"
else
  SERVER_IP="$(hostname -I 2>/dev/null | awk '{print $1}' || echo '127.0.0.1')"
  APP_BASE="http://${SERVER_IP}"
fi

ENV_PROD_PATH="${ROOT_DIR}/.env.production"

# Preserve the currently running installation before replacing configuration or
# upgrading containers. If no production stack exists yet, there is nothing to dump.
if docker compose --env-file "$ENV_PROD_PATH" -f docker-compose.production.yml ps -q postgres 2>/dev/null | grep -q .; then
  echo "[*] گرفتن backup قبل از upgrade ..."
  CODEART_ENV_FILE="$ENV_PROD_PATH" CODEART_BACKUP_DIR="${CODEART_BACKUP_DIR:-${ROOT_DIR}/data/backups}" \
    bash "${ROOT_DIR}/deploy/backup.sh"
fi

if [[ -f "$ENV_PROD_PATH" ]]; then
  cp "$ENV_PROD_PATH" "${ENV_PROD_PATH}.bak.$(date +%Y%m%d%H%M%S)"
fi

cat > "$ENV_PROD_PATH" <<EOF
NODE_ENV=production
PORT=5173
HOST=0.0.0.0
APP_BASE_URL=${APP_BASE}

POSTGRES_USER=codeart
POSTGRES_PASSWORD=${PG_PASS}
POSTGRES_DB=codeart

PROJECT_DB_USER=codeart_projects
PROJECT_DB_PASSWORD=${PROJECT_PG_PASS}
PROJECT_DB_NAME=codeart_projects

SESSION_SECRET=${SESSION_SEC}
CODEART_BILLING_MODE=credits
CODEART_ADMIN_EMAIL=${ADMIN_EMAIL}
CODEART_ADMIN_PASSWORD=${ADMIN_PASSWORD}
CODEART_ADMIN_NAME=مدیر سیستم CodeArt
CODEART_SIGNUP_BONUS_CREDITS=100

ZARINPAL_MERCHANT_ID=00000000-0000-0000-0000-000000000000
ZARINPAL_SANDBOX=true

CODEART_RUNTIME_BACKEND=docker
CODEART_SANDBOX_IMAGE=codeart-sandbox:latest
CODEART_WORKSPACES_HOST_DIR=${WORKSPACES_HOST_PATH}
CODEART_SANDBOX_BIND_IP=${SANDBOX_BIND_IP}
CODEART_PREVIEW_UPSTREAM_HOST=${SANDBOX_BIND_IP}
CODEART_SANDBOX_CPU_LIMIT=1.0
CODEART_SANDBOX_MEMORY_LIMIT=1024m
CODEART_SANDBOX_PIDS_LIMIT=128
CODEART_MAX_WORKSPACE_MB=512
CODEART_CONTAINER_IDLE_MINUTES=30

OPEN_ROUTER_API_KEY=${OPEN_ROUTER_KEY}
OPENAI_API_KEY=${OPENAI_KEY}
EOF

chmod 600 "$ENV_PROD_PATH"
echo "[✓] فایل امن .env.production ساخته شد (رمزهای دیتابیس و Session تصادفی هستند)."

# 3. Build sandbox image
echo "[*] ساخت ایمیج سندباکس codeart-sandbox:latest ..."
docker build -t codeart-sandbox:latest -f docker/sandbox/Dockerfile docker/sandbox

# 4. Configure firewall safely if ufw is active
if command -v ufw >/dev/null 2>&1 && ufw status | grep -qi "Status: active"; then
  ufw allow 80/tcp >/dev/null || true
  ufw allow 443/tcp >/dev/null || true
fi

# 5. Launch production stack (with Caddy TLS if domain supplied, otherwise Nginx HTTP)
if [[ -n "$DOMAIN_NAME" ]]; then
  cat > "${ROOT_DIR}/deploy/caddy/Caddyfile.active" <<EOF
${DOMAIN_NAME} {
    encode zstd gzip
    request_body {
        max_size 32MB
    }
    reverse_proxy app-prod:5173 {
        flush_interval -1
        header_up X-Forwarded-Proto {scheme}
    }
}
EOF
  echo "[*] راه‌اندازی سرور با SSL خودکار Caddy روی https://${DOMAIN_NAME} ..."
  docker compose --env-file "$ENV_PROD_PATH" -f docker-compose.production.yml -f deploy/docker-compose.ssl.yml up -d --build
else
  echo "[*] راه‌اندازی سرور با Nginx روی پورت 80 (${APP_BASE}) ..."
  docker compose --env-file "$ENV_PROD_PATH" -f docker-compose.production.yml up -d --build
fi

READY_URL="${APP_BASE}/api/ready"
echo "[*] انتظار برای readiness و اجرای migrationها ..."
for _ in $(seq 1 60); do
  if curl -fsS --max-time 3 "$READY_URL" >/dev/null 2>&1; then
    break
  fi
  sleep 2
done

if ! curl -fsS --max-time 5 "$READY_URL" >/dev/null 2>&1; then
  echo "[!] سرویس پس از استقرار ready نشد؛ وضعیت کانتینرها:" >&2
  docker compose --env-file "$ENV_PROD_PATH" -f docker-compose.production.yml ps >&2 || true
  exit 1
fi

echo ""
echo "=========================================="
echo "   CodeArt با موفقیت روی سرور آماده شد!    "
echo "=========================================="
echo "آدرس سایت:        ${APP_BASE}"
echo "سلامت سرویس:      ${APP_BASE}/api/health"
echo "ایمیل ادمین:      ${ADMIN_EMAIL}"
if [[ "$GENERATED_ADMIN_PW" -eq 1 ]]; then
  echo "رمز ادمین (تولیدشده): ${ADMIN_PASSWORD}"
  echo "(این رمز را در جای امن ذخیره کنید؛ در .env.production نیز ثبت شده است)"
fi
echo ""
