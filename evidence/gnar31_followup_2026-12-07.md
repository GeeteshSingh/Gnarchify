# GNAR-31 follow-up — whole-line tails, automatic recovery, stalled publishes (2026-12-07)

Branch `GNAR-31-followup`, based on `main` `8c705ae`. Three QA findings on the live instance.

Host `opstree-Latitude-3410` (Linux x86_64), Python 3.12.3, broker apache/kafka 4.4.0 on
`127.0.0.1:9193`, API `uvicorn livelens.api:app` on `127.0.0.1:8042`, dashboard Vite on
`127.0.0.1:5194`, replay artifacts on `127.0.0.1:8001`, Chromium via Playwright.

## 1. Adapter stderr tail is whole lines

`src/livelens/ingest_control.py::_stderr_tail` builds the tail from whole lines within the 500-char
budget: the partial first line of a truncated window and an unterminated last line are dropped, and
only complete lines are kept (a single line longer than the budget contributes its bounded suffix).
Control characters are stripped except line breaks. The UI (`components.tsx::LastError`) renders the
tail as one collapsed line with a `<details>` expander for the full text, in the Source Inspector and
in the Pipeline diagnostics/source tables.

Tests (`tests/test_ingest_control.py`): whole lines only, partial first/last dropped, control
characters stripped and an over-budget single line capped. Browser (`evidence/gnar31f/harness.json`,
check `failed_tail_whole_lines` + `failed_tail_single_line_and_expander`): a real failed CSV worker
(`spool_dir` missing) produced `adapter process exited with status 1: ... FileNotFoundError ...` with
no mid-token start, and the row showed a single-line summary plus the expander.

## 2. Failed reads re-attempt automatically with bounded backoff

`frontend/src/useObservation.ts` re-attempts after a failed read at 3, 6, 12, then 30 s (capped,
`retryDelayMs` in `freshness.ts`), resets the ladder on success or a manual retry, and keeps the
failed result on screen while a background attempt runs. The banner still claims unreachability
only while the last attempt actually failed.

Browser check `auto_recovery_from_503`: `/api/health` forced to 503 → banner `API REQUEST FAILED`
and the "did not answer" panel; two automatic attempts in 7.5 s (never a tight loop); route removed →
screens recovered with no click, banner gone, panels restored. Unit test `retryDelayMs` ladder.

## 3. Stalled publish batches are named and can be recovered

`csv_batches` now records `stage_at` and `last_reason` (additive migration). A batch in `publishing`
older than **900 s** is marked `failed` with a reason (`PUBLISH_STALE_SECONDS`, documented in
`docs/INGESTION_CONTROL_CONTRACT.md`). `/ingest/state` carries a per-source `publish` object and
`/health/snapshot` names the stuck batch (digest, start, age, acknowledged/total) instead of a
generic amber. `POST /sources/{id}/publish/{retry|abandon}` is the authorised per-source recovery;
`abandon` clears the amber and keeps ingested data.

Tests: `test_stalled_publish_is_named_in_health_and_recovery_clears_it` creates a stuck batch,
asserts the health component names the digest/reason (amber, not the generic "batch metadata
readable"), then `abandon` → component green, `unresolved` and `uncertain_runs` 0. Frontend tests
assert `publish` parsing in `parseIngestState` and `parseOperations`. Browser
(`evidence/gnar31f/publish-harness.json`): source row names the batch with Retry/Abandon; Pipeline
names it; clicking Abandon publish in the UI cleared the amber with no warning left.

## Commands

- Backend: `PYTHONPATH=src:tests python -m unittest discover -s tests` → `Ran 310 tests ... OK
  (skipped=5)`.
- Frontend: `npx tsc --noEmit` clean; `npm test` → 83 passed.
- Harnesses: `node evidence/gnar31f/harness.mjs` → 3/3; `node evidence/gnar31f/publish-harness.mjs`
  → 4/4.

## Limits

- Stalled publish is detected for `upload.csv` batches; USGS polls keep their existing
  `unknown_loss_batches` accounting and are not covered by the retry/abandon endpoint.
- `retry` is idempotent through the deterministic envelopes but re-publishes the whole batch.
