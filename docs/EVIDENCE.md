# Evidence index and claims ledger

Everything below was produced by commands run in this repository on the host described in `docs/CAPABILITIES.md` (1 vCPU, ~4 GB, Python 3.12.3, no network, no Docker).

## Reproduce

```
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
| `evidence/skill_pin_2026-12-06.md` | Skill vetting: remote-head pins, licence files as read, offline run of ui-ux-pro-max `search.py` and its pytest suite, impeccable launcher audit | real |
| `evidence/skill_pin_2026-12-06.json` | sha256 of every installed skill file plus a tree hash per skill | real |
| `evidence/design_system_2026-12-06.md` | Design system verification: token parity both ways, measured WCAG 2.2 AA contrast for every pair the design uses, CIEDE2000 separation of the chart ramp under protan/deutan/tritanopia, rendered DOM geometry read back from headless Chrome at 1440/1024/768/500 px, horizontal-overflow measurement, sha256 of every deliverable | real |
| `evidence/design_system_skill_raw_2026-12-06.md` | Raw `ui-ux-pro-max` output for both generator runs (prescribed command, then corrected query with density dials), showing the landing-page pattern and what replaced it | real |
| `evidence/design_system_style_tile_2026-12-06.png` (~/work copy) | Headless Chrome render of `design-system/style-tile.html` at 1440 px and 768 px; a render, not a product screenshot | real, static page |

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

**Not allowed yet:** any accuracy figure for real feeds; "production-ready"; "exactly-once" or "effectively-once" (no pipeline exists yet); any Kafka, Spark, latency or throughput number for the pipeline; "AI-assisted" anything; "tested in CI" (no CI has run); independent review.

## Skills

| What | Evidence |
|---|---|
| Three skills vetted; two installed (ui-ux-pro-max at `d13dcbe`, impeccable at `fd00b34`, instructions only), ponytail folded into `AGENTS.md` at `ebd8654` | `docs/SKILL_VETTING.md`, `evidence/skill_pin_2026-12-06.{md,json}` |
| Resident cost measured (metadata + `AGENTS.md`), per-load cost measured with `tiktoken` 0.14.0 | `docs/SKILL_EFFECTIVENESS.md` |
| No token saving claimed for any skill: no treatment/baseline pair has been run | `docs/SKILL_EFFECTIVENESS.md` §4 |

## Design system (V1-16a)

Reproduce: `python3 scripts/build_tokens.py --check && python3 scripts/design_check.py` (both must
exit 0; the second prints the measured report stored in `evidence/design_system_2026-12-06.md`).

- 146 tokens, one theme, named identically in `design-system/tokens.json` (DTCG) and
  `design-system/tokens.css`; parity verified in both directions, so no token can exist in one
  file and not the other. `tokens.css` and the token block in `style-tile.html` are generated.
- Every text pair the design uses measures >= 4.50:1 (lowest: failed-state text on its chip,
  6.95:1; tertiary/axis text on panel, 5.74:1; body text 15.25:1). Every non-text pair measures
  >= 3.00:1 (lowest: stale chip border 3.02:1, input boundary 3.08:1, chart series 5 at 4.95:1).
- The six-hue categorical ramp keeps a minimum pairwise CIEDE2000 of 20.1 under normal vision and
  8.9 under simulated tritanopia (12.3 protanopia, 13.7 deuteranopia). Because 8.9 is
  "distinguishable, not comfortable", the system forbids identifying a series by hue alone.
- The style tile renders as specified: 24 px state chips (32 px large), 28 px table rows, 1 px
  hairline panels at 4 px radius with no shadow, a 10-segment confidence bar with 6 segments
  filled for score 0.62, and zero horizontal overflow at 1440/1024/768/500 px.
- Not verified: any rendered application UI, focus order and live regions in a running page,
  screen-reader output, and cross-browser font metrics. Those belong to Phase D.

## Not run in this session

Docker, Kafka or any broker, network access to Wikimedia or USGS, real-feed recordings, pipeline invariant test (V1-14), dashboard, browser tests (the design system's own render is a local headless Chrome screenshot of a static page, not an application test), CI, `pip-audit`/`npm audit`, secret scan. Each is BLOCKED by the environment, not skipped by choice. See `docs/BACKLOG.md`.
