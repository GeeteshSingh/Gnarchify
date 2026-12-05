# Acceptance criteria

A criterion passes only with a stored command, its real output, and the commit hash it ran on. "Not run" is an allowed, honest status; it blocks the gate.

## V1 gate

| ID | Criterion | Evidence |
|---|---|---|
| AC-V1-01 | Fresh clone, one documented command brings up the stack and the dashboard in under 10 minutes on a 4 GB machine | timed log, clean machine or clean container |
| AC-V1-02 | All unit and integration tests pass in CI, output stored | CI log |
| AC-V1-03 | Detector, held-out synthetic suite: strict accuracy at least 0.95, macro-F1 at least 0.90, no class recall below 0.85; confusion matrix, per-class precision and recall, classification latency, flap count and change-detection delay published | `evidence/detector_eval_heldout.md` |
| AC-V1-04 | Detector stress map published and every degraded region listed as a known limit | `evidence/stress_sweep.md` |
| AC-V1-05 | Calibration: reported with reliability table; claimed only if held-out has at least 10 strict errors, otherwise stated as "not demonstrated" | eval report |
| AC-V1-06 | Real-feed validation: at least 3 recorded real traces per source type, labelled by a written rule committed before scoring; confusion matrix published even if poor | `evidence/real_feed_validation.md` |
| AC-V1-07 | Label-flip invariant: with at least 20 forced label flips during a 10,000-event replay, Bronze count equals input count, Silver has zero duplicate `event_id`, and each source keeps exactly one adapter connection | test log |
| AC-V1-08 | PIPELINE_REPLAY determinism: three consecutive runs with fixed clock and seed produce identical content hashes for Gold output | three hashes |
| AC-V1-09 | Manual override requires actor and reason, wins over automatic labels, automatic transitions continue in shadow, audit chain verifies, tamper test fails verification | unit tests (already passing) plus pipeline test |
| AC-V1-10 | Anomaly detection: every injected spike of at least 5 sigma detected within 2 windows; at most 1 false alarm per 1,000 windows on clean synthetic data; detection delay reported | eval report |
| AC-V1-11 | Dashboard: Overview, Source Inspector (label, evidence, confidence, override with audit trail), Alerts; persistent replay banner when not live; end-to-end test passes, or "browser automation unavailable" with the manual script and screenshots | test log |
| AC-V1-12 | DEMO_REPLAY: static build works with no backend, banner present, embedded hash equals the PIPELINE_REPLAY hash it came from | hash comparison |
| AC-V1-13 | Security basics: secret scan clean, `pip-audit` and `npm audit` stored, upload tests (oversize, malformed, wrong type, CSV-injection payload) pass | logs |
| AC-V1-14 | Docs: README quickstart, architecture and data-flow diagrams, ADR-001 to ADR-003 (Proposed is acceptable for 003), `STATUS.md`, `CAPABILITIES.md` re-run on the real platform | files |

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
