#!/usr/bin/env bash
# LiveLens two-minute walkthrough — reproducible, no Docker, no network beyond localhost.
#
# Serves the verified DEMO_REPLAY artifacts, starts the dashboard against them, drives a headless
# Chrome through the walkthrough, times every step and (optionally) writes screenshots.
#
#   bash scripts/demo_2min.sh                 # run the full timed walkthrough
#   SHOT_DIR=/tmp/shots bash scripts/demo_2min.sh
#
# Environment (all optional):
#   LIVELENS_PYTHON         python interpreter (default: python3, stdlib only is enough)
#   LIVELENS_REPLAY_PORT    static replay server port (default 8010)
#   LIVELENS_FRONTEND_PORT  Vite dev server port     (default 5180)
#   DEMO_CDP_PORT           Chrome DevTools port     (default 9229)
#   SHOT_DIR                where PNGs land           (default evidence/demo_captures_2026-12-06)
#   DEMO_CHROME             chrome binary            (default: google-chrome)
set -euo pipefail

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
PY=${LIVELENS_PYTHON:-python3}
REPLAY_PORT=${LIVELENS_REPLAY_PORT:-8010}
FRONTEND_PORT=${LIVELENS_FRONTEND_PORT:-5180}
CDP_PORT=${DEMO_CDP_PORT:-9229}
CHROME=${DEMO_CHROME:-google-chrome}
SHOT_DIR=${SHOT_DIR:-"$ROOT/evidence/demo_captures_2026-12-06"}
ARTIFACT_DIR="$ROOT/evidence/demo_replay_usgs_verified_2026-12-06"
PROFILE=$(mktemp -d)
PIDS=()

cleanup() {
  for pid in "${PIDS[@]:-}"; do kill "$pid" 2>/dev/null || true; done
  sleep 0.2
  rm -rf "$PROFILE" 2>/dev/null || true
}
trap cleanup EXIT

now_ms() { date +%s%N; }
elapsed() { echo $(( ( $(now_ms) - $1 ) / 1000000 )); }
wait_http() { # url, timeout_seconds
  local url=$1 deadline=$((SECONDS + $2))
  until curl -fsS -o /dev/null "$url" 2>/dev/null; do
    (( SECONDS < deadline )) || { echo "timeout waiting for $url" >&2; return 1; }
    sleep 0.1
  done
}

mkdir -p "$SHOT_DIR"
for port in "$REPLAY_PORT" "$FRONTEND_PORT" "$CDP_PORT"; do
  if curl -fsS -o /dev/null "http://127.0.0.1:$port/" 2>/dev/null; then
    echo "port $port is already in use; stop that process or set the matching LIVELENS_*_PORT" >&2; exit 1
  fi
done
[ -d "$ROOT/frontend/node_modules" ] || ( cd "$ROOT/frontend" && npm ci --no-audit --no-fund >/dev/null 2>&1 )

echo "LiveLens 2-minute walkthrough — DEMO_REPLAY (no Docker)"
echo "host: $(uname -sm)  python: $($PY --version 2>&1)  node: $(node --version 2>/dev/null || echo n/a)"
echo

# ---- Step 1 ---------------------------------------------------------------
t=$(now_ms)
out=$(cd "$ROOT" && PYTHONPATH=src "$PY" scripts/verify_demo_replay.py --directory "$ARTIFACT_DIR" 2>&1)
echo "[1/6] Verify the recorded artifacts and their SHA-256 chain"
echo "      \$ PYTHONPATH=src python3 scripts/verify_demo_replay.py --directory $ARTIFACT_DIR"
echo "$out" | sed 's/^/      /'
STEP1=$(elapsed "$t")

# ---- Step 2 ---------------------------------------------------------------
t=$(now_ms)
( cd "$ROOT" && PYTHONPATH=src exec "$PY" scripts/serve_demo_replay.py \
    --directory "$ARTIFACT_DIR" --port "$REPLAY_PORT" ) >/dev/null 2>&1 &
PIDS+=($!)
wait_http "http://127.0.0.1:$REPLAY_PORT/manifest.json" 10
echo "[2/6] Serve the three verified files on loopback only"
echo "      \$ PYTHONPATH=src python3 scripts/serve_demo_replay.py --directory $ARTIFACT_DIR --port $REPLAY_PORT"
STEP2=$(elapsed "$t")

# ---- Step 3 ---------------------------------------------------------------
t=$(now_ms)
( cd "$ROOT/frontend" && npm run build >/dev/null 2>&1 && \
    LIVELENS_FRONTEND_PORT="$FRONTEND_PORT" LIVELENS_REPLAY_PORT="$REPLAY_PORT" \
    exec npx vite preview --host 127.0.0.1 --port "$FRONTEND_PORT" --strictPort ) >/dev/null 2>&1 &
PIDS+=($!)
wait_http "http://127.0.0.1:$FRONTEND_PORT/" 60
echo "[3/6] Build and serve the dashboard; vite preview proxies /demo.json, /manifest.json, /pipeline_run.json to the replay server"
echo "      \$ cd frontend && npm run build && LIVELENS_FRONTEND_PORT=$FRONTEND_PORT LIVELENS_REPLAY_PORT=$REPLAY_PORT npx vite preview --host 127.0.0.1 --port $FRONTEND_PORT"
STEP3=$(elapsed "$t")

# ---- Step 4 ---------------------------------------------------------------
"$CHROME" --headless=new --no-sandbox --disable-gpu --hide-scrollbars \
  --remote-debugging-port="$CDP_PORT" --user-data-dir="$PROFILE" about:blank >/dev/null 2>&1 &
PIDS+=($!)
t=$(now_ms)
BASE="http://127.0.0.1:$FRONTEND_PORT"
STEP4_OUT=$(BASE="$BASE" \
CDP_PORT="$CDP_PORT" SHOT_DIR="$SHOT_DIR" node - <<'NODE'
const base = process.env.BASE;
const port = process.env.CDP_PORT;
const dir = process.env.SHOT_DIR;
const fs = await import('node:fs/promises');
const wait = ms => new Promise(r => setTimeout(r, ms));
let tabs;
for (let i = 0; i < 100; i++) {
  try { tabs = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (tabs.some(t => t.type === 'page')) break; } catch {}
  await wait(100);
}
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); } });
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression, awaitPromise = false) => { const r = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise }); if (r.exceptionDetails) throw Error(r.exceptionDetails.text); return r.result.value; };
const shot = async name => { const s = await c('Page.captureScreenshot', { format: 'png' }); await fs.writeFile(`${dir}/${name}`, Buffer.from(s.data, 'base64')); };

await c('Page.enable'); await c('Runtime.enable');
await c('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
const tNav = Date.now();
await c('Page.navigate', { url: base }); await wait(1200);
const navMs = Date.now() - tNav;

const tClick = Date.now();
const clicked = await ev(`(() => { const b = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Historical replay')); if (!b) return false; b.click(); return true; })()`);
await wait(1500);
const replayMs = Date.now() - tClick;
if (!clicked) throw new Error('Historical replay button not found');

const view = await ev(`(() => {
  const text = document.body.innerText;
  const rows = document.querySelectorAll('tbody tr').length;
  const sb = document.querySelector('.replaybar');
  return {
    notLive: text.includes('HISTORICAL REPLAY') && text.includes('NOT LIVE'),
    recorded: text.includes('2026-12-06T01:59:53.065Z'),
    integrity: text.includes('Hash links match'),
    rows,
    sticky: sb ? getComputedStyle(sb).position === 'sticky' : false,
    overflow: document.documentElement.scrollWidth > window.innerWidth
  };
})()`);
await shot('replay-light-1440x900.png');
await ev(`(() => { const b = Array.from(document.querySelectorAll('button')).find(b => (b.getAttribute('aria-label')||'').startsWith('Theme')); if (b) { b.click(); return true; } return false; })()`);
await wait(300);
await shot('replay-dark-1440x900.png');
await c('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
await wait(300);
await shot('replay-dark-390x844.png');
if (!(view.notLive && view.recorded && view.integrity && view.rows === 10 && view.sticky && !view.overflow)) {
  throw new Error('walkthrough assertion failed: ' + JSON.stringify(view));
}
console.log(JSON.stringify({ navMs, replayMs, rows: view.rows, notLive: view.notLive, recorded: view.recorded, integrity: view.integrity, sticky: view.sticky, overflow: view.overflow }));
ws.close();
NODE
)
STEP4=$(elapsed "$t")

read -r NAVMS REPLAYMS ROWS <<<"$(echo "$STEP4_OUT" | "$PY" -c "import sys,json; d=json.load(sys.stdin); print(d['navMs'],d['replayMs'],d['rows'])")"

TOTAL=$((STEP1 + STEP2 + STEP3 + STEP4))
echo "[4/6] Open $BASE and click \"Historical replay\" in the top bar"
echo "      viewer sees: sticky banner 'HISTORICAL REPLAY · NOT LIVE', recorded 2026-12-06T01:59:53.065Z,"
echo "                   'Hash links match', and 10 recorded windows in the anomaly table"
echo "[5/6] Screenshots written to $SHOT_DIR"
echo "      replay-light-1440x900.png, replay-dark-1440x900.png, replay-dark-390x844.png"
echo "      assertions: NOT LIVE banner + recording time + hash match + 10 rows + no horizontal overflow"
echo "[6/6] Walkthrough complete"
echo
echo "measured wall time: artifacts ${STEP1}ms | replay server ${STEP2}ms | dashboard ${STEP3}ms | browser walkthrough ${STEP4}ms (navigate ${NAVMS}ms, replay load ${REPLAYMS}ms, ${ROWS} rows) | total ${TOTAL}ms"
