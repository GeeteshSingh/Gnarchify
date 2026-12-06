# GNAR-17 — visual review capture from the running app (2026-12-06)

Command context: a fresh worktree of `origin/main` at `15e878fa29c6de2d5357880e07a9465ebed5f1be`,
frontend served by `vite` 7.3.8 from `frontend/src`, Playwright 1.65.2 (bundled Chromium, headless,
`deviceScaleFactor=1`) against the local read-only API on loopback. Host: opstree-Latitude-3410,
Linux x86_64, load average ~19 during capture (an Android emulator held ~400% CPU throughout).

## What was run

- Run A: `LIVELENS_PROJECT=livelens-gnar17 LIVELENS_API_PORT=8410 LIVELENS_KAFKA_PORT=9410
  LIVELENS_SOURCE=wikimedia LIVELENS_DATA_MODE=live LIVELENS_LOCAL_ROOT=/dev/shm/livelens-gnar17
  ~/.capy/work/venvs/livelens-visual-review/bin/python scripts/local_up.py`
  Ingested Wikimedia EventStreams live. At 06:25 UTC the Silver projection reached its 100,000-record
  capacity, the consumer stopped by design, and the supervisor exited. Windows span 05:31–06:25
  (55 windows, 54 minutes).
- Run B (screen set in the pack): same broker `127.0.0.1:9410`, topic `livelens.gnar17b.bronze.v1`,
  fresh state under `/dev/shm/livelens-gnar17b`, source, consumer and API started directly (API 8420,
  frontend 8520). Started 06:32 UTC; 12 windows / 22,745 records at Overview capture, 13 windows /
  8 scored at Alerts capture. `local_up.py` was not used for this leg because its supervisor tears the
  stack down when a child exits; the leg is otherwise the same processes and code paths.
- Failure instance: API 8413, frontend 8518, `LIVELENS_DB` = a consistent copy of the run A projection,
  `LIVELENS_SOURCE_DB` = a file that is not a SQLite database. The source probe genuinely fails
  ("source state unreadable") and the app's own propagation turns bronze, silver and api amber.

## Result

14 PNGs, 1440×900 and 390×844, light and dark, each verified by decode, exact pixel size, colour count,
standard deviation, single `h1`, expected route heading, theme attribute, expected route text and
Pipeline Health node states (`evidence/gnar17_visual_review_2026-12-06_verify.json`):
`checked: 14, failures: []`.

Pipeline Health healthy: 7 green, 2 grey, 0 amber, 0 red.
Pipeline Health failure: 1 red (`source:wikimedia.recentchange`), 3 amber (`bronze`, `silver`, `api`)
with `dependency_impact.reason` naming the red dependency; no downstream component is red.
Source Inspector: `STREAMING`, reason `continuous_arrivals`, sample 1000 of 1000, 12 chart bars.
Alerts: 1 flagged window of 8 scored, score 3.77 at 06:38 UTC.

## Limitation (not populated)

L1 — the Overview "Event activity" chart is empty. `Overview.tsx` enables a range only when
`span >= range.minutes - 1`, i.e. 59 minutes for 1H. A live Wikimedia run reaches the 100,000-record
Silver capacity in ~55 minutes at ~1.8k events/min (`minute_counts` mean 1818 over 55 minutes in run A),
so it cannot reach a 60-minute span before ingestion stops. At capture run B had 12 windows spanning
11 minutes and the panel rendered "No windows recorded, so no range can be offered" although 12 windows
exist — the message reports the wrong cause. No rows were fabricated to fill the chart.

Files: the pack, its manifest and the raw API documents are in
`~/.capy/drive/captain-gnarch/renders/visual-review/` (zip `LiveLens-V1-Visual-Review.zip` plus the
uncompressed PNGs). Capture log: `evidence/gnar17_visual_review_2026-12-06_capture.log`.
