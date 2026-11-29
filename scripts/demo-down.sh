#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${REPO_ROOT}"

RESET_VOLUMES="false"
for arg in "$@"; do
  case "$arg" in
    --volumes|-v|-Volumes)
      RESET_VOLUMES="true"
      ;;
    *)
      echo "[EigenSauna Demo] Unknown option: $arg" >&2
      echo "Usage: $0 [--volumes]" >&2
      exit 1
      ;;
  esac
done

if ! command -v docker >/dev/null 2>&1; then
  echo "[EigenSauna Demo] Docker CLI not found; nothing to stop."
  exit 0
fi

if [ "${RESET_VOLUMES}" = "true" ]; then
  echo "==> Stopping EigenSauna Docker services and resetting local demo volumes..."
  docker compose down -v
else
  echo "==> Stopping EigenSauna Docker services (Postgres + Redis)..."
  docker compose down
fi

echo "EigenSauna local demo services stopped."
