# Final independent acceptance — journeys A–E

Date: 2026-12-14. Reviewer: independent (no product code changed). Repo `GeeteshSingh/Gnarchify`,
commit **2f59eb9** (`Merge pull request #33 from GeeteshSingh/GNAR-38-polish` = `origin/main`).
Worktree `~/.capy/work/wt-GNAR-9-final` (branch `GNAR-9-final`).

## Method and tooling

- Frontend built from source: `cd frontend && npm ci && npm run build` (vite 7.3.8, tsc clean;
  `dist/index.html`, `dist/assets/index-*.js` 438 kB / gzip 128 kB).
- Public surfaces exercised as a **static bundle** served with `python3 -m http.server`
  (no backend). Workspace surfaces exercised against the real **live stack** started with
  `scripts/local_up.py`, project `gnar9final`, isolated ports API 8810 · Kafka 19092 ·
  replay 8811 · dashboard 5810 · apicurio 8812, Python 3.12 venv, Docker 29.1.3.
- Browser automation: **Chromium driven directly over the DevTools Protocol** (Node 22 global
  `WebSocket`), headless Chrome 131 via `/usr/bin/google-chrome --remote-debugging-port`.
  **Playwright is not installed** in this repo and was deliberately not added; all DOM reads,
  screenshots, key dispatch, viewport, colour-scheme and reduced-motion emulation go through CDP.
- Every step's raw DOM/JSON is in `*.json` beside this file; screenshots are the `*.png` here.
- "pass" = the step's outcome observed in the real build; "partial" = observable but with a
  stated limit; "unsupported" = not exercisable in this environment.

---

## Journey A — public visitor, no backend

Static bundle only (`http://127.0.0.1:8090/`), no API running. Data: `journeyA.json`.

| # | Step | Result | Evidence |
|---|------|--------|----------|
| A1 | Purpose stated on landing | pass | `hero.h1` = "See the whole journey of live data." + lead; `A1_landing_1440_light.png` |
| A2 | Playground reachable in one click | pass | `.hero-actions a[href="#playground"]` click → `location.hash="#playground"`, `hero.h1` = "Follow one event through five stages"; `A2_playground.png` |
| A3 | A source can be chosen | pass | `#scenario-select` has 4 options (normal, source-failure, quarantine, backlog); selected `source-failure` sticks (`data-scenario="source-failure"`) |
| A4 | An example started | pass | `Step forward` → `Step 1 of 8` → `Step 2 of 8`; stage states advance collect/store `working` |
| A5 | Data journey inspected | pass | 5 stage cards (`collect,store,clean,analyse,deliver`) each with tech + purpose |
| A6 | What each stage does explained | pass | e.g. Collect = "Pull events from a source and pass every one on…"; Store = "Keep each raw payload unchanged…"; notes panel explains why/new/existing/recovery/evidence |
| A7 | Simulated failure triggered | pass | `data-step-title` "Retry is still failing" (`data-step-index=4`), Collect `failed` |
| A8 | Downstream impact understood (one red, dependants amber, never all-red) | pass | `{failed:1, degraded:4}`; each dependant "Affected through its input; still functioning on existing records."; Collect "Direct failure here; stages downstream are affected, not failed."; `A3_failure_step.png` |
| A9 | Example restored | pass | `Reset` → `Step 1 of 8`, title "First poll returns" |
| A10 | Zero network requests leave the page | pass | initial load = 4 same-origin asset GETs only (`/`, JS, CSS, favicon); `externalRequests=[]`, `apiRequests=[]`, `requestsAfterLoad=[]` across all playground interaction |

**Journey A: PASS (10/10).**

---

## Journey B — architecture learner (`#playground/architecture`)

Data: `journeyB.json`, `journeyB_modify.json`.

| # | Step | Result | Evidence |
|---|------|--------|----------|
| B1 | Choose a starter architecture | pass | 4 starters; loaded "Continuous SSE with Kafka and Spark" (8 passed, 2 not-applicable) |
| B2 | Modify workload/components, validate | pass | "Bounded CSV batch" → set Processing engine `python_consumer` + Workload `streaming`, then `Validate design` |
| B3 | Inspect a meaningful finding and why it matters | pass | ARCH-001 flipped `not_applicable`→`error`: "A continuously running stateful job has checkpointing switched off." explanation + recommended correction; `B2_negative_expanded.png` |
| B4 | Modify the design, re-run, see updated result | pass | errors 0→1 (`B4a_before_modify.png` → `B4b_after_modify.png`) |
| B5 | See updated result and its limitations | pass | limitations list rendered: "Rules read the relationships among the inputs…", "A passing design… not verified…", "Not covered: security, cost, multi-region failover…" |
| B6a | Positive case | pass | sse-kafka-spark: `{passed:8, not_applicable:2}` — 0 error/warning |
| B6b | Negative case | pass | memory-stream: `{error:2, warning:3}` — ARCH-001, ARCH-009 errors; `B2_negative_expanded.png` |
| B6c | Ambiguous (insufficient information) | pass | sse-kafka-spark with rate/size/capacity cleared: `{insufficient_information:3, passed:5}` — ARCH-003, ARCH-004, ARCH-008; `B3_ambiguous.png` |
| B6d | Not-applicable case | pass | csv-batch: `{not_applicable:9, passed:1}` |

**Journey B: PASS (all steps + all four cases).**

---

## Journey C — engineering user, live stack (`gnar9final`)

Data: `journeyC2.json`, `jC3.json`, API probes recorded inline. UI screenshots C1–C13.

| # | Step | Result | Evidence |
|---|------|--------|----------|
| C1 | Open workspace | pass | `#sources` renders empty state "No sources configured" (`data-testid="sources-empty"`); `C1_workspace_sources_empty.png` |
| C2 | Add a source | pass | Add source → Wikimedia SSE + User-Agent → row appears, `data-source-id` set; `C2_source_added.png` |
| C3 | Validate | pass | `POST /sources/{id}/validate` → `ok:true` "event stream reachable; first frame parsed"; UI tag "Valid"; `C3_validated.png` |
| C4 | Preview | pass | `preview-table` shows recorded sample records (event_time, entity_id_digest, bytes), ≤5 rows; `C4_previewed.png` |
| C5 | Start | pass | `start` → state `connecting`→`running`; `C5_running_records.png` |
| C6 | Observe records increasing | pass | `records_ingested` 0→61 in ~4 s; 4093→4254 in 5 s; source row "running" |
| C7 | Inspect classification | pass | `GET /classification`: `sample_size` 0→1000, `label UNKNOWN`, `confidence_basis "uncalibrated heuristic; not a probability"`; `C6_classification.png` |
| C8 | Explore records | pass | `#explore` renders data tables from projection; `C7_explore.png` |
| C9 | Inspect pipeline health | pass | `#pipeline` + `/health/snapshot`: `overall green`, counts `{green:4, grey:7}`; `C8_pipeline_health.png` |
| C10 | Pause | pass | `pause` → `paused`; `C9_paused.png` |
| C11 | Resume | pass | `resume` → `running` |
| C12 | Induce a controlled failure | pass | killed adapter worker (`kill -9`) → state `failed`, `last_error "adapter process exited with status -9"`; `C10_failure.png` |
| C13 | Recovery | pass | `resume` → `connecting`→`running`, records climb again (4093→4254); UI `data-state="running"`, 4,326 records; `C11_recovered.png`, `C11b_recovered_ui.png` |
| C14 | Open verified replay | pass | `#replay` banner "HISTORICAL REPLAY · NOT LIVE", verified artifacts, integrity ok; `C12_replay.png` |
| C15 | Disconnect | pass | `disconnect` → `inactive`, data retained (4 windows); `C13_disconnected.png`, `C13b_disconnected_ui.png` |
| C16 | Configuration persists across a supervisor restart | pass | stopped `local_up.py` (SIGTERM), restarted; `GET /sources` still returns same id `a112e1b3…`, state `inactive`, `records_ingested` 5233 preserved |
| C17 | Removing configuration retains data | pass | `DELETE /sources/{id}?purge_data=false` → 200; `sources=0` but `/metrics/windows` unchanged (4 windows / 7821 events) and `overall green` |

**Journey C: PASS (all steps).**

---

## Journey D — safety and isolation

Data: `jD.json`, `jD_replay2.json`; probes recorded inline.

| # | Step | Result | Evidence |
|---|------|--------|----------|
| D1 | Playground actions cannot mutate the runtime | pass | `/metrics/windows` total events 7821 before and after stepping 4 steps + switching to source-failure scenario in the playground — `unchanged:true` |
| D2 | Replay integrity failure renders no unverified data | pass | tampered `demo.json` (window count +1) served at a static origin: UI shows "Integrity verification failed … Nothing is rendered as verified."; `tablesShown:0`, `windowRows:0`; `D_replay_integrity_failure.png` |
| D3 | No public-mode control reaches protected endpoints | pass | landing+playground issue **zero** requests (A10); API/Kafka/replay/dashboard all bind `127.0.0.1` only (`ss -ltnp`); the public bundle has no mutating control path |
| D4 | Invalid source URLs are rejected | pass | `ftp://`, `javascript:`, `not a url` → `422 E_INVALID_CONFIG "endpoint must use https"` |
| D5 | SSRF protections still hold | pass | `https://127.0.0.1`, `https://169.254.169.254`, `https://10.0.0.5`, `https://192.168.1.1`, `https://[::1]` → 422 "private or loopback"; `https://localhost` → 422 "local host"; legitimate USGS https accepted 201 |
| D6 | Stale data is not shown as current | pass | replay screen: `NOT LIVE` + "Freshness is anchored to the recording, never to your clock" |
| D7 | Unknown health is not shown as healthy | pass | `/health/snapshot` has 7 `grey`/`unknown` components (3 sources, dlq, gold, schema_registry, dashboard); UI pipeline renders "Unknown"/"Inactive", not green; `D_pipeline_unknown_not_healthy.png` |

**Journey D: PASS (7/7).**

---

## Journey E — visual and usability

Data: `jE.json`. Screenshots `E_landing_{desktop,mobile}_{light,dark}.png`,
`E_sources_empty_1440_light.png`. **Human visual review is pending — I cannot see images; the
findings below are geometry, computed contrast, focus order and DOM facts only.**

| # | Step | Result | Evidence |
|---|------|--------|----------|
| E1 | Desktop + mobile layout | pass (DOM) | 1440×900: `scrollWidth==clientWidth` (1440), no horizontal overflow; 390×844: `scrollWidth==clientWidth` (390), `overflowX:false` |
| E2 | Light + dark | pass (DOM) | `data-theme` light/dark both render; 4 screenshot variants captured |
| E3 | Keyboard-only operation | pass (DOM) | 21 focusable controls; Tab order logical: LiveLens → Playground → Workspace → Theme toggle → Scenario playback → Architecture checker |
| E4 | Reduced motion | pass | note "Reduced motion is on, so the flow does not animate; counts still update"; stage `advancing:false`; status still "playing at 1×" |
| E5 | Populated + empty states | pass | empty: `C1_workspace_sources_empty.png` ("No sources configured"); populated: source row + records (`C5_running_records.png`) |
| E6 | Chart boundaries | pass (DOM) | Overview chart viewBox 820×160, 5 bar rects, all `withinBounds:true` (x 56–804, y 12–116) |
| E7 | Accessible pipeline controls | pass (DOM) | 21 focusable, buttons carry `aria-label`; a `role="status"` live region present; theme toggle announces "Theme: system. Switch to light" |
| E8 | Computed contrast (landing, light) | pass | h1 15.46:1, lead 5.82:1, primary button 16.83:1 — all exceed WCAG AA (4.5:1), two exceed AAA |

**Journey E: PASS on the measurable DOM facts; visual/screenshot quality is unverified (human
review pending).**

---

## What remains unsupported / not verified

1. **Playwright is not installed** and was not added. All browser work uses raw Chromium CDP; the
   harness is bespoke (`~/.capy/work/cdp/`), not a committed test suite.
2. **Human visual review is pending.** Contrast, geometry, focus and DOM are checked; screenshot
   aesthetics, icon alignment, and colour-blind simulation are not judged here.
3. **Replay integrity** was proven by serving a **byte-tampered** artifact set at a static origin
   and loading the real `#replay` client (same `verifyReplay`). It was *not* exercised by tampering
   the supervised replay server in place: `local_up.py` supervises that child and tearing it down
   tears the whole stack down (observed: `FAILED: replay exited with code -9`), so an in-place
   tamper cannot be isolated from stack shutdown.
4. **Mobile is emulated** at 390×844 CSS px, not a physical handset; touch (not mouse) gestures are
   not exercised.
5. **Controlled failure** was induced by killing the adapter worker (`-9`), giving a real
   `failed` state; an upstream network-partition failure path was not separately simulated.
6. Pre-existing, unchanged: **AC-V1-10 (anomaly false-alarm)** remains *not met* per
   `docs/ACCEPTANCE_CRITERIA.md`; `generic.url` sources remain unsupported by design.
7. Detector/classification confidence is an **uncalibrated heuristic** (`label UNKNOWN` with
   `sample_size 1000` observed) — reported as such by the API, not a defect.

No product code, tests, config, or dependencies were modified. The stack started for this pass was
stopped and its volumes/containers removed at the end of the run.
