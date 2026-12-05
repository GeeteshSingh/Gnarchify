# Evidence index and claims ledger

Everything below was produced by commands run in this repository on the host described in `docs/CAPABILITIES.md` (1 vCPU, ~4 GB, Python 3.12.3, no network, no Docker).

## Reproduce

```
python3 -m unittest discover -s tests -v          # 47 tests
python3 scripts/evaluate_detector.py --split dev
python3 scripts/evaluate_detector.py --split heldout   # logged in evidence/heldout_runs.log
python3 scripts/stress_detector.py
python3 scripts/bench_detector.py
python3 scripts/evaluate_adversarial.py --date 2026-12-06   # refuses to run if the config hash moved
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
| `evidence/skill_pin_2026-12-06.md` | Skill vetting: remote-head pins, licence files as read, offline run of ui-ux-pro-max `search.py` and its pytest suite, impeccable launcher audit | real |
| `evidence/skill_pin_2026-12-06.json` | sha256 of every installed skill file plus a tree hash per skill | real |
| `evidence/detector_adversarial_2026-12-06.md` / `.json` | Adversarial round: 27 independently authored fixtures, 8 categories, frozen config, per-category UNKNOWN rates, confusion matrix, perturbation stability, boundary margin audit | real, synthetic |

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
| "Scored the frozen detector against 27 adversarial fixtures written by a different author from a pre-committed labelling rule covering periodic-but-event-driven streams, irregular micro-batches, overlapping redelivery, sparse and idle streams, runtime behaviour changes, duplicates and delays, and three transports; published per-category results and UNKNOWN rates" | `evidence/detector_adversarial_2026-12-06.md`, `docs/DETECTOR_EVAL.md` |
| "Showed the workload classifier gives identical decisions for one arrival pattern delivered by SSE, HTTP poll and file tail" | `tests/test_detector_adversarial.py`, `evidence/detector_adversarial_2026-12-06.md` |

**Not allowed yet:** any adversarial-round accuracy figure presented as evidence of generalisation (the rule and the detector share their cut-offs; the fixtures sit inside the decision regions -- see `docs/DETECTOR_EVAL.md` section 7); any accuracy figure for real feeds; "production-ready"; "exactly-once" or "effectively-once" (no pipeline exists yet); any Kafka, Spark, latency or throughput number for the pipeline; "AI-assisted" anything; "tested in CI" (no CI has run); independent review.

## Adversarial round (GNAR-5, 2026-12-06)

- 27 fixtures in 8 categories, authored by a separate agent from `docs/DETECTOR_LABELLING_RULE.md` (written and committed before any fixture). Frozen config `b8fb072880a5cc1c`, no threshold changed, no calibrator fitted.
- Strict accuracy 1.000 on 30 samples, no confusion between labels, 10 `UNKNOWN`s all correct, 0 abstentions on definite fixtures.
- **Read it as a conformance check, not accuracy.** The labelling rule states the same operational cut-offs the detector implements, so a faithful author labels where the detector draws its lines. The margin audit shows 26/27 fixtures never change label under a +-40% change in any of 10 thresholds, and 81 single-arrival perturbations change nothing: the suite sits inside the decision regions. Where the detector actually degrades is `evidence/stress_sweep.md`, which this round did not contradict.
- Proven and useful: the same 332-arrival pattern through SSE, HTTP poll and file tail gives identical decisions tick for tick (transport is not read); scheduled-flush, trickle, empty-cycle, redelivery, dead-stream, sparse and delayed-cluster shapes all get the rule's answer; runtime-change delays 215 s / 50 s / 130 s.
- No genuine defect found, so `src/livelens/detect/` is untouched. Flap counts (mean 1.111, max 8 on a decaying flush schedule) are recorded as design behaviour, not patched.
- Full reasoning and limits: `docs/DETECTOR_EVAL.md`.

## Skills

| What | Evidence |
|---|---|
| Three skills vetted; two installed (ui-ux-pro-max at `d13dcbe`, impeccable at `fd00b34`, instructions only), ponytail folded into `AGENTS.md` at `ebd8654` | `docs/SKILL_VETTING.md`, `evidence/skill_pin_2026-12-06.{md,json}` |
| Resident cost measured (metadata + `AGENTS.md`), per-load cost measured with `tiktoken` 0.14.0 | `docs/SKILL_EFFECTIVENESS.md` |
| No token saving claimed for any skill: no treatment/baseline pair has been run | `docs/SKILL_EFFECTIVENESS.md` §4 |

## Not run in this session

Docker, Kafka or any broker, network access to Wikimedia or USGS, real-feed recordings, pipeline invariant test (V1-14), dashboard, browser tests, CI, `pip-audit`/`npm audit`, secret scan. Each is BLOCKED by the environment, not skipped by choice. See `docs/BACKLOG.md`.
