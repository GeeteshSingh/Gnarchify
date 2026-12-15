#!/usr/bin/env bash
# Start Vite and headless Chrome, then run the GNAR-41 UX review capture harness.
# Public routes only: no backend, no external service.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
WORK="${WORK:-$HOME/.capy/work/gnar41}"
UI_PORT="${LIVELENS_FRONTEND_PORT:-5199}"
CDP_PORT="${CDP_PORT:-9512}"
mkdir -p "$WORK"

export LIVELENS_FRONTEND_PORT="$UI_PORT"
export CHROME_DEVTOOLS="$CDP_PORT"
export SCREENSHOT_DIR="${SCREENSHOT_DIR:-$ROOT/evidence/ux_review_2026-12-15}"
mkdir -p "$SCREENSHOT_DIR"

cleanup() { kill $(jobs -p) 2>/dev/null || true; wait 2>/dev/null || true; }
trap cleanup EXIT

( cd "$ROOT/frontend" && npm run dev >"$WORK/vite.log" 2>&1 ) &
for i in $(seq 1 60); do curl -sf "http://127.0.0.1:$UI_PORT/" >/dev/null && break; sleep 0.5; done

google-chrome --headless=new --disable-gpu --no-sandbox --remote-debugging-port="$CDP_PORT" \
  --user-data-dir="$WORK/chrome" about:blank >"$WORK/chrome.log" 2>&1 &
for i in $(seq 1 60); do curl -sf "http://localhost:$CDP_PORT/json/version" >/dev/null && break; sleep 0.5; done

node "$HERE/ux-review-2026-12-15.mjs"
