# Acceptance criteria

A criterion passes only with a stored command, its real output, and the commit hash it ran on. "Not run" is an allowed, honest status; it blocks the gate.

## V1 gate

Status values are **met**, **partial** and **not met**. Every row is read at `main` `2a671db`
(CI run [47612879291](https://github.com/GeeteshSingh/Gnarchify/actions/runs/47612879291), both jobs
green). "Met" always means met within the stated scope, never "proven in production".

| ID | Criterion | Status (2026-12-06) | Evidence |
|---|---|---|---|
| AC-V1-01 | Fresh clone, one documented command brings up the stack and the dashboard in under 10 minutes on a 4 GB machine | **met in scope — one command** — from a fresh clone, one `scripts/local_up.py` invocation started broker, consumer, API and dashboard (Vite as a supervised child) and answered `/health/snapshot` after 29 s with the dashboard at HTTP 200 after 33 s; teardown took the whole run down and the container and volume were removed. Under a hard 4 GiB cap (`systemd` scope `MemoryMax=4G`, swap disabled, broker capped at 1024 MiB) the same single command answered `/health` in 19 s, the dashboard 5 s later, 81 s end to end, **peak 654 MiB of 4096** (326 MiB whole command tree + 328 MiB broker). Remaining limitation: the host is 8 vCPU / 15.4 GiB, so this is a memory-bounded run, not a physical 4 GB box | `evidence/one_command_dashboard_check_2026-12-06_b.log`, `evidence/4gb_start_2026-12-06_b.log` |
| AC-V1-02 | All unit and integration tests pass in CI, output stored | **met**, with a stated scope — GitHub Actions run 47612879291 on `2a671db` is green: job `verify` (Python suite, design/a11y checks, triaged `pip-audit`, `npm ci`/`test`/`build`/`audit`) and job `replay` (PIPELINE_REPLAY against a real KRaft broker). 210 Python tests and 15 frontend tests pass in that run; the 5 `LIVELENS_TEST_KAFKA` tests are **skipped** in `verify` by design, and the broker path is the replay job | `evidence/ci_github_run_2026-12-06.log`, `evidence/ci_final_state_2026-12-06_c.log` |
| AC-V1-03 | Detector, held-out synthetic suite: strict accuracy at least 0.95, macro-F1 at least 0.90, no class recall below 0.85; confusion matrix, per-class precision and recall, classification latency, flap count and change-detection delay published | **met**, synthetic only — 1.000 strict/lenient, all recalls 1.000, latency, flaps and change detection published. The suite is easy by its own admission | `evidence/detector_eval_heldout.md`, `docs/DETECTOR_EVAL.md` |
| AC-V1-04 | Detector stress map published and every degraded region listed as a known limit | **met**, synthetic — seven sweeps published; degraded regions listed in the README's known limitations | `evidence/stress_sweep.md` |
| AC-V1-05 | Calibration: reported with reliability table; claimed only if held-out has at least 10 strict errors, otherwise stated as "not demonstrated" | **met** — zero strict errors, so calibration is explicitly "not demonstrated" | `evidence/detector_eval_heldout.md` |
| AC-V1-06 | Real-feed validation: at least 3 recorded real traces per source type, labelled by a written rule committed before scoring; confusion matrix published even if poor | **met as conformance, not accuracy** — three captures (Wikimedia SSE 33,922 arrivals; USGS GeoJSON 24 polls at 60 s with one recorded reset; three bounded CSV bodies), labels committed before scoring, the frozen detector agrees 9/9. The labels come from the same written rule and cut-offs as the detector, so this is consistency on real timing, not independent ground truth | `evidence/real_feed_classification_2026-12-06.md`, `evidence/captures/`, `docs/REAL_FEED_VALIDATION.md` |
| AC-V1-07 | Label-flip invariant: with at least 20 forced label flips during a 10,000-event replay, Bronze count equals input count, Silver has zero duplicate `event_id`, and each source keeps exactly one adapter connection | **met within the harness scope** — 10,000 events through the real SSE adapter (local server), real broker and one consumer group with 21 audited forced label changes: 10,000 sent = consumed = inserted = Bronze watermark = distinct Silver `event_id`; 0 duplicates; exactly 1 adapter connection; 1 assignment, 0 revokes. The flips are forced overrides and the events are synthetic; no live-feed or auto-classification claim | `evidence/label_flip_invariants_10k_2026-12-06.log` |
| AC-V1-08 | PIPELINE_REPLAY determinism: three consecutive runs with fixed clock and seed produce identical content hashes for Gold output | **met** — `--runs 3` over the same synthetic USGS input produced three identical projections and one digest (`d10db6c6…`), asserted in the suite and re-run independently at `2a671db` with the same digest. Scope: the input is synthetic and the harness pins event time, not a live feed | `evidence/replay_determinism_2026-12-06.log`, `evidence/pipeline_replay_determinism_2026-12-06.log` |
| AC-V1-09 | Manual override requires actor and reason, wins over automatic labels, automatic transitions continue in shadow, audit chain verifies, tamper test fails verification | **partial** — actor/reason validation, precedence, shadowed automatic transitions, hash-chain verification and the tamper test all pass as unit behaviour; the override is not wired into a running pipeline and the audit head is not anchored outside the writer | `tests/test_detect.py` |
| AC-V1-10 | Anomaly detection: every injected spike of at least 5 sigma detected within 2 windows; at most 1 false alarm per 1,000 windows on clean synthetic data; detection delay reported | **not met (held-out)** — frozen estimator v2 `1c6a8834334bf7e0` (3-sigma-clipped std, 120-window max / 60 minimum, threshold 3.5 unchanged): false alarms 0.83 / 1.05 / 0.97 per 1,000 at means 25 / 250 / 2500 with upper 95% bounds 1.30 / 1.57 / 1.46, so the <=1 target is not confirmed; +5σ recall 100% at every mean, precision 0.84–0.92, delay 0; first 60 windows unscored. Legacy 20-window MAD on the same data: 11.3–11.8 per 1,000, recall 91.5–97%, precision 0.28–0.30. No further tuning | `evidence/anomaly_evaluation_heldout_2026-12-06.md`, `docs/ANOMALY_ESTIMATOR.md` |
| AC-V1-11 | Dashboard: Overview, Pipeline Health, Source Inspector, Alerts; Pipeline Health driven by probe-derived component states; light and dark appearances; persistent replay banner when not live; end-to-end test passes | **partial** — four screens render from the projection and `/health/snapshot`; each component state comes from a probe in that snapshot (no timers, no uptime), light/dark/system switching is wired to `data-theme` with both appearances contrast-measured, and the replay view shows a sticky NOT LIVE banner. Missing: the override-with-audit-trail UI | `evidence/health_snapshot_2026-12-06.log`, `evidence/frontend_hig_states_2026-12-06.log`, `evidence/hig-{light,dark}-1440x900-*.png`, `evidence/local_run_rel1_2026-12-06.log`, `docs/HEALTH_CONTRACT.md` |
| AC-V1-12 | DEMO_REPLAY: static build works with no backend, banner present, embedded hash equals the PIPELINE_REPLAY hash it came from | **met**, one snapshot — the three artifacts serve with no analytics backend, the manifest/demo/pipeline-run SHA-256 chain verifies, and the dashboard shows a sticky NOT LIVE banner over the same bytes. File integrity, not source authenticity | `evidence/demo_replay_verified_capture_2026-12-06.log`, `evidence/local_run_rel1_2026-12-06.log` |
| AC-V1-13 | Security basics: secret scan clean, `pip-audit` and `npm audit` stored, upload tests (oversize, malformed, wrong type, CSV-injection payload) pass | **partial** — `pip-audit` runs in CI with a written triage file that fails on any untriaged or stale advisory, `npm audit --audit-level=high` passes, and the upload/CSV bounds are exercised in `tests/test_bounded_sources.py` and `tests/test_pipeline.py` (FIFO/symlink/partial-failure/ownership/spool-only checks, 24 and 29 tests respectively). No secret scan exists in CI or locally | `evidence/audit_python_2026-12-06.log`, `evidence/audit_npm_2026-12-06.log`, `.github/audit/pip-audit-triage.txt` |
| AC-V1-14 | Docs: README quickstart, architecture and data-flow diagrams, ADR-001 to ADR-003 (Proposed is acceptable for 003), `STATUS.md`, `CAPABILITIES.md` re-run on the real platform | **met** — README quickstart and Mermaid architecture/data-flow diagrams; ADR-001 to ADR-004 present (ADR-004 records the approved two-appearance change); `CAPABILITIES.md` re-run on the real host | `README.md`, `docs/adr/`, `docs/CAPABILITIES.md`, `evidence/capability_audit_2026-12-06.md` |

### Trust boundaries (what the tests actually fence)

- **Feed content is untrusted.** Wikimedia frames and USGS documents are size-capped before parsing
  (`MAX_FRAME`, `MAX_DOCUMENT` 1 MiB), fields are capped, nothing is `eval`'d, and render goes through
  React text nodes. Output that leaves the system is aggregate counts, not payloads.
- **CSV is untrusted file content, not a trusted path.** A file is opened without following symlinks
  and must be a regular file, read once under caps (1 MiB / 1,000 rows / 64 columns / 4,096 chars),
  validated whole (strict quoting, consistent columns, UTF-8 with no NUL/BOM/control bytes), then
  written to a digest-named `0600` spool with `O_EXCL` and a crash-released lock. The publisher
  re-reads the spool, re-verifies the digest and re-derives envelopes; a changed spool is refused and
  `pipeline.send` rejects CSV records that did not come from the spool. Broker endpoints are operator
  configuration and are never derived from input. **There is no egress isolation**: an internal
  Docker network reached a host-gateway listener, so publishing is opt-in (`--confirm-publish`) and
  must target a broker the operator controls.
- **A hash proves integrity, not authorship.** Capture manifests, replay artifacts and the audit
  chain are tamper-evident relative to a trusted head; none establishes source authenticity.

### V1 gate summary (this branch)

**10 met** (AC-V1-01, 02, 03, 04, 05, 06, 07, 08, 12, 14 — 01 is met on a memory-capped 8 vCPU host
rather than a physical 4 GB box, 03/04 are synthetic-scope, 06/07 are conformance/harness-scope),
**3 partial** (AC-V1-09, 11, 13), **1 not met** (AC-V1-10).

### What blocks a V1 release

Ordered by how much evidence is missing:

1. **AC-V1-10 (not met).** The anomaly evaluation now exists: the frozen estimator v2 measured
   0.83–1.05 false alarms per 1,000 held-out windows (upper confidence bounds 1.30–1.57) with 100%
   +5σ recall and 0 delay. The <=1 target is not confirmed. Accept the criterion as not met or revise
   it; do not tune again without a new freeze and held-out run.
2. **AC-V1-09 (partial).** The override exists as detector behaviour only; it must be wired into a
   running pipeline with an audit head anchored outside the writer before the tamper claim holds.
3. **AC-V1-11 (partial).** The override-with-audit-trail UI is the one missing screen behaviour.
4. **AC-V1-13 (partial).** No secret scan anywhere; the two dependency audits are stored and gated.
5. **AC-V1-01 (partial).** The timed fresh clone runs at 57 s on an 8 vCPU/15.4 GiB host and covers
   the stack, not the dashboard; the 4 GB machine the criterion names has never been tried.
6. **V1-19 (partial).** The gate pack: the 4 GB timed run above, an independent pass over the
   evidence index, and a final read of `docs/BACKLOG.md` against this table (`STATUS.md`, `BACKLOG.md`
   and this table are reconciled at this branch's head).

Item 1 is a measured criterion that remains not met; item 5 is a measurement, not a feature. Items
2–4 are small wiring or tooling tasks. Nothing on this list requires a new dependency or a paid
service.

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
