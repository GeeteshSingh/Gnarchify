#!/usr/bin/env bash
# One documented release gate: build the production bundle once, serve it with `vite preview`
# against a seeded local control plane, and run the maintained browser harnesses in sequence.
#
# `vite dev` cannot start on some hosts (inotify EMFILE) and silently broke a previous capture
# run, so this gate never uses it: the harnesses run against the built bundle. Nothing here
# leaves localhost: a seeded SQLite projection, the FastAPI control plane, the static preview and
# headless Chrome. No broker, no external service, no secret.
#
# Usage:  npm run gate:release          (from frontend/)
#         bash scripts/gate-release.sh  (anywhere)
#
# Environment (all optional): LIVELENS_API_PORT, LIVELENS_FRONTEND_PORT, CDP_PORT, WORK,
# LIVELENS_PYTHON, CHROME. Every harness is run and its exit code recorded; the gate exits
# non-zero with a summary if any one fails.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
FRONTEND="$ROOT/frontend"
WORK="${WORK:-$HOME/.capy/work/gnar47-gate}"
PY="${LIVELENS_PYTHON:-$HOME/.capy/work/venvs/livelens/bin/python}"
CHROME="${CHROME:-$(command -v google-chrome || command -v chromium || command -v chromium-browser)}"
API_PORT="${LIVELENS_API_PORT:-8177}"
UI_PORT="${LIVELENS_FRONTEND_PORT:-5277}"
CDP_PORT="${CDP_PORT:-9447}"
REPLAY_PORT="${LIVELENS_REPLAY_PORT:-8001}"

export LIVELENS_DB="$WORK/projection.sqlite3"
export LIVELENS_SOURCES_DB="$WORK/sources.sqlite3"
export PYTHONPATH="$ROOT/src"
export LIVELENS_API_PORT="$API_PORT"
export LIVELENS_FRONTEND_PORT="$UI_PORT"
export LIVELENS_REPLAY_PORT="$REPLAY_PORT"
export LIVELENS_PYTHON="$PY"
# Every harness reads one of these two names for the DevTools endpoint; export both so a single
# Chrome serves all of them.
export CDP_PORT
export CHROME_DEVTOOLS="$CDP_PORT"
export SCREENSHOT_DIR="$WORK/shots"
export SHOT_PREFIX="gate"

mkdir -p "$WORK/shots" "$WORK/chrome" "$WORK/logs"

fail() { echo "gate: $*" >&2; exit 1; }
[ -x "$PY" ] || fail "python not found at $PY (set LIVELENS_PYTHON)"
[ -n "$CHROME" ] || fail "no Chrome/Chromium on PATH (set CHROME)"

cleanup() {
  kill $(jobs -p) 2>/dev/null || true
  wait 2>/dev/null || true
}
trap cleanup EXIT

wait_http() { # url, seconds
  local i
  for i in $(seq 1 $(( ${2:-60} * 2 ))); do curl -sf "$1" >/dev/null 2>&1 && return 0; sleep 0.5; done
  return 1
}

echo "== build =="
( cd "$FRONTEND" && npm run build ) >"$WORK/logs/build.log" 2>&1 || { tail -20 "$WORK/logs/build.log" >&2; fail "npm run build failed"; }

echo "== seed + control plane =="
"$PY" "$FRONTEND/scripts/workspace_seed.py" --projection "$LIVELENS_DB" --sources "$LIVELENS_SOURCES_DB" --mode active >/dev/null || fail "seed failed"
"$PY" -m uvicorn livelens.api:app --host 127.0.0.1 --port "$API_PORT" >"$WORK/logs/api.log" 2>&1 &
wait_http "http://127.0.0.1:$API_PORT/health" 80 || { tail -20 "$WORK/logs/api.log" >&2; fail "API did not start"; }

echo "== serve recorded replay artifacts =="
# The verified recording the Replay screen reads, on the port vite preview proxies to, so the
# motion harness can measure a genuinely loaded recorded run (not just its failure states).
"$PY" -m http.server "$REPLAY_PORT" --bind 127.0.0.1 --directory "$ROOT/evidence/demo_replay_usgs_verified_2026-12-06" >"$WORK/logs/replay.log" 2>&1 &
wait_http "http://127.0.0.1:$REPLAY_PORT/manifest.json" 40 || { tail -20 "$WORK/logs/replay.log" >&2; fail "replay artifacts did not serve"; }

echo "== serve built bundle (vite preview) =="
( cd "$FRONTEND" && npx vite preview --host 127.0.0.1 --port "$UI_PORT" --strictPort ) >"$WORK/logs/vite.log" 2>&1 &
wait_http "http://127.0.0.1:$UI_PORT/" 80 || { tail -20 "$WORK/logs/vite.log" >&2; fail "vite preview did not start"; }

echo "== headless chrome =="
"$CHROME" --headless=new --disable-gpu --no-sandbox --remote-debugging-port="$CDP_PORT" \
  --user-data-dir="$WORK/chrome" about:blank >"$WORK/logs/chrome.log" 2>&1 &
wait_http "http://127.0.0.1:$CDP_PORT/json/version" 80 || { tail -20 "$WORK/logs/chrome.log" >&2; fail "Chrome did not start"; }

# Each step: label | harness | seed mode required before it runs.
STEPS=(
  "capture identity|landing-harness.mjs|active"
  "playground scenarios and playback|playground-harness.mjs|active"
  "checker rules|architecture-harness.mjs|active"
  "responsive overflow and desktop panes|responsive-harness.mjs|active"
  "workspace hierarchy|workspace-hierarchy-harness.mjs|active"
  "accessibility and contrast|a11y-check.mjs|active"
  "design-system parity, collision and coverage|design-consistency-harness.mjs|active"
  "motion and loading system|motion-loading-harness.mjs|active"
)

declare -a RESULTS=()
FAILED=0
for step in "${STEPS[@]}"; do
  IFS='|' read -r label harness seed <<<"$step"
  case "$seed" in
    active) "$PY" "$FRONTEND/scripts/workspace_seed.py" --projection "$LIVELENS_DB" --sources "$LIVELENS_SOURCES_DB" --mode active >/dev/null ;;
  esac
  echo "== $label: $harness =="
  start=$(date +%s)
  node "$FRONTEND/scripts/$harness" >"$WORK/logs/$harness.log" 2>&1
  code=$?
  secs=$(( $(date +%s) - start ))
  if [ $code -eq 0 ]; then
    RESULTS+=("PASS  ${label}  (${harness}, ${secs}s)")
    echo "   PASS (${secs}s)"
  else
    RESULTS+=("FAIL  ${label}  (${harness}, ${secs}s)")
    echo "   FAIL (${secs}s) — tail of $WORK/logs/$harness.log:"
    tail -25 "$WORK/logs/$harness.log" | sed 's/^/     /'
    FAILED=1
  fi
done

echo
echo "================ release gate summary ================"
for line in "${RESULTS[@]}"; do echo "  $line"; done
echo "  logs: $WORK/logs/   screenshots: $SCREENSHOT_DIR"
echo "====================================================="

if [ $FAILED -ne 0 ]; then
  echo "gate: FAILED — see the summary above" >&2
  exit 1
fi
echo "gate: PASSED"
