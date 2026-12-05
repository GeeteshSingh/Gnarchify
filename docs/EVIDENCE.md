# Evidence index and claims ledger

Everything below was produced by a command run in this repository. Two hosts are involved and are named per row:

- **2026-12-05, sandbox** — 1 vCPU, ~4 GB, Python 3.12.3, no network, no Docker. All detector evidence predates the
  move and keeps its original numbers; it is not re-run or restated.
- **2026-12-06, real platform** — `opstree-Latitude-3410`, 8 vCPU, 15.7 GiB RAM, Python 3.12.3, Node 22, Java 21,
  Docker 29.1.3, open network, GitHub access (`docs/CAPABILITIES.md`). Infrastructure and source evidence below is from
  this host.

## Reproduce

```
bash scripts/capability_audit.sh                   # V1-00, output in evidence/capability_audit_2026-12-06.md
docker compose up -d                               # V1-05/V1-07 broker + registry
~/.capy/work/venvs/gnar4/bin/python scripts/roundtrip_demo.py --input capture.jsonl   # V1-07 round trip
python3 -m unittest discover -s tests -v          # 21 tests
python3 scripts/evaluate_detector.py --split dev
python3 scripts/evaluate_detector.py --split heldout   # logged in evidence/heldout_runs.log
python3 scripts/stress_detector.py
python3 scripts/bench_detector.py
```

## Evidence files

| File | What it shows | Status |
|---|---|---|
| `evidence/dev_runs.log` | Four dev-split runs while tuning (run 1 logged retroactively; logging was added after it) | real |
| `evidence/heldout_runs.log` | One held-out run, config `b8fb072880a5cc1c`, after the config was frozen | real |
| `evidence/detector_eval_dev.md` / `.json` | Dev result, calibrator fitted here (in-sample, so its ECE is not evidence) | real |
| `evidence/detector_eval_heldout.md` / `.json` | Held-out: 100 traces, 104 scored samples, 419,730 events | real, synthetic |
| `evidence/stress_sweep.md` | Where the detector degrades (7 one-parameter sweeps, 8 seeds each) | real, synthetic |
| `evidence/bench_detector.md` | Detector-only throughput | real, **not a pipeline benchmark** |
| `evidence/calibrator.json` | Isotonic calibrator fitted on dev | real |
| `evidence/capability_audit_2026-12-06.md` | V1-00: every capability probe with command and raw output, on the real platform | real (2026-12-06 host) |
| `docs/contracts/bronze_envelope.schema.json` | V1-10: machine-readable Bronze envelope; every one of the 234 round-trip records validated against it | real (validated in the round trip) |
| `evidence/compose_roundtrip_2026-12-06.md` | V1-05/V1-07: clean boot, real produce/consume round trip, offset and commit behaviour, broker/registry state, idle and load RAM | real (2026-12-06 host) |
| `evidence/data_sources_2026-12-06.md` | V1-06: live HTTP status, headers, timings, payload schemas, licence/terms excerpts for Wikimedia SSE, USGS GeoJSON and USGS CSV, plus the measured 45 s event rate | real (2026-12-06 host) |

## What the numbers say, read honestly

- Held-out strict accuracy 1.000 on 104 samples (32 STREAMING, 40 MICRO_BATCH, 12 BATCH, 20 UNKNOWN). **This is a warning about the fixtures, not a result.** The author wrote the generators and the detector; ground truth is by construction. The stress sweep is the more informative artefact.
- Dev iterations: 4 runs (strict 0.976, 0.976, 0.927, 1.000). The held-out suite was run once, after freezing.
- Calibration: raw ECE on held-out 0.316 (confidence is under-confident, mostly because UNKNOWN is fixed at 0.5 and is always right here). After isotonic calibration ECE is 0.000, which is trivial because there were zero errors. **Calibration is not demonstrated.**
- Latency (data time until the correct label is committed and stays), held-out medians: STREAMING 19.4 s, MICRO_BATCH 168.7 s, BATCH 11,765.9 s (p90 36,309 s; BATCH needs at least 6 periods). Runtime-change delays 115 to 130 s.
- Excess label flaps per trace: mean 0.390, max 6 (warm-up transitions included).
- Detector-only throughput: about 328,600 events/s (Poisson) and 322,100 events/s (micro-batch) single thread; `evaluate()` 2.7 to 6.9 microseconds per call; peak RSS 64 MiB including generated arrays. No dropped events (counted).

## Claims ledger

Allowed today (each tied to a file):

| Claim | Evidence |
|---|---|
| "Designed a deterministic classifier that labels sources STREAMING, MICRO_BATCH, BATCH or UNKNOWN from arrival timing alone, with transport detection kept separate" | `src/livelens/detect/`, signature test |
| "Evaluated it on separate dev and held-out synthetic suites (104 held-out scenarios) with a published confusion matrix, per-class precision and recall, latency and a boundary stress map that lists its failure regions" | `evidence/detector_eval_heldout.md`, `evidence/stress_sweep.md` |
| "Implemented auditable manual overrides with a hash-chained audit log and hysteresis against label flapping" | `tests/test_detect.py` |
| "Detector sustains roughly 320k events/s per core in isolation (Python, in-process)" | `evidence/bench_detector.md`; must be labelled detector-only |
| "Froze a Bronze envelope contract with deterministic per-source event identity, byte-exact payload retention, per-source personal-data minimisation, closed quarantine/DLQ reason codes and an at-least-once-only delivery statement, backed by a JSON Schema that 234 real records validate against" | `docs/contracts/bronze_envelope.md`, `docs/contracts/bronze_envelope.schema.json`, `evidence/compose_roundtrip_2026-12-06.md` |
| "Stood up a two-container Kafka + registry stack that boots from empty volumes on a laptop and round-trips real feed records with measured at-least-once delivery (crash before commit re-delivers, commit after sink write, restart after commit re-delivers nothing)" | `evidence/compose_roundtrip_2026-12-06.md`, `scripts/roundtrip_demo.py` |
| "Chose and measured a zero-cost, all-Apache-2.0 broker + schema-registry stack (Kafka 4.4.0 KRaft + Apicurio 3.3.6) inside a 6 GiB budget: ~0.61 GiB idle, 0.75 GiB at 500 events/s, both images digest-pinned, licences verified from the image and the tagged source" | `docs/adr/ADR-001-broker-and-registry.md`, `evidence/compose_roundtrip_2026-12-06.md` |
| "Verified the Wikimedia RecentChanges SSE stream and the USGS GeoJSON/CSV feeds against their published terms — content licence, attribution, User-Agent policy, cache and rate guidance, payload schema and personal-data fields — and measured the live Wikimedia stream at 40.6 events/s (1,828 events in 45.1 s)" | `evidence/data_sources_2026-12-06.md`, `docs/DATA_SOURCES.md` |

**Not allowed yet:** any accuracy figure for real feeds; "production-ready"; "exactly-once" or "effectively-once" (no pipeline exists yet); any Kafka, Spark, latency or throughput number for the pipeline; "AI-assisted" anything; "tested in CI" (no CI has run); independent review.

## Not run (and why)

- Pipeline invariant test (V1-14), PIPELINE_REPLAY (V1-15), adapters (V1-08), Silver/Gold (V1-11/V1-12), API (V1-13),
  dashboard (V1-16): not built yet.
- CI (V1-18): no workflow exists; nothing has run on GitHub Actions.
- `pip-audit` / `npm audit`, secret scan: not installed yet (V1-18).
- Browser-driven UI tests: headless Chrome works on this host (see the capability audit), but there is no UI to drive.
- A real-feed *pipeline* run (source → Bronze → Silver → Gold): the broker round trip in
  `evidence/compose_roundtrip_2026-12-06.md` moves real feed records through Kafka, but downstream layers do not exist
  yet, so no end-to-end pipeline claim is made.
