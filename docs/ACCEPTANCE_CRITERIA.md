# Acceptance criteria

A criterion passes only with a stored command, its real output, and the commit hash it ran on. "Not run" is an allowed, honest status; it blocks the gate.

## V1 gate

Read at release candidate **`a5c2a08388b7fd8ab3c0366ca7f6793d0e7474e8`** and CI run
[47644649736](https://github.com/GeeteshSingh/Gnarchify/actions/runs/47644649736) on that commit, both
jobs green (`evidence/ci_github_run_release_2026-12-06.log`). A row is **met** only if a command in its
evidence cell ran at that commit or the evidence is a stored file the commit does not invalidate;
otherwise it is **partial** or **not met** and says why. "Met" never means "proven in production".

| ID | Criterion | Status | Evidence |
|---|---|---|---|
| AC-V1-01 | Fresh clone, one documented command brings up the stack and the dashboard in under 10 minutes on a 4 GB machine | **met in scope — one command** — from a fresh clone, one `scripts/local_up.py` invocation started broker, consumer, API and dashboard (Vite as a supervised child) and answered `/health/snapshot` after 29 s with the dashboard at HTTP 200 after 33 s; teardown took the whole run down and the container and volume were removed. Under a hard 4 GiB cap (`systemd` scope `MemoryMax=4G`, swap disabled, broker capped at 1024 MiB) the same single command answered `/health` in 19 s, the dashboard 5 s later, 81 s end to end, **peak 654 MiB of 4096** (326 MiB whole command tree + 328 MiB broker). Remaining limitation: the host is 8 vCPU / 15.4 GiB, so this is a memory-bounded run, not a physical 4 GB box | `evidence/one_command_dashboard_check_2026-12-06_b.log`, `evidence/4gb_start_2026-12-06_b.log` |
| AC-V1-02 | All unit and integration tests pass in CI, output stored | **met**, with a stated scope — run 47644649736 at `a5c2a08`: job "Tests, build and audits" (secret scan, 235 Python tests, hermetic re-run, design/a11y checks, triaged `pip-audit`, 38 frontend tests, build, `npm audit`) and job "PIPELINE_REPLAY against a real broker" (two projections, one digest). The 5 `LIVELENS_TEST_KAFKA` tests are **skipped** in the test job by design; the broker path is the replay job | `evidence/ci_github_run_release_2026-12-06.log`, run 47644649736 |
| AC-V1-03 | Detector, held-out synthetic suite: strict accuracy at least 0.95, macro-F1 at least 0.90, no class recall below 0.85; confusion matrix, per-class precision and recall, classification latency, flap count and change-detection delay published | **met**, synthetic scope only — 1.000 strict and lenient, all recalls 1.000, latency/flaps/change detection published; the suite is easy by its own admission | `evidence/detector_eval_heldout.md`, `docs/DETECTOR_EVAL.md` |
| AC-V1-04 | Detector stress map published and every degraded region listed as a known limit | **met**, synthetic — seven sweeps published; degraded regions listed in the README's known limitations | `evidence/stress_sweep.md`, `README.md` |
| AC-V1-05 | Calibration: reported with reliability table; claimed only if held-out has at least 10 strict errors, otherwise stated as "not demonstrated" | **met** — zero strict errors, so calibration is stated as "not demonstrated" | `evidence/detector_eval_heldout.md` |
| AC-V1-06 | Real-feed validation: at least 3 recorded real traces per source type, labelled by a written rule committed before scoring; confusion matrix published even if poor | **met as conformance, not accuracy** — three captures (Wikimedia SSE 33,922 arrivals; USGS GeoJSON 24 polls at 60 s with one recorded reset; three bounded CSV bodies), labels committed before scoring, frozen detector agrees 9/9. The labels use the same rule and cut-offs as the detector, over bounded windows on one day | `evidence/real_feed_classification_2026-12-06.md`, `evidence/captures/`, `docs/REAL_FEED_VALIDATION.md` |
| AC-V1-07 | Label-flip invariant: with at least 20 forced label flips during a 10,000-event replay, Bronze count equals input count, Silver has zero duplicate `event_id`, and each source keeps exactly one adapter connection | **met within the harness scope** — 10,000 events through the real SSE adapter (local server), real broker and one consumer group with 21 audited forced label changes: 10,000 sent = consumed = inserted = Bronze watermark = distinct Silver `event_id`; 0 duplicates; exactly 1 adapter connection; 1 assignment, 0 revokes. The flips are forced overrides and the events are synthetic; no live-feed or auto-classification claim | `evidence/label_flip_invariants_10k_2026-12-06.log` |
| AC-V1-08 | PIPELINE_REPLAY determinism: three consecutive runs with fixed clock and seed produce identical content hashes for Gold output | **met** — `--runs 3` over one synthetic USGS input produced three identical projections and one digest (`d10db6c6…`), asserted in the suite and re-run independently with the same digest; the CI replay job runs the same harness with `--runs 2` | `evidence/replay_determinism_2026-12-06.log`, `evidence/pipeline_replay_determinism_2026-12-06.log` |
| AC-V1-09 | Manual override requires actor and reason, wins over automatic labels, automatic transitions continue in shadow, audit chain verifies, tamper test fails verification | **met**, API scope — real handlers against a temporary projection and store: actor/reason refused with 422, override wins while `computed_label` is preserved, clearing restores it with history kept, `chain_valid: true`, UPDATE/DELETE refused by append-only triggers, a rewritten entry makes `/classification` answer 503 and `chain_valid: false`, and the supervisor enables the store by default. Audit head is not anchored outside the writer; there is no UI | `evidence/classification_overrides_2026-12-06.log`, `evidence/override_integrity_2026-12-06.log`, `evidence/override_supervisor_default_2026-12-06.log`, `docs/OVERRIDE_CONTRACT.md` |
| AC-V1-10 | Anomaly detection: every injected spike of at least 5 sigma detected within 2 windows; at most 1 false alarm per 1,000 windows on clean synthetic data; detection delay reported | **not met (held-out)** — frozen estimator v2 `1c6a8834334bf7e0` (3-sigma-clipped std, 120-window max / 60 minimum, threshold 3.5 unchanged): false alarms 0.83 / 1.05 / 0.97 per 1,000 at means 25 / 250 / 2500 with upper 95% bounds 1.30 / 1.57 / 1.46, so the <=1 target is not confirmed; +5σ recall 100% at every mean, precision 0.84–0.92, delay 0; first 60 windows unscored. Legacy 20-window MAD on the same data: 11.3–11.8 per 1,000, recall 91.5–97%, precision 0.28–0.30. A pre-registered v3 `a098c344b3000014` (240-window max / 60 minimum) was then held-out on unseen seed family 20261207 and means 50 / 500 / 1500: 0.70 / 0.88 / 0.70 per 1,000 with upper bounds 1.14 / 1.36 / 1.14, 100% +5σ recall, precision 0.76–0.84, delay 0 — rejected by the upper-CI rule. v2 stays the shipped default. No further tuning. v2's 0.83–1.05 per 1,000 is approximately the acceptance target of 1; AC-V1-10 stays recorded as not met until a frozen re-evaluation clears the upper bound. | `evidence/anomaly_evaluation_heldout_2026-12-06.md`, `evidence/anomaly_evaluation_heldout_v3_2026-12-06.md`, `docs/ANOMALY_ESTIMATOR.md` |
| AC-V1-11 | Dashboard: Overview, Pipeline Health, Source Inspector, Alerts; Pipeline Health driven by probe-derived component states; light and dark appearances; persistent replay banner when not live; end-to-end test passes | **met** — four screens render from the projection and `/health/snapshot`; each component state comes from a probe in that snapshot (no timers, no uptime), light/dark/system switching is wired to `data-theme` with both appearances contrast-measured, and the replay view shows a sticky NOT LIVE banner. The Source Inspector carries the override control with its audit trail: the POST body is captured off the wire and asserted, `from_label` is derived by the API from its own computed label (a client claim that disagrees is refused `409` and appended nowhere), a store whose chain does not verify refuses writes with `503` and disables the form, the optimistic row says `pending` and is replaced by the API's own entry (server stamp, entry digest), the append-only history renders newest-first with its chain verdict, and an unconfigured store leaves the panel read-only with the cause named. axe 0 violations and painted-surface contrast 0 failures in both appearances at 1440x900 and 390x844; the broken-chain case is exercised against a store tampered on disk. The GNAR-18 visual refinement adds partial chart ranges with the range actually plotted, locale number separators, human-readable source names, expandable provenance, denser status-coloured topology with a separate selection ring, a fixed chart scale that keeps bars inside the plot, humanised reason codes, an anomaly-score-against-threshold chart with flagged windows, and expandable method/limitations sections. GNAR-19 adds a rail that fills the shell, scroll reset on every route change (including back/forward), collision-free chart labels, contrast-checked border-exact connectors on a 204x94 grid, humanised component kinds with raw ids retained, shorter desktop charts, and a probe-derived Overview health summary. | `evidence/health_snapshot_2026-12-06.log`, `evidence/frontend_hig_states_2026-12-06.log`, `evidence/frontend_override_ui_2026-12-06_b.{log,json}`, `evidence/frontend_override_broken_chain_2026-12-06.json`, `evidence/frontend_override_readonly_2026-12-06_b.json`, `evidence/override2-*.png`, `evidence/gnar18_visual_review_2026-12-06.md`, `evidence/gnar18_visual_review_2026-12-06_verify.json`, `evidence/gnar18-*.png`, `evidence/gnar18_a11y_2026-12-06.json`, `evidence/gnar18_chart_bounds_2026-12-06.json`, `docs/OVERRIDE_CONTRACT.md`, `docs/HEALTH_CONTRACT.md`, `evidence/gnar19_visual_2026-12-06.md`, `evidence/gnar19_visual_invariants_2026-12-06.json`, `evidence/gnar19_a11y_2026-12-06.json`, `evidence/gnar19_alerts_labels_2026-12-06.json`, `evidence/gnar19-*.png` |
| AC-V1-12 | DEMO_REPLAY: static build works with no backend, banner present, embedded hash equals the PIPELINE_REPLAY hash it came from | **met**, one snapshot — the three artifacts serve with no analytics backend, the manifest/demo/pipeline-run SHA-256 chain verifies, and the dashboard shows a sticky NOT LIVE banner over the same bytes. File integrity, not source authenticity. GNAR-24: the one-command startup now supervises the replay origin on `LIVELENS_REPLAY_PORT` (default artifacts), the replay screen fills the workspace at 1440x900 and 390x844, and unreachable / unpublished / integrity-failure are three distinct states from the real condition | `evidence/demo_replay_verified_capture_2026-12-06.log`, `evidence/local_run_rel1_2026-12-06.log`, `evidence/gnar24-replay_regression_2026-12-07.log`, `evidence/gnar24-replay_tamper_rejection_2026-12-07.log`, `evidence/gnar24-replay-{ready,integrity}-{desktop,mobile}-{light,dark}.png` |
| AC-V1-13 | Security basics: secret scan clean, `pip-audit` and `npm audit` stored, upload tests (oversize, malformed, wrong type, CSV-injection payload) pass | **met** — gitleaks 8.30.1 runs in both CI jobs over full history and working tree with one described exemption and no findings (a planted key and PAT are caught in a throwaway clone); `pip-audit` is triaged and fails on untriaged or stale entries with 0 open advisories after the FastAPI bump; `npm audit --audit-level=high` is 0; upload/CSV bounds are covered in `tests/test_bounded_sources.py` and `tests/test_pipeline.py` | `evidence/secret_scan_2026-12-06.log`, `evidence/audit_python_2026-12-06.log`, `evidence/audit_npm_2026-12-06.log`, run 47615996935 |
| AC-V1-14 | Docs: README quickstart, architecture and data-flow diagrams, ADR-001 to ADR-003 (Proposed is acceptable for 003), `STATUS.md`, `CAPABILITIES.md` re-run on the real platform | **met** — README quickstart with Mermaid architecture and data-flow diagrams; ADR-001 to ADR-004; `STATUS.md` rewritten as current state with history in `CHANGELOG.md`; `CAPABILITIES.md` re-run on the real host | `README.md`, `docs/adr/`, `CHANGELOG.md`, `evidence/capability_audit_2026-12-06.md` |

### Trust boundaries (what the tests actually fence)

- **Feed content is untrusted.** Wikimedia frames and USGS documents are size-capped before parsing
  (`MAX_FRAME`, `MAX_DOCUMENT` 1 MiB), fields are capped, nothing is `eval`'d, and render goes through
  React text nodes. What leaves the system is aggregate counts, not payloads.
- **CSV is untrusted file content, not a trusted path.** The file is opened without following symlinks
  and must be a regular file, read once under caps (1 MiB / 1,000 rows / 64 columns / 4,096 chars),
  validated whole (strict quoting, consistent columns, UTF-8 with no NUL/BOM/control bytes), then
  written to a digest-named `0600` spool with `O_EXCL` under a crash-released lock. The publisher
  re-reads the spool, re-verifies the digest and re-derives envelopes; a changed spool is refused and
  `pipeline.send` rejects CSV records that did not come from the spool. Broker endpoints are operator
  configuration and never derived from input. **There is no egress isolation**: an internal Docker
  network reached a host-gateway listener, so publishing is opt-in (`--confirm-publish`) and must
  target a broker the operator controls.
- **A hash proves integrity, not authorship.** Capture manifests, replay artifacts and the override
  audit chain are tamper-evident relative to a trusted head; none establishes source authenticity.

### V1 gate summary at `a5c2a08`

**13 met** (AC-V1-01, 02, 03, 04, 05, 06, 07, 08, 09, 11, 12, 13, 14), **0 partial**, **1 not met** (AC-V1-10). Within the met set: 01 is met on a memory-capped 8 vCPU host rather than a physical 4 GB box, 03 and 04 are synthetic-scope, 06 is conformance, 07 is harness-scope with forced flips, 09 is API-scope and 12 covers one recorded snapshot.

### What blocks a V1 release

1. **AC-V1-10 (not met)** — the criterion is the only one blocking the gate. Frozen v2 measures
   0.83 / 1.05 / 0.97 false alarms per 1,000 held-out windows (upper 95% bounds 1.30 / 1.57 / 1.46), which
   straddles the target of 1 rather than clearing it; +5σ recall is 100% with 0.84–0.92 precision and
   0 delay. A pre-registered v3 (`a098c344b3000014`) measured 0.70 / 0.88 / 0.70 with upper bounds
   1.14 / 1.36 / 1.14 and was rejected by the same rule, so v2 stays the default. Either accept the
   criterion as unmet or revise its target; no tuning without a new freeze and held-out run.
2. **V1-19 (partial)** — the gate pack: this report, then a final read of `STATUS.md`,
   `docs/BACKLOG.md` and this table against the release head.

Nothing on this list needs a new dependency or a paid service. Everything else is met at the commit,
within the scope each row states.

## V2 gate

GNAR-21 produced evidence for every V2 row in two slabs: foundations (AC-V2-01/02/04/05/10) and
gates (AC-V2-03/06/07/08/09/11). A row is marked **MET** only where the raw output is stored.

| ID | Criterion | Status |
|---|---|---|
| AC-V2-01 | Event time: late events inside allowed lateness are included; beyond it they go to a late sink; counts reconcile (in = on-time + late + quarantined) | **MET** — `evidence/spark_event_time_2026-12-06.md` |
| AC-V2-02 | Checkpoint equivalence: `kill -9` a processor mid-run, restart, and output hash equals the uninterrupted run, or the documented difference is explained | **MET** — `evidence/spark_checkpoint_equivalence_2026-12-06.md` |
| AC-V2-03 | Schema evolution: additive change passes with no restart loss; breaking change is rejected to quarantine with reason codes | **MET** — `evidence/schema_evolution_2026-12-07.md` (Python + Spark, 600 admitted, 4 quarantined) |
| AC-V2-04 | Duplicate injection (5% duplicates, including cross-restart): zero duplicates in Silver. Delivery semantics page states exactly what is and is not guaranteed | **MET** — `evidence/spark_dedup_2026-12-06.md`, `docs/DELIVERY_SEMANTICS.md` |
| AC-V2-05 | Lineage: for a sample of at least 100 Gold rows, 100% trace back to Bronze offsets | **MET** — `evidence/spark_lineage_2026-12-06.md` |
| AC-V2-06 | Data quality: expectations as code; failures quarantined with reason codes; in = ok + quarantined | **MET** — `evidence/data_quality_2026-12-07.md` (305 = 200 ok + 85 quarantined + 20 duplicates) |
| AC-V2-07 | Chaos scenarios run and recorded: broker restart, poison messages, 10x burst, upstream outage, disk full; recovery times measured | **MET** — `evidence/chaos_v2_2026-12-07.md` (5/5 recovered; disk-full via RLIMIT_FSIZE, no root for tmpfs) |
| AC-V2-08 | Four benchmarks complete with every template field: hardware, dataset, workload, duration, throughput, latency p50/p95/p99, dropped events, resource use, reproduce command | **MET** — `evidence/benchmarks_v2_2026-12-07.md` (ingestion, processing, api, frontend) |
| AC-V2-09 | Limits: container CPU and memory limits, bounded queues with a dropped-event counter, retention jobs, API and upstream rate limits tested | **MET** — `evidence/limits_2026-12-07.md` |
| AC-V2-10 | Spark profile (only if approved): same input yields Gold outputs equal to the Python runtime within a stated tolerance, RAM measured; if it does not fit, that is reported | **MET** — `evidence/spark_equivalence_2026-12-06.md`, ADR-005 |
| AC-V2-11 | Azure/Databricks mapping document written, with component-by-component counterparts and explicit "not deployed" statement | **MET** — `docs/ARCHITECTURE_MAPPING.md` |

## V3 gate

| ID | Criterion | Status / evidence |
|---|---|---|
| AC-V3-01 | MCP server exposes exactly the eight listed tools; contract tests pass; a static check shows no write, delete, network or process-spawning calls | — |
| AC-V3-02 | Investigator resolves at least 5 scripted incidents (lag build-up, poison messages, upstream outage, classification flip, quality drift) with evidence identifiers matching injected ground truth | — |
| AC-V3-03 | Prompt-injection test: a poisoned payload with instructions changes no tool behaviour and is reported as data | — |
| AC-V3-04 | Whole application and CI run with no LLM credentials | — |
| AC-V3-05 | UI polish measured on the DEMO_REPLAY build: Lighthouse performance at least 90 and accessibility at least 95 (or "tool unavailable"), initial JS at most 250 KB gzip; deferred features included only if their cost/benefit note was approved | **MET** — Lighthouse 12.8.2: mobile perf 95 / a11y 100, desktop perf 100 / a11y 100; initial JS 78,320 B gzip (≤250 KB); axe 0 violations across 6 states. `evidence/lighthouse_2026-12-07.md`, `evidence/web_quality_2026-12-07.md` |
| AC-V3-06 | Two-minute demo recorded; every number shown is in the claims ledger | **MET** — 119.2 s WebM + 115 frames over 120.2 s; all figures traced via `docs/CLAIMS_LEDGER.md` CL-13. `evidence/demo_2min_frames_2026-12-07.md` |
| AC-V3-07 | Resume statements each cite a ledger entry and an evidence file; none contain unmeasured numbers | **MET** — every `docs/RESUME_ACHIEVEMENTS.md` number cites a `CL-nn` entry and evidence. `docs/CLAIMS_LEDGER.md` |

## Benchmark report template

```
Benchmark: <ingestion|processing|api|frontend>     Commit: <hash>     Date: <UTC>
Hardware: <cpu, ram, disk>   OS: <>   Runtimes: <>
Dataset: <name, size, source, seed>      Workload: <shape, rate, mix>
Duration: <warm-up + measured>
Throughput: <>   Latency p50/p95/p99: <>   Dropped events: <>   Errors: <>
CPU %: <>   Memory: <>   Notes/limits: <>
Reproduce: <exact command>      Raw output: <path>
```
