# Two-minute walkthrough (V1 Preview)

A real, reproducible walkthrough of the recorded pipeline run. It needs **no Docker, no broker and no
network beyond localhost**: it serves the checked-in `DEMO_REPLAY` artifacts, starts the dashboard
against them, and drives a headless Chrome through the screens. The whole run finishes in about ten
seconds of machine time; the human reading the screens fills the two minutes.

Run it:

```sh
bash scripts/demo_2min.sh
```

The script verifies the artifacts, starts both servers, drives the browser, asserts what the viewer
should see, and writes three screenshots. The transcript of the recorded run is
[`evidence/demo_2min_2026-12-06.log`](../evidence/demo_2min_2026-12-06.log).

**A real two-minute recording** of this walkthrough is now captured on the served production build:
`evidence/demo_frames_2026-12-07/demo_2min.webm` — a 119.2 s, 1440×900 WebM encoded in-browser
(`MediaRecorder`), with its 115 one-per-second source screenshots in the same folder and the capture
commands in [`evidence/demo_2min_frames_2026-12-07.md`](../evidence/demo_2min_frames_2026-12-07.md).
Every number shown on screen maps to [`docs/CLAIMS_LEDGER.md`](CLAIMS_LEDGER.md).

## What you are looking at

A single historical USGS snapshot: 10 observed records, 10 unique, 10 event-time windows, produced by
two independent Kafka→Silver/Gold replays that agree, with zero raw payloads exported. Hashes prove
the files are intact; they do not prove where the data came from, and the dashboard says so.

## The steps

Measured wall times are from the recorded run (`evidence/demo_2min_2026-12-06.log`); a fresh run will
differ by a few hundred milliseconds.

| # | Command / click | What the viewer should see | Measured |
|---|---|---|---|
| 1 | `PYTHONPATH=src python3 scripts/verify_demo_replay.py --directory evidence/demo_replay_usgs_verified_2026-12-06` | `mode=DEMO_REPLAY recorded_at=2026-12-06T01:59:53.065Z integrity=valid source_authentication=not_provided` | 627 ms |
| 2 | `PYTHONPATH=src python3 scripts/serve_demo_replay.py --directory evidence/demo_replay_usgs_verified_2026-12-06 --port 8010` | The three verified files answering on `127.0.0.1:8010`; nothing else is served (unknown paths 404). | 462 ms to first `200` |
| 3 | `cd frontend && LIVELENS_FRONTEND_PORT=5180 LIVELENS_REPLAY_PORT=8010 npm run dev` | Vite dev server on `127.0.0.1:5180`, proxying `/demo.json`, `/manifest.json`, `/pipeline_run.json` to the replay server. | 2474 ms to first `200` |
| 4 | Open `http://127.0.0.1:5180` and click **Historical replay** in the top bar | A sticky banner **HISTORICAL REPLAY · NOT LIVE**, the recorded time `2026-12-06T01:59:53.065Z`, an integrity chip **Hash links match**, and a table of **10 recorded windows** with per-window anomaly state. | 1354 ms to load, 1636 ms to render replay |
| 5 | Click the theme toggle (top right) | The same screen in dark appearance; the banner and numbers do not change. | — |
| 6 | Resize / open at 390×844 | The layout reflows with no horizontal overflow; the banner stays sticky. | — |

The browser walkthrough step (4–6 together, including three screenshots) measured **6406 ms**;
the full script measured **9969 ms**.

Screenshots from this run, in `evidence/demo_captures_2026-12-06/`:

- `replay-light-1440x900.png`
- `replay-dark-1440x900.png`
- `replay-dark-390x844.png`

## What this proves, and what it does not

It proves the three aggregate files hash-verify and that the dashboard renders them with a NOT LIVE
banner anchored to the recording time, not the viewer's clock. It does **not** prove live-feed
completeness, delivery guarantees or source authenticity — the data is one historical snapshot,
exported with no raw payloads.

## Optional: the four live screens

The recorded walkthrough deliberately shows the replay path. To see the four live screens (Overview,
Pipeline Health, Source Inspector, Alerts) against a real broker and API, use the full stack from the
[README quickstart](../README.md#quickstart) (`scripts/local_up.py`) and open the printed dashboard
URL. That path boots Kafka plus the consumer and API and is the subject of the timing evidence
(`/health` at 29 s, dashboard at 33 s), not of this two-minute script. The four-screen renders are in
`evidence/gnar18-*.png`.
