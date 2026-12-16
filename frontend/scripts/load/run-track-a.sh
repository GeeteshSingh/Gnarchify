#!/usr/bin/env bash
# run-track-a.sh — one locked measurement phase of track A (public frontend load).
#
# WHAT IT DOES
#   Starts the reference static host on its own port, then runs one phase (http | browser | assets)
#   inside `flock ~/.capy/work/scalability.lock`, so no two measurement runs on this 8-core host can
#   overlap. Every phase writes its own lock record (holder, begin, end, wall) next to its results.
#
# HOW TO RUN
#   (cd frontend && npm run build)
#   frontend/scripts/load/run-track-a.sh http    --steps 10,100,500,1000,5000 --duration 15
#   frontend/scripts/load/run-track-a.sh browser --contexts 1,4,8 --viewports 1440x900,390x844
#   frontend/scripts/load/run-track-a.sh assets
#
# ENV
#   PORT          static host port (default 4190)
#   OUT           evidence directory (default evidence/scalability/track-a)
#   LOCK          lock file (default ~/.capy/work/scalability.lock)
#   MAXLOAD       abort a step if host 1-minute load average exceeds this (default 9; the host has
#                 8 CPUs and other crew work runs alongside, so the threshold is true saturation,
#                 not the raw count)
set -u -o pipefail

PHASE="${1:-http}"; shift || true
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
PORT="${PORT:-4190}"
OUT="${OUT:-$REPO/evidence/scalability/track-a}"
LOCK="${LOCK:-$HOME/.capy/work/scalability.lock}"
ARTIFACTS="$REPO/evidence/demo_replay_usgs_verified_2026-12-06"

mkdir -p "$OUT"
[ -f "$REPO/frontend/dist/index.html" ] || { echo "build first: (cd frontend && npm run build)" >&2; exit 1; }

SERVER_PID=""
cleanup() { [ -n "$SERVER_PID" ] && kill "$SERVER_PID" 2>/dev/null; }
trap cleanup EXIT

node "$REPO/frontend/scripts/load/serve-dist.mjs" --port "$PORT" --dist "$REPO/frontend/dist" --artifacts "$ARTIFACTS" \
  > "$OUT/server-$PHASE.log" 2>&1 &
SERVER_PID=$!
for _ in $(seq 1 50); do
  grep -q '"ready":true' "$OUT/server-$PHASE.log" 2>/dev/null && break
  sleep 0.2
done
grep -q '"ready":true' "$OUT/server-$PHASE.log" || { echo "static host did not start" >&2; cat "$OUT/server-$PHASE.log" >&2; exit 1; }

record() { # label, holder, begin_iso, end_iso, wall_s, argv
  cat > "$OUT/lock-record-$1.json" <<EOF
{
  "phase": "$PHASE",
  "label": "$1",
  "lock_file": "$LOCK",
  "lock_held": true,
  "holder": "$2",
  "begin_utc": "$3",
  "end_utc": "$4",
  "wall_seconds": $5,
  "command": "$6",
  "server_pid": $SERVER_PID,
  "port": $PORT,
  "host": "$(uname -n)",
  "kernel": "$(uname -r)",
  "cpu": "$(grep -m1 'model name' /proc/cpuinfo | cut -d: -f2- | sed 's/^ *//')",
  "cpus": $(nproc),
  "mem_total_mb": $(awk '/MemTotal/{printf "%d", $2/1024}' /proc/meminfo),
  "node": "$(node -v)",
  "commit": "$(git -C "$REPO" rev-parse HEAD)",
  "note": "Wall clock of the whole locked section. Two measurements cannot overlap: both tracks take this same lock."
}
EOF
}

run_locked() { # label, command...
  local label="$1"; shift
  local begin end wall rc
  begin="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  local t0; t0=$(date +%s.%N)
  flock -w 7200 "$LOCK" -c "$*"
  rc=$?
  wall=$(echo "$(date +%s.%N) - $t0" | bc)
  end="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  record "$label" "run-track-a.sh/$label" "$begin" "$end" "$wall" "$*"
  echo "[run-track-a] $label exit=$rc wall=${wall}s $begin..$end" >&2
  return $rc
}

case "$PHASE" in
  http)
    STEPS="${STEPS:-10,100,500,1000,5000}"
    DURATION="${DURATION:-15}"
    PROCESSES="${PROCESSES:-1}"
    MODE="${MODE:-warm}"
    LABEL="${LABEL:-http-$MODE-p$PROCESSES}"
    run_locked "$LABEL" \
      "node $REPO/frontend/scripts/load/http-load.mjs --port $PORT --steps $STEPS --duration $DURATION --ramp 3 \
       --mode $MODE --processes $PROCESSES --server-pid $SERVER_PID --max-load-1m ${MAXLOAD:-9} \
       --label $LABEL --out $OUT/http --lock-note 'flock $LOCK held for the whole phase'"
    ;;
  browser)
    CONTEXTS="${CONTEXTS:-1,4,8}"
    VIEWPORTS="${VIEWPORTS:-1440x900,390x844}"
    LABEL="${LABEL:-browser}"
    run_locked "$LABEL" \
      "node $REPO/frontend/scripts/load/browser-concurrency.mjs --port $PORT --contexts $CONTEXTS \
       --viewports $VIEWPORTS --label $LABEL --out $OUT/browser --lock-note 'flock $LOCK held for the whole phase'"
    ;;
  assets)
    node "$REPO/frontend/scripts/load/asset-delivery.mjs" --port "$PORT" --dist "$REPO/frontend/dist" --out "$OUT" \
      > "$OUT/asset-delivery.txt" 2>&1
    cat "$OUT/asset-delivery.txt"
    ;;
  *)
    echo "unknown phase: $PHASE (http|browser|assets)" >&2; exit 2;;
esac
