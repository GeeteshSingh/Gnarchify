# Acceptance criteria

A criterion passes only with a stored command, its real output, and the commit hash it ran on. "Not run" is an allowed, honest status; it blocks the gate.

## V1 gate

Status values are **met**, **partial** and **not met**; every one is read at `51ef1cd` (main
`c77423d` plus the release-docs commits), and "met" always means "met within the stated scope", never
"proven in production".

| ID | Criterion | Status (2026-12-06) | Evidence |
|---|---|---|---|
| AC-V1-01 | Fresh clone, one documented command brings up the stack and the dashboard in under 10 minutes on a 4 GB machine | **partial** — one command (`scripts/local_up.py`) starts broker, consumer and API in an isolated project and the read-only API answered; the dashboard is a second command, and no fresh-clone run on a 4 GB machine with a timed budget exists. Fresh clone now measured on the 8 vCPU / 15.4 GiB host: venv from requirements, isolated broker + consumer + API and `/health` 200 in 55 s from clone with `LIVELENS_SOURCE=none` (57 s re-verified at the merged head `8b4bd91`), checkout left clean — the 4 GB budget and the dashboard are still unmeasured | `evidence/local_run_rel1_2026-12-06.log`, `evidence/fresh_clone_2026-12-06.log` |
| AC-V1-02 | All unit and integration tests pass in CI, output stored | **not met** — `.github/workflows/ci.yml` exists and every one of its steps passes on the 2026-12-06 host (184 Python tests, 5 skipped without a broker; 13 frontend tests; design checks; both audits), but the workflow has never run on GitHub Actions and the 5 broker-guarded tests are skipped there, so no CI run artifact exists yet | `evidence/ci_local_run_2026-12-06.log` |
| AC-V1-03 | Detector, held-out synthetic suite: strict accuracy at least 0.95, macro-F1 at least 0.90, no class recall below 0.85; confusion matrix, per-class precision and recall, classification latency, flap count and change-detection delay published | **met**, synthetic only — 1.000 strict/lenient, all recalls 1.000, latency, flaps and change detection published; the suite is easy by its own admission | `evidence/detector_eval_heldout.md`, `docs/DETECTOR_EVAL.md` |
| AC-V1-04 | Detector stress map published and every degraded region listed as a known limit | **met**, synthetic — seven sweeps published; degraded regions now listed in the README's known limitations | `evidence/stress_sweep.md` |
| AC-V1-05 | Calibration: reported with reliability table; claimed only if held-out has at least 10 strict errors, otherwise stated as "not demonstrated" | **met** — zero strict errors, so calibration is explicitly "not demonstrated" | `evidence/detector_eval_heldout.md` |
| AC-V1-06 | Real-feed validation: at least 3 recorded real traces per source type, labelled by a written rule committed before scoring; confusion matrix published even if poor | **not met** — V1-09 open; no hand-labelled real traces | — |
| AC-V1-07 | Label-flip invariant: with at least 20 forced label flips during a 10,000-event replay, Bronze count equals input count, Silver has zero duplicate `event_id`, and each source keeps exactly one adapter connection | **met within the harness scope** — 10,000 events through the real SSE adapter (local server), real broker and one consumer group with 21 audited forced label changes: 10,000 sent = consumed = inserted = Bronze watermark = distinct Silver `event_id`; 0 duplicates; exactly 1 adapter connection; 1 assignment, 0 revokes. The flips are forced overrides and the events are synthetic; no live-feed or auto-classification claim | `evidence/label_flip_invariants_10k_2026-12-06.log` |
| AC-V1-08 | PIPELINE_REPLAY determinism: three consecutive runs with fixed clock and seed produce identical content hashes for Gold output | **not met** — no three-hash determinism run; artifact hashes verify produced files, not pipeline determinism | `evidence/demo_replay_verified_capture_2026-12-06.log` (integrity only) |
| AC-V1-09 | Manual override requires actor and reason, wins over automatic labels, automatic transitions continue in shadow, audit chain verifies, tamper test fails verification | **partial** — every unit behaviour passes; not wired into a running pipeline and the audit head is not externally anchored | `tests/test_detect.py` |
| AC-V1-10 | Anomaly detection: every injected spike of at least 5 sigma detected within 2 windows; at most 1 false alarm per 1,000 windows on clean synthetic data; detection delay reported | **not met (held-out)** — frozen estimator v2 `1c6a8834334bf7e0` (3-sigma-clipped std, 120-window max / 60 minimum, threshold 3.5 unchanged): false alarms 0.83 / 1.05 / 0.97 per 1,000 at means 25 / 250 / 2500 with upper 95% bounds 1.30 / 1.57 / 1.46, so the <=1 target is not confirmed; +5σ recall 100% at every mean, precision 0.84–0.92, delay 0; first 60 windows unscored. Legacy 20-window MAD on the same data: 11.3–11.8 per 1,000, recall 91.5–97%, precision 0.28–0.30. No further tuning | `evidence/anomaly_evaluation_heldout_2026-12-06.md`, `docs/ANOMALY_ESTIMATOR.md` |
| AC-V1-11 | Dashboard: Overview, Source Inspector (label, evidence, confidence, override with audit trail), Alerts; persistent replay banner when not live; end-to-end test passes, or "browser automation unavailable" with the manual script and screenshots | **partial** — all three screens and a sticky `DEMO REPLAY · HISTORICAL · NOT LIVE` banner pass the e2e script at 1440x900 and 320x800 with zero axe violations; the override-with-audit-trail UI is not implemented | `evidence/local_run_rel1_2026-12-06.log`, `evidence/local_run_rel1_mobile_2026-12-06.png` |
| AC-V1-12 | DEMO_REPLAY: static build works with no backend, banner present, embedded hash equals the PIPELINE_REPLAY hash it came from | **met**, one snapshot — the three artifacts serve with no backend, the manifest/demo/pipeline-run SHA-256 chain verifies, and the dashboard shows a sticky NOT LIVE banner while the same bytes are loaded; this is file integrity, not source authenticity | `evidence/demo_replay_verified_capture_2026-12-06.log`, `evidence/local_run_rel1_2026-12-06.log` |
| AC-V1-13 | Security basics: secret scan clean, `pip-audit` and `npm audit` stored, upload tests (oversize, malformed, wrong type, CSV-injection payload) pass | **partial** — `npm audit` clean, upload/CSV bounds tested; no stored `pip-audit`, no stored secret scan | `evidence/frontend_final_contract_2026-12-06.log`, `tests/test_bounded_sources.py` |
| AC-V1-14 | Docs: README quickstart, architecture and data-flow diagrams, ADR-001 to ADR-003 (Proposed is acceptable for 003), `STATUS.md`, `CAPABILITIES.md` re-run on the real platform | **met** — README quickstart and the Mermaid architecture and data-flow diagrams; ADR-001/002/003 present; `CAPABILITIES.md` re-run on the real host | `README.md`, `docs/adr/`, `docs/CAPABILITIES.md`, `evidence/capability_audit_2026-12-06.md` |

Gate summary at `51ef1cd`: **3 met, 2 met within a synthetic scope, 4 partial, 5 not met.** The gate is
blocked on CI (V1-18), real-feed validation (V1-09), the label-flip invariant (V1-14), the determinism
run (V1-08), the anomaly evaluation (V1-10) and a fresh-clone timed start on a 4 GB machine (V1-19).

## V2 gate

| ID | Criterion |
|---|---|
| AC-V2-01 | Event time: late events inside allowed lateness are included; beyond it they go to a late sink; counts reconcile (in = on-time + late + quarantined) |
| AC-V2-02 | Checkpoint equivalence: `kill -9` a processor mid-run, restart, and output hash equals the uninterrupted run, or the documented difference is explained |
| AC-V2-03 | Schema evolution: additive change passes with no restart loss; breaking change is rejected to quarantine with reason codes |
| AC-V2-04 | Duplicate injection (5% duplicates, including cross-restart): zero duplicates in Silver. Delivery semantics page states exactly what is and is not guaranteed |
| AC-V2-05 | Lineage: for a sample of at least 100 Gold rows, 100% trace back to Bronze offsets |
| AC-V2-06 | Data quality: expectations as code; failures quarantined with reason codes; in = ok + quarantined |
| AC-V2-07 | Chaos scenarios run and recorded: broker restart, poison messages, 10x burst, upstream outage, disk full; recovery times measured |
| AC-V2-08 | Four benchmarks complete with every template field: hardware, dataset, workload, duration, throughput, latency p50/p95/p99, dropped events, resource use, reproduce command |
| AC-V2-09 | Limits: container CPU and memory limits, bounded queues with a dropped-event counter, retention jobs, API and upstream rate limits tested |
| AC-V2-10 | Spark profile (only if approved): same input yields Gold outputs equal to the Python runtime within a stated tolerance, RAM measured; if it does not fit, that is reported |
| AC-V2-11 | Azure/Databricks mapping document written, with component-by-component counterparts and explicit "not deployed" statement |

## V3 gate

| ID | Criterion |
|---|---|
| AC-V3-01 | MCP server exposes exactly the eight listed tools; contract tests pass; a static check shows no write, delete, network or process-spawning calls |
| AC-V3-02 | Investigator resolves at least 5 scripted incidents (lag build-up, poison messages, upstream outage, classification flip, quality drift) with evidence identifiers matching injected ground truth |
| AC-V3-03 | Prompt-injection test: a poisoned payload with instructions changes no tool behaviour and is reported as data |
| AC-V3-04 | Whole application and CI run with no LLM credentials |
| AC-V3-05 | UI polish measured on the DEMO_REPLAY build: Lighthouse performance at least 90 and accessibility at least 95 (or "tool unavailable"), initial JS at most 250 KB gzip; deferred features included only if their cost/benefit note was approved |
| AC-V3-06 | Two-minute demo recorded; every number shown is in the claims ledger |
| AC-V3-07 | Resume statements each cite a ledger entry and an evidence file; none contain unmeasured numbers |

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
