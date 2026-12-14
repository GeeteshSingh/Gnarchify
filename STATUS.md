# STATUS (resume from here)

> **Superseded by [docs/PREVIEW_RELEASE_V1.md](docs/PREVIEW_RELEASE_V1.md).** The V1 Preview ships
> at `6e44d3c` (tag `v1.0.0-rc.1`, CI run 47681112656) with an explicit exception for AC-V1-10. The
> state below is the release-candidate record and stays for history.

Updated: 2026-12-14. Version: **V1 release candidate**. Gate: **not reached** — 13 met, 0 partial,
1 not met.

## Phase 4 workspace home and evidence screens (GNAR-37, 2026-12-14)

The first rail item is now a Workspace Home whose variant is chosen from real control-plane state:
idle (first-time or stopped, with the add/validate/start steps), active (per-source cards, processed
counts, pipeline summary) and failure (the failed source first with its recorded `last_error`).
Three new read-only screens — Quarantine, Data quality, Consumer & recovery — each name their
endpoint and render "not measured" rather than a guess. Source Inspector is now a per-source detail
view reached from a Sources row. Evidence: `evidence/gnar37_workspace_2026-12-14.md`; frontend
tests 97 passed, browser harness green, axe 0 / painted contrast 0.
## Playground: architecture feasibility checker (GNAR-36, 2026-12-14)

Added `#playground/architecture`: a backend-free, deterministic checker that evaluates a
described pipeline against a versioned rule set (`frontend/src/playground/architecture-rules.v1.json`,
10 rules). It reports error / warning / recommendation / passed / insufficient-information /
not-applicable findings, each expandable to the values it used, with computable-only resource
estimates and the arithmetic shown. It is explicitly a conceptual check, not a deployment plan
and not a guarantee, and shows no score. Verified: 112/112 unit tests, build clean, Journey B
harness with axe 0 and painted contrast 0 at 1440 and 390 in both themes. Evidence:
`evidence/architecture_checker_2026-12-14.md`.


## V2 foundations (GNAR-21, 2026-12-06, branch `GNAR-21-v2-foundations`)

First V2 slab only: a local Spark Structured Streaming profile beside the Python consumer, plus
measurement. The V1 path is unchanged; Spark is an extra (`requirements-spark.txt`,
`scripts/spark_stream.py`, `scripts/spark_verify.py`) and is not imported by `scripts/local_up.py`,
the tests, or the CI `verify`/`replay` jobs. ADR: `docs/adr/ADR-005-spark-runtime.md`.

Metrics on this 8 vCPU / 15.4 GiB device, 12,000-record Bronze fixture (11,766 distinct events):

| Gate | Result | Evidence |
|---|---|---|
| AC-V2-01 event time | 4 = 3 on-time + 1 late + 0 quarantined; −60 s in lateness included, −600 s to late sink | `evidence/spark_event_time_2026-12-06.md` |
| AC-V2-02 checkpoint | identical Gold SHA-256 after `SIGKILL` + restart; 11,766 Silver rows both, 0 duplicates | `evidence/spark_checkpoint_equivalence_2026-12-06.md` |
| AC-V2-04 duplicates | 600 injected (5%) incl. restart boundary → 0 duplicate `event_id`s in Silver | `evidence/spark_dedup_2026-12-06.md` |
| AC-V2-05 lineage | 100 of 100 sampled Gold rows traced to exact Bronze partition/offset | `evidence/spark_lineage_2026-12-06.md` |
| AC-V2-10 equivalence | Spark Gold == Python Gold, 9 rows, 0 differing, tolerance 0; peak driver RSS 1.17 GiB | `evidence/spark_equivalence_2026-12-06.md` |

Measured: Spark processed 12,000 events in 4 micro-batches in 54.2 s (≈222 events/s), whole run 67.7 s
including JVM start. Comparative Python-vs-Spark table: `evidence/spark_benchmark_2026-12-06.md`.
Delivery semantics: `docs/DELIVERY_SEMANTICS.md`. Not done in this slab: schema evolution
(AC-V2-03), data-quality framework (06), chaos (07), the four full benchmarks (08), limits (09), and
the Azure mapping (11). Spark is **not deployed** to Azure or Databricks.

Second V2 slab (`GNAR-21-v2-gates`, 2026-12-07) now closes the remaining V2 rows with stored output:
AC-V2-03 (`evidence/schema_evolution_2026-12-07.md`), AC-V2-06
(`evidence/data_quality_2026-12-07.md`), AC-V2-07 (`evidence/chaos_v2_2026-12-07.md`; disk-full uses
`RLIMIT_FSIZE`, not a tmpfs mount, because this device has no root), AC-V2-08
(`evidence/benchmarks_v2_2026-12-07.md`), AC-V2-09 (`evidence/limits_2026-12-07.md`) and AC-V2-11
(`docs/ARCHITECTURE_MAPPING.md`). The V2 acceptance rows in `docs/ACCEPTANCE_CRITERIA.md` are all
**MET** with those files. Nothing is deployed to Azure or Databricks.

## Real-feed validation (V1-09, 2026-12-06)

Release candidate: `a5c2a08388b7fd8ab3c0366ca7f6793d0e7474e8`. CI: run
[47644649736](https://github.com/GeeteshSingh/Gnarchify/actions/runs/47644649736) on that commit, both
jobs green (`evidence/ci_github_run_release_2026-12-06.log`). Consolidated report:
`docs/RELEASE_CANDIDATE_V1.md`. History: `CHANGELOG.md`. Per-criterion detail:
`docs/ACCEPTANCE_CRITERIA.md`. Evidence index: `docs/EVIDENCE.md`.

## Gate

| | Criteria |
|---|---|
| **Met (13)** | 01 one-command start (memory-capped) · 02 CI · 03 detector (synthetic) · 04 stress map (synthetic) · 05 calibration "not demonstrated" · 06 real-feed conformance · 07 label-flip invariant (harness scope) · 08 replay determinism · 09 override with audit chain (API) · 11 override UI · 12 DEMO_REPLAY (one snapshot) · 13 security basics · 14 docs |
| **Partial (0)** | — |
| **Not met (1)** | 10 anomaly false-alarm target, after a frozen estimator fix |

## Verified results

Each row ran in this repository; the file holds the raw output. "Run" is the GitHub Actions run when
the proof is CI, otherwise the commit or date the file names.

| Result | Run / commit | Evidence |
|---|---|---|
| Data Explorer: Bronze/Silver/Gold tiers over the read-only projection; server-side source, time and text filters; keyset pagination with exact totals; bounded injection-safe CSV export. Browser harness: 270 rows match the server across 6 pages with no duplicates or gaps, exported CSV 270 rows equals the reported total | 2026-12-07 | `evidence/explorer_backend_tests_2026-12-07.log`, `evidence/explorer_frontend_tests_2026-12-07.log`, `evidence/explorer_harness_2026-12-07.log`, `docs/DATA_EXPLORER_CONTRACT.md` |
| CI green, both jobs: secret scan, 235 Python tests (5 broker tests skipped by design), hermetic re-run, design/a11y checks, triaged `pip-audit`, 38 frontend tests, build, `npm audit`; replay job runs PIPELINE_REPLAY on a real KRaft broker, one digest from two projections | 47644649736 @ `a5c2a08` | `evidence/ci_github_run_release_2026-12-06.log` |
| Detector: held-out synthetic 1.000 strict/lenient, all recalls 1.000, latency and flap counts published | 2026-12-05 | `evidence/detector_eval_heldout.md` |
| Detector degrades in named regions (jitter ≥0.6, 2-event batches, spread/period 0.25, rate ratio ≥64, sparse ≤0.1/s, 900 s boundary) | 2026-12-05 | `evidence/stress_sweep.md` |
| Real feeds: 9 labelled windows on three captures, frozen detector agrees 9/9 — conformance, not accuracy | 2026-12-06 | `evidence/real_feed_classification_2026-12-06.md` |
| Replay determinism: `--runs 3` → one digest `d10db6c6…` from three independent projections | `15e878f` | `evidence/replay_determinism_2026-12-06.log`, `evidence/pipeline_replay_determinism_2026-12-06.log` |
| Label-flip invariant: 10,000 events through the real SSE adapter and a real broker while 21 label changes were forced; sent = consumed = inserted = distinct `event_id` = 10,000, 0 duplicates, 1 adapter connection, 1 assignment, 0 revokes | `f41747f` | `evidence/label_flip_invariants_10k_2026-12-06.log` |
| Anomaly estimator v2 (frozen `1c6a8834334bf7e0`), held-out: false alarms 0.83 / 1.05 / 0.97 per 1,000 (upper 95% 1.30 / 1.57 / 1.46), +5σ recall 100%, precision 0.84–0.92, delay 0 windows — **target not met** | `f41747f` | `evidence/anomaly_evaluation_heldout_2026-12-06.md`, `docs/ANOMALY_ESTIMATOR.md` |
| Overrides: actor/reason enforced, wins over the computed label with it preserved, append-only triggers, `chain_valid: true`, tampered store → 503 and `chain_valid: false` | 2026-12-06 | `evidence/classification_overrides_2026-12-06.log`, `evidence/override_integrity_2026-12-06.log` |
| **One command** from a fresh clone starts broker, consumer, API and dashboard: `/health/snapshot` 200 at 29 s, dashboard HTTP 200 at 33 s, proxy `/api/health` 200, `--status` reports the dashboard healthy; teardown leaves other projects alone | `GNAR-15-onestart` | `evidence/one_command_dashboard_check_2026-12-06_b.log` |
| A dashboard that fails is loud: the banner names `dashboard_url`, a dead child prints its own log tail, the command exits `1`, and `--status` reports `dashboard: failed` with the reason instead of an absent field; a deliberately headless run reports `dashboard_url: null` / `state: disabled` and stays exit `0` | `GNAR-15-loud` | `evidence/dashboard_failure_loud_2026-12-07.log`, `evidence/dashboard_disabled_state_2026-12-07.log` |
| The same one command under a hard 4 GiB cap: `/health` 19 s, dashboard +5 s, 81 s end to end, peak 654 MiB of 4096 | `GNAR-15-onestart` | `evidence/4gb_start_2026-12-06_b.log` |
| Secret scan: gitleaks over full history and tree, one described exemption, no findings; planted key/PAT caught in a throwaway clone | 2026-12-06 | `evidence/secret_scan_2026-12-06.log` |
| Dependency audits: `pip-audit` 0 open advisories (triaged, fails on untriaged/stale), `npm audit --audit-level=high` 0 | 2026-12-06 | `evidence/audit_python_2026-12-06.log`, `evidence/audit_npm_2026-12-06.log` |
| Pipeline Health snapshot: probe-derived statuses, dependency impact, replay from a recording, no secrets or paths | 2026-12-06 | `evidence/health_snapshot_2026-12-06.log`, `docs/HEALTH_CONTRACT.md` |
| DEMO_REPLAY: 10 observations through two matching projections, hash chain verifies, sticky NOT LIVE banner; default startup supervises the replay origin and renders unavailable/unpublished/integrity states distinctly (GNAR-24) | 2026-12-07 | `evidence/demo_replay_verified_capture_2026-12-06.log`, `evidence/gnar24-replay_regression_2026-12-07.log` |
| Override UI: POST captured off the wire with no client timestamp and `from_label` equal to the computed label; the API derives `from_label` itself and refuses a mismatched claim `409` without appending; a store tampered on disk gives `chain_valid: false`, refuses writes `503` and disables the form; `pending` optimistic row replaced by the API entry (same id, stamp, digest); read-only with the store unset; axe 0 and painted contrast 0 at 1440x900 and 390x844 in both appearances | `GNAR-12-override` | `evidence/frontend_override_ui_2026-12-06_b.{log,json}`, `evidence/frontend_override_broken_chain_2026-12-06.json`, `evidence/frontend_override_readonly_2026-12-06_b.json` |
| CSV spool: 2 rows acknowledged, re-run deduplicated, immutable `0600` spool, no row content in output | 2026-12-06 | `evidence/csv_spool_2026-12-06.log` |
| Kafka + registry footprint: ≈0.61 GiB idle, 0.75 GiB at 500 events/s, digest-pinned, licence-verified | 2026-12-06 | `docs/adr/ADR-001-broker-and-registry.md`, `evidence/compose_roundtrip_2026-12-06.md` |
| V1 finishing corrections: rail fills the shell at both viewports and when scrolled, route changes reset scroll to top including back/forward, zero chart-text collisions, data/control connectors attach on node borders with >=3:1 contrast on a 204x94 grid, humanised component kinds with raw ids retained, shorter desktop charts, probe-derived Overview health summary; 41 frontend tests (3 added), build and audit clean; 16 populated axe cases, 0 violations, painted contrast min 5.29:1 light / 6.41:1 dark | `GNAR-19-finishing` | `evidence/gnar19_visual_2026-12-06.md`, `evidence/gnar19_visual_invariants_2026-12-06.json`, `evidence/gnar19_a11y_2026-12-06.json`, `evidence/gnar19_frontend_tests_2026-12-06.log` |
| Data Sources workspace: add/validate/preview/start/pause/resume/disconnect/edit/remove against the ingestion contract, rendered state equals server state at each harness step, double click issues one request, removal keeps data by default, 52 frontend tests (13 added), 12 axe cases 0 violations and painted contrast min 5.10:1 in both themes | `GNAR-26-sources-ui` | `evidence/sources_ui_harness_2026-12-07.log`, `evidence/sources_ui_a11y_2026-12-07.json`, `evidence/sources_ui_2026-12-07.md` |

## Open blockers

1. **AC-V1-10** — the only not-met criterion. Frozen v2 measures 0.83–1.05 false alarms per 1,000
   held-out windows with upper bounds above 1 (v3: 0.70–0.88, upper 1.14–1.36, rejected); recall 100%,
   precision 0.84–0.92, delay 0. Accept as not met or revise the target; no more tuning without a new
   freeze.
2. **V1-19** — the gate pack: `docs/RELEASE_CANDIDATE_V1.md`, then a final reconciliation of this file,
   `docs/BACKLOG.md` and `docs/ACCEPTANCE_CRITERIA.md` against the release head.

## Next actions

1. Decide the anomaly criterion (`AC-V1-10`): accept the measured result as not met, or revise the
   target, with a new freeze and held-out run if the estimator changes.
2. Run the one command on a physical 4 GB host if that bar is wanted; the cgroup-capped run is the
   current evidence.
3. Re-read the gate and close V1-19.

## Decisions awaiting a human

- ADR-001 approval at merge: Apache Kafka 4.4.0 (KRaft) + Apicurio Registry 3.3.6 (KafkaSQL), both
  Apache-2.0, 0.61 GiB idle. Licence hashes and measurements are in the ADR, so approval is a reading
  decision.
- Anomaly criterion: AC-V1-10 remains not met after frozen estimator v2 (`1c6a8834334bf7e0`):
  0.83–1.05 false alarms per 1,000 held-out windows with upper confidence bounds above 1, but 100%
  +5σ recall and 0.84–0.92 precision. A pre-registered v3 (`a098c344b3000014`, 240-window max) on
  unseen seeds and means gave 0.70–0.88 per 1,000 with upper bounds 1.14–1.36, so it too is rejected;
  v2 stays the default. Accept it as not met or revise the criterion; no further tuning
  without a new freeze and held-out run.
- Detector labelling rule v2: labels from producer semantics plus boundary fixtures at duty 0.25,
  CV 0.35, burst size 2, spread/period 0.25 and a 900 s period (`docs/DETECTOR_EVAL.md` §9). No
  threshold moves without the freeze procedure.

## Config freeze

Detector config hash `b8fb072880a5cc1c`. Anomaly estimator hash `1c6a8834334bf7e0`. Any threshold or
estimator change needs a new hash, a new dev-run log entry and a regenerated held-out suite.

## Known open issues

- Held-out suite is too easy; calibration not demonstrated. The adversarial and real-feed rounds are
  conformance checks because the rule and the detector share their cut-offs.
- Anomaly detection misses the false-alarm target at every held-out rate (0.83–1.05 per 1,000) and
  leaves the first 60 windows after a restart unscored; the legacy 20-window MAD was far worse
  (11.3–11.8 per 1,000, 0.28–0.30 precision).
- The label-flip run forces label changes through the override path; it does not prove organic
  arrival-driven flips under load.
- `periodic-flush-empty-cycles` flaps `UNKNOWN <-> MICRO_BATCH` 8 times before settling; a flap policy
  for decaying schedules needs an ADR, not a threshold edit.
- `ModeTracker` has an unused import (`BATCH`).
- Capacity stops ingestion at 100,000 events and 100,000 quarantine rows; state never expires, dedup
  state is permanent, and SQLite accepts one consumer.
- Pre-Bronze quarantine is metadata-only (reason code + digest), so a rejected frame cannot be
  replayed from the DLQ.
- CSV has no egress isolation; publishing is opt-in against an operator-configured broker.
- No end-to-end at-least-once, effectively-once or no-loss claim. The only delivery behaviour
  measured is offset commit/re-delivery around the broker.
- Single node, replication factor 1, no failover. The API's request budget is per process.
- No SSE endpoint on the API; no distributed rate limits; no Azure/Databricks mapping (V2).

## V3 web quality and demo (GNAR-23, 2026-12-07, branch `GNAR-23-webquality`)

Measured against main `8d13dfa`. Every figure below maps to a `docs/CLAIMS_LEDGER.md` entry and an
evidence file; nothing here is estimated.

| Gate | Result | Evidence |
|---|---|---|
| AC-V3-05 initial JS | 78,320 B gzip (78.54 kB, one chunk) vs ≤250 KB — met | `evidence/web_quality_2026-12-07.json` |
| AC-V3-05 accessibility | axe-core 4.11.1, 0 WCAG A/AA violations across 6 states (desktop+mobile × projection/replay-light/replay-dark); painted contrast 5.29:1 / 6.41:1 | `evidence/web_quality_2026-12-07.md` |
| AC-V3-05 performance | Lighthouse 12.8.2: mobile perf 95 / a11y 100, desktop perf 100 / a11y 100 (installed outside the repo, no repo dependency) | `evidence/lighthouse_2026-12-07.md` |
| AC-V3-06 demo | real capture, 115 screenshots over 120.2 s of the served DEMO_REPLAY build; on-screen figures traced to the verified artifact | `evidence/demo_2min_frames_2026-12-07.md` |
| AC-V3-07 claims ledger | `docs/CLAIMS_LEDGER.md`; every `docs/RESUME_ACHIEVEMENTS.md` number cites `CL-nn` + evidence | `docs/CLAIMS_LEDGER.md` |

No scored threshold missed, so no UI change was made; the approved Apple-inspired layout and the
four-screen architecture are untouched.

## V3 MCP layer (GNAR-22, 2026-12-07)

The read-only MCP server, deterministic investigator, prompt-injection proof and no-LLM check are
built and proven in the `GNAR-22-mcp` worktree. AC-V3-01..04 are met with stored output indexed in
`docs/EVIDENCE.md`; `docs/MCP_SERVER.md` documents the eight tools and their guarantees. The V1
status above is untouched. V3-04..V3-08 (UI polish, demo, resume ledger) are owned by other threads.

## Ingestion control plane (GNAR-25, 2026-12-07, branch `GNAR-25-control`)

Additive control plane so a default run is operable from the browser instead of producing a dead
pipeline: persisted source registry (`sources.sqlite3`), lifecycle HTTP API
(`/sources`, `/sources/{id}/{validate,preview,start,pause,resume,disconnect}`, `/uploads/csv`,
`/ingest/state`), real adapter subprocesses per running source, and startup provisioning that
creates the registry and Bronze topic and sets `data_mode` explicitly (never `unspecified`).
Contract: `docs/INGESTION_CONTROL_CONTRACT.md`. Full-cycle evidence (records increase on the
broker, pause freezes them, resume/ disconnect/remove-with-data-retained) is
`evidence/ingest_control_http_cycle_2026-12-07.md`. `generic.url` is not implemented (ADR-level
envelope/source change documented in the contract).

## UAT honesty fixes (GNAR-31, 2026-12-07, branch `GNAR-31-honesty`)

The independent 14-step browser UAT's trust defects are fixed single-source: the override panel's
computed-label caption is the API's `/classification` value (or an explicit "not reported", never a
false `UNKNOWN`); the stale banner says only that the view has not refreshed and claims API failure
only on a real failed request; Source Inspector shows only state-appropriate actions (the duplicate
Connect is gone); `/ingest/state` reports real consumer-group lag with an explicit reason when it
cannot be measured; a failed adapter's bounded stderr tail reaches `last_error` and
`logs/source-<id>.log`; lifecycle transitions move `updated_at`; and `#replay` is a real route so
back/forward works on all six screens. Backend 285 tests OK, frontend 71 tests + clean `tsc`, and a
browser harness against the real control plane passes 8/8 with axe 0 violations and 0 contrast
failures in both themes. Evidence: `evidence/gnar31_uat_honesty_2026-12-07.md`.

## Data Explorer display fields (GNAR-30, 2026-12-07, branch `GNAR-30-fields`)

The Silver projection now keeps a bounded, sanitised display subset per source (Wikimedia page
title/namespace/change/bot/minor/comment; USGS place/magnitude/type/depth/alert; upload CSV header
columns), in a separate `event_display` table so the existing `events` shape and positional inserts
stay valid. Bronze remains identity-and-timing only and no raw payload is stored. The Explorer
renders null display values as `not provided`, exports the same columns, and serves one bounded
record via `GET /explore/{tier}/record/{key}`. Older rows without display data still list and export.
Evidence: `evidence/explorer_fields_harness_2026-12-07.log`, twelve tier screenshots plus detail
frames, `evidence/explorer_fields_export.csv`; contract updated in `docs/DATA_EXPLORER_CONTRACT.md`.
## Analytics and alert configuration (GNAR-29, 2026-12-07, branch `GNAR-29-analytics`)

Overview now has an analytics configuration panel: source from `GET /sources`, window size
1/5/15/60 minutes, and a measured event rate plus recorded window counts from the additive
`GET /metrics/analytics` endpoint (server-side aggregation of stored 1-minute counts; missing
minutes are not zero-filled). An anomaly-evidence panel for the selected source shows the latest
score against the frozen threshold, flagged windows and the 60-window warm-up from the existing
`GET /metrics/anomalies`. Alert configuration was not shipped: the backend has no writable alert
threshold, acknowledgement or history store and the threshold is frozen, so a form could not drive
anything real. Evidence: `evidence/analytics_tests_2026-12-07.log`,
`evidence/analytics_harness_2026-12-07.log`, four screenshots and a source-change transcript under
`evidence/analytics_2026-12-07_*`; indexed in `docs/EVIDENCE.md`. Overview's metric tiles now name their tables (`Silver records retained` vs `Recorded minute windows`) and reconcile an empty events table beside recorded windows explicitly, so the screen cannot contradict itself. The shell banner now reads `live`/`idle`/`replay` from `GET /ingest/state` (polled every 15 s) and says `DATA MODE · unavailable` when that read fails, never `unspecified`. Full suite: `PYTHONPATH=src python -m unittest discover -s tests` → `Ran 289 tests ... OK (skipped=5)`.

## UAT honesty follow-up (GNAR-31-followup, 2026-12-07, branch `GNAR-31-followup`)

Three QA findings on the live instance: adapter stderr tails are now whole lines (partial first/last
dropped, ≤500 chars) rendered as one line with a details expander; failed reads auto re-attempt at
3/6/12/30 s and recover without a click while the wording stays honest; a CSV publish stuck past
900 s is named in `/health/snapshot` and `/ingest/state`, marked failed with a reason, and can be
retried or abandoned per source (`POST /sources/{id}/publish/{retry,abandon}`) without deleting
ingested data. Backend 310 tests OK, frontend 83 tests + clean `tsc`; browser harnesses 3/3 and 4/4.
Evidence: `evidence/gnar31_followup_2026-12-07.md`.

## Reason honesty (GNAR-31-followup, 2026-12-07)

`/health/snapshot` reasons now state what is true and why: amber names the degraded dependency and
its cause in operator words, unmonitored components say "not a fault", stale observations give their
age and freshness window, and a source with no configuration reads absent rather than as an anomaly.
`/ingest/state` lists every publish batch including legacy ones with no owning source
(`source_id: null`), each abandonable via `POST /publish/{digest}/abandon`. Backend 312 tests OK,
frontend 83; founder before/after captured read-only. Evidence:
`evidence/gnar31_reason_honesty_2026-12-07.md`.

## Public landing + IA shell (GNAR-34, 2026-12-14)

Phase 1 of the product front: a backend-free public landing page at route `/` and a playground at
`#playground`, both built from one reusable five-stage component and one prop-driven
LIVE/RECORDED/SIMULATION mode indicator. The workspace now groups its six screens (Overview,
Pipeline Health, Data Explorer, Sources, Alerts, Recorded runs) under a Playground/Workspace IA
shell while every historical hash, including `#replay` with its NOT LIVE banner, keeps resolving.
Frontend 94 tests (11 new routing/mode tests), `tsc` clean, browser harness axe 0 / painted
contrast 0 in light and dark with no overflow at 390. Evidence: `evidence/landing_ia_2026-12-14.md`,
`evidence/impeccable_critique_2026-12-14.md`.

## Live playground (GNAR-35, 2026-12-14)

Phase 2: the playground at `#playground` is now a deterministic, client-only simulator rather than a
static stage picker. A seeded engine drives four scenarios — normal processing, a source connection
failure (one red stage, amber dependants, never all-red), invalid and duplicate records quarantined
with reason codes, and a processing backlog — over recorded Wikimedia, USGS and CSV records or
explicitly labelled SYNTHETIC rows. Play/Pause/Resume/Reset/Step, 0.5×/1×/2× speed and scenario
selection are keyboard operable; flow animation runs only while playback advances and stops under
`prefers-reduced-motion` while counts still update. Every stage card adds purpose, technology,
semantic state, simulated metrics, evidence and dependency impact. Frontend 103 tests (9 new engine
and playback tests), `tsc` clean, browser harness walks all four scenarios with zero backend requests,
axe 0 and painted contrast 0 in light and dark at 1440 and 390. Evidence:
`evidence/playground_2026-12-14.md`, `evidence/playground_2026-12-14/`,
`docs/PLAYGROUND_SCENARIOS.md`.

## Phase 5 polish and static-build readiness (GNAR-38, 2026-12-14)

Consolidated visual and interaction refinement across every surface. The three named defects are
fixed: stage cards lead with a sentence and keep the exact evidence path behind a copyable
disclosure; each playground step states `received = accepted + quarantined` with its numbers and
shows no split where validation has not run; the idle home offers the playground beside the
recorded replay. A sweep demoted raw ids used as primary labels, made every disabled control say
why, added next steps to empty states, and made three table regions keyboard focusable. The
production build honours `VITE_BASE`/`LIVELENS_BASE` for subpath hosting; `docs/STATIC_DEPLOY.md`
documents the commands and that the workspace needs the local runtime. Frontend 136 tests,
`tsc` + `vite build` clean, 60-case harness with axe 0, painted contrast 0, 390 overflow 0 and
full keyboard reach on all 15 surfaces. One batched critique applied once
(`evidence/impeccable_critique_polish_2026-12-14.md`). Evidence: `evidence/polish_2026-12-14.md`,
`evidence/polish_2026-12-14/`.
