#!/usr/bin/env bash
# Build once and serve the production bundle with `vite preview`, then run the GNAR-41 UX review
# capture harness. `vite dev` is unusable on this host (inotify EMFILE), so preview is used exactly
# as the hierarchy runner does it. Public routes only: no backend, no external service.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
WORK="${WORK:-$HOME/.capy/work/gnar41}"
UI_PORT="${LIVELENS_FRONTEND_PORT:-5261}"
CDP_PORT="${CDP_PORT:-9561}"
mkdir -p "$WORK"

export LIVELENS_FRONTEND_PORT="$UI_PORT"
export CHROME_DEVTOOLS="$CDP_PORT"
export SCREENSHOT_DIR="${SCREENSHOT_DIR:-$ROOT/evidence/ux_review_2026-12-15}"
mkdir -p "$SCREENSHOT_DIR"

cleanup() { kill $(jobs -p) 2>/dev/null || true; wait 2>/dev/null || true; }
trap cleanup EXIT

# Build once, then serve the static bundle. The public routes make no API calls, so no proxy.
( cd "$ROOT/frontend" && npm run build >"$WORK/build.log" 2>&1 && npx vite preview --host 127.0.0.1 --port "$UI_PORT" --strictPort >"$WORK/vite.log" 2>&1 ) &
for i in $(seq 1 120); do curl -sf "http://127.0.0.1:$UI_PORT/" >/dev/null && break; sleep 0.5; done
curl -sf "http://127.0.0.1:$UI_PORT/" >/dev/null || { echo "vite preview did not start; see $WORK/vite.log" >&2; tail -20 "$WORK/vite.log" >&2; exit 1; }

google-chrome --headless=new --disable-gpu --no-sandbox --remote-debugging-port="$CDP_PORT" \
  --user-data-dir="$WORK/chrome" about:blank >"$WORK/chrome.log" 2>&1 &
for i in $(seq 1 120); do curl -sf "http://localhost:$CDP_PORT/json/version" >/dev/null && break; sleep 0.5; done

node "$HERE/ux-review-2026-12-15.mjs"
