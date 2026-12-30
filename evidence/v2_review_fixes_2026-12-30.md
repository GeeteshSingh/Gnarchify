# V2 review round — finding-by-finding disposition (GNAR-83, 2026-12-30)

Commit `4c3ddc0` on `GNAR-83-v2-phase2a` (PR #68 → `v2`). Findings from the four independent reviews
(`reports/GNAR-84.md` … `GNAR-87.md`). No merge, no deploy.

## P0 — fixed

| # | Finding | Disposition |
|---|---|---|
| P0-1 | Window metrics read the oldest data (`api.py:241` newest-first vs `ws-model.ts:56-58`) | **Fixed.** `windowSlice` now orders the series oldest-first (`Date.parse(minute)`) before taking the newest `minutes`, so the reading is order-independent. Every consumer (`recordsReading`, `throughputSeries`, `throughputReading`, `freshnessSeries`, the two charts, `seriesWindowLabel`) goes through it. Tests: `frontend/scripts/ws-model.test.mjs` (7 tests, wired into `npm test`): the newest-first fixture returns 09:13–09:17 / counts 5,6,7; `recordsReading` sums 25 not 14; the window label reads `09:15–09:17 UTC`. |
| P0-2 | Every V1 screen reached in-app is unstyled (`main.tsx` CSS latch) | **Fixed.** `loadV1Css` caches the module-level `v1CssLoaded` flag and `main.tsx` loads the V1 stylesheet on every navigation that lands on a V1 screen (and waits for it), not only when the first screen happened to be one. |
| P0-3 | Add-a-source unreachable from V2; onboarding step 4 dead-ends | **Fixed.** `#ws?view=sources` has an **Add a source** button in its header and a link in the empty state, both going to the V1 Sources screen (`#sources`, kept unfolded) where add / validate / preview / start live. Onboarding step 4 now renders **Open the Sources screen** (a real link, `data-action="open-sources"`) instead of a disabled Continue. |
| P0-4 | Lumen overstates health | **Fixed.** `overviewLumen` now reads the same snapshot rows as the stage table (`stageRows`), never `projection.overall`; it separates red, amber, green and grey rows and says, for example, "Some stages are not measured — Collect, Store … are not measured — the health snapshot has no reading for them" with next = "this summary does not claim it is healthy". Tests: "Lumen does not call unmeasured stages green", "Lumen names a failing stage from the snapshot rows". |

## P1 — fixed

| # | Finding | Disposition |
|---|---|---|
| P1-5 | Freshness-gap chart always max 0 / min 0 | **Fixed** by the ordering fix: the series is ascending, so `t - lastSeen` is never negative; test asserts no negative gap on the newest-first fixture. |
| P1-6 | Health snapshot flaps red during healthy ingestion | **Fixed.** `probe_silver`'s read timeout is 5 s (was 1 s) and a `database is locked/busy` error now reports `unknown` ("projection database busy: the writer held the lock past the probe's read timeout") instead of `fail`, so the stage stops flipping red on contention. |
| P1-7 | Consumer crash `sqlite3.OperationalError: database is locked` (`silver.py:154`), API 500 (`api_v3.py:66`) | **Fixed.** The Silver writer sets `timeout=15` + `PRAGMA busy_timeout=15000`; `consume_one` retries a lock/busy `OperationalError` six times with backoff and only then raises a loud `projection database locked; offset not committed`; the read-only API connections use a 5 s timeout. |
| P1-8 | Recorded runs 404 (`/manifest.json`, `/demo.json`, `/pipeline_run.json` missing from the dist) | **Fixed.** The three verified artifacts now ship in `frontend/public/` and are in the built `dist/` (checked with `curl` on the served bundle). |
| P1-9 | V2 workspace never refreshes | **Fixed.** `useObservation` takes an optional `refreshMs`; the workspace polls `projection`, `snapshot`, `lag`, `dead`, `sources` every 15 s, keeps the previous reading on screen while refreshing, and shows a `data-testid="ws-stale"` notice ("The last refresh failed … Readings shown are from the previous successful read") when a read errors. |
| P1-10 | Sources view says "0 configured · nothing is being ingested" during live ingestion | **Fixed.** When the managed list is empty but the projection holds records, the empty state says the runtime is ingesting from a source it was started with (`LIVELENS_SOURCE`), which is not managed in that list. |
| P1-11 | Landing CTA "Walk the pipeline" leaves for V1 `#playground` | **Fixed**: `Landing.tsx` (two buttons) and the static first-paint shell in `index.html` (three variants) now open `#lab`. |
| P1-12 | Translucent slab behind the selected mechanism | **Fixed**: `.fl-hit[data-selected='true']` has no background, and the hit box is shortened to the mechanism band (`top: 22%; bottom: 30%`). |
| P1-13 | Mobile workspace rail is a 600 px block | **Fixed**: below 1100 px the rail becomes one scrollable horizontal strip (group labels and the rail note hidden, `tabIndex={0}` so keyboard users can scroll it). |
| P1-14 | KPI provenance tags are a ragged 9.5 px uppercase tag | **Fixed**: the card header carries only the label; the window, source and scope read as left-aligned 12 px lines below the value, with the scope line reserving its height so nothing reflows when data arrives. |

## P2 — fixed or explained

| Finding | Disposition |
|---|---|
| "MODE NOT REPORTED" on a runtime that reports unspecified mode | **Fixed**: the word is now "Mode unspecified". |
| 429 budget exhaustion reported as "runtime never reached" | **Fixed**: the setup screen detects a 429/budget message and says the runtime answered but refused the request. |
| Reversed chart time axis | **Fixed** by the ordering change (series and labels ascend). |
| Explore shows 12 of N rows with no pagination | **Changed, not paged**: the view now states "Showing the first 12 of N rows — this view is a bounded sample" and links to the V1 Data Explorer (`#explore`), which pages and exports. A paged V2 table is not built. |
| "(V1 screen)" jargon in the rail | **Fixed**: labels are plain ("Data quality", "Consumer & recovery"). |
| Dead `#source?id=wikimedia-harness` link | **Fixed**: replaced by "All sources" → `#sources`. |
| axe `label-content-name-mismatch` on the lab Back button | **Fixed**: `aria-label="Back a step"` (contains the visible "Back"); the 2B harness selector follows it. |
| Onboarding preview labels every sample row "accepted" | **Fixed**: rows read "sample row · RECORDED · not ingested" with a caption that nothing is ingested. |
| Sub-12 px type in dense panels | **Fixed**: workspace and Flume chrome type is 12 px minimum. |

## Re-verification on the fixed build (commit `4c3ddc0`)

| Check | Result |
|---|---|
| `npm test` | **231 / 231** (224 + 7 new `ws-model.test.mjs`) |
| `npx tsc --noEmit`, `npm run build` | clean |
| Python suite | **313 tests OK** (5 broker-guarded skipped) after the health/silver/API changes |
| `phase2a-harness.mjs` | **81 / 81** (CTA assertion retargeted to `#lab`) |
| `phase2b-harness.mjs` | **110 / 110** |
| `phase2c-harness.mjs` | **39 / 39** |
| `phase2d-harness.mjs` | **83 / 83** |
| V1 release gate | **PASSED** — a11y-check, landing, architecture, responsive, workspace-hierarchy |
| Lighthouse mobile, `/` | **99** perf · 100 a11y · CLS 0 |
| Lighthouse mobile, `#lab` | **97** perf · 100 a11y · CLS 0 |
| Lighthouse mobile, `#onboarding` | **97** perf · 100 a11y · CLS 0 |
| Lighthouse mobile, `#ws` | **93** perf · 98 a11y · **CLS 0.004** |

Lighthouse JSON: `renders/v2-phase2d/lighthouse/rc-*.json`.

## Not fixed here

- The V1 screens' own colour-contrast cases (pre-existing on the `v2` base, recorded by
  `a11y-check.mjs`; see `evidence/v2_rc_acceptance_2026-12-30.md` §7).
- A paged V2 explore table (the note + link to the paged V1 explorer stands in its place).
- Finding F2 from the acceptance round (a full 100,000-record Silver store blocks the local run).
