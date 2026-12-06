# GNAR-31 — UAT honesty fixes (2026-12-07)

Branch `GNAR-31-honesty`, based on `main` `6e4adb1`. Fixes six defects from the independent
14-step browser UAT (`evidence/uat_2026-12-07/transcript.log`, GNAR-9): F1, F2, F3, F4, F5, F6, F8.
F7 (identifier-only Data Explorer columns) is a recorded known gap and was not touched.

## Host and commands

- Host `opstree-Latitude-3410` (Linux x86_64), Python 3.12.3, broker apache/kafka 4.4.0 on
  `127.0.0.1:9193`, API `uvicorn livelens.api:app` on `127.0.0.1:8041`
  (`LIVELENS_PROJECT=preview`), dashboard Vite dev server on `127.0.0.1:5193`, replay artifacts on
  `127.0.0.1:8001`. Chromium driven by Playwright from a local harness.
- Backend: `PYTHONPATH=src:tests python -m unittest discover -s tests` → `Ran 285 tests ... OK
  (skipped=5)`.
- Frontend: `cd frontend && npx tsc --noEmit` (clean) and `npm test` → `71 passed`.
- Browser harness: `node evidence/gnar31/harness.mjs` (FRONTEND_PORT=5193 API_PORT=8041) against
  the real control plane → `{"passed":8,"total":8}`, raw output `evidence/gnar31/harness.json`.

## What changed, per finding

- **F1 (trust)** `frontend/src/OverridePanel.tsx`, `frontend/src/overrides.ts`: the computed-label
  caption is derived from the single `/classification` object the panel already holds via
  `computedLabelView`. A failed or pending fetch now renders **“not reported”** with the reason,
  never the `LABELS` value `UNKNOWN`; an applied override never replaces the computed label. Test:
  `frontend/scripts/projection.test.mjs` asserts the caption equals `computed_label` (evidence run:
  UI `UNKNOWN` == API `UNKNOWN`, override label `BATCH`), and that an override is not shown as the
  computed label.
- **F2 (trust)** `frontend/src/freshness.ts`, `frontend/src/main.tsx`: staleness is still
  time-based, but the banner now says “This view has not refreshed since <time>” and only claims the
  API is unreachable when a request actually failed, attaching the failure. Tests:
  `frontend/scripts/freshness.test.mjs` covers healthy-poll staleness and real failure. Browser:
  clock fast-forward with a healthy API rendered the truthful stale wording.
- **F3** `frontend/src/sources.ts`, `frontend/src/routes/Sources.tsx`: `sourceActions` returns only
  the actions valid for the state (start when inactive/failed/unknown, pause when running, resume
  when paused, disconnect when running/paused/connecting, validate/preview/edit/remove always);
  the duplicate Connect action is removed. Each visible control issues exactly one contract request.
  Browser: every row’s `data-action` set equals the valid set; no `connect` anywhere.
- **F4** `src/livelens/ingest_worker.py`, `src/livelens/ingest_control.py`: the worker prints its
  traceback to stderr before exit; `reap()` reads a bounded tail (last 10 lines, control characters
  stripped, ≤500 chars) into `last_error`, and the same text is in `logs/source-<id>.log` (full id).
  Test: `tests/test_ingest_control.py::test_failed_adapter_records_a_bounded_stderr_tail` provokes a
  real CSV worker failure (missing spool) and asserts the tail + populated log. Live: the UI shows
  `adapter process exited with status 1: ... FileNotFoundError ...` (500 chars).
- **F5** `src/livelens/ingest_control.py`, `frontend/src/operations.ts`,
  `frontend/src/sources.ts`, `frontend/src/routes/{Pipeline,Sources}.tsx`: `/ingest/state` gains a
  `projection` object measured from the broker (sum of latest − committed offsets for the consumer
  group, threw-free with an explicit reason on failure). Per-source `lag` stays `null` with a
  `lag_reason` because pipeline-wide offsets cannot be attributed to a source. Pipeline Health shows
  the lag or the reason; source rows show “ingested, awaiting projection: N” when N > 0. Tests:
  `test_consumer_lag_measures_real_offsets`, `test_consumer_lag_reports_an_explicit_reason_without_a_broker`,
  `sources.test.mjs`. Live: `measured: true, messages: 0, group: preview-consumer`.
- **F6** `src/livelens/sources.py`: `set_state` also updates `sources.updated_at`, so a lifecycle
  transition moves `GET /sources.updated_at`. Test:
  `tests/test_source_registry.py::test_updated_at_moves_on_each_lifecycle_transition`. Live:
  USGS `created 20:39:27.669Z` → `updated 20:39:30.174Z` after start/pause.
- **F8** `frontend/src/main.tsx`: replay is now a hash route (`#replay`); one hash router owns all
  six screens, so browser back/forward and direct hash navigation work for replay and the five
  workspace screens. Browser: direct `#<screen>` for all six and back/forward over a real history
  stack passed.

## Accessibility and contrast

`evidence/gnar31/harness.json` → `axeContrast`: 12 cases (6 screens × light/dark). axe-core WCAG
2.0/2.1/2.2 A+AA: **0 violations**; painted-text contrast: **0 failures**, minimum 4.74:1 (light)
and 6.41:1 (dark).

## Backend still cannot measure

- Per-source lag: broker offsets are partition-level, not source-attributable, so `sources[].lag`
  remains `null` with an explicit `lag_reason`; only the pipeline-wide figure is real.
- Lag on a broker with no consumer-group offsets or no reachable watermarks reads as
  `measured: false` with a reason, never as `0`.
