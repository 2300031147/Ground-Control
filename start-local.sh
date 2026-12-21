#!/usr/bin/env bash
# Native desktop launch so the engine can see hot-plugged serial devices.
set -euo pipefail
cd "$(dirname "$0")"
umask 077
export GCS_API_TOKEN="${GCS_API_TOKEN:-$(node -p "require('node:crypto').randomBytes(32).toString('hex')")}"
export GCS_HOST=127.0.0.1 GCS_PORT=48080 GCS_CORS_ORIGIN=http://127.0.0.1:5173
export VITE_GCS_API_URL=http://127.0.0.1:48080 VITE_GCS_API_TOKEN="$GCS_API_TOKEN"
state="${XDG_DATA_HOME:-$HOME/.local/share}/aerovhyn-gcs"
mkdir -p "$state"
export GCS_DB_PATH="${GCS_DB_PATH:-$state/gcs.sqlite}"
export GCS_RECORDINGS_DIR="${GCS_RECORDINGS_DIR:-$state/recordings}"
npm --prefix GCS-Engine run build
node GCS-Engine/dist/api/server-main.js &
engine=$!
cleanup() {
  kill -TERM "$engine" "${ui:-$engine}" 2>/dev/null || true
  wait "$engine" "${ui:-$engine}" 2>/dev/null || true
}
trap cleanup EXIT
trap 'exit 0' INT TERM
(cd frontend && exec node node_modules/vite/bin/vite.js --host 127.0.0.1 --strictPort) &
ui=$!
wait -n "$engine" "$ui"
