#!/usr/bin/env bash
# Start the control plane, a seeded projection, the Vite proxy and headless Chrome, then run
# the Phase 5 polish sweep over every surface. Local only; no external service.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
WORK="${WORK:-$HOME/.capy/work/gnar38}"
PY="${LIVELENS_PYTHON:-$HOME/.capy/work/venvs/livelens/bin/python}"
API_PORT="${LIVELENS_API_PORT:-8147}"
UI_PORT="${LIVELENS_FRONTEND_PORT:-5247}"
CDP_PORT="${CDP_PORT:-9347}"
mkdir -p "$WORK"

export LIVELENS_DB="$WORK/projection.sqlite3"
export LIVELENS_SOURCES_DB="$WORK/sources.sqlite3"
export LIVELENS_V3_EVIDENCE="$WORK/v3-evidence.json"
export PYTHONPATH="$ROOT/src"
export LIVELENS_API_PORT="$API_PORT"
export LIVELENS_FRONTEND_PORT="$UI_PORT"
export CDP_PORT
export SCREENSHOT_DIR="${SCREENSHOT_DIR:-$ROOT/evidence/polish_2026-12-14}"
mkdir -p "$SCREENSHOT_DIR"

"$PY" "$HERE/workspace_seed.py" --projection "$LIVELENS_DB" --sources "$LIVELENS_SOURCES_DB" --mode active >/dev/null

cleanup() { kill $(jobs -p) 2>/dev/null || true; wait 2>/dev/null || true; }
trap cleanup EXIT

"$PY" -m uvicorn livelens.api:app --host 127.0.0.1 --port "$API_PORT" >"$WORK/api.log" 2>&1 &
for i in $(seq 1 60); do curl -sf "http://127.0.0.1:$API_PORT/health" >/dev/null && break; sleep 0.5; done

( cd "$ROOT/frontend" && npm run build >"$WORK/build.log" 2>&1 && npx vite preview --host 127.0.0.1 --port "$UI_PORT" --strictPort >"$WORK/vite.log" 2>&1 ) &
for i in $(seq 1 120); do curl -sf "http://127.0.0.1:$UI_PORT/" >/dev/null && break; sleep 0.5; done

google-chrome --headless=new --disable-gpu --no-sandbox --remote-debugging-port="$CDP_PORT" \
  --user-data-dir="$WORK/chrome" about:blank >"$WORK/chrome.log" 2>&1 &
for i in $(seq 1 60); do curl -sf "http://localhost:$CDP_PORT/json/version" >/dev/null && break; sleep 0.5; done

node "$HERE/polish-harness.mjs"
