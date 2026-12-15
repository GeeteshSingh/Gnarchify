#!/usr/bin/env bash
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
WORK="${WORK:-$HOME/.capy/work/gnar42}"
UI_PORT="${LIVELENS_FRONTEND_PORT:-5199}"
CDP_PORT="${CHROME_DEVTOOLS:-9511}"
mkdir -p "$WORK/chrome" "$WORK/shots"
export LIVELENS_FRONTEND_PORT="$UI_PORT" CHROME_DEVTOOLS="$CDP_PORT"
export SCREENSHOT_DIR="$WORK/shots"

cleanup() { kill $(jobs -p) 2>/dev/null || true; wait 2>/dev/null || true; }
trap cleanup EXIT

( cd "$ROOT/frontend" && npm run build >"$WORK/build.log" 2>&1 && npx vite preview --host 127.0.0.1 --port "$UI_PORT" --strictPort >"$WORK/vite.log" 2>&1 ) &
for i in $(seq 1 120); do curl -sf "http://127.0.0.1:$UI_PORT/" >/dev/null && break; sleep 0.5; done

google-chrome --headless=new --disable-gpu --no-sandbox --remote-debugging-port="$CDP_PORT" \
  --user-data-dir="$WORK/chrome" about:blank >"$WORK/chrome.log" 2>&1 &
for i in $(seq 1 80); do curl -sf "http://localhost:$CDP_PORT/json/version" >/dev/null && break; sleep 0.5; done

node "$HERE/landing-harness.mjs"
