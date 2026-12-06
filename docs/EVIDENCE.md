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
| `evidence/frontend_foundation_2026-12-06.log`, `evidence/frontend_browser*.log`, `evidence/impeccable_critique_2026-12-06.md`, `evidence/{desktop,mobile}-*.png` | Fixture shell build, audit, token checks, Chrome rendering and limited keyboard checks; critique is explicitly degraded | real, synthetic fixtures |
| `evidence/frontend_phase_b_integration_2026-12-06.log`, `evidence/frontend_projection_*`, `evidence/impeccable_critique_projection_2026-12-06.md` | Experimental API integration against synthetic SQLite; browser failure/retry tests and screenshots | real, synthetic projection |
| `evidence/frontend_stream_limit_2026-12-06.log` | Streaming response byte-cap, split UTF-8 and cancellation tests; build | real |
| `evidence/frontend_final_contract*.log`, `evidence/frontend_final_contract_notes_2026-12-06.md`, `evidence/frontend_final_loading*.log`, `evidence/frontend_final_contract*.png`, `evidence/impeccable_critique_final_contract_2026-12-06.md` | Final Phase B contract integration against synthetic SQLite, screenshots, loading/error/stale/retry; includes an interrupted run and failed-then-corrected browser harness attempt | real, synthetic projection |
| `evidence/frontend_accessibility_2026-12-06.log`, `evidence/frontend_accessibility_first_2026-12-06.log`, `evidence/frontend_accessibility_notes_2026-12-06.md` | Axe-core 4.11.1 WCAG-tagged automated checks across three screens in projection and fixture modes at two sizes, keyboard navigation, malformed UTF-8/abort tests and build; first run includes a corrected harness assertion, contrast incomplete in 10 of 12 runs | real, synthetic projection |
| `evidence/frontend_observations_2026-12-06.log`, `evidence/frontend_observations_*.png`, `evidence/impeccable_critique_observations_2026-12-06.md` | Backend `84b2d0e` synthetic projection HTTP integration, instantaneous classification, anomaly flags and USGS unknown state, error/retry, axe checks and 11 adapter tests; contrast incomplete in three of four axe runs | real, synthetic projection |
| `evidence/frontend_usgs_accounting_2026-12-06.log` | Backend `84b2d0e` with synthetic USGS in-flight state and zero prior uncertainty; browser label assertions, axe, adapter tests and build; contrast incomplete | real, synthetic poll state |
| `evidence/frontend_source_presentation*.log`, `evidence/frontend_usgs_since*.png`, `evidence/frontend_anomaly_threshold*.png`, `evidence/impeccable_critique_source_presentation_2026-12-06.md` | Backend `1bf3471` synthetic poll counter epoch, in-flight state, anomaly threshold/baseline and refresh verification, axe and adapter tests; contrast incomplete | real, synthetic poll state |
| `evidence/frontend_replay_ui_2026-12-06.log`, `evidence/frontend_replay_verification_2026-12-06.log`, `evidence/frontend_replay_ui_2026-12-06.md`, `evidence/frontend_replay_{desktop,mobile}_2026-12-06.png` | DEMO_REPLAY integration against backend `cf93a34` artifacts served on non-default loopback port 8004 with frontend on 5184: banner/recorded_at/attribution assertions at two sizes, axe, blocked-artifact error, in-browser tampered-hash rejection, retry recovery, 13 adapter tests, build and audit. Also records that rendered images could not be visually inspected in this environment | real, DEMO_REPLAY artifacts |
| `evidence/frontend_local_run_e2e_2026-12-06.log`, `evidence/frontend_e2e_{desktop,mobile}_2026-12-06.png` | One real end-to-end run: `scripts/local_up.py` in isolated project `gnar12-e2e` (API 8020, Kafka 9192), verified replay artifacts on 8004, Vite on 5184 from `LIVELENS_FRONTEND_PORT`/`LIVELENS_API_PORT`/`LIVELENS_REPLAY_PORT`; projection, Inspector, Alerts and replay screens asserted against those live endpoints at two sizes, axe with no violations, then `--down` with volumes preserved and the pre-existing `livelens` stack untouched | real |
| `evidence/frontend_overview_redesign_2026-12-06.log`, `evidence/frontend_overview_redesign_{desktop,mobile}_2026-12-06.png`, `evidence/frontend_light_mode_assessment_2026-12-06.md` | Overview rebuilt to the supplied mockup geometry (measured 1088 content, 536+16+536 pair, 696+32+360 main row) and verified against backend `56bc95f` in an isolated `gnar12-e2e2` run on 8022/9194 with replay on 8004 and Vite on 5186: consumer component and source `rejected_total` rendered, geometry re-measured from the DOM, axe with no violations, 14 adapter tests, build and design checks. Light mode assessed only, not implemented | real |
| `evidence/frontend_tone_fix_2026-12-06.log` | Probe tones centralised in `src/tones.ts`: bare `ok`/`healthy` render healthy, unknown reserved for absent or unrecognised words; browser run with fulfilled `/api/*` shows all six chips healthy, 15 adapter tests, build and design checks | real, intercepted API |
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
| `evidence/design_system_2026-12-06.md` | Design system verification: token parity both ways, measured WCAG 2.2 AA contrast for every pair the design uses, CIEDE2000 separation of the chart ramp under protan/deutan/tritanopia, rendered DOM geometry read back from headless Chrome at 1440/1024/768/500 px, horizontal-overflow measurement, sha256 of every deliverable | real |
| `evidence/design_system_skill_raw_2026-12-06.md` | Raw `ui-ux-pro-max` output for both generator runs (prescribed command, then corrected query with density dials), showing the landing-page pattern and what replaced it | real |
| `evidence/design_system_review_2026-12-06.md` | Self-review of PR #1 head `f2b4c73`: brief coverage (37/37 items present), quoted numbers versus recomputed numbers (0 mismatches), token-reference audit (20 shorthand references, finding F1), external-request audit (0), structural accessibility audit of the style tile, and findings F1–F5 with limitations. **Single-agent review, not independent** | real |
| `evidence/design_system_review_fixes_2026-12-06.md` | The F1–F5 fixes with the two new guards and their negative tests (both fail correctly, exit 1), re-rendered geometry, responsive measurements and hashes. Supersedes the token count of the reviewed head (146 → 148 tokens) | real |
| `evidence/design_system_style_tile_v2_2026-12-06.png` | Re-render after the fixes at 1440 px and 768 px | real, static page |
| `evidence/design_system_style_tile_*.png` | Headless Chrome renders of `design-system/style-tile.html` at 1440 px and 768 px; a render of a static specification page, not a product screenshot | real, static page |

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

## Design system (V1-16a)

Reproduce: `python3 scripts/build_tokens.py --check && python3 scripts/design_check.py` (both must
exit 0; the second prints the measured report stored in `evidence/design_system_2026-12-06.md`).

- 148 tokens (146 at the reviewed head), one theme, named identically in `design-system/tokens.json` (DTCG) and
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
- The specification is checked against the tokens by machine: every token name quoted in
  MASTER.md must resolve in tokens.json, and the style tile may not contain a literal type value,
  a dead in-page link, a second `<main>` or an unlabelled graphic (`design_check.py` sections 5–6,
  with negative tests proving both guards fail when they should).
- Not verified: any rendered application UI, focus order and live regions in a running page,
  screen-reader output, and cross-browser font metrics. Those belong to Phase D.

## Not run in this session

Docker, Kafka or any broker, network access to Wikimedia or USGS, real-feed recordings, pipeline invariant test (V1-14), dashboard, browser tests (the design system's own render is a local headless Chrome screenshot of a static page, not an application test), CI, `pip-audit`/`npm audit`, secret scan. Each is BLOCKED by the environment, not skipped by choice. See `docs/BACKLOG.md`.
