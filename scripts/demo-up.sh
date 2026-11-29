#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${REPO_ROOT}"

CHECK_ONLY="false"
SKIP_INSTALL="false"
NO_DOCKER="false"

for arg in "$@"; do
  case "$arg" in
    --check|-CheckOnly)
      CHECK_ONLY="true"
      ;;
    --skip-install|-SkipInstall)
      SKIP_INSTALL="true"
      ;;
    --no-docker|-NoDocker)
      NO_DOCKER="true"
      ;;
    *)
      echo "[EigenSauna Demo] Unknown option: $arg" >&2
      echo "Usage: $0 [--check] [--skip-install] [--no-docker]" >&2
      exit 1
      ;;
  esac
done

step() {
  printf '\n==> %s\n' "$1"
}

fail() {
  printf '\n[EigenSauna Demo] ERROR: %s\n' "$1" >&2
  exit 1
}

echo "======================================================================"
echo "  EigenSauna — Local Demo Launcher (Free Sandbox Mode)"
echo "======================================================================"

step "Checking prerequisites (Node.js 22+, pnpm, Docker)"

command -v node >/dev/null 2>&1 || fail "Node.js 22+ is required. Install Node.js 22+ and re-run."
NODE_VERSION="$(node -v)"
NODE_MAJOR="${NODE_VERSION#v}"
NODE_MAJOR="${NODE_MAJOR%%.*}"
if [ "${NODE_MAJOR}" -lt 22 ]; then
  fail "Node.js 22+ is required (found ${NODE_VERSION})."
fi
echo "  Node.js: ${NODE_VERSION}"

command -v pnpm >/dev/null 2>&1 || fail "pnpm is required. Enable via 'corepack enable' or 'npm install -g pnpm'."
echo "  pnpm:    v$(pnpm -v)"

if [ "${NO_DOCKER}" != "true" ]; then
  command -v docker >/dev/null 2>&1 || fail "Docker is required. Install/start Docker and re-run."
  docker info >/dev/null 2>&1 || fail "Docker daemon is not running. Start Docker and re-run."
  echo "  Docker:  running"
else
  echo "  Docker:  skipped (--no-docker; expecting local Postgres/Redis)"
fi

step "Preparing local demo environment (.env)"
if [ ! -f ".env" ]; then
  [ -f ".env.demo" ] || fail "Missing .env.demo template."
  cp .env.demo .env
  echo "  Created .env from .env.demo (DEMO_MODE=true, all external adapters mocked)."
else
  echo "  Found existing .env (preserved; enforcing DEMO_MODE=true for this demo session)."
fi

export DEMO_MODE="true"
NODE_ENV_LOWER="$(printf '%s' "${NODE_ENV:-}" | tr '[:upper:]' '[:lower:]')"
if [ -z "${NODE_ENV_LOWER}" ] || [ "${NODE_ENV_LOWER}" = "production" ]; then
  export NODE_ENV="development"
fi

if [ "${NO_DOCKER}" != "true" ]; then
  step "Starting PostgreSQL 16 (PostGIS + btree_gist) and Redis 7 via Docker Compose"
  if ! docker compose up -d --wait; then
    docker compose up -d
    for attempt in $(seq 1 30); do
      if docker compose exec -T postgres sh -c 'pg_isready -h 127.0.0.1 -U ${POSTGRES_USER:-privesauna} -d ${POSTGRES_DB:-privesauna}' >/dev/null 2>&1 \
        && docker compose exec -T redis redis-cli ping 2>/dev/null | grep -q "PONG"; then
        break
      fi
      if [ "${attempt}" -eq 30 ]; then
        fail "Postgres/Redis did not become healthy in time. Inspect logs with 'docker compose logs'."
      fi
      sleep 2
    done
  fi
  echo "  PostgreSQL and Redis are healthy."
fi

if [ "${SKIP_INSTALL}" != "true" ]; then
  step "Installing workspace dependencies (pnpm install)"
  pnpm install
fi

step "Generating Prisma client, applying migrations, and seeding demo data"
pnpm db:generate
pnpm db:migrate:deploy
pnpm db:seed

cat <<'EOF'

======================================================================
  EigenSauna Local Demo Ready (DEMO_MODE=true)
======================================================================
  URLs:
    Storefront (NL):   http://localhost:3000
    Sign-in:           http://localhost:3000/inloggen
    Partner Portal:    http://localhost:3000/partner
    Admin Console:     http://localhost:3000/admin
    Health & Mocks:    http://localhost:3000/api/v1/health

  Demo Accounts (password for all: LocalDevPassword123!):
    Customer:          klant@example.local
    Partner Alpha:     partner-alpha@example.local  (Utrecht + Amsterdam, 3 suites)
    Partner Beta:      partner-beta@example.local   (Rotterdam + Eindhoven, 2 suites)
    Admin:             admin@example.local

  Active Local Mocks (no API keys, no real payments, no real emails):
    PAYMENTS_PROVIDER=stub | CALENDAR_PROVIDER_MODE=stub | ANALYTICS_PROVIDER=stub
    EMAIL_PROVIDER=console | STORAGE_PROVIDER=local | MAPS_PROVIDER=stub

  To stop:
    Press Ctrl+C to stop web & worker, then run 'pnpm demo:down' or './scripts/demo-down.sh'
======================================================================
EOF

if [ "${CHECK_ONLY}" = "true" ]; then
  step "Running worker connectivity check (--check)"
  pnpm --filter @privesauna/worker check
  echo "  Demo check passed."
  exit 0
fi

step "Starting EigenSauna web app (:3000) and BullMQ worker"
exec pnpm dev
