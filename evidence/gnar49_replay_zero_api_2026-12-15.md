# GNAR-49 — the recorded-runs route makes zero backend calls

Branch `GNAR-49-replay` from `main` at `e2701d8`. Run 2026-12-15 on `opstree-Latitude-3410`
(Linux x86_64), Node v22.23.1, `npm ci` (pinned `package-lock.json`), Google Chrome 154.0.8037.57,
headless, driven over CDP. No dependency added, no paid service, no network beyond loopback.

## Defect

`frontend/src/main.tsx` mounted the `/api/ingest/state` poller in `Workspace` for every screen and
then rendered the replay screen inside that same component, so `#replay` on the public site
(`https://livelens.pages.dev`) read the API on load and every 15 s, and the mode chip showed
`DATA MODE · unavailable` on a page that was rendering verified artifacts correctly.

## Change (`frontend/src/main.tsx`, 21 lines)

- `WorkspaceShell` now takes a `mode` node instead of the ingest state.
- `Workspace` is a switch: `route === 'replay'` renders `WorkspaceShell` (same rail, topbar, NOT LIVE
  banner) with `<ModeIndicator mode="recorded" />` and `ReplayScreens`; every other route renders
  `LiveWorkspace`, the previous component unchanged, so its polling lifecycle is untouched.
- The artifact loading, hash verification, three error states, run hash and NOT LIVE banner are
  untouched (`frontend/src/replay.ts` is not modified).
- The chip reads `RECORDED` with the existing hover/focus/keyboard description ("a recorded run
  replayed from verified stored artifacts…"). No basis suffix: at 390 px the longer chip pushed the
  topbar 12 px past the viewport, and `RECORDED` alone is already accurate.

## Request log on the built bundle

Method: `npm run build` produced two bundles from the same tree — `dist-before` built from
`git show e2701d8:frontend/src/main.tsx`, `dist` from the fix. Each was served from a Node static
server with the three verified artifacts at its root, and driven through headless Chrome with
`Network.requestWillBeSent` recorded for a 20 s window. The same rig drove `#replay` directly and
then `#overview` → `#replay` (navigation into the route).

`#replay`, 20 s window:

| Build | Requests |
|---|---|
| before (`e2701d8`) | `/`, `/assets/index-dakfTWvs.js`, `/assets/index-DTzSODIU.css`, `/manifest.json`, `/demo.json`, `/pipeline_run.json`, `/favicon.ico`, **`/api/ingest/state`, `/api/ingest/state`** |
| after (this branch) | `/`, `/assets/index-DPkA-TfS.js`, `/assets/index-DTzSODIU.css`, `/manifest.json`, `/demo.json`, `/pipeline_run.json`, `/favicon.ico` — **zero `/api`, `/sources`, `/health`, `/ingest`** |

`#overview`, same 20 s window, unchanged: 11 `/api` requests
(`/api/health`, `/api/metrics/windows`, `/api/provenance`, `/api/ingest/state` repeating) — before
and after are identical.

Navigation `#overview` → `#replay`: before, the ingest probe continued to fire while replay was on
screen; after, the only `/api` requests in that phase are the three projection calls plus one
ingest probe made while `#overview` was still mounted (3 s), and nothing once replay mounts.

Raw logs: `requests_before_20s.json`, `requests_after_20s.json`, `requests_before_7s.json`.
Re-run on the merged head `00d1b3b` (after merging `origin/main`): same result — `/`, js, css, the three
artifacts, `/favicon.ico`, zero `/api`, `data-replay-state="ready"`, 10 rows, `Hash links match`,
chip `recorded` (`requests_after_merge_head_00d1b3b.json`).
Replay still rendered verified data in every run: `data-replay-state="ready"`, 10 windows, the
`HISTORICAL REPLAY · NOT LIVE` banner, `Hash links match`, and run hash
`efb1faf33ebbb1255774af1ab4413bac32d203da49f5a7f4ba1ae6ca8e2f80f6`.

## Replay regression harness (six defect groups)

`frontend/scripts/replay-regression-check.mjs` was stale on `main`: it still selected
`main.replay-main` and the buttons "Historical replay" / "Return to live projection", both removed
by GNAR-43, so it failed at its first step on the unmodified `e2701d8` bundle
(`AssertionError: Historical replay button missing`). It is restored to the current DOM — rail
navigation, `[data-replay-state]` — with the same six assertion groups, and check **6c** now asserts
the GNAR-49 contract (no `/api` request for a full 16 s poll cycle on `#replay`).

| Run | Result |
|---|---|
| before (`dist-before`) | 1a, 1b, 5a, 5b, 2, 2b, 3, 4, 6a, 6b pass; **6c FAILS** with the observed `/api/ingest/state` URLs |
| after (`dist`) | **11 passed, 0 failed** (`1a, 1b, 5a, 5b, 2, 2b, 3, 4, 6a, 6b, 6c`) |

Logs: `replay_regression_before.log`, `replay_regression_after.log`. Captures in this folder:
`gnar24-replay-ready-desktop-light.png`, `gnar24-replay-ready-desktop-dark.png`,
`gnar24-replay-ready-mobile-light.png`, `gnar24-replay-integrity-desktop-light.png`.

## Route identity and the other workspace routes

`frontend/scripts/workspace-hierarchy-harness.mjs` against the built bundle plus the real
`livelens.api:app` (fastapi/uvicorn venv at `~/.capy/work/venvs/livelens-25`) seeded with
`frontend/scripts/workspace_seed.py`: `{"result": "pass", "captures": 13}` — every route reports its
own `data-route` and one `<h1>`, `#replay` resolves to route `replay` with heading "Recorded
pipeline run", no capture is byte-identical to another, rail order unchanged, axe 0 and painted
contrast 0 in both themes at 1440 and 390, no horizontal overflow at 390, and the Overview
first-viewport items (`now` / `attention` / `action`) still fit. Log: `hierarchy_harness.log`,
transcript: `hierarchy-transcript.json`. One earlier run of this harness aborted at "missing
priority item now" on a stale `/api` read and passed on the next two runs; the failure is in the
seeded-home section this change does not touch.

## Tests

| Command | Result |
|---|---|
| `cd frontend && npm test` | 149 tests, 149 pass, 0 fail |
| `PYTHONPATH=src python -m pytest tests/test_demo_replay.py` | 8 passed, 3 subtests passed |
| `cd frontend && npm run build` (`tsc --noEmit && vite build`) | clean |

## Limits

- The verification bundle is the production build served by a loopback static server; the
  Cloudflare Pages deployment of this branch was not exercised (the PR is not merged or deployed).
- `#replay` still renders the workspace rail and topbar (the shell renders no request); only the
  ingest probe and the projection read are gone.
- The stale-harness repair touches an existing harness's selectors and two geometry assertions
  (they described the pre-GNAR-43 layout); no assertion was removed and check 6c was added.
