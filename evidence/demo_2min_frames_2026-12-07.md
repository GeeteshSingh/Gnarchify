# Two-minute DEMO_REPLAY walkthrough — recording (AC-V3-06)

Date: 2026-12-07. Host: `opstree-Latitude-3410` (8 vCPU, 15.7 GiB), Google Chrome 154.0.8037.57
(`--headless=new`), Node v22.23.1.

This is a **real recording** of the served DEMO_REPLAY build, not a set of mock frames: headless
Chrome drove the walkthrough in real time and every frame is a screenshot of the running dashboard.

## What was produced

- **`demo_frames_2026-12-07/demo_2min.webm`** — a real WebM video, 1440×900, **119.215 s**,
  512,814 bytes (VP9, encoded in-browser by `MediaRecorder` over a `canvas.captureStream`; no ffmpeg,
  no added dependency). Verified playable in Chrome (`video.currentTime` advances; seek to end gives
  119.215 s).
- **`demo_frames_2026-12-07/frame_0000.jpg … frame_0114.jpg`** — the 115 source screenshots, one per
  second, plus `index.json` with each frame's real wall-clock timestamp.
- Capture window: **120.2 s**, frames from t=1.541 s to t=119.222 s.

## Walkthrough timeline (real time)

| t (s) | Action | What is on screen |
|---|---|---|
| 0 | navigate to the served build | projection screen loads (DEMO_REPLAY has no live API, so it shows its error/empty state until replay opens) |
| 10 | click **Historical replay** | sticky banner **HISTORICAL REPLAY · NOT LIVE**, recorded time `2026-12-06T01:59:53.065Z`, integrity chip **Hash links match**, table of **10** recorded windows |
| 46 | click the theme toggle | same screen in dark appearance |
| 76 | viewport → 390×844 | the layout reflows to mobile with no horizontal overflow |
| 104 | viewport → 1440×900 | back to desktop |

## Every number on screen maps to the ledger

Each figure the viewer sees in the replay screen comes from the verified artifact
(`demo_replay_usgs_verified_2026-12-06/`, SHA-256 chain checked by `scripts/verify_demo_replay.py`)
and is listed in [`docs/CLAIMS_LEDGER.md`](../docs/CLAIMS_LEDGER.md) as entry **CL-13**:

- `recorded_at` = `2026-12-06T01:59:53.065Z` (recording time, not the viewer's clock)
- windows = 10, each `count` = 1 (10 observed records, 10 unique, 10 event-time windows)
- analysis: `threshold` 3.5, `baseline_min` 5, `baseline_limit` 20, `mad_scale` 1.4826
- statuses shown as `insufficient_baseline` / `zero_mad` (no scored anomaly in this snapshot)
- hashes: manifest `demo_sha256` `b95bf0bb…`, `pipeline_run_sha256` `efb1faf3…` — integrity, not
  source authentication

## Reproduce

```sh
cd frontend && npm ci && npm run build
cp ../evidence/demo_replay_usgs_verified_2026-12-06/{demo,manifest,pipeline_run}.json dist/
( cd dist && python3 -m http.server 8020 --bind 127.0.0.1 ) &
google-chrome --headless=new --no-sandbox --disable-gpu --disable-background-timer-throttling \
  --disable-backgrounding-occluded-windows --disable-renderer-backgrounding \
  --remote-debugging-port=9339 --user-data-dir=/tmp/wq_profile about:blank &

# 1. capture 115 real frames over ~2 minutes
FRAME_DIR=evidence/demo_frames_2026-12-07 BASE=http://127.0.0.1:8020 CDP_PORT=9339 \
  node frontend/scripts/demo-capture.mjs

# 2. assemble the frames into a real WebM (canvas + MediaRecorder, in headless Chrome)
( cd evidence/demo_frames_2026-12-07 && python3 -m http.server 8021 --bind 127.0.0.1 ) &
FRAME_DIR=evidence/demo_frames_2026-12-07 FRAME_PORT=8021 OUT_NAME=demo_2min.webm CDP_PORT=9339 \
  node frontend/scripts/demo-assemble.mjs
```

The non-recording version of the same walkthrough, with assertions and three screenshots, is
`scripts/demo_2min.sh`; see [`docs/DEMO_2MIN.md`](../docs/DEMO_2MIN.md).
