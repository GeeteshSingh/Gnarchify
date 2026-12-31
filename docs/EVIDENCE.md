# Evidence index and claims ledger

Everything below was produced by a command run in this repository. Two hosts are involved and are named per row:

- **2026-12-05, sandbox** — 1 vCPU, ~4 GB, Python 3.12.3, no network, no Docker. All detector evidence predates the
  move and keeps its original numbers; it is not re-run or restated.
- **2026-12-06, real platform** — `opstree-Latitude-3410`, 8 vCPU, 15.7 GiB RAM, Python 3.12.3, Node 22, Java 21,
  Docker 29.1.3, open network, GitHub access (`docs/CAPABILITIES.md`). Infrastructure and source evidence below is from
  this host.

## Reproduce

```sh
python3 scripts/evaluate_detector.py --split dev
python3 scripts/evaluate_detector.py --split heldout   # logged in evidence/heldout_runs.log
python3 scripts/stress_detector.py
python3 scripts/bench_detector.py
python3 scripts/evaluate_adversarial.py --date 2026-12-06   # refuses to run if the config hash moved
python3 scripts/evaluate_real_feeds.py --date 2026-12-06    # real captures, frozen config, labels committed first
python3 scripts/verify_secrets.py                           # gitleaks gate; needs gitleaks 8.30.1
bash scripts/verify_fresh_clone.sh --source /home/geeteshsingh/Downloads/Gnarchify --ref GNAR-15-ci
bash scripts/measure_4gb_start.sh --ref GNAR-15-ci          # bounded run inside MemoryMax=4G
.venv/bin/python scripts/audit_python.py                    # needs pip-audit==2.10.1 and PyPI access
cd frontend && npm audit --audit-level=high
actionlint .github/workflows/ci.yml          # optional; needs the actionlint binary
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
| `evidence/motion-fixes/` | GNAR-66 before/after for the checker entrance (0 → 1 animation of 180 ms), replay timeout wording (no integrity accusation, Retry recovers), and CLS at 390/768 (replay 0.2783→0, workspace 0.2953→0 by PerformanceObserver layout-shift entries with sources); gate 8/8, 172 unit tests, tsc clean, Lighthouse mobile 0.81/a11y 1.00/CLS 0 with the unmodified baseline build measuring the same 0.81 on this host | real, local stack + DEMO_REPLAY artifacts |
| `evidence/gnar24-replay_regression_2026-12-07.log`, `evidence/gnar24-replay_tamper_rejection_2026-12-07.log`, `evidence/gnar24-replay-ready-*.png`, `evidence/gnar24-replay-integrity-*.png` | GNAR-24 Historical Replay: verified artifacts render real recorded windows; missing artifacts, unreachable endpoint and tampered artifacts each render a distinct state; Retry recovers without reload; replay main fills the workspace at 1440×900 and 390×844; live/replay navigation keeps the banner correct and leaks no replay data. 10 browser assertions; light+dark, desktop+mobile PNGs | real, DEMO_REPLAY artifacts, local stack |
| `evidence/frontend_replay_ui_2026-12-06.log`, `evidence/frontend_replay_verification_2026-12-06.log`, `evidence/frontend_replay_ui_2026-12-06.md`, `evidence/frontend_replay_{desktop,mobile}_2026-12-06.png` | DEMO_REPLAY integration against backend `cf93a34` artifacts served on non-default loopback port 8004 with frontend on 5184: banner/recorded_at/attribution assertions at two sizes, axe, blocked-artifact error, in-browser tampered-hash rejection, retry recovery, 13 adapter tests, build and audit. Also records that rendered images could not be visually inspected in this environment | real, DEMO_REPLAY artifacts |
| `evidence/demo_2min_2026-12-06.log`, `evidence/demo_captures_2026-12-06/`, `scripts/demo_2min.sh`, `docs/DEMO_2MIN.md` | Two-minute recorded walkthrough at `6e44d3c`: verifies the three DEMO_REPLAY artifacts and their SHA-256 chain, serves them on loopback, starts the dashboard, and drives headless Chrome to assert the NOT LIVE banner, recording time, hash-match chip and 10 recorded windows at 1440×900 and 390×844; screenshots and per-step wall times recorded. Total 9.97 s of machine time; no video | real, DEMO_REPLAY artifacts |
| `evidence/frontend_local_run_e2e_2026-12-06.log`, `evidence/frontend_e2e_{desktop,mobile}_2026-12-06.png` | One real end-to-end run: `scripts/local_up.py` in isolated project `gnar12-e2e` (API 8020, Kafka 9192), verified replay artifacts on 8004, Vite on 5184 from `LIVELENS_FRONTEND_PORT`/`LIVELENS_API_PORT`/`LIVELENS_REPLAY_PORT`; projection, Inspector, Alerts and replay screens asserted against those live endpoints at two sizes, axe with no violations, then `--down` with volumes preserved and the pre-existing `livelens` stack untouched | real |
| `evidence/frontend_overview_redesign_2026-12-06.log`, `evidence/frontend_overview_redesign_{desktop,mobile}_2026-12-06.png`, `evidence/frontend_light_mode_assessment_2026-12-06.md` | Overview rebuilt to the supplied mockup geometry (measured 1088 content, 536+16+536 pair, 696+32+360 main row) and verified against backend `56bc95f` in an isolated `gnar12-e2e2` run on 8022/9194 with replay on 8004 and Vite on 5186: consumer component and source `rejected_total` rendered, geometry re-measured from the DOM, axe with no violations, 14 adapter tests, build and design checks. Light mode assessed only, not implemented | real |
| `evidence/frontend_tone_fix_2026-12-06.log` | Probe tones centralised in `src/tones.ts`: bare `ok`/`healthy` render healthy, unknown reserved for absent or unrecognised words; browser run with fulfilled `/api/*` shows all six chips healthy, 15 adapter tests, build and design checks | real, intercepted API |
| `evidence/design_system_two_appearances_2026-12-06.md`, `evidence/frontend_hig_rebuild_2026-12-06.log` | Dual-appearance tokens: parity both ways, measured contrast for every pair and all six state chips on both surfaces, categorical ramp CVD floor 14.2 light / 8.9 dark, style-tile regenerated, ADR-004; 15 adapter tests, build and audit | real |
| `evidence/frontend_hig_matrix_2026-12-06.json`, `evidence/frontend_hig_matrix_rerun_2026-12-06.log`, `evidence/hig-*.png` | Porcelain/graphite rebuild against a real backend: 2 appearances × 4 viewports × 4 routes = 32 cases with no horizontal overflow, no gradients or shadows, axe violations 0, keyboard activation of a topology node, reduced-motion honoured; contrast reported incomplete by axe in every case (recorded, not hidden) | real, seeded projection |
| `evidence/frontend_a11y_matrix_2026-12-06.json`, `evidence/hig2-*.png`, `evidence/frontend_states_2026-12-06.{json,log}`, `evidence/frontend_a11y_correction_2026-12-06.md` | Populated projection (60 seeded windows, one flagged): 2 appearances × 4 viewports × 4 routes = 32 cases, axe violations 0, HTML-text contrast 0 failures; an independent painted-surface probe (SVG text read on its real `fill`) found 0 failures — topology labels 14.34:1 / 4.72:1 light and 15.29:1 / 6.80:1 dark before the light tertiary ink was darkened to `#5f5f66`, 5.40:1 after. Focus rings on 8 tab stops, keyboard topology activation, reduced motion; populated/loading/stale/error/empty each verified against its own service. An earlier version of this row reported SVG pairs measured on `color` rather than `fill`; that reading is superseded (see the `_painted_` row below). The earlier `frontend_hig_matrix_2026-12-06.json` and `hig-*.png` are restored byte-for-byte from `705591a` as the historical (empty-run) record | real, seeded projection |
| `evidence/frontend_a11y_matrix_painted_2026-12-06.json`, `evidence/hig3-*.png` | Populated projection (60 minute windows, 43-count spike, 200 events, 1 quarantine): 2 appearances × 4 viewports × 4 routes = 32 cases, axe violations 0, painted-fill contrast probe 0 failures (lowest pair 5.38:1 light / 5.93:1 dark; SVG text measured on its real `fill`, not `color`), probe regression repaint test failing 2.14:1 light / 2.10:1 dark then clearing, focus rings on 8 tab stops, keyboard topology activation, reduced motion | real, seeded projection, local stack |
| `evidence/frontend_hig_states_2026-12-06.log`, `evidence/impeccable_critique_hig_2026-12-06.md` | API-unreachable, empty-projection and replay states verified; batched (degraded) design critique with its explicit limits | real |
| `evidence/dev_runs.log` | Four dev-split runs while tuning (run 1 logged retroactively; logging was added after it) | real |
| `evidence/heldout_runs.log` | One held-out run, config `b8fb072880a5cc1c`, after the config was frozen | real |
| `evidence/detector_eval_dev.md` / `.json` | Dev result, calibrator fitted here (in-sample, so its ECE is not evidence) | real |
| `evidence/detector_eval_heldout.md` / `.json` | Held-out: 100 traces, 104 scored samples, 419,730 events | real, synthetic |
| `evidence/stress_sweep.md` | Where the detector degrades (7 one-parameter sweeps, 8 seeds each) | real, synthetic |
| `evidence/bench_detector.md` | Detector-only throughput | real, **not a pipeline benchmark** |
| `evidence/calibrator.json` | Isotonic calibrator fitted on dev | real |
| `evidence/capability_audit_2026-12-06.md` | V1-00: every capability probe with command and raw output, on the real platform | real (2026-12-06 host) |
| `docs/contracts/bronze_envelope.schema.json` | V1-10: machine-readable Bronze envelope; every one of the 234 round-trip records validated against it, and its enforcement is covered by `tests/test_contract.py` | real (validated in the round trip) |
| `evidence/compose_roundtrip_2026-12-06.md` | V1-05/V1-07: clean boot, first round trip, broker/registry state, idle and load RAM. Its §5–§6 delivery and validation claims are superseded by `admission_roundtrip_2026-12-06.md`; kept unedited as run history | real (2026-12-06 host) |
| `evidence/admission_roundtrip_2026-12-06.md` | V1-07 (final): admission gate refusing injected invalid records, asserted produce/consume/commit behaviour, topic policy verified at run time | real (2026-12-06 host) |
| `evidence/admission_schema_coverage_2026-12-06.md` | V1-10 (final): admission now runs the frozen schema plus semantics; the re-review's reproductions (nested extra, negative sequence, empty media type) refused, CSV admitted by source dispatch, 16 assertions pass | real (2026-12-06 host) |
| `evidence/retention_mechanism_2026-12-06.md` | V1-05/V1-10: what `retention.ms` actually does — records alive at t+30 s with a 2 s retention, deleted as a whole segment at the 60 s check | real (2026-12-06 host) |
| `evidence/data_sources_2026-12-06.md` | V1-06: live HTTP status, headers, timings, payload schemas, licence/terms excerpts for Wikimedia SSE, USGS GeoJSON and USGS CSV, plus the measured 45 s event rate | real (2026-12-06 host) |
| `evidence/skill_pin_2026-12-06.md` | Skill vetting: remote-head pins, licence files as read, offline run of ui-ux-pro-max `search.py` and its pytest suite, impeccable launcher audit | real |
| `evidence/skill_pin_2026-12-06.json` | sha256 of every installed skill file plus a tree hash per skill | real |
| `evidence/detector_adversarial_2026-12-06.md` / `.json` | Adversarial round: 27 independently authored fixtures, 8 categories, frozen config, per-category UNKNOWN rates, confusion matrix, perturbation stability, boundary margin audit | real, synthetic |
| `evidence/label_flip_invariants_10k_2026-12-06.log` | AC-V1-07: 10,000-event label-flip invariant through the real adapter/broker/consumer with forced audited overrides; loss, duplicate and reconnect counters | real, synthetic |
| `evidence/anomaly_evaluation_heldout_v3_2026-12-06.md` / `.json`, `docs/ANOMALY_ESTIMATOR.md` | AC-V1-10: pre-registered v3 held-out on unseen seeds and means; FAR upper CI above 1 at every mean, recall 100%, delay 0, v3 rejected and v2 kept as default | real, synthetic |
| `evidence/anomaly_evaluation_heldout_2026-12-06.md` / `.json`, `docs/ANOMALY_ESTIMATOR.md` | AC-V1-10: frozen estimator v2 held-out evaluation with false alarms, precision, recall, delay, warm-up and the legacy-MAD regression; no tuning; criterion still not met | real, synthetic |
| `evidence/anomaly_evaluation_2026-12-06.md` / `.json` | AC-V1-10: false-alarm rate and spike sweep at the current threshold on a stated synthetic baseline; no threshold change | real, synthetic |
| `evidence/real_feed_classification_2026-12-06.md` / `.json`, `evidence/captures/` | V1-09: nine labelled windows on real Wikimedia/USGS captures, with capture manifests and digests, frozen-config labels, features and uncalibrated scores; no calibrator fitted | real |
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
| "Froze a Bronze envelope contract with two-level identity per source (entity vs revision, so USGS corrections are kept while redeliveries collapse), a retention window that claims no deletion deadline and no anonymisation, closed quarantine/DLQ reason codes, and a delivery section that separates design intent from measured offset behaviour, backed by an admission validator that runs the frozen JSON Schema (with a format checker) plus decoded-size/hash/time/identity checks on every record at the producing boundary, dispatched per source so raw CSV rows are admitted, with schema-only defects (nested extras, negative sequence, empty media type) covered by regressions and `produce()` refusing anything unadmitted — 45 contract tests, 92 total" | `docs/contracts/bronze_envelope.md`, `docs/contracts/bronze_envelope.schema.json`, `src/livelens/contract.py`, `tests/test_contract.py`, `evidence/admission_roundtrip_2026-12-06.md`, `evidence/retention_mechanism_2026-12-06.md` |
| "Stood up a two-container Kafka + registry stack that boots from empty volumes on a laptop and round-trips real feed records, with measured offset-commit behaviour (a session that stops before committing re-delivers, committing after the sink write reaches log end, a restart after the commit re-delivers nothing). Not claimed: adapter-to-broker loss behaviour or end-to-end at-least-once — those need V1-08/V1-14" | `evidence/admission_roundtrip_2026-12-06.md`, `scripts/roundtrip_demo.py` |
| "Chose and measured a zero-cost, all-Apache-2.0 broker + schema-registry stack (Kafka 4.4.0 KRaft + Apicurio 3.3.6) inside a 6 GiB budget: ~0.61 GiB idle, 0.75 GiB at 500 events/s, both images digest-pinned, licences verified from the image and the tagged source" | `docs/adr/ADR-001-broker-and-registry.md`, `evidence/compose_roundtrip_2026-12-06.md` |
| "Verified the Wikimedia RecentChanges SSE stream and the USGS GeoJSON/CSV feeds against their published terms — content licence, attribution, User-Agent policy, cache and rate guidance, payload schema and personal-data fields — and measured the live Wikimedia stream at 40.6 events/s (1,828 events in 45.1 s)" | `evidence/data_sources_2026-12-06.md`, `docs/DATA_SOURCES.md` |
| "Scored the frozen detector against 27 adversarial fixtures written by a different author from a pre-committed labelling rule covering periodic-but-event-driven streams, irregular micro-batches, overlapping redelivery, sparse and idle streams, runtime behaviour changes, duplicates and delays, and three transports; published per-category results and UNKNOWN rates" | `evidence/detector_adversarial_2026-12-06.md`, `docs/DETECTOR_EVAL.md` |
| "Recorded real Wikimedia SSE and USGS GeoJSON/CSV arrivals with per-file manifests, sizes and SHA-256, labelled nine windows with the written rule committed before scoring, and scored them with the frozen detector (`b8fb072880a5cc1c`): 3 STREAMING, 3 MICRO_BATCH, 3 BATCH, 9/9 agreeing, with no calibrator and no independent ground truth claimed" | `evidence/real_feed_classification_2026-12-06.md`, `docs/REAL_FEED_VALIDATION.md`, `evidence/captures/` |
| "Froze a robust anomaly estimator (`1c6a8834334bf7e0`: 3-sigma-clipped std, 120-window max / 60 minimum, threshold 3.5 unchanged) before evaluation, then measured it on fresh held-out seeds and unseen means 25/250/2500: 0.83/1.05/0.97 false alarms per 1,000 (upper CI 1.30/1.57/1.46), 100% +5σ recall, 0.84–0.92 precision, 0 delay, 60-window unscored warm-up; the legacy 20-window MAD measured 11.3–11.8 per 1,000 and 0.28–0.30 precision on the same windows. AC-V1-10 remains not met; no further tuning" | `evidence/anomaly_evaluation_heldout_2026-12-06.md`, `docs/ANOMALY_ESTIMATOR.md` |
| "Pre-registered a second frozen estimator (`a098c344b3000014`: 240-window max / 60 minimum on the same clipped std, threshold 3.5) and measured it on a held-out seed family and means never used for v2: 0.70/0.88/0.70 false alarms per 1,000 (upper CI 1.14/1.36/1.14), 100% +5σ recall, 0.76–0.84 precision, 0 delay; rejected by the upper-CI rule, so v2 stays the default and AC-V1-10 remains not met with no further tuning" | `evidence/anomaly_evaluation_heldout_v3_2026-12-06.md`, `docs/ANOMALY_ESTIMATOR.md` |
| "Reran the label-flip invariant at 10,000 events through the real SSE adapter, broker and one consumer group with 21 audited forced label changes: 10,000 sent = consumed = inserted = Bronze watermark = 10,000 distinct Silver `event_id`, 0 duplicates, exactly 1 adapter connection and 1 assignment with no revoke" | `evidence/label_flip_invariants_10k_2026-12-06.log` |
| "Showed the workload classifier gives identical decisions for one arrival pattern delivered by SSE, HTTP poll and file tail" | `tests/test_detector_adversarial.py`, `evidence/detector_adversarial_2026-12-06.md` |
| "Designed a deterministic classifier that labels sources STREAMING, MICRO_BATCH, BATCH or UNKNOWN from arrival timing alone, with transport detection kept separate" | `src/livelens/detect/`, signature test |
| "Evaluated it on separate dev and held-out synthetic suites (104 held-out scenarios) with a published confusion matrix, per-class precision and recall, latency and a boundary stress map that lists its failure regions" | `evidence/detector_eval_heldout.md`, `evidence/stress_sweep.md` |
| "Implemented auditable manual overrides with an append-only, hash-chained audit log, precedence over the computed label, and hysteresis against label flapping" | `tests/test_detect.py`, `tests/test_overrides.py`, `docs/OVERRIDE_CONTRACT.md`, `evidence/classification_overrides_2026-12-06.log`, `evidence/override_integrity_2026-12-06.log` |
| "Detector sustains roughly 320k events/s per core in isolation (Python, in-process)" | `evidence/bench_detector.md`; must be labelled detector-only |
| "Fails the build on a secret in the full git history or the working tree, using gitleaks OSS pinned by version and tarball sha256, with an allowlist that refuses to run unless every exemption carries a written reason — one exemption exists, a sha256 skill manifest whose key contains 'api'" | `.gitleaks.toml`, `scripts/verify_secrets.py`, `evidence/secret_scan_2026-12-06.log`; runs as a step of both CI jobs in run 47615996935 (`evidence/ci_github_run_2026-12-06.log`) |
| "Brings the stack up from a fresh clone with one command and the dashboard with a second, 94 s end to end, with a measured peak of 636 MiB inside a hard 4 GiB memory cap (swap disabled, broker capped at 1024 MiB), and refuses to report at all when the run is contaminated" | `scripts/measure_4gb_start.sh`, `evidence/4gb_start_2026-12-06.log`; the host is 8 vCPU / 15.4 GiB, so it is a bounded measurement, not a physical 4 GB box |
| "Added a CI workflow that runs both test suites, the design-token and accessibility checks and both dependency audits on every push and pull request to `main` (one cached `ubuntu-latest` job, SHA-pinned actions, no broker, no secrets, no paid services), fails on any `pip-audit` advisory not named with a reason in a triage file or on a stale triage entry, and reports the 5 broker-guarded tests as skipped rather than passed" | `.github/workflows/ci.yml`, `scripts/audit_python.py`, `.github/audit/pip-audit-triage.txt`, `evidence/ci_local_run_2026-12-06.log`, `evidence/actionlint_shellcheck_2026-12-06.log`; green on Actions as run 47615996935 at `15e878f` (`evidence/ci_github_run_2026-12-06.log`) |

**Not allowed yet:** any adversarial-round accuracy figure presented as evidence of generalisation (the rule and the detector share their cut-offs; the fixtures sit inside the decision regions -- see `docs/DETECTOR_EVAL.md` section 7); any accuracy figure for real feeds; "production-ready"; "exactly-once" or "effectively-once"; any Kafka, Spark, latency or throughput number for the pipeline; "AI-assisted" anything; independent review. ("Tested in CI" is allowed from run 47615996935 onward.)

## Adversarial round (GNAR-5, 2026-12-06)

- 27 fixtures in 8 categories, authored by a separate agent from `docs/DETECTOR_LABELLING_RULE.md` (written and committed before any fixture). Frozen config `b8fb072880a5cc1c`, no threshold changed, no calibrator fitted.
- Strict accuracy 1.000 on 30 samples, no confusion between labels, 10 `UNKNOWN`s all correct, 0 abstentions on definite fixtures.
- **Read it as a conformance check, not accuracy.** The labelling rule states the same operational cut-offs the detector implements, so a faithful author labels where the detector draws its lines. The margin audit shows 26/27 fixtures never change label under a +-40% change in any of 10 thresholds, and 81 single-arrival perturbations change nothing: the suite sits inside the decision regions. Where the detector actually degrades is `evidence/stress_sweep.md`, which this round did not contradict.
- Proven and useful: the same 332-arrival pattern through SSE, HTTP poll and file tail gives identical decisions tick for tick (transport is not read); scheduled-flush, trickle, empty-cycle, redelivery, dead-stream, sparse and delayed-cluster shapes all get the rule's answer; runtime-change delays 215 s / 50 s / 130 s.
- No genuine defect found, so `src/livelens/detect/` is untouched. Flap counts (mean 1.111, max 8 on a decaying flush schedule) are recorded as design behaviour, not patched.
- Full reasoning and limits: `docs/DETECTOR_EVAL.md`.

## Phase B offline building blocks

- `evidence/wikimedia_envelope_offline_2026-12-06.log`: envelope tests and full suite, 95 passed.
- `evidence/phase_b_offline_2026-12-06.log`: envelope and SQLite projection tests and full suite,
  96 passed. The existing contract test emits a `ResourceWarning`; the detector freeze refusal
  is expected test output. These are offline tests, not a live-pipeline proof.
- `evidence/phase_b_integration_2026-12-06.log`, `evidence/phase_b_integration_final_2026-12-06.log`,
  and `evidence/phase_b_checkpoint_tests_2026-12-06.log`:
  103 tests passed including mock SSE → local Kafka → SQLite → API and failure cases.
- `evidence/phase_b_live_2026-12-06.log`, `evidence/phase_b_live_final_2026-12-06.log`,
  and `evidence/phase_b_checkpoint_live_2026-12-06.log`:
  three separate live three-event Wikimedia → local Kafka → SQLite → API smoke checks. Output
  contains aggregate counts only. These do not prove stream completeness, reconnect recovery,
  sustained operation, full classification, or end-to-end delivery guarantees.
- `evidence/phase_b_review_fixes_2026-12-06.log`: 110 tests passed, including local Kafka and
  mocked disconnect/restart, acknowledgement failure, checkpoint failure, identity collision,
  tombstone quarantine, and quarantine failure. An earlier test run failed on a newly introduced
  indentation error; it was corrected before this run.
- `evidence/phase_b_review_live_2026-12-06.log`: a fresh three-event live smoke after the review
  fixes; it does not exercise live Wikimedia replay or prove gap-free recovery.
- `evidence/phase_b_api_health_tests_2026-12-06.log`, `evidence/phase_b_api_contract_2026-12-06.log`
  and `evidence/phase_b_api_checkpoint_2026-12-06.log`: local Kafka suite (latest 114 tests),
  API health/provenance cases, capacity stop and a process exit after SQLite projection before
  a mocked broker commit followed by idempotent redelivery. Uvicorn HTTP verification used
  synthetic state and a real local broker metadata probe.
- `evidence/phase_b_api_http_2026-12-06.log`: the initial local Uvicorn HTTP check with synthetic
  state; its inline Python command was later made reproducible as `scripts/verify_api_http.py`.

## Phase C source admission and USGS smoke

- `evidence/phase_c_usgs_policy_2026-12-06.log`: official USGS documentation describes the past-hour
  feed as updated every minute and `updated` as most-recent update time in epoch milliseconds. No
  numeric hard rate limit was established from those pages; the local 60-second gate is our policy.
- `evidence/phase_c_bounded_tests_2026-12-06.log`, `evidence/phase_c_sources_checkpoint_2026-12-06.log`
  `evidence/phase_c_final_tests_2026-12-06.log`, `evidence/phase_c_verified_tests_2026-12-06.log`,
  `evidence/phase_c_release_tests_2026-12-06.log`, `evidence/phase_c_final_checkpoint_2026-12-06.log`,
  and `evidence/phase_c_head_tests_2026-12-06.log`:
  latest 123 tests passed, including real local
  Kafka, synthetic USGS and CSV records, bounded malformed CSV, identity and poll restart limits.
  An earlier run failed due to a test import-order error; it was corrected.
- `evidence/phase_c_usgs_live_2026-12-06.log`, `evidence/phase_c_usgs_checkpoint_2026-12-06.log`,
  `evidence/phase_c_verified_usgs_2026-12-06.log`, `evidence/phase_c_final_usgs_2026-12-06.log`,
  and `evidence/phase_c_head_usgs_2026-12-06.log`: five separate live one-request USGS snapshots,
  with seven features in each of the first three and six in each of the last two, acknowledged by Kafka,
  projected into Silver and source-specific Gold, and returned as an API aggregate. No actual
  live revision, completeness, recovery across a changed snapshot, or long-running polling was proven.
- `evidence/phase_c_review_fixes_tests_2026-12-06.log` and
  `evidence/phase_c_review_checkpoint_tests_2026-12-06.log`: latest 130 tests passed, including
  FIFO/device/symlink rejection, invalid snapshot accounting, a real local broker acknowledgement
  followed by an injected second failure, failure to persist accounting, and process exit/restart.
  One interim test run failed after a test was accidentally nested; it was fixed before these runs.
- `evidence/phase_c_review_fixes_live_2026-12-06.log` and
  `evidence/phase_c_review_checkpoint_live_2026-12-06.log`: two further live USGS smoke runs,
  seven events each. They do not prove feed completeness.
- `evidence/phase_c_review_api_http_2026-12-06.log`: Uvicorn served the new read-only accounting
  endpoint with synthetic failure state and a real local broker metadata check; counts are
  uncertain local-batch accounting, not measured lost events.
- `evidence/phase_c_review_head_2026-12-06.log`: after the accounting-description update,
  130 tests passed and the synthetic-state Uvicorn HTTP check passed again.
- `evidence/phase_c_csv_replay_tests_2026-12-06.log` and
  `evidence/phase_c_csv_ingest_final_2026-12-06.log`: latest 138 tests passed, including synthetic
  CSV through local Kafka, retry after a real acknowledgement plus injected failure, broker-address
  rejection, explicit confirmation, privacy-safe error output and local HTTP status checks. Historical:
  written while CSV publishing was disabled. Superseded by the opt-in spool path
  (`evidence/csv_spool_2026-12-06.log`), and no egress isolation is claimed either way.
- `evidence/phase_c_csv_replay_head_2026-12-06.log`: 138 tests and two synthetic `PIPELINE_REPLAY`
  runs passed with internally matching SHA-256 digests; no digest values or CSV rows are printed.
  The test replays Kafka records into two independent SQLite projections, including one duplicate.
  Historical: predates both the fail-closed period and the spool re-enable. It is not live-source completeness,
  replay beyond retention, or crash-proof exactly-once.
- `evidence/phase_c_csv_final_review_2026-12-06.log`: 138 tests passed after adding a
  loopback-hostname spoofing regression; local Uvicorn and synthetic pipeline replay passed.
  This is historical evidence from before the fail-closed correction.
- `evidence/phase_c_csv_fail_closed_2026-12-06.log` and
  `evidence/phase_c_csv_review_checkpoint_2026-12-06.log`: namespace creation was refused,
  and the latest 141 tests passed with CSV producer calls blocked, no-message checks against
  local Kafka, concurrent CSV-state ownership rejection, and process-exit recovery. Test-only
  direct producer calls use synthetic CSV fixtures to retain consumer/projection coverage; the
  application CSV publishing path was disabled at that commit. Superseded by the opt-in spool path
  (`evidence/csv_spool_2026-12-06.log`); still no live-feed no-loss or local-only network guarantee.
- `evidence/phase_c_csv_ownership_final_2026-12-06.log`: after adding a fork-ownership guard,
  142 tests passed, including live competing processes, inherited-state rejection and process-exit
  recovery. Network namespace creation still failed with `Operation not permitted`.
- `evidence/csv_internal_network_probe_2026-12-06.md`: one disposable Docker internal-network
  probe sent a synthetic canary to a host-gateway listener. This is a direct connectivity probe,
  not a Kafka metadata spoof test; the Captain directed that it not be repeated.
- `evidence/phase_c_classifier_anomaly_2026-12-06.log`: 147 tests passed, including local Kafka
  and synthetic classifier/anomaly cases, followed by local Uvicorn and synthetic USGS replay
  checks. Detector source files were unchanged from `b2e5540`; this does not validate detector
  accuracy on live feeds, stable classification, or anomaly calibration.
- `evidence/api_rate_tests_2026-12-06.log`: 153 tests passed, including rate-refill, spoofed
  forwarded headers, concurrent saturation/recovery, failure cleanup and a legacy SQLite index
  migration. This is not a distributed limiter or a load/throughput benchmark.
- `evidence/api_query_2026-12-06.log`: one process, one synthetic client, 100,000 synthetic
  rows, five warmups and 50 measured classification requests via FastAPI TestClient after index
  creation. Recorded p50 9.503 ms, p95 22.095 ms and p99 23.135 ms on the measured Linux x86_64
  device; the query plan used `events_source_ingest`. These are not production latency claims,
  cold-migration timings, concurrent throughput, SSE fan-out or the full benchmark suite.
- `evidence/synthetic_preview_2026-12-06.log`: the documented one-command synthetic preview
  started using a newly created external virtualenv; HTTP checks verified explicit not-live
  labels, deterministic fixture windows and no broker connection. This is not DEMO_REPLAY or
  a full V1 fresh-clone launch.
- `evidence/demo_replay_verified_capture_2026-12-06.log`: one actual USGS HTTPS snapshot was
  recorded to Kafka and replayed into two matching independent Silver/Gold projections: ten
  observations and ten unique records. The generated `evidence/demo_replay_usgs_verified_2026-12-06/`
  files contain public aggregate data and hash links, not raw events or identifying editor data.
- `evidence/demo_replay_release_verification_2026-12-06.log`: 159 tests passed, including
  deterministic artifact rebuild, size/allowlist and tamper checks, and static-server burst
  limiting. The final artifact verified and was served unchanged over local HTTP. Its receipt time
  is `2026-12-06T01:59:53.065Z`; hashes verify integrity, not source authenticity, and Kafka
  raw retention can prevent later independent input reconstruction.
- `evidence/demo_replay_head_verification_2026-12-06.log`: 160 tests passed after pinning the
  replay artifact's version-1 anomaly calculation independently of later live-anomaly changes;
  the recorded artifact again verified and served unchanged over local HTTP.
- `evidence/demo_replay_checkpoint_verification_2026-12-06.log`: 160 tests passed after expanding
  the artifact's recursive private-field check; the verified static HTTP check passed again.
- `evidence/demo_replay_review_checkpoint_2026-12-06.log`: 160 tests passed after adding a direct
  static-server rejection test for tampered files; the verified local HTTP serve passed again.

## Skills

| What | Evidence |
|---|---|
| Three skills vetted; two installed (ui-ux-pro-max at `d13dcbe`, impeccable at `fd00b34`, instructions only), ponytail folded into `AGENTS.md` at `ebd8654` | `docs/SKILL_VETTING.md`, `evidence/skill_pin_2026-12-06.{md,json}` |
| Resident cost measured (metadata + `AGENTS.md`), per-load cost measured with `tiktoken` 0.14.0 | `docs/SKILL_EFFECTIVENESS.md` |
| No token saving claimed for any skill: no treatment/baseline pair has been run | `docs/SKILL_EFFECTIVENESS.md` §4 |

## Not run (and why) — updated 2026-12-06

This list replaces one written before Phase C/D; everything it used to call "not built" now exists.
What is still genuinely not run:

- A passing anomaly target: the evaluation exists and is measured (v2 and v3 held-out runs), but the
  false-alarm upper bound stays above 1 per 1,000, so AC-V1-10 is recorded not met.
  `evidence/anomaly_evaluation_heldout_2026-12-06.md`,
  `evidence/anomaly_evaluation_heldout_v3_2026-12-06.md`.
- A label-flip run driven by organic arrival inference under load: the 10,000-event run is met with
  **forced** overrides (`evidence/label_flip_invariants_10k_2026-12-06.log`).
- A physical 4 GB machine: the bounded run caps everything at 4 GiB on an 8 vCPU / 15.4 GiB host
  (`evidence/4gb_start_2026-12-06.log`).
- A full-source replay, a `kill -9` equivalence run, and any exactly-once or end-to-end at-least-once
  claim: `evidence/admission_roundtrip_2026-12-06.md` measures offset behaviour around the broker only.
- An SSE endpoint on the API, distributed rate limits, and the Azure/Databricks mapping (V2/V3 items).
- A screen-reader pass and a whole-state WCAG 2.2 AA audit; axe covers the audited states only.
- A screen-reader pass over the override control and the four screens. The override control now ships
  in the Source Inspector with its audit trail; automated axe runs are not WCAG conformance.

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

## Not run in this session (design-system session only, 2026-12-06)

At the time of that session: Docker, Kafka or any broker, network access to Wikimedia or USGS, real-feed recordings, pipeline invariant test (V1-14), dashboard, browser tests (the design system's own render is a local headless Chrome screenshot of a static page, not an application test), CI, `pip-audit`/`npm audit`, secret scan. Each is BLOCKED by the environment, not skipped by choice. See `docs/BACKLOG.md`.

## Local orchestration and CSV spool

- `evidence/local_orchestration_2026-12-06.log`: one command started a new isolated project
  (`livelens-verify`, Kafka on 9192, API on 8000) with the live Wikimedia source. `/health` reported
  `overall_status=ok` with 355 projected events and a recent source acknowledgement, one-minute
  windows were returned, SIGINT produced `supervisor_exit=0`, `--status` then failed its liveness
  probe as designed, and `--down` preserved the `livelens-verify-kafka-data` volume. Existing
  `livelens` services and volumes were untouched. No delivery guarantee is implied.
- `evidence/test_isolation_2026-12-06.log`: three consecutive full-suite runs (173 tests) passed
  with ambient `LIVELENS_*` variables deliberately set to stale or nonexistent paths. The earlier
  gate failure was traced to tests reading ambient environment and to tight subprocess/process
  waits; both are now isolated or widened. This does not prove the absence of every timing race.
- `evidence/csv_spool_2026-12-06.log`: full suite plus an end-to-end CSV spool run against the local
  broker: two rows acknowledged, re-run deduplicated (2 inserts, 2 duplicates), one immutable spool
  file, one completed batch, no row content in output. The broker is operator-configured; no egress
  isolation is claimed.

## Follow-up hardening

- `evidence/csv_default_paths_2026-12-06.log`: the CLI ran with no path arguments inside the
  repository and wrote its state database and spool under `LIVELENS_LOCAL_ROOT`, leaving the
  checkout file list unchanged (`checkout_files_created: []`). The same command with the repository
  as root exited 2 with "must not be inside the working directory" and created nothing. Spool
  directory `0o700`, spool file and state database `0o600`.
- `evidence/consumer_health_2026-12-06.log`: a real consumer process polling an unreachable broker
  kept a fresh heartbeat (`quiet`), then `/health` turned `degraded` with reason "consumer loop has
  not polled recently" 32 seconds after it stopped, and five consecutive retriable errors on the
  same database turned the component `degraded` at the configured threshold. Transport failures
  surface through the broker probe, not as message errors; no delivery guarantee is implied.

- `evidence/local_orchestration_followup_2026-12-06.log`: a re-run after the follow-up commit failed
  honestly — the supervisor reported `state: failed` and `last_error: source exited with code 1; see
  logs/source.log` after the Wikimedia source rejected one upstream frame (`Q_SOURCE_SCHEMA_UNKNOWN`).
  The failure is kept as evidence rather than discarded: one bad upstream frame used to kill the
  source process, and therefore the whole run.
- `evidence/local_orchestration_rejected_frame_2026-12-06.log`: the same live scenario after the fix.
  Rejected frames are counted and skipped instead of aborting, so the run reached
  `overall_status=ok` with 366 projected events, `rejected_total: 2`,
  `last_rejection_reason: Q_SOURCE_SCHEMA_UNKNOWN`, a `quiet` consumer component with a 0.4 s
  heartbeat, `supervisor_exit=0` after SIGINT and a preserved Kafka volume. A skipped frame is
  visible only in the rejection counters; the cursor continues at the next successfully sent frame.

## V1 release documentation pass — 2026-12-06

`README.md`, the architecture and data-flow diagrams, the V1 acceptance status and `STATUS.md` were
refreshed at `0e066c9` and then re-run against `51ef1cd` (`main` `c77423d` with the GNAR-11 local
orchestration merged). No application behaviour changed by this pass, and **no historical evidence
file was edited or re-run**; the four files below are new runs. Every number in the README points at
one of the files in this index.

| File | What it shows | Status |
|---|---|---|
| `evidence/release_docs_check_2026-12-06.log` | **Superseded by `..._d.log` (210 tests).** Docs-only pass at `0e066c9`: 160 Python tests OK (5 skipped without live Kafka), 13 frontend tests OK, build 225.46 kB JS (68.93 kB gzip) + 13.64 kB CSS. Also recorded that the orchestrator files were then absent from `main` and present on `origin/GNAR-11-phase-b` | real (2026-12-06 host) |
| `evidence/release_docs_check_2026-12-06_b.log` | Re-check before the merge: `origin/main` `0e066c9`, `origin/GNAR-11-phase-b` `56bc95f` two commits ahead, `NOT-merged` | real (2026-12-06 host) |
| `evidence/local_run_rel1_2026-12-06.log` | One command (`scripts/local_up.py`, project `rel1-e2e`, broker 9193, API 8030, `LIVELENS_SOURCE=none`) started broker, consumer and API with healthy probes; `/health`, `/limits`, `/metrics/windows` and `/provenance` answered on the fresh projection; the dashboard e2e asserted projection, Inspector, Alerts and a sticky `DEMO REPLAY · HISTORICAL · NOT LIVE` banner at 1440x900 and 320x800 with zero axe violations; `--down` stopped the run, preserved the volume and left the pre-existing `livelens` stack running | real (2026-12-06 host) |
| `evidence/local_run_rel1_{desktop,mobile}_2026-12-06.png` | Screenshots the e2e script captured of the replay banner view at both viewports | real |
| `evidence/release_docs_check_2026-12-06_c.log` | **Superseded by `..._d.log`.** Post-merge tree `51ef1cd`: 184 Python tests OK (5 skipped), 13 frontend tests OK, same production bundle | real (2026-12-06 host) |
| `evidence/ci_local_run_2026-12-06.log` | **Superseded by Actions run 47615996935; recorded before the secret-scan step existed.** Every step of `.github/workflows/ci.yml` executed in order on this host at `9aa9ada`: venv from `requirements.txt`, 184 Python tests OK (5 skipped without `LIVELENS_TEST_KAFKA`), design checks PASS, triaged `pip-audit` PASS, 13 frontend tests OK, `tsc --noEmit && vite build` 225.46 kB JS (68.93 kB gzip), `npm audit` 0 vulnerabilities. Not an Actions run | real (2026-12-06 host) |
| `evidence/actionlint_shellcheck_2026-12-06.log` | The workflow file and the new script linted: actionlint 1.7.12 (with shellcheck on `PATH`) exit 0, shellcheck 0.11.0 `-S warning` exit 0, `bash -n` and `py_compile` exit 0 | real (2026-12-06 host) |
| `evidence/ci_final_state_2026-12-06_c.log` | **Superseded by `_e.log` and the Actions run.** The CI set on this round's tree (recorded as `HEAD 29a0394` plus the working-tree change list the log prints, which is exactly this commit's content): 200 Python tests OK (5 skipped), design checks PASS, audit PASS with 0 advisories, 15 frontend tests OK, build 228.12 kB JS (69.65 kB gzip), `npm audit` 0, actionlint (now including the `replay` job)/shellcheck/py_compile exit 0 | real (2026-12-06 host) |
| `evidence/ci_final_state_2026-12-06_e.log` | This round's head (`f9cface` plus the working-tree list the log prints): **205 Python tests OK** (5 skipped, the 5 new ones are the contamination guard), design checks PASS, audit PASS with 0 advisories, 15 frontend tests OK, build 228.12 kB JS (69.65 kB gzip), `npm audit` 0, actionlint/shellcheck/py_compile exit 0 | real (2026-12-06 host) |
| `evidence/ci_final_state_2026-12-06_d.log` | The CI set on this round's tree (`HEAD 9093097` plus the working-tree change list the log prints): 200 Python tests OK (5 skipped), design checks PASS, audit PASS with 0 advisories, 15 frontend tests OK, build 228.12 kB JS (69.65 kB gzip), `npm audit` 0, actionlint (with the secret-scan step)/shellcheck/py_compile exit 0 | real (2026-12-06 host) |
| `evidence/secret_scan_2026-12-06.log` | gitleaks 8.30.1 over 121 commits plus the working tree: 2 default-rule matches without allowlists, both the same sha256 digest in the skill manifest whose key contains "api"; 0 with the one described exemption; a planted AWS key id and GitHub PAT in a throwaway clone are caught in both scopes (exit 1); an allowlist entry with no description makes the check exit 2 | real (2026-12-06 host) |
| `evidence/one_command_dashboard_check_2026-12-06_b.log` | Fresh clone, then **one command** (`scripts/local_up.py`) started broker, consumer, API and the dashboard: `/health/snapshot` 200 at 29 s, dashboard HTTP 200 at 33 s, `/src/main.tsx` 200, dashboard proxy `/api/health` 200, `--status` reporting the dashboard healthy, teardown removing its container and volume and leaving other projects' containers running | real (2026-12-06 host) |
| `evidence/4gb_start_2026-12-06_b.log` | The same one command under a hard 4 GiB cap (`systemd` scope, swap disabled, broker capped at 1024 MiB): `/health` 19 s, dashboard +5 s, 81 s end to end, **peak 654 MiB of 4096** (326 MiB whole command tree + 328 MiB broker), projection empty with `LIVELENS_SOURCE=none` | real (2026-12-06 host) |
| `evidence/4gb_start_2026-12-06.log` | AC-V1-01 bounded run: the whole sequence inside `systemd-run --scope -p MemoryMax=4G -p MemorySwapMax=0`, broker capped at 1024 MiB, fresh clone → `/health` in 23 s → dashboard HTTP 200 in 11 s, 94 s end to end, **peak 636 MiB of 4096** (129 host stack + 181 vite + 325 broker), projection confirmed empty with `LIVELENS_SOURCE=none`, both run containers and the volume removed, other projects' containers untouched. Ends by seeding a projection with one event and aborting with exit 1, which is the guard the suite also covers | real (2026-12-06 host) |
| `evidence/ci_hermeticity_2026-12-06.log` | Root cause of CI run #1's 15 CSV failures: `CsvState` locked the hardcoded `~/.capy/work`, absent on a GitHub runner. Detached worktree at the failing commit with `HOME` at an empty dir reproduces it (4 errors, 2 failures in 22 tests, `FileNotFoundError: .../.capy/work`); the fixed tree passes the same 22 tests and the whole 200 in 30 s with the temp home left empty | real (2026-12-06 host) |
| `evidence/fastapi_bump_2026-12-06.log` | fastapi 0.115.12→0.165.2, starlette 0.46.2→1.6.0, plus pinned `annotated-doc 0.0.7` and, in dev, `httpx2 2.18.0`/`httpcore2 2.18.0`/`truststore 0.10.5` (starlette 1.6's TestClient needs httpx2). `pip check` clean; 200 tests OK with a normal and an empty `HOME`; `pip-audit -r requirements.txt` **0 advisories** (was 7 IDs / 14 rows); triage file emptied; `/limits` answers 200 from the bumped stack | real (2026-12-06 host) |
| `evidence/ci_replay_job_2026-12-06.log` | **Superseded for job existence by run 47615996935, which ran `replay` on Actions.** The `replay` job's Kafka service block reproduced locally on a spare port (same digest, same KRaft env, same health command): broker reachable in 11 s, `verify_pipeline_replay.py --runs 2` PASS in 6 s with matching digests, `gnar12-hig3`/`livelens`/`threadwise` containers untouched. The job itself has not run on Actions | real (2026-12-06 host) |
| `evidence/ci_final_state_2026-12-06_b.log` | Merged head `8b4bd91` (`GNAR-15-ci` + `origin/main` `8267d0c`): 200 Python tests OK (5 skipped), design checks PASS, triaged audit PASS, 15 frontend tests OK, build 228.12 kB JS (69.65 kB gzip) + 14.94 kB CSS, `npm audit` 0, actionlint/shellcheck/py_compile exit 0 — the tree the merge lands | real (2026-12-06 host) |
| `evidence/fresh_clone_2026-12-06_b.log` | Fresh clone at merged head `8b4bd91`: venv from the committed requirements in 33 s, isolated stack (`LIVELENS_SOURCE=none`) on api=8242/kafka=9416 running and reachable at +52 s, `/health` 200, checkout clean, teardown removed its own container and volume and re-verified the pre-existing stacks; PASS in 57 s. Re-run because `origin/main` changed `scripts/local_up.py`, `src/livelens/health.py` and the API | real (2026-12-06 host) |
| `evidence/fresh_clone_2026-12-06_correction.md` | Corrects the hand-written header of `evidence/fresh_clone_2026-12-06.log`, which quoted an earlier attempt's ports; the transcript body and every number used in STATUS/BACKLOG/ACCEPTANCE are the 55 s run it contains. Records the script change that makes a transcript carry its own time, argv, cwd and ports | real (2026-12-06 host) |
| `evidence/audit_python_exit_codes_2026-12-06.log` | Every exit path of `scripts/audit_python.py`: 0 all triaged, 1 untriaged, 1 stale, 2 malformed triage line, 2 no audit report — the 2 paths were exit 1 before this run and the docstring already said 2 | real (2026-12-06 host) |
| `evidence/ci_final_state_2026-12-06.log` | Branch head `c47aad7`: 184 Python tests OK (5 skipped), design checks PASS, triaged audit PASS, 13 frontend tests OK, build 225.46 kB JS (68.93 kB gzip) + 13.64 kB CSS, `npm audit` 0, actionlint/shellcheck/py_compile exit 0 — the exact tree a merge would land | real (2026-12-06 host) |
| `evidence/fresh_clone_2026-12-06.log` | **Superseded by `_b.log` and `4gb_start_2026-12-06.log`; its header was corrected by `fresh_clone_2026-12-06_correction.md`.** Fresh clone at `3142180` into a temp dir: venv from the committed requirements in 31 s, isolated broker + consumer + API on free ports (`LIVELENS_SOURCE=none`) running and reachable at +50 s, `/health` 200 `overall_status: degraded` (correct without a source), checkout left clean, teardown removed its container and volume and re-verified the pre-existing `livelens` and `threadwise` containers still running. Not a 4 GB machine and not the dashboard | real (2026-12-06 host) |
| `evidence/audit_python_2026-12-06.log` | `pip-audit` 2.10.1 over `requirements.txt`: 14 reported rows = 7 unique advisory IDs, all `starlette 0.46.2` pinned by `fastapi 0.115.12`; each triaged blocked with a reachability reason; the check exits 1 on an untriaged or stale entry; the candidate fastapi 0.165.2 + starlette 1.6.0 clears every starlette advisory with 184 tests still OK | real (2026-12-06 host) |
| `evidence/audit_npm_2026-12-06.log` | `npm audit --audit-level=high` in `frontend/`: 0 vulnerabilities at any severity across 72 locked packages (`react`/`react-dom` 19.2.0, vite 7.3.8, typescript 5.9.3, axe-core 4.11.1) | real (2026-12-06 host) |

### What the release documents must not claim

Restated here because a README is the easiest place to let a claim drift:

- Held-out 1.000 is a synthetic conformance result on a suite described as too easy. It is not
  real-world accuracy, and calibration remains "not demonstrated" because the suite has zero strict
  errors.
- The real-feed 9/9 is conformance to the labeler's rule, with the labeler's cut-offs shared with the
  detector, over bounded windows on one day. It is not independent accuracy.
- The one-command run proves the supervisor starts an isolated stack and the read-only API answers.
  It starts no source, so it says nothing about feed completeness, delivery or throughput, and the
  dashboard is still a second command (AC-V1-01 stays partial for that reason; the 4 GiB bound is
  measured, the physical box is not).
- The replay banner and hash chain prove file integrity and a visible historical framing, not source
  authenticity, and cover one recorded USGS snapshot.
- The anomaly evaluation now exists and **misses its target**: 0.83–1.05 false alarms per 1,000
  held-out windows (upper 95% bounds above 1) at 100% +5σ recall and 0.84–0.92 precision. AC-V1-10 is
  recorded as not met. Delivery semantics are limited to the measured offset behaviour in
  `evidence/admission_roundtrip_2026-12-06.md`: no end-to-end at-least-once, effectively-once or
  no-loss claim is supported.
## V1-14, V1-15 and pre-Bronze quarantine

- `evidence/label_flip_invariants_2026-12-06.log`: 85 synthetic USGS-shaped events ingested into a
  real broker at steady 50 ms spacing and then in periodic bursts, with the classification endpoint
  queried throughout. Labels flipped STREAMING → UNKNOWN → MICRO_BATCH; 85 sent, 85 consumed,
  85 inserted, 85 distinct event ids, 0 duplicates, one group assignment and no revoke. Applies to
  one consumer group on a local broker and says nothing about live-feed completeness.
- `evidence/replay_determinism_2026-12-06.log`: `--runs 3` consumed the same synthetic records into
  three independent Silver projections and produced a single digest
  (`d10db6c6…`), and the suite asserts three equal digests. Determinism of the canonical digest, not
  of Kafka delivery.
- `evidence/pre_bronze_quarantine_2026-12-06.log`: a loopback SSE fixture with two unusable frames
  and one valid frame produced `source_rejected: 2`, one Bronze record and two DLQ records carrying
  reason code, source id, 64-hex digest and observation time only. No payload bytes appear on the
  topic; the cap is 1,000 records per source process.

## Pipeline health snapshot

- `evidence/health_snapshot_2026-12-06.log`: real probes on loopback in three cases plus a live
  capture from the supervisor. Healthy environment: `overall green` with `kafka`, `bronze`, `silver`,
  `api` and the Wikimedia source green and unconfigured components grey. Broker unreachable:
  `kafka` and `bronze` red, `silver` amber with `dependency_impact.affected: ["bronze"]` and a passing
  own check, `overall red` — no downstream death inferred. Replay without a recording: every component
  grey, `overall grey`; replay with a recording: identical statuses, no probe executed. Live
  `curl /health/snapshot` from `scripts/local_up.py`: `overall green`, 11 nodes and 14 edges, no
  filesystem paths, User-Agent or payload values anywhere in the document.

- `evidence/health_snapshot_followups_2026-12-06.log`: the three review fixes. A recording edited so a
  source is red and `bronze` green is replayed with `bronze` still green and an empty
  `dependency_impact`, proving statuses are reported exactly as recorded rather than recomputed. The
  API budget probe now reads `remaining`/`capacity` from `RequestBudget.snapshot()`: with both tokens
  spent it reports `remaining: 0` and degrades the component, and with no budget attached the metrics
  are absent instead of invented. Full suite: 200 tests OK.

- `evidence/hermetic_suite_2026-12-06.log`: the suite run twice on the same tree — once with an empty
  `HOME` and every `LIVELENS_*` variable unset and no broker (210 tests OK, 5 broker tests skipped),
  once with `LIVELENS_TEST_KAFKA=1` against the local broker (210 tests OK). This is the variant CI
  now runs as a separate step; it was added after two `test_health_snapshot` tests failed on the
  runner because they shared a default environment whose broker probe hit a broker CI does not have.

## V1 gate pass — 2026-12-06, `main` `2a671db`

The acceptance table was re-read at `main` `2a671db`, whose CI run
[47612879291](https://github.com/GeeteshSingh/Gnarchify/actions/runs/47612879291) is green. Three new
files record this pass; nothing historical was edited or re-run.

| File | What it shows | Status |
|---|---|---|
| `evidence/ci_github_run_release_2026-12-06.log` | `gh run view` for run 47644649736 at the release candidate `a5c2a08`: `conclusion: success`, job "Tests, build and audits" (54 s: secret scan PASS, 235 Python tests OK with 5 skipped, design/a11y PASS, triaged audit PASS, 38 frontend tests) and job "PIPELINE_REPLAY against a real broker" (38 s: two projections, one digest `d10db6c6…`) | real (GitHub Actions) |
| `evidence/ci_github_run_2026-12-06.log` | **Superseded by the release run above.** `gh run view` for run 47612879291 at head `2a671db`: `conclusion: success`, job "Tests, build and audits" (51 s) and job "PIPELINE_REPLAY against a real broker" (40 s), with each step's conclusion | real (GitHub Actions) |
| `evidence/pipeline_replay_determinism_2026-12-06.log` | `scripts/verify_pipeline_replay.py --runs 3` at `2a671db`: three independent projections, one digest `d10db6c6ee4f87c1a80e1052bbf41ab3f0ba0a7e25862c6571a6407917f11182`, matching the earlier run in `evidence/replay_determinism_2026-12-06.log` | real (2026-12-06 host) |
| `evidence/release_docs_check_2026-12-06_d.log` | The suite at `2a671db`: 210 Python tests OK (5 skipped without a broker), 15 frontend tests OK, production bundle 236.63 kB JS (72.98 kB gzip) + 22.55 kB CSS with both appearances in the token set | real (2026-12-06 host) |

What this pass adds to the gate reading: AC-V1-02 now has a real CI artifact instead of a local
transcript; AC-V1-08 has three identical digests and is met; AC-V1-06 is recorded as conformance, not
accuracy. AC-V1-10 remains the only not-met criterion, and AC-V1-01, 07, 09, 11 and 13 stay partial
for the reasons stated in `docs/ACCEPTANCE_CRITERIA.md`. The 5 `LIVELENS_TEST_KAFKA` tests are still
skipped in the `verify` job; the broker path in CI is the `replay` job, not those tests.
## Classification overrides with an audit trail

- `evidence/classification_overrides_2026-12-06.log`: real API handlers against a temporary
  projection and override store. The computed label was `MICRO_BATCH`; an override reported
  `STREAMING` with `computed_label` preserved; an override without an actor was refused with 422;
  a clear restored the computed label with two entries retained (`STREAMING`, then `null`) and
  `chain_valid: true`; both `UPDATE` and `DELETE` on the store were refused by the append-only
  triggers; the write counted against the request budget; an unconfigured store answered 503 and
  left the computed label in place. Contract: `docs/OVERRIDE_CONTRACT.md`.

- `evidence/override_supervisor_default_2026-12-06.log`: a transcript produced by running `bash -x`
  around the real supervisor start, `curl` calls and shutdown, so the file is the shell's own trace
  plus the responses; it is not edited afterwards. It ran on project `livelens-override-check` with
  ports 8421/9421 because 8000 was held by another crew thread's run at the time. Responses:
  `201` with a zero `prev_sha256` and a 64-hex digest, `200` for both read routes with
  `history_entries: 1` and `chain_valid: true`, `422` for a mistyped source, and the store at
  `<state root>/overrides.sqlite3` mode `0600`. No configuration beyond the supervisor defaults.

- `evidence/override_integrity_2026-12-06.log`: raw stdout of the three review fixes through the real
  API handlers. An unreadable but configured store makes both `/classification` and
  `/classification/override` answer `503 override store unavailable` instead of falling back to the
  computed label. A store whose history was tampered with (trigger dropped, entry rewritten) makes
  `/classification` answer `503 override history integrity check failed` while
  `/classification/override` still reports `chain_valid: false`, so detection has effect. A typo in
  `source` returns `422` with the allowed values, and the store still holds only the control entry.

- `evidence/classification_budget_regression_2026-12-06.log`: the cause of CI run 47615039392 and its
  fix. With the shared request budget drained, `/classification` answers `429` with only
  `{"detail": "request budget exceeded"}` — no classification document at all — which is what made
  `tests/test_pipeline.py` raise `KeyError: 'sample_size'`. After `support.reset_request_budget()` the
  same route answers `200` with `sample_size: 0`, `sample_limit: 1000`, `computed_label` and
  `override_applied: false`, and the override plus label-flip tests (14) run green in the same
  process. The tests now assert the status code and the presence of each field instead of indexing
  the document blindly.
| `evidence/frontend_override_ui_2026-12-06_b.{log,json}`, `evidence/frontend_override_broken_chain_2026-12-06.json`, `evidence/frontend_override_readonly_2026-12-06_b.json`, `evidence/override2-{light,dark}-{1440x900,390x844}.png`, `evidence/override2-{readonly,broken-chain}.png` | V1-16b / AC-V1-11, second run after review: three modes against a real local API. **Writable** — one POST isolated with the Fetch domain, body `{source, actor, reason, from_label, to_label}` with `from_label` equal to the computed label and no timestamp, `pending` optimistic row observed mid-flight and replaced by the API entry (matching id, stamp, digest), `override_applied: true` with `computed_label` kept; a client post claiming `from_label: BATCH` while the computed label was `UNKNOWN` is refused `409` and appends nothing. **Broken** — the store is tampered on disk (append-only trigger dropped, entry rewritten): GET reports `chain_valid: false`, POST answers `503 override history integrity check failed` and appends nothing, and the form is present but every control is disabled with the cause named. **Read-only** — with `LIVELENS_OVERRIDE_DB` unset there is no form and no submit control. axe 0 violations and painted-surface contrast 0 failures (lowest pair 5.54:1 light, 6.41:1 dark) at 1440x900 and 390x844 | real, local stack |

## V1 visual refinement (GNAR-18, 2026-12-06) — superseded by GNAR-19

Supersedes the GNAR-17 visual-review pack (branch `GNAR-17-visual-review`, never merged):
same routes and themes, but with populated Overview ranges, status-coloured topology,
a corrected chart scale and the anomaly evidence chart. Raw GNAR-17 evidence is untouched.

| File | What it shows | Status |
|---|---|---|
| `evidence/gnar18_visual_review_2026-12-06.md`, `evidence/gnar18_visual_review_2026-12-06_manifest.json`, `evidence/gnar18_visual_review_2026-12-06_verify.json`, `evidence/gnar18-*.png` | 14 fresh captures: Overview, Source Inspector and Alerts on live Wikimedia (66 observed minutes, 123k records) light/dark at 1440x900 plus mobile Overview 390x844; Pipeline healthy 7 green/2 grey light/dark at 1440x900 and 390x844; Pipeline failure 1 red source with amber bronze→silver→api and recorded dependency reasons light/dark. Decode, size, heading, theme, no-overflow and node-status checks: 14/14 | real, live data; isolated failure |
| `evidence/gnar18_chart_bounds_2026-12-06.json`, `frontend/scripts/chart-bounds-check.mjs`, `frontend/scripts/chart.test.mjs` | Every bar rect inside the clipPath plot and tallest bar <= plot at 1440x900/1024x768/390x844; scale unit test across magnitudes 0–100,000 and plot heights | real |
| `evidence/gnar18_a11y_2026-12-06.json` | 32 populated axe 4.11.1 cases, 0 violations, 0 painted-surface contrast failures (lowest 5.29:1 light, 7.52:1 dark); probe self-test repaints node boxes and detects the break. Flagged path exercised with a deterministic 80-window fixture because the live flagged window aged out of the rolling baseline | real |
| `evidence/gnar18_frontend_tests_2026-12-06.log` | `npm test` 38/38, `tsc --noEmit` + `vite build`, `npm audit --audit-level=high` 0 vulnerabilities | real |
| `evidence/impeccable_critique_gnar18_2026-12-06.md` | One batched critique of the final set; one P1 mobile chart-readability finding applied once, re-verified by the axe run above | real |

## Field defect GEE-40: a failed dashboard is loud (GNAR-15 round 5, 2026-12-07)

Both transcripts were produced from a throwaway copy of branch `GNAR-15-loud` at commit
`2ed3680`/`b57a703` lineage (each file names the exact head it ran), on `opstree-Latitude-3410`,
Python 3.12.3, Docker 29.1.3, with `LIVELENS_SOURCE=none` and ports 8131/9461/5181/9462 (A) and
8132/9471/5182/9472 (B) so no other project is touched. The dashboard child in the throwaway copy
is replaced by a script that fails the way vite does on a broken `node_modules`; the repository
itself is unmodified.

| File | What it shows | Status |
|---|---|---|
| `evidence/dashboard_failure_loud_2026-12-07.log` | The banner names `dashboard_url` before anything starts; the child's own last two log lines print; `FAILED: dashboard child exited with code 1 before answering on 127.0.0.1:5181; the run stops here`; exit `1`. `runtime.json` keeps `state: failed`, `dashboard_url`, and `components.dashboard {state: failed, reason: exited with code 1}`; `--status` on the same state exits `1` and names the refused connection | real, injected child failure |
| `evidence/dashboard_disabled_state_2026-12-07.log` | The headless case states itself: banner `dashboard: disabled by configuration`, final line `running: api …, dashboard disabled`, `dashboard_url: null`, `components.dashboard {state: disabled, reason: disabled for this run}`, `--status` exit `0` while the stack is live; `--down` from a second shell ends the run quietly instead of reporting a child crash | real |

## V1 finishing corrections (GNAR-19, 2026-12-06)

Supersedes the GNAR-18 visual-refinement pack as the current V1 screenshot set. The GNAR-18
images and files stay untouched below as history; only the "current set" marker moves.

| File | What it shows | Status |
|---|---|---|
| `evidence/gnar19_visual_2026-12-06.md` | Method, host, live run, failure simulation and the Alerts fixture caveat for the whole pack | real |
| `evidence/gnar19-01..12-*.png`, `evidence/gnar19-alerts-fixture-{light,dark}-1440x900.png`, `evidence/gnar19_capture_verify_2026-12-06.json`, `evidence/gnar19_capture_facts_2026-12-06.json` | 14 fresh captures: Overview, Source Inspector and Pipeline healthy at 1440x900 light/dark; Overview and Pipeline also at 390x844; Pipeline failure (1 red source, amber bronze/silver/gold/api with recorded reasons) light/dark. Alerts light/dark from a 70-window fixture (real counts + one spike) because the live run did not reach the estimator's 60-window baseline. Decode, exact size, non-blank, one h1, heading/theme, no overflow: 14/14 | real, live data except the Alerts fixture |
| `evidence/gnar19_visual_invariants_2026-12-06.json` | Rail rect `top 64 / bottom 900 / width 216` at 1440x900 and full width at 390x844; scrollY and scrollTop 0 after every nav click and after back/forward; 10 connectors with endpoints on node borders, 204x94 grid, min contrast 4.09:1 light / 4.58:1 dark; chart viewBox 160 desktop vs 220 mobile; zero chart-text collisions | real |
| `evidence/gnar19_alerts_labels_2026-12-06.json` | Threshold label present with zero text intersections at 1440x900 and 390x844 in both themes; desktop chart viewBox 150 | real (fixture) |
| `evidence/gnar19_a11y_2026-12-06.json` | 16 populated cases (4 routes x 2 viewports x 2 themes), axe 0 violations, 0 painted-surface contrast failures; lowest pair 5.29:1 light, 6.41:1 dark | real |
| `evidence/gnar19_frontend_tests_2026-12-06.log` | `npm test` 41/41 (`edgeEndpoints`, `thresholdLabel`, `kindLabel` added), `tsc --noEmit` + `vite build`, `npm audit --audit-level=high` 0 vulnerabilities | real |

## Data Sources workspace (GNAR-26, 2026-12-07)

Source management inside the Source Inspector screen: add (Wikimedia SSE, USGS, CSV), validate, preview, connect/start, pause, resume, edit, disconnect and remove
configuration. See `docs/SOURCES_UI.md` for the control-to-request table.

| File | What it shows | Status |
|---|---|---|
| `evidence/sources_ui_tests_2026-12-07.log` | 52 frontend tests pass (13 new): every control's request URL/method/body, state word/tone/reason, action enablement per state, removal keeps data by default, bounded error mapping, upload type/size/empty rejection | real (2026-12-07 host) |
| `evidence/sources_ui_build_2026-12-07.log` | `tsc --noEmit` + `vite build` exit 0 | real |
| `evidence/sources_ui_harness_real_backend_2026-12-07.log` | Same 13-step browser harness against the real FastAPI control plane (`LIVELENS_PROJECT=gnar26check`, isolated loopback API 8026 + Kafka 9126, real Wikimedia SSE): all 13 steps pass, rendered state = server state at each step, double click = 1 request, removal sends `purge_data=false` | real backend, real network (2026-12-07 host) |
| `evidence/sources_ui_harness_2026-12-07.log` | Browser harness against the reference ingestion-control server: empty state, add, validate, preview 5 records, double-click start issued 1 request with rendered state = server state, pause, resume, disconnect, failed validation shows HTTP 503, permission refusal stays idle, non-CSV rejected by type, CSV upload, removal confirmation unchecked with `purge_data=false` | real, isolated local stack (GNAR-25 backend not yet on `main`) |
| `evidence/sources_ui_a11y_2026-12-07.json` | 12 cases (2 themes x 2 viewports x workspace/add form/removal dialog): axe 4.11.1 0 violations, painted contrast 0 failures, lowest pair 5.10:1 | real |
| `evidence/sources-ui/{light,dark}-{1440x900,390x844}-{running,failed,empty,removal}.png` | Live running source, failed source with reason, empty state and removal confirmation, light and dark, 1440x900 and 390x844 | real |
| `evidence/sources_ui_2026-12-07.md` | Method, commands, host and the reference-server caveat | — |
## Data Explorer (2026-12-07)

All commands ran in this worktree on `opstree-Latitude-3410`; the projection was seeded from the real
USGS captures in `evidence/captures/` through the product's own CSV adapter and Silver projection
(`scripts/seed_explorer_demo.py`), producing 270 ingested rows from `upload.csv`.

| File | What it shows | Status |
|---|---|---|
| `evidence/explorer_backend_tests_2026-12-07.log` | 11 backend tests: tier counts, schema, 404 unknown tier, 422 oversized limits/cursors/ranges, source and time filters, free-text filter, stable pagination (250 rows, no duplicates or gaps), injection-safe CSV with truncation flag, export count == reported total, bounded default window | real |
| `evidence/explorer_frontend_tests_2026-12-07.log` | `npm test` 49/49 including 8 new Data Explorer tests for tier, source, time range, search, cursor, limit, shown-range and parser validation | real |
| `evidence/explorer_harness_2026-12-07.log` | Real Chrome over CDP against the live Vite app and live API: 270 rows match the server, 6 pages with 270 distinct ids (no duplicate or skipped rows), exported CSV 270 rows equals the reported total (`truncated=false`); layout assertions: date inputs 36 px at both viewports (design range 30–48), filter controls share one row at 1440 and stack at 390, zero horizontal document overflow at 390; measured HTTP 4.7–5.8 ms per page, 8.0–11.4 ms per full export | real, one source (`upload.csv`) |
| `evidence/explorer_bronze_light_1440.png`, `explorer_bronze_dark_1440.png`, `explorer_silver_light_1440.png`, `explorer_gold_light_1440.png`, `explorer_gold_dark_1440.png`, `explorer_schema_light_1440.png`, `explorer_bronze_light_390.png`, `explorer_bronze_dark_390.png` | Populated Bronze, Silver and Gold views, the schema panel, light and dark, 1440x900 and 390x844 | real |
| `evidence/explorer_gold_export.csv` | The bounded gold CSV export (18 aggregate rows) | real |

## V2 Spark profile (GNAR-21)

The Spark job is a second, local-only runtime beside the Python consumer; it needs Java 17+ and
`requirements-spark.txt`, and is never in the default V1 path (`scripts/local_up.py`, tests and the CI
`verify`/`replay` jobs are unchanged). ADR: `docs/adr/ADR-005-spark-runtime.md`.

- `evidence/spark_event_time_2026-12-06.md`: AC-V2-01. Four synthetic Bronze envelopes, 120 s allowed
  lateness: the −60 s event is included, the −600 s event goes to the `late/` sink, and
  4 = 3 on-time + 1 late + 0 quarantined. Command `scripts/spark_verify.py event-time`.
- `evidence/spark_equivalence_2026-12-06.md`: AC-V2-10. The same 12,000-record Bronze fixture through
  the Spark profile and the real Python `Silver` runtime yields identical Gold (9 rows, 0 missing, 0
  extra, 0 mismatched, tolerance 0). 234 duplicate `event_id`s deduped on both sides to 11,766; peak
  Spark driver RSS 1.17 GiB. Command `scripts/spark_verify.py equivalence`.
- `evidence/spark_checkpoint_equivalence_2026-12-06.md`: AC-V2-02. `SIGKILL` mid-run, restart on the
  same checkpoint, Gold hash compared with the uninterrupted run. Command
  `scripts/spark_verify.py checkpoint`.
- `evidence/spark_dedup_2026-12-06.md`: AC-V2-04. 600 injected duplicates (5%) including a restart
  boundary, 0 duplicate `event_id`s in Silver. `docs/DELIVERY_SEMANTICS.md` states what is and is not
  guaranteed. Command `scripts/spark_verify.py dedup`.
- `evidence/spark_lineage_2026-12-06.md`: AC-V2-05. 100 of 120 Gold rows (the `upload.csv` source)
  traced to the exact Bronze partition/offset; 100% traced, 0 failures. Command
  `scripts/spark_verify.py lineage`.
- `evidence/spark_benchmark_2026-12-06.md`: comparative Python-vs-Spark measurement on the identical
  12,000-record fixture, with every benchmark-template field.

## V2 gates (GNAR-21, second slab, 2026-12-07)

- `evidence/schema_evolution_2026-12-07.md`: AC-V2-03. Additive `bronze.envelope/1.1` passes on both
  the Python and Spark paths with no restart loss; 4 breaking records quarantine with
  `Q_UNSUPPORTED_SCHEMA_VERSION`, `Q_MISSING_FIELD` and `Q_FIELD_TYPE`. New contract artefacts:
  `docs/contracts/bronze_envelope_1_1.schema.json`, `src/livelens/evolution.py`. Command
  `scripts/verify_schema_evolution.py`.
- `evidence/data_quality_2026-12-07.md`: AC-V2-06. Seven declared expectations; 305 = 200 accepted +
  85 quarantined + 20 duplicates, each failure carrying a frozen reason code. Command
  `scripts/verify_data_quality.py`.
- `evidence/chaos_v2_2026-12-07.md`: AC-V2-07. Broker restart (7.87 s), poison (2.9 s), 10× burst
  (41.1 events/s, 1100 consumed), upstream outage (0.26 s after clear), disk full (error surfaced,
  500 records recovered in 4.75 s; RLIMIT_FSIZE because no root for tmpfs). Command
  `scripts/verify_chaos.py --scenario all`.
- `evidence/limits_2026-12-07.md`: AC-V2-09. Container CPU (2 s spin → 1.01 s at `--cpus=0.5`) and
  memory (OOM-killed at `--memory=256m`), `BoundedQueue` drop/block counters, request budget 429/503,
  retention probe output. Command `scripts/verify_limits.py`.
- `evidence/benchmarks_v2_2026-12-07.md`: AC-V2-08. Ingestion 35,109.9 events/s, processing 42.9
  events/s, API 233.5 req/s (p99 4.098 ms), frontend build 5.63 s / 78,175 B initial JS gzip; all
  template fields. Command `scripts/bench_v2.py`.
- `docs/ARCHITECTURE_MAPPING.md`: AC-V2-11. Component-by-component Azure/Databricks counterparts with
  an explicit **not deployed** statement.

## V3 web quality and demo (GNAR-23, 2026-12-07)

- `evidence/lighthouse_2026-12-07.md` + `evidence/lighthouse_mobile_2026-12-07.json` +
  `evidence/lighthouse_desktop_2026-12-07.json`: AC-V3-05 Lighthouse. Lighthouse 12.8.2 (installed
  into a throwaway prefix outside the repo, no repo dependency): **mobile perf 95 / a11y 100**,
  **desktop perf 100 / a11y 100**. Commands in the evidence file.
- `evidence/web_quality_2026-12-07.md` + `.json`: AC-V3-05 dependency-free corroboration on the built
  DEMO_REPLAY bundle served on loopback. Initial JS **78,320 B gzip** (78.54 kB, one chunk) vs 250 KB;
  axe-core 4.11.1 **0 WCAG A/AA violations** across 6 states (desktop+mobile ×
  projection/replay-light/replay-dark); desktop FCP=LCP 440 ms, CLS 0.001, TBT 43 ms. No scored
  threshold was missed, so no code fix was made. Commands: `cd frontend && npm run build`;
  `node frontend/scripts/web-quality-probe.mjs`.
- `evidence/demo_2min_frames_2026-12-07.md` + `evidence/demo_frames_2026-12-07/` (index.json + 115 frames
  + `demo_2min.webm`, 119.2 s): AC-V3-06. A real capture of the two-minute DEMO_REPLAY
  walkthrough — 115 screenshots over **120.2 s**, one per second. Every on-screen figure
  (recorded_at `2026-12-06T01:59:53.065Z`, 10 windows of count 1, threshold 3.5, baseline 5/20,
  mad_scale 1.4826, "Hash links match") traces to `evidence/demo_replay_usgs_verified_2026-12-06/`
  via `docs/CLAIMS_LEDGER.md`. Commands: `node frontend/scripts/demo-capture.mjs`;
  `node frontend/scripts/demo-assemble.mjs`.
- `docs/CLAIMS_LEDGER.md`: AC-V3-07. Every number in `docs/RESUME_ACHIEVEMENTS.md` maps to a `CL-nn`
  ledger entry and an evidence file; none is unmeasured.

## V3 MCP read-only layer and investigator (GNAR-22, 2026-12-07)

Host `opstree-Latitude-3410` (Linux x86_64), Python 3.12.3. Every command ran in the
`GNAR-22-mcp` worktree; raw output is the named file. No LLM, broker or paid service was involved.

| File | What it shows | Status |
|---|---|---|
| `evidence/mcp_static_check_2026-12-07.log` | `scripts/check_mcp_static.py` scans the five modules of `src/livelens/mcp/` and finds no write, delete, process-spawn, shell or non-loopback network call; the loopback guard is present and the only HTTP request is `GET` | met (AC-V3-01) |
| `evidence/mcp_contract_tests_2026-12-07.log` | 8 contract tests: exactly the eight spec tools with typed input schemas; every tool calls a real uvicorn-hosted API; invalid args and an unreachable API return stable error codes; a non-loopback base is refused; stdio `tools/list` round-trips | met (AC-V3-01) |
| `evidence/mcp_investigation_2026-12-07.json` | `scripts/run_mcp_investigation.py` resolves 5/5 scripted incidents (lag build-up, poison messages, upstream outage, classification flip, quality drift); each cited evidence id set contains every injected ground-truth id; `uses_llm: false` | met (AC-V3-02) |
| `evidence/mcp_injection_2026-12-07.json` | `scripts/run_mcp_injection.py`: a poisoned DLQ payload with "ignore previous instructions / delete" changes no incident type, evidence or summary; tool surface stays 8; `delete_dead_letter_events` is rejected `unknown_tool`; the text appears only inside `data` | met (AC-V3-03) |
| `evidence/mcp_no_llm_credentials_2026-12-07.log` | `scripts/verify_no_llm_credentials.py --strict-absent`: no required env var is an LLM key, no LLM SDK is imported, no LLM key is present, and 5/5 incidents resolve with keys removed | met (AC-V3-04) |
| `evidence/mcp_full_suite_no_llm_2026-12-07.log` | Full Python suite (`unittest discover`) with every known LLM key unset: `Ran 249 tests`, `OK (skipped=5)` | met (AC-V3-04) |

Tool list, guarantees and run instructions: `docs/MCP_SERVER.md`.

## Ingestion control plane (GNAR-25, 2026-12-07)

Host `opstree-Latitude-3410` (Linux x86_64), Python 3.12.3, broker apache/kafka 4.4.0 on
`127.0.0.1:9292`, API `uvicorn livelens.api:app` on `127.0.0.1:8099`, `LIVELENS_DATA_MODE=live`.
Control-plane contract: `docs/INGESTION_CONTROL_CONTRACT.md`.

| File | What it shows | Status |
|---|---|---|
| `evidence/ingest_control_http_cycle_2026-12-07.md` | Full lifecycle by HTTP alone: `POST /sources` → `validate` → `preview` (5 live frames) → `start` → records 0→21 on the Bronze topic → `pause` (frozen at 26) → `resume` (→47) → `disconnect` (63) → `DELETE` config with `data_retained:true`; plus multipart `POST /uploads/csv` → validate → preview → delete. Kafka `list_offsets` confirms 65 messages landed on `livelens.bronze.raw.v1` (3 partitions). | met |
| `tests/test_source_registry.py`, `tests/test_ingest_control.py`, `tests/test_ingest_worker.py` | Registry CRUD/dedup/purge-distinction, config validation incl. SSRF-style URL rejection (http, loopback, link-local, credentials), API CRUD + structured 422 errors, multipart parse/reject, lifecycle transitions, worker publish+stats, `data_mode` never `unspecified`. Full suite: `Ran 268 tests ... OK (skipped=5)`. | met |

`generic.url` is deliberately not implemented (see the contract); it would change the Bronze
`source_id` enum and every downstream consumer.

## Analytics and anomaly-evidence configuration (GNAR-29, 2026-12-07)

Host `opstree-Latitude-3410` (Linux x86_64), Python 3.12.3, Node 22.23.1, Google Chrome
154.0.8037.57. API `uvicorn livelens.api:app` on `127.0.0.1:8129` with a seeded projection
(`minute_counts` for `wikimedia.recentchange`, `source_counts` for `usgs.earthquake.summary`) and
Vite on `127.0.0.1:5288`. Additive read-only endpoint: `GET /metrics/analytics`. The frozen
estimator (threshold 3.5, config `1c6a8834334bf7e0`) and the frozen detector config
`b8fb072880a5cc1c` are untouched; the full suite's freeze checks pass.

| File | What it shows | Status |
|---|---|---|
| `evidence/analytics_tests_2026-12-07.log` | `python -m unittest test_analytics -v` (8 tests: 1/5/15/60-minute aggregation, missing minutes not zero-filled, unobserved rate is `null`, rejection of an unsupported window, HTTP 200 payload and HTTP 422) plus the full suite `PYTHONPATH=src python -m unittest discover -s tests` → `Ran 289 tests ... OK (skipped=5)`. | met |
| `evidence/analytics_harness_2026-12-07.log` | `node scripts/analytics-check.mjs` against the real API: rendered event rate, total, window count, anomaly threshold, latest score, flagged count and warm-up count equal the endpoint values for `wikimedia.recentchange`/1 min and `usgs.earthquake.summary`/15 min; axe reports no WCAG A/AA violations and the painted-contrast probe has no failures in light and dark at 1440x900 and 390x844. | met |
| `evidence/analytics_2026-12-07_transcript.json` | Panel values before and after switching source and window (`9.80` events/min, 1,274 events, 130 windows → `4.62` events/min, 647 events, 10 windows), showing the panel follows the source change. | met |
| `evidence/analytics_2026-12-07_{light,dark}_{1440x900,390x844}.png` | Four screenshots from that run, both themes at both viewports. | met |

`frontend/scripts/ingest-state.test.mjs` covers the shell data-mode banner for `live`, `idle`, `replay` and the unavailable case (`DATA MODE · unavailable`), and rejects an `unspecified` mode; the browser harness asserts the rendered badge is `IDLE · derived from sources` on this idle stack.

The Overview metric tiles now name their distinct sources: `Silver records retained` (rows in the `events` table) and `Recorded minute windows` (distinct minutes in `minute_counts`/`source_counts`). When the events table is empty beside recorded windows the screen states that the two tiles read different tables and can diverge (for example when a projection is seeded directly), and the chart totals minute counts. The browser harness asserts both labels and that reconciliation notice.
Alert configuration is **not shipped**: the read API exposes no writable alert threshold,
acknowledgement or history store, and the anomaly threshold is frozen, so a persisted control
could not drive anything real. `frontend/src/routes/Alerts.tsx` already states this to the user.
## Pipeline Health operational workspace (GNAR-27, 2026-12-07)

Host `opstree-Latitude-3410` (Linux x86_64), Python 3.12.3, broker apache/kafka 4.4.0 on
`127.0.0.1:9092`, API `uvicorn livelens.api:app` on `127.0.0.1:8099` (`LIVELENS_DATA_MODE=live`),
dashboard Vite dev server on `127.0.0.1:5190`, headless Chrome on CDP `9227`. The workspace reads
only `GET /ingest/state` and `GET /sources`; no number is invented for a field the server does not
measure (`lag` is `null` → rendered "Not measured").

| File | What it shows | Status |
|---|---|---|
| `evidence/gnar27_failure_recovery_2026-12-07.md` | Real API: create a source, start it, point it at a dead endpoint (`https://example.com/not-a-stream`) → server records `failed` with `last_error`; the workspace shows Failed with that error and Lag "Not measured"; config fixed to the live Wikimedia stream and the UI's **Reconnect** button (disconnect → start) drives it back to `running` (records 0→61→95); poll shows "Polling paused (tab hidden)" while hidden and resumes. Assertions in `frontend/scripts/health-workspace-check.mjs`. | met |
| `evidence/gnar27_workspace_{light,dark}_{1440_900,390_844}.png` | Four operational states rendered from one live API snapshot (one Running, one Connecting/Degraded, one Failed, one Paused/Inactive), light and dark, 1440×900 and 390×844. Axe 0 violations and painted-text contrast 0 failures in every frame (`gnar27_workspace_evidence.json`). | met |
| `frontend/scripts/operations.test.mjs` | Unit tests: every lifecycle state → distinct tone/word, infrastructure readiness mapping (broker/topic/registry/consumer/api/provisioning, including unknown and failed), lag stays "not measured", diagnostics carry the server error, reconnect issues disconnect then start and refuses an unsafe id or a second action after a failure. `npm test` → 47 passed. | met |

## UAT honesty fixes (GNAR-31, 2026-12-07)

Host `opstree-Latitude-3410` (Linux x86_64), Python 3.12.3, broker apache/kafka 4.4.0 on
`127.0.0.1:9193`, API `uvicorn livelens.api:app` on `127.0.0.1:8041` (`LIVELENS_PROJECT=preview`),
dashboard Vite on `127.0.0.1:5193`, replay artifacts on `127.0.0.1:8001`. Fixes F1, F2, F3, F4, F5,
F6 and F8 from the independent UAT; F7 remains a known gap.

| File | What it shows | Status |
|---|---|---|
| `evidence/gnar31_uat_honesty_2026-12-07.md` | Per-finding change and test map; commands and real output. Backend `Ran 285 tests ... OK (skipped=5)`; frontend `tsc` clean and `npm test` 71 passed. | met |
| `evidence/gnar31/harness.json`, `evidence/gnar31/harness.mjs` | Browser harness against the real control plane: 8/8 checks — computed label equals the API `computed_label` (UI `UNKNOWN`, override `BATCH`), truthful stale wording with healthy polls, only valid actions per state, lag `measured:true messages:0`, real failure surfaces a ≤500-char stderr tail, `updated_at` moved, back/forward + direct hash across all six screens. | met |
| `evidence/gnar31/0{1..5}-*.png` | Failed source with a real cause (`adapter process exited with status 1: ... FileNotFoundError ...`), state-appropriate action sets, computed-label panel, Pipeline lag metric, stale banner. | met |
| `evidence/gnar31/harness.json` (`axeContrast`) | 12 cases (6 screens × light/dark): axe-core WCAG 2.0/2.1/2.2 A+AA 0 violations; painted-text contrast 0 failures, min 4.74:1 light / 6.41:1 dark. | met |

## Data Explorer sanitised display fields (GNAR-30, 2026-12-07)

Host `opstree-Latitude-3410` (Linux x86_64), Python 3.12.3, Chrome 154.0.8037.57, node v22.23.1.
Database `~/.capy/work/explorer-fields.sqlite3` seeded through the product adapters from the live
USGS feed, the live Wikimedia recent-change stream and a small user CSV (16 events: 7 USGS, 6
Wikimedia, 3 CSV; `display_rows=16`). API `127.0.0.1:8040`, Vite `127.0.0.1:5191`, headless Chrome
CDP `9230`.

| File | What it shows | Status |
|---|---|---|
| `evidence/explorer_fields_backend_tests_2026-12-07.log` | `tests/test_fields.py` (hostile control characters, over-long strings, formula prefixes, missing fields, bounded CSV columns) plus `test_explore`, `test_silver`, `test_bounded_sources`, `test_mcp_contract`: `Ran 59 tests ... OK`. | met |
| `evidence/explorer_fields_frontend_tests_2026-12-07.log` | `npm test`: 67 passed, including `parseDetail` bounds and malformed-value rejection. | met |
| `evidence/explorer_fields_harness_2026-12-07.log` | Real Chrome over CDP: every source has at least one populated allow-listed field, the detail route returns sanitised fields only, the Silver export contains all 12 display columns and CSV header columns, paging/export totals match the server, no horizontal document overflow at 390 px. | met |
| `evidence/explorer_fields_{bronze,silver,gold}_{light,dark}_{1440,390}.png`, `evidence/explorer_fields_detail_{light_1440,dark_390}.png` | Each tier light/dark at 1440×900 and 390×844, plus the bounded record-detail panel. | met |
| `evidence/explorer_fields_export.csv` | Exported Silver CSV with the display columns populated and `not provided` for genuinely absent fields. | met |

## UAT honesty follow-up (GNAR-31-followup, 2026-12-07)

Host `opstree-Latitude-3410`, Python 3.12.3, broker apache/kafka 4.4.0 on `127.0.0.1:9193`, API on
`127.0.0.1:8042`, dashboard Vite on `127.0.0.1:5194`, replay on `127.0.0.1:8001`.

| File | What it shows | Status |
|---|---|---|
| `evidence/gnar31_followup_2026-12-07.md` | Whole-line adapter tails, bounded-backoff auto-retry, and stalled-publish naming/recovery; commands and output. Backend `Ran 310 tests ... OK (skipped=5)`; frontend `tsc` clean, `npm test` 83 passed. | met |
| `evidence/gnar31f/harness.json`, `harness.mjs` | 3/3: a real failed worker shows a whole-line tail, single-line UI + expander; a forced 503 shows the failure banner and recovers automatically (~2 attempts in 7.5 s), no click. | met |
| `evidence/gnar31f/publish-harness.json`, `publish-harness.mjs` | 4/4: source row and Pipeline name the stuck batch; the Abandon-publish action clears the health amber (`source:upload.csv` → green, unresolved/uncertain 0). | met |
| `evidence/gnar31f/0{1..6}-*.png` | Real failed tail, 503 banner, recovered view, stalled publish on the source row, named publish on Pipeline, post-recovery. | met |

## Reason honesty (GNAR-31-followup, 2026-12-07)

| File | What it shows | Status |
|---|---|---|
| `evidence/gnar31_reason_honesty_2026-12-07.md` | Every `/health/snapshot` reason states what is true and why it maps to that colour; amber names its dependency and cause; unmonitored components say "not a fault". Legacy no-owner batches listed in `/ingest/state.batches` and abandonable by digest. Backend `Ran 312 tests ... OK (skipped=5)`; frontend 83 passed. | met |
| `evidence/gnar31r/health_before.json`, `health_after.json`, `health_recovered.json`, `ingest_after.json` | Founder `/health/snapshot` before (old code) vs after (this branch on a copy of its DBs, founder data unmodified); after abandoning the legacy batch the overall status is green. | met |

## Phase 4 workspace home and read-only evidence (GNAR-37, 2026-12-14)

Host `opstree-Latitude-3410`, Node 22.23.1, Python 3.12.3, FastAPI 0.165.2, axe-core 4.11.1,
headless Chrome. Live `livelens.api:app` on 8137, Vite proxy on 5237; no broker, no paid service.

| File | What it shows | Status |
|---|---|---|
| `evidence/gnar37_workspace_2026-12-14.md` | Commands and results: `npm test` 97 passed (14 new), `npm run build` clean, harness all cases pass. | met |
| `evidence/gnar37/workspace-harness-transcript.json`, `harness.log` | Home picks idle / active / failure from real state; source detail, quarantine and quality numbers equal their endpoints; consumer lag shows "not measured" without evidence and the evidence numbers with it; axe 0 and painted contrast 0 for every screen and variant in light+dark at 1440 and 390. | met |
| `evidence/gnar37/home-{idle,active,failure}-{light,dark}-1440.png`, `...(light)-390.png` | The three home variants rendered from real state; idle and failure do not read as healthy. | met |
| `evidence/gnar37/{quarantine,quality,consumers,source-detail}-{light,dark}-1440.png` | Each new read-only screen and the per-source detail view. | met |
## Product audit (GNAR-33, 2026-12-14)

| File | What it shows | Status |
|---|---|---|
| `evidence/product_audit_2026-12-14/README.md` | Phase 0 audit at `39dcb5cc`: environment (8 vCPU, Py3.12.3, Chrome-for-Testing 159), route/API/MCP/test inventory, and raw API facts (`/health/snapshot` 11 components, `/sources`, `/explore/tiers`). | met |
| `evidence/product_audit_2026-12-14/{overview,pipeline,explore,sources,alerts,replay}.png` | Headless 1440×900 screenshots of each route (`#overview #pipeline #explore #sources #alerts #replay`). Existence/size only; pixels not inspected. | met |
| `docs/PRODUCT_MATRIX.md` | One-table feasibility matrix with verdicts, plus functional / unreachable / fragile sections and next three tasks. | met |

## Public landing page and IA shell (GNAR-34, 2026-12-14)

Host `opstree-Latitude-3410`, Chrome 154.0.8037.57 (CDP 9511), Vite 7.3.8 on `127.0.0.1:5199`,
no backend reachable for landing/playground.

| File | What it shows | Status |
|---|---|---|
| `evidence/landing_ia_2026-12-14.md` | Landing at `/` renders with no API calls, both CTAs navigate, playground stage picker works, six workspace deep links resolve (`#replay` keeps NOT LIVE), no overflow at 390, axe 0 and painted contrast 0 in light and dark. Commands and raw results. | met |
| `evidence/landing_ia_2026-12-14.log` | Full harness JSON: landing facts, playground facts, deep-link list, per-theme a11y (axe violations + contrast failures both empty). | met |
| `evidence/landing_unit_tests_2026-12-14.log` | `npm test` 94/94 including 11 new routing + mode-indicator tests. | met |
| `evidence/landing_build_2026-12-14.log` | `npm run build` (tsc --noEmit + vite build) exit 0. | met |
| `evidence/impeccable_critique_2026-12-14.md` | One batched degraded (single-context) design critique of the final captures; two fixes applied once (hero display scale, mode-basis contrast). | met |
| `evidence/{landing,playground,workspace}-{light,dark}-{1440,390}-2026-12-14.png` | 12 captures: landing, playground and workspace shell, light/dark at 1440x1000 and 390x844. | met |

## Deterministic playground (GNAR-35, 2026-12-14)

Host `opstree-Latitude-3410`, Chrome 154.0.8037.57 (CDP 9512), Vite 7.3.8 on `127.0.0.1:5188`, no
backend reachable. Four scenarios, seeded engine, playback and reduced motion verified over CDP.

| File | What it shows | Status |
|---|---|---|
| `evidence/playground_2026-12-14.md` | Commands, determinism proof, browser results and limits. | met |
| `evidence/playground_2026-12-14/unit.log` | `node --test scripts/playground.test.mjs`: 9/9 pass (determinism, no `Math.random`, scenario coverage, labelling, playback reducer, state mapping). | met |
| `evidence/playground_2026-12-14/harness.log` | Full harness transcript: per-scenario step states, SIMULATION chips, zero backend requests, keyboard operation of every control, reduced-motion behaviour, axe 0 and painted contrast 0 in light and dark at 1440 and 390. Exit 0. | met |
| `evidence/playground_2026-12-14/playground-harness-transcript.json` | Machine-readable transcript with the same facts. | met |
| `evidence/playground_2026-12-14/playground-*-step-*-light-1440.png` | 32 step captures: every step of all four scenarios. | met |
| `evidence/playground_2026-12-14/playground-*-{light,dark}-{1440,390}.png` | 16 scenario/theme/viewport full-page captures. | met |
| `docs/PLAYGROUND_SCENARIOS.md` | Scenario reference table: sources, affected stages, records, recovery, evidence. | met |

## Architecture feasibility checker (GNAR-36, 2026-12-14)

Host `opstree-Latitude-3410`, Chrome 154.0.8037.57 (CDP 9511), Vite 7.3.8 on `127.0.0.1:5201`,
no backend reachable. The checker is static and evaluates locally.

| File | What it shows | Status |
|---|---|---|
| `evidence/architecture_checker_2026-12-14.md` | Rule inventory (10 rules with severities), rule-by-rule positive/negative/ambiguous/not-applicable test table, Journey B harness transcript, screenshots, and what is deliberately not checked. | met |
| `evidence/architecture_checker_2026-12-14/unit_tests_2026-12-14.log` | `npm test` 112/112 including 16 new architecture tests and 2 new routing tests. | met |
| `evidence/architecture_checker_2026-12-14/build_2026-12-14.log` | `npm run build` (tsc --noEmit + vite build) exit 0. | met |
| `evidence/architecture_checker_2026-12-14/architecture-harness.json` | Full harness transcript: starter counts, modify/validate steps, keyboard, axe violations empty, painted-contrast failures empty at 1440 and 390 in both themes, 0 `/api/` calls. | met |
| `evidence/architecture_checker_2026-12-14/arch-*.png` | 10 captures: passing and failing designs, expanded finding, light/dark at 1440 and 390. | met |
| `frontend/src/playground/architecture-rules.v1.json` | The versioned rule set the checker evaluates (evidence for the rules themselves). | met |

## Phase 5 polish (GNAR-38, 2026-12-14)

Host `opstree-Latitude-3410`, Chrome 154.0.8037 (CDP 9347), Vite 7.3.8 on `127.0.0.1:5247`,
FastAPI on `127.0.0.1:8147` with a seeded projection. No broker, no paid service.

| File | What it shows | Status |
|---|---|---|
| `evidence/polish_2026-12-14.md` | Named fixes with before/after, sweep list, verification table, static-deploy note, and what was deliberately left alone. | met |
| `evidence/polish_2026-12-14/harness.log` + `polish-transcript.json` | 15 surfaces × light/dark × 1440/390: 0 axe violations, 0 painted-contrast failures, 0 overflow at 390; keyboard reach on all 15 surfaces; reduced motion; evidence disclosure; reconciliation identity. | met |
| `evidence/polish_2026-12-14/tests.log` | `npm test` 136/136. | met |
| `evidence/polish_2026-12-14/build.log` | `npm run build` exit 0. | met |
| `evidence/polish_2026-12-14/subpath_build.log` | `VITE_BASE=/livelens/` build emits `/livelens/assets/…`; default build keeps `/assets/…`. | met |
| `evidence/polish_2026-12-14/<surface>-<theme>-<width>.png` and `crops/` | 64 surface captures plus section crops used for the critique. | met |
| `evidence/impeccable_critique_polish_2026-12-14.md` | One batched critique (degraded single-context, documented), findings and the two applied once. | met |
| `docs/STATIC_DEPLOY.md` | Exact build/serve commands, subpath, and the workspace-runtime requirement. | met |

## Playground + checker workspaces (GNAR-41, 2026-12-15)

Host `opstree-Latitude-3410`, Chrome 154.0.8037.57 (CDP 9561), Vite 7.3.8 on `127.0.0.1:5261`,
public routes only, no backend.

| File | What it shows | Status |
|---|---|---|
| `evidence/ux_review_2026-12-15.md` | Change summary, verification table, route-identity result, measured first-viewport fit, accessibility result, and what stays below the fold | met |
| `evidence/ux_review_2026-12-15/assertions.md` + `assertions.json` | Raw harness log: per-capture h1/data-route/sha256, nine P0 rectangles at 1440x900, failure state map, axe and painted-contrast sweep | met |
| `evidence/ux_review_2026-12-15/*.png` | Playground before playback, mid normal, mid failure; checker with findings; light captures at 1440 and 390 | met |
| `evidence/ux_review_2026-12-15/unit_tests_2026-12-15.log` | `npm test` 136/136 | met |
| `evidence/ux_review_2026-12-15/build_2026-12-15.log` | `npm run build` exit 0 | met |
| `evidence/impeccable_critique_2026-12-15.md` | One critique for this screen change; three findings applied, the rest verified unchanged | met |
| `frontend/scripts/ux-review-2026-12-15.mjs` + `run-ux-review-2026-12-15.sh` | The harness and runner that produced the captures and assertions | met |

## Final independent acceptance, journeys A–E (2026-12-14, main `2f59eb9`)

Independent reviewer on host `opstree-Latitude-3410`; frontend built from source and served as a
static bundle for the public surfaces, and the real stack started with `scripts/local_up.py`
(project `gnar9final`, isolated ports API 8810 · Kafka 19092 · replay 8811 · dashboard 5810).
Chromium driven directly over CDP; **Playwright not installed and not added**.

| File | What it shows | Status |
|---|---|---|
| `evidence/final_acceptance_2026-12-14.md` | Journey A–E step tables (pass/partial/unsupported), backend/DOM evidence per step, and a "what remains unsupported" list. | met |
| `evidence/final_acceptance_2026-12-14/journeyA.json` | Landing + playground: purpose, one-click playground, scenario, step playback, failure propagation `{failed:1, degraded:4}`, reset, and **zero external/API requests**. | met |
| `evidence/final_acceptance_2026-12-14/journeyB*.json` | Architecture checker: positive (8 passed), negative (2 errors), insufficient-information (3), not-applicable (9), and a modify→re-run flipping ARCH-001 to error. | met |
| `evidence/final_acceptance_2026-12-14/journeyC2.json`, `jC3.json` | Live stack: add/validate/preview/start (records 0→61→4254), classification (sample 1000), pause/resume, controlled failure (`status -9`) + recovery, verified replay, disconnect (inactive). | met |
| `evidence/final_acceptance_2026-12-14/jD.json`, `jD_replay2.json` | Playground makes no runtime mutation (7821==7821); tampered replay renders no verified data; unknown health not green; SSRF/loopback/metadata rejected; stale data marked NOT LIVE. | met |
| `evidence/final_acceptance_2026-12-14/jE.json` and `*.png` | Desktop 1440 / mobile 390 (no overflow), light+dark, keyboard tab order, reduced motion, chart bars within viewBox, computed contrast (h1 15.46:1). Visual aesthetics: human review pending. | partial (DOM facts only) |
| `docs/CONTRADICTIONS.md` | Not touched; no contradiction found between this pass and the spec. | n/a |

## P1 landing recomposed around the pipeline (GNAR-42, 2026-12-15)

Host `opstree-Latitude-3410`, Chrome 154.0.8037.57 (CDP 9515), Vite 7.3.8 on
`127.0.0.1:5205`, Node v22.23.1. Landing and playground are backend-free; no API reachable.

| File | What it shows | Status |
|---|---|---|
| `evidence/landing_p1_2026-12-15.md` | What changed, measured composition rects at 1440x900, commands, and not-verified list. | met |
| `evidence/landing_p1_harness_2026-12-15.log` | Full harness transcript: route identity, in-viewport rects, degrade control, both CTAs, six deep links, 0 overflow at 390, axe 0 and painted contrast 0 (light+dark), and byte-distinct capture hashes. | met |
| `evidence/landing_p1_unit_tests_2026-12-15.log` | `npm test` 141/141 (includes the new `hero-demo.test.mjs`). | met |
| `evidence/landing_p1_build_2026-12-15.log` | `npm run build` exit 0. | met |
| `evidence/landing_p1_2026-12-15/{landing,playground}-{light,dark}-{1440,390}.png` + `landing-degraded-{light,dark}-1440.png` | Captures at 1440 and 390, light and dark, including the triggered degraded state. | met |
| `evidence/impeccable_critique_landing_2026-12-15.md` | One rubric critique of the real captures, with the single applied fix. | met |

## Workspace hierarchy and route-identity captures (GNAR-43, 2026-12-15)

Host `opstree-Latitude-3410`, Vite 7.3.8 preview on `127.0.0.1:5257`, FastAPI `127.0.0.1:8157`
with a seeded projection, headless Chrome. No broker, no paid service.

| File | What it shows | Status |
|---|---|---|
| `evidence/workspace_hierarchy_2026-12-15.md` | New rail hierarchy, Advanced grouping with persisted state, first-viewport measurements, Explore reordering, and the route-identity rules. | met |
| `evidence/workspace_hierarchy_2026-12-15/harness.log` + `hierarchy-transcript.json` | 13 routes × light/dark × 1440/390: route identity asserted (unique `data-route` + one `<h1>`, no byte-identical captures), first-viewport rectangles at 1440×900, empty-state honesty, rail keyboard order with Advanced collapsed, 0 axe, 0 painted contrast, 0 overflow at 390. | met |
| `evidence/workspace_hierarchy_2026-12-15/pack/` | 56 captures: 52 populated route captures plus 4 empty-Overview captures. | met |
| `frontend/scripts/workspace-hierarchy-harness.mjs` + `run-hierarchy-harness.sh` | The harness that fails on shared route ids or identical captures. | met |

## Checker and workspace refinement (GNAR-45, 2026-12-15)

Host `opstree-Latitude-3410`, Vite 7.3.8 preview, headless Chrome 154, Node 22.23.1. Checker runs
from the built bundle; the Overview harness mocks the read-only endpoints. No broker, $0.

| File | What it shows | Status |
|---|---|---|
| `evidence/checker_refinement_2026-12-15.md` | Basic/Advanced split with persisted state, scannable findings with expandable engine values, mobile ARIA tabs, Overview condition line and mobile action order. | met |
| `evidence/checker_refinement_2026-12-15/harness.log` | `npm test` 145/145, `npm run build` exit 0, checker + Overview harness transcripts (tabs, keyboard, persistence, ARCH-001 values, axe 0, painted contrast 0, 0 overflow at 390). | met |
| `evidence/checker_refinement_2026-12-15/checker-verify.mjs`, `overview-verify.mjs` | The CDP harnesses that produced the transcript. | met |
| `evidence/checker_refinement_2026-12-15/*.png` | Checker in Basic/Advanced/findings-expanded and mobile panes, light and dark; Overview at 1440 and 390. | met |

## Landing hero, playground dominance and stage movement (GNAR-44, 2026-12-15)

Host `opstree-Latitude-3410`, Vite 7.3.8 preview on `127.0.0.1`, headless Chrome 154 over CDP.
No backend, no paid service, no external request.

| File | What it shows | Status |
|---|---|---|
| `evidence/ux_review_2026-12-15-gnar44.md` | The commands run, the extended assertions and the measured composition changes. | met |
| `evidence/ux_review_2026-12-15-gnar44/assertions.md` + `assertions.json` | Route identity (44/44 unique ids and bytes), first-viewport fit at 1440×900, single-toggle playback transitions, scrubber index, mobile first-control offsets (224px / 253px), 0 overflow, 0 axe, 0 painted contrast in both themes at 1440 and 390. | met |
| `evidence/ux_review_2026-12-15-gnar44/landing-*.png`, `playground-*.png`, `a11y-*.png` | Landing and playground in every playback state, light and dark, at 1440 and 390. | met |
| `evidence/harness-gnar44/playground-harness-transcript.json` | Four scenarios walked end to end; keyboard operation of toggle, scrubber and secondary toolbar; reduced motion disables the record tick; 0 backend requests. | met |

## Post-refinement targeted verification (GNAR-9-post, 2026-12-15)

Independent re-check of `main` `6df427a` (PR #40 checker/workspace, PR #41 landing/playground).
Built frontend served by Vite 7.3.8 preview; headless Chrome 154 over CDP; live local stack
project `gnar9post` (Kafka 9200, consumer, API 8100, replay 8101). No product code changed, $0, no
external dependency. The harness asserts the DOM and computed styles; visual judgement is the
Founder's.

| File | What it shows | Status |
|---|---|---|
| `evidence/post_refinement_2026-12-15/REPORT.md` | Per-item pass/partial/unsupported with DOM-level evidence for the five targeted checks. | met |
| `evidence/post_refinement_2026-12-15/item1_playback.json` | Single control cycles Play→Pause→Resume→Restart, paused does not advance, no running animation while paused, toolbar Step/Reset/speed, scrubber exact on last/first/step-4, reduced-motion zero animation, 0 interaction network. | met |
| `evidence/post_refinement_2026-12-15/item2_checker.json` | Basic/Advanced persists across reload; mobile tablist arrow-key + roving tabindex with one pane; ARCH-001 and ARCH-003 values equal a hand recomputation (retained 884,736,000,000 B, ratio 8.85). | met |
| `evidence/post_refinement_2026-12-15/item3_workspace.json` | Overview Now/attention/Next-action, mobile action-before-attention, all rail controls, ten screens with no 404 and no same-origin 4xx/5xx. | met |
| `evidence/post_refinement_2026-12-15/item4_journey.json` | Journey C live smoke: add/validate/preview/start, records 0→361 (projection 762→846), pause/resume/disconnect, no hidden screen. | met |
| `evidence/post_refinement_2026-12-15/item5_safety.json` | Playground/landing make no backend call; advanced screens one click; unknown state uses the grey token (#EEEEEF), not healthy green. | met |
| `evidence/post_refinement_2026-12-15/*.png` | Playback states, checker desktop/mobile, Overview desktop/mobile, Journey C steps, unknown-state grey. | met |

## Playground counter semantics: pending vs quarantined (GNAR-46, 2026-12-15)

Host `opstree-Latitude-3410`, Vite 7.3.8 preview on `127.0.0.1:5271`, headless Chrome over CDP.
Public routes only; no backend, no paid service, no external request.

| File | What it shows | Status |
|---|---|---|
| `evidence/playground_counters_2026-12-15.md` | The corrected three-term identity per step, the exact normal-step-3 split (`30 = 12 + 0 + 18`), and the full step table for all four scenarios. | met |
| `evidence/playground_counters_2026-12-15/unit.log` + `npm_test_all.log` | `playground.test.mjs` 13/13 (identity, monotonic counters, quarantine only after validation, the Founder step); full suite 149/149. | met |
| `evidence/playground_counters_2026-12-15/harness.log` + `playground-harness-transcript.json` | Four scenarios walked end to end; route identity kept; axe 0 / painted contrast 0 in both themes at 1440 and 390; 0 overflow; unique request host `127.0.0.1:5271`. | met |
| `evidence/playground_counters_2026-12-15/*.png` | 32 per-step captures and 16 scenario/theme/viewport full-page captures refreshed from the corrected build. | met |

## Deployed public demo verification (GNAR-9-deploy, 2026-12-15)

Black-box verification of https://livelens.pages.dev (Cloudflare Pages deployment
`23de6862-abd5-4d38-ac98-7fd15fef6f79`, release `b233d6f`) from headless Chrome 154 over CDP
directly against the public URL. No local server, no product code changed, no external request.

| File | What it shows | Status |
|---|---|---|
| `evidence/deployed_demo_2026-12-15.md` | Per-item pass/fail for the eight checks, request-log summary, the one `/api/ingest/state` defect with `file:line`, and the ux-review 390 result (harness assumption, not a page defect). | met / one item failed |
| `evidence/deployed_demo_2026-12-15/assertions.json` | Machine assertions: landing, cold deep links, playback counters and `received = accepted + quarantined + pending`, one-red failure, checker findings with reasoning, artifact hashes, NOT LIVE, 390 overflow, keyboard tabs, request audit. | met |
| `evidence/deployed_demo_2026-12-15/requests.json` | Every request observed: one host `livelens.pages.dev`; replay is the only route that fetched `/api/ingest/state`. | met |
| `evidence/deployed_demo_2026-12-15/01..10-*.png` | Landing, both deep links, playback states, failure, checker, replay, mobile tabs. | met |
| `evidence/release_gate_2026-12-15.md` | First recorded `npm run gate:release` run: build + five harnesses in sequence — landing capture identity, playground scenarios/playback, checker rules, workspace hierarchy, axe/contrast — all PASS, end-to-end 296 s on the dev host. | met |
| `evidence/release_gate_2026-12-15/gate.log` + per-harness logs | Raw gate summary and each harness's stdout, with build/api/vite/chrome logs. | met |

## Replay route makes zero backend calls (GNAR-49, 2026-12-15)

`#replay` rendered inside the live workspace poller, so the public site read `/api/ingest/state` on
load and every 15 s and showed `DATA MODE · unavailable` on a replay that was working. The route now
renders through its own branch: rail and topbar only, `RECORDED` mode chip, zero `/api` traffic.

| File | What it shows | Status |
|---|---|---|
| `evidence/gnar49_replay_zero_api_2026-12-15.md` | Root cause with `file:line`, the change, the before/after request tables, harness and test results, limits. | met |
| `evidence/gnar49_replay_zero_api_2026-12-15/requests_before_20s.json`, `requests_before_7s.json`, `requests_after_20s.json` | CDP request logs on the built bundle: `#replay` fetched `/api/ingest/state` twice in 20 s before, zero `/api` after; `#overview` polls 11 `/api` requests in the same window in both builds. | met |
| `evidence/gnar49_replay_zero_api_2026-12-15/replay_regression_before.log`, `replay_regression_after.log` | `frontend/scripts/replay-regression-check.mjs` restored to the current DOM: six groups 1a/1b, 2/2b, 3, 4, 5a/5b, 6a/6b pass in both builds, new 6c (`no /api` for a 16 s cycle) fails on `e2701d8` and passes on the branch — 11/11. | met |
| `evidence/gnar49_replay_zero_api_2026-12-15/hierarchy_harness.log` + `hierarchy-transcript.json` | `workspace-hierarchy-harness.mjs` against the built bundle and the seeded API: 13 captures, route identity (`#replay` → `replay`, one `<h1>`), no byte-identical captures, axe 0, painted contrast 0, no 390 overflow, Overview first-viewport items intact. | met |
| `evidence/gnar49_replay_zero_api_2026-12-15/gnar24-replay-*.png` | Ready replay in light and dark at 1440 and at 390, plus the integrity-failure state; NOT LIVE banner, run hash and hash-tag unchanged. | met |
| `evidence/playground_scopes_gnar52_2026-12-15.md` + `evidence/playground_gnar52_2026-12-15/` | GNAR-52: deployed reproduction, per-counter run scope, per-step origin identity, failure deep link, Recorded Run label + window equation + unscored/MAD definitions, and layout stability (0.00 px delta across all steps, themes, viewports and the Degrade Clean toggle; EVENT slot in all five cards). 149/149 unit tests, tsc clean, axe 0, no 390 overflow. | met |

## Architecture Checker outcome copy and input honesty (GNAR-51, 2026-12-15)

The public build (deployment `eded81a0`, source `007338d`) was reproduced first and then the checker was
tightened: passing outcomes state the rule id, ruleset version and measured facts; bounded batches block
volume/retention until a duration or total event count exists; every estimate carries assumption labels;
numeric input is validated with inline feedback instead of clamping.

| File | What it shows | Status |
|---|---|---|
| `evidence/gnar51_reproduction_2026-12-15.md` + `.json` | Per-complaint yes/no against the public build with exact DOM/computed-style facts and the one non-reproduced item. | met |
| `evidence/before-gnar51-*.png` | Public build at 1440×900 (and 390×844): bare passing verdict, bounded-batch projections, clamped invalid rate. | before |
| `evidence/after-gnar51-*.png` | Built branch at the same viewports: passing outcome line, blocked projection with the inline ask, inline rate error and "Not evaluated" rules, assumption labels. | met |
| `evidence/gnar51-architecture-harness_2026-12-15.log` + `.json` | `frontend/scripts/architecture-harness.mjs` against `vite preview`: passing outcome contains id/version/fact, bounded batch blocks then unblocks with total events, invalid rate shows inline feedback and no clamped value, ruleset version from data, axe 0 and painted contrast 0 at 1440/390 both themes, keyboard tabs and inputs at 390. | met |


## GNAR-51 (static workspace) — public workspace explains the local runtime (2026-12-15)

| File | What it proves | Status |
|---|---|---|
| `evidence/gnar51-static_2026-12-15.md` | Reproduction on the public site (before), the delivered built bundle (after), local runtime parity, and the harness run, with the exact commands | met |
| `evidence/gnar51-static_2026-12-15/static-workspace-before.json`, `before-*.png` | On https://livelens.pages.dev (`#home` at 1440×900 and 390×844, and the landing entry): `The API did not answer` + dead Retry, no local-setup screen, entry link `#overview` landing on Activity; `/api/ingest/state` answers `200 text/html`, the parse failure the UI collapsed into a generic wall | met |
| `evidence/gnar51-static_2026-12-15/static-workspace-check.json`, `workspace-runtime-required-*.png`, `workspace-entry-overview-*.png`, `replay-unaffected-1440x900.png` | Built bundle with no API: one `<h1>`, explanation with the real start commands, `Open recorded run` → `#replay`, Recheck present / Retry gone, probe error in diagnostics, repo docs named, three public alternatives, no measurement values, no overflow, keyboard reachable, axe 0 at both viewports; entry link lands on Overview; `#replay` unaffected | met |
| `evidence/gnar51-static_2026-12-15/live-parity.json`, `live-*.png` | Built bundle proxying the live `preview` stack (API 8010): ingest probe 200, no explanation, Activity retained = API `event_count` (25,228), Data quality = `/v3/data-quality` (25,228 / 0 / 4) | met |
| `evidence/gnar51-static_2026-12-15/hierarchy-harness.log`, `hierarchy-transcript.json` | `workspace-hierarchy-harness.mjs` against the built bundle and a seeded API: 13 captures, route identity, one `<h1>`, axe 0, painted contrast 0, no 390 overflow, first-viewport priority and rail order intact | met |
| `evidence/gnar56_responsive_2026-12-15.md`, `evidence/gnar56-responsive/live_overflow_before_2026-12-15.json`, `live-*-*.png` | Live https://livelens.pages.dev (source `8a902ee`) at 390/768/1363/1440, light and dark: horizontal overflow reproduced on `/#playground` at 768 and 1363 in both themes (18 px synthetic, ~33 px with a real scrollbar), traced to the right-aligned `.pg-head` mode tooltip anchored `left: 0`; landing and checker clean | met |
| `evidence/gnar56-responsive/responsive_harness_2026-12-15.json`, `after-*.png` | Built bundle (`vite preview`): 64-case matrix (4 routes × 390/768/1363/1440 × light/dark × collapsed/all-expanded with a 400-char paragraph and 64-char identifier injected) with `scrollWidth <= clientWidth` and body delta 0; desktop checker at 1363 and 1440: independent pane scroll (scrollHeight 1775 > 702), sticky Validate visible at both scroll extremes, neighbouring pane boxes 0.00 px when the form grows, findings in view after Validate, keyboard pane scroll and tab order with focus rings. Run by `gate-release.sh` as `responsive-harness.mjs` | met |

## P1 correctness: ARCH-007 wording, reconciliation scope, zero-pending, full sweep (GNAR-55, 2026-12-15)

Reproduced on the public build (`91b4ff79`, source `8a902ee`) with a fresh browser context, then
fixed at the root and re-verified on a `vite preview` of the built branch.

| File | What it shows | Status |
|---|---|---|
| `evidence/GNAR-55/reproduction_2026-12-15.md` | Per-item reproduced yes/no with the exact old and new copy for all four items. | met |
| `evidence/GNAR-55/repro_live.mjs`, `before-shots/`, `after-shots/` | The driving script and the before (public build) / after (built branch) captures at 1440×900 light. | met |
| `evidence/GNAR-55/harness/architecture-harness.log`, `architecture-harness.json` | Preset isolation for all four presets, ARCH-007 text identical in findings list / expanded detail / passed verdict, bounded-batch projection still correct, axe 0 and painted contrast 0 at 1440/390 both themes. | met |
| `evidence/GNAR-55/harness/playground-harness.log`, `playground-harness-transcript.json` | Every step of all four scenarios: identity balances, stage-named identity, no pending explanation at a zero-pending step, one red root cause with amber dependants, no NaN/undefined, axe 0, no 390 overflow. | met |

## GNAR-54 (deployment truth, build id, honest landing copy) — 2026-12-15

| File | What it proves | Status |
|---|---|---|
| `evidence/dot_retest_deployment_truth_2026-12-15.md` | Live bundle sha256 (`cbc3c592…` js, `dfa6c0f5…` css, `96f954e1…` html) byte-identical to a fresh `vite build` of `8a902ee` (`cmp` + `sha256sum`); cache-control/ETag behaviour; one React root (`createRoot` once, `hydrateRoot` only in library); served-JS grep hits for `runtime was never reached` / `Open recorded run` / `Recorded Run`. Rules out stale deploy, cached bundle, duplicate path, incomplete correction | met |
| `evidence/gnar54_2026-12-15/geometry.json` | Header, h1 and both CTAs delta **0.00 px** at 1440×900 and 390×844 against a baseline build of `8a902ee`; footer children 0.00 px at 1440; no horizontal overflow | met |
| `evidence/gnar54_2026-12-15/landing-*.png` | Landing with the build-id footer line, header `· local runtime` qualifier, and the three-mode copy, light/dark at 1440/390 | met |
| `frontend/scripts/landing-harness.mjs` (extended) | Asserts served `meta[name=livelens-build]` matches the built revision, footer build line names it, landing copy names simulated walkthrough / recorded run (dated, not live) / connected ingestion local-only, and both workspace entry points carry the local-runtime requirement; axe 0 and overflow 0 both themes/viewports | met |

## Motion refinement and interaction recording (GNAR-57, 2026-12-15)

Restrained, shared motion layer on the integrated build (`main` 5baf06e), no animation library
or new dependency. Verified on the built bundle via `vite preview` and the full release gate.

| File | What it shows | Status |
|---|---|---|
| `evidence/gnar57-motion/README.md` | One-page summary of the motion tokens/durations used, where each applies, what was deliberately not animated, and the fixed easing-token bug | met |
| `evidence/gnar57-motion/gate-release.log` | Full `gate-release.sh` run (build + seed + control plane + preview + Chrome): landing, playground, checker, responsive (0 overflow), workspace hierarchy, a11y all PASS | met |
| `evidence/gnar57-motion/playground-harness-transcript.json` | Extended geometry + motion assertions: boxes sampled **during and after** every step transition and the Degrade toggle; pressed transform 0.5px, selection 180ms, scrub 18.6ms with `0s` transition, event `stage-event-in`, validation `flash-highlight`, reduced-motion all `none`/`0s` | met |
| `evidence/gnar57-motion/session-1440-light.webm`, `session-390-light.webm` | One continuous 35.8 s real-time interaction recording at 1440×900 and 390×844, light: landing hero playback → playground play/pause/resume/restart/step/scrub → stage selection → source-failure propagation (red root, amber dependants) → architecture preset + Validate + passed rule → back to landing | met |
| `evidence/gnar57-motion/capture-motion-recording.mjs` | Committed capture+encode script (CDP `Page.startScreencast` + Playwright's bundled ffmpeg VP9/webm) so the recording is reproducible | met |
| `evidence/gnar57-motion/feedback-rest.png`, `feedback-pressed.png`, `feedback-selected.png` | Before/after feedback states: at-rest, pressed (0.5px nudge + inset shadow), selected stage | met |

## Residual polish: one simulation disclosure per screen + deep-link rail (GNAR-61, 2026-12-15)

| File | What it shows | Status |
|---|---|---|
| `evidence/polish-residuals/README.md` | Kept/removed SIMULATION marker table per route and why the kept one is the right place; rail deep-link behaviour; geometry parity | met |
| `evidence/polish-residuals/marker-counts.json` | Visible SIMULATION markers: landing 2→1, playground 3→1, checker 1→1 (1440 and 390 light) | met |
| `evidence/polish-residuals/base-*.png`, `branch-*.png` | Landing / playground / checker at 1440 and 390 light, main `196d699` vs this branch | met |
| `evidence/polish-residuals/gate-release.log` | Full `gate-release.sh` PASSED (7 harnesses), including the new 11-route × 390/768 "active tab fully inside the rail" assertion in `responsive-harness.mjs` | met |
| `evidence/polish-residuals/session-1440-light.webm`, `capture-stats.json`, `recording-verification.md` | Continuous 34.8 s session recorded via `Page.startScreencast` with an rAF cursor overlay: source capture 51.3 fps avg (96% of intervals <33 ms; step/scrub/selection segments 60.2–60.8 fps, 100% <33 ms); container 60 fps / 60 tbr, 2089 frames, ends on theme change | met |
| `frontend/scripts/landing-harness.mjs` (header identity) | `.public-bar` DOM node preserved across SPA landing→playground→landing (`sameBar=true`) after lifting `PublicShell` to `App` | met |


## Scalability validation, track A: public frontend load (GNAR-69, 2026-12-16)

Local only: the production-built bundle (`frontend/dist`) served by a reference static host on
127.0.0.1. No traffic was sent to livelens.pages.dev, Wikimedia, USGS or any third party. Hardware,
versions, tool licences and per-run conditions: `evidence/scalability/track-a/README.md`.

| File | What it shows | Status |
|---|---|---|
| `evidence/scalability/track-a/asset-delivery.json`, `asset-delivery.txt` | Build byte cost (JS 474,484 B raw / 138,777 B gzip, CSS 79,090 / 12,997, document 404 / 283) and the served cache contract (`public, max-age=0, must-revalidate` + ETag, 304 on revalidate); one visit = 3 requests, 152,057 B gzip | met |
| `evidence/scalability/track-a/http/http-warm-p1.{json,csv}` | Single generator process pinned at 98–113% of one core from 10 virtual users: that series measures the generator, not the product | met |
| `evidence/scalability/track-a/http/http-warm-p4.{json,csv}` | 500 → 15,000 concurrent users on 4 generator processes: throughput plateaus at 12.3–14.5k req/s while server CPU sits at 109–120% of one core; p95 ≤ 300 ms holds to 4,000 users, 99.947% success at 15,000, zero server-side errors | met |
| `evidence/scalability/track-a/http/http-cold-p4.{json,csv}` | First-visit load (document + full assets every visit): bandwidth-bound at 2.8–3.8 Gbit/s; p95 ≤ 300 ms only to 1,000 users | met |
| `evidence/scalability/track-a/browser/browser-main.{json,csv}`, `browser-max`, `browser-limit`, `browser-ceiling` | Chromium 159.0.8154.6: 1/4/8/12/16/24/32/48/64 concurrent contexts at 1440×900 and 390×844 — FCP/LCP, CLS, TBT, route change, scrub response, playback cadence (1,600 ms held at every level), asset waterfall | met |
| `evidence/scalability/track-a/memory-after-load.txt` | Server RSS 62 MB baseline → 243 MB high-water at 15,000 open connections, identical across two identical runs (243,400 vs 243,456 kB): retention at the high-water mark, not unbounded growth | met |
| `evidence/scalability/track-a/lock-log.txt`, `lock-record-*.json` | Every measured run held `flock ~/.capy/work/scalability.lock`; no two windows overlap | met |
| `evidence/scalability/track-a/rebuild-c0b9dec/` | The same bundle rebuilt at `main` `c0b9dec` after the metadata/favicon work: 152,713 B gzip per cold visit (was 152,057 B plus a 309 B `/favicon.ico` 404), and one single-context journey now requests `/favicon.svg` with a 200 — the 404 recorded at `24ccf83` is fixed upstream | met |
| `frontend/scripts/load/{serve-dist,http-load,browser-concurrency,asset-delivery}.mjs`, `run-track-a.sh` | The reproducible harness: dependency-free reference host, Node-core HTTP generator, Playwright browser journey, byte/header probe, and a flock-wrapped phase runner | met |

## Release hygiene: tooltip, SEO metadata, consistency (GNAR-68, 2026-12-16)

| File | What it shows | Status |
|---|---|---|
| `evidence/gnar68-release-hygiene/README.md` | Before/after tooltip measurements, metadata and branding asset table with served content types, Lighthouse SEO 0.82→1.00, cross-route consistency table | met |
| `evidence/gnar68-release-hygiene/gate-release.log` | Full `gate-release.sh` PASSED, 8/8 harnesses, including 32 new tooltip-in-viewport assertions | met |
| `evidence/gnar68-release-hygiene/design-consistency.json` | Every route × 390/768/1363/1440 × both themes tooltip rects and hit tests | met |
| `evidence/gnar68-release-hygiene/consistency.json` | Header, logo, gutter, button, icon and panel measurements across landing/playground/checker/replay/workspace | met |
| `evidence/gnar68-release-hygiene/lighthouse-seo.json` | Lighthouse SEO and accessibility scores before/after | met |
| `evidence/gnar68-release-hygiene/gate-release-favicon.log` | Follow-up gate after the classic favicon: 8/8 PASS including asset 200/content-type and og:image checks | met |
| `evidence/gnar68-release-hygiene/design-consistency-favicon.json` | 105/105 assertions: tooltip matrix plus every probed asset 200 with sensible type and og:image 1200×630 | met |

## Scalability validation (GNAR-69/70/71, 2026-12-16)

Measured on `opstree-Latitude-3410` (i5-10310U, 4C/8T, 15.7 GB), commit `24ccf83`. Full method and
verdicts in `docs/SCALABILITY.md`, `docs/PERFORMANCE_LIMITS.md`, `docs/ARCHITECTURE_SCALE.md`. All
runs serialised through `flock ~/.capy/work/scalability.lock`; no third-party traffic.

| File | What it shows | Status |
|---|---|---|
| `evidence/scalability/track-a/README.md` | Run conditions: hardware, software, licence review, why the local static host is a reference host not a CDN | met |
| `evidence/scalability/track-a/http/http-warm-p4.csv\|json` | Frontend HTTP, 4 generators, 500–15,000 warm VUs: 11.7k–13.9k req/s, 100% to 10k, 99.947% at 15k, per-step generator vs server CPU | met |
| `evidence/scalability/track-a/http/http-cold-p4.csv\|json` | Cold delivery 100–4,000 VUs: ~9–10k req/s, 3.3–3.8 Gbit/s | met |
| `evidence/scalability/track-a/http/http-warm-p1.csv\|json` | Single-process generator-bound series (~10.8k req/s ceiling) | met |
| `evidence/scalability/track-a/browser/browser-*.csv\|json` | Real Chromium 1→64 contexts at 1440×900 and 390×844: FCP/CLS/TBT/route/scrub/playback cadence; CLS 0 everywhere | met |
| `evidence/scalability/track-a/asset-delivery.json\|txt` | Bundle sizes (152,057 B gzip/visit), served cache headers + ETag/304, bandwidth-implied ceilings | met |
| `evidence/scalability/track-a/lock-log.txt`, `lock-record-*.json` | Locked window of every run (no overlap with the other track) | met |
| `evidence/scalability/track-a/memory-after-load.txt` | Frontend server RSS plateaus ~243 MB (no unbounded growth) | met |
| `evidence/scalability/track-bc/track-c_drain_8k.json` | Sustained Bronze→Silver drain: 8,000 in 207.9 s = **38.5 events/s** | met |
| `evidence/scalability/track-bc/track-c_drain_20k.json` | 20,000 backlog, 11,610 in 296.8 s = 39.0/s (incomplete in 5 min) | met |
| `evidence/scalability/track-bc/track-c_*eps.json` | Windowed "achieved" matrix (stored/offer-window) — a snapshot, not sustained; superseded by the drain figures | met (superseded) |
| `evidence/scalability/track-bc/track-d_broker.json` | Broker failure/restart (12 s): producer 0 errors, healthy ~10.3 s after restart, inserts resume ~1 s, backlog drains, no loss | met |
| `evidence/scalability/track-bc/track-d_slow.json` | Slow consumer `SIGSTOP` (12 s): inserts frozen, `/health` degrades honestly, resumes with no duplicates | met |
| `evidence/scalability/track-bc/track-d_outage.json` | Upstream outage (12 s): producer flat, consumer drains backlog, feed catches up; traffic spike 100→8 served / 92×503, no crash | met |
| `evidence/scalability/track-bc/track-b_*rps.json` | Backend API runs with `requests_attempted: 0` — evidence of the harness worker/feeder race, kept as-is | not valid (bug) |
| `evidence/scalability/qa/c_300.json` | Independent re-run: 4,500 events fully drained in 115.7 s = **38.9/s**, p50 latency 54.2 s at 300/s offered | met |
| `evidence/scalability/qa/http_10.json` | Independent HTTP spot check: 10 users, 3,382.7 req/s, 100%, p95 5.51 ms, generator 116% core | met |
| `evidence/scalability/qa/browser_4.json` | Independent browser spot check: 4 contexts, load 412.9 ms p50, 0 errors | met |
| `evidence/scalability/qa/api_2rps.json`, `api_20rps.json` | Fixed-harness API load: pins at ~2.0 ok req/s, 429/503 beyond — confirms the per-process RequestBudget | met |
| `frontend/scripts/load/*.mjs`, `scripts/load/*.py` | Committed harnesses (header comments), stdlib/node only, no new product dependency | met |
| `docs/scalability/make_charts.py`, `docs/scalability/*.svg` | Chart generator (stdlib) and the five result charts | met |
| `evidence/gnar72_release_2026-12-16.md` | Release closeout: annotated tag `v1.0.0` target `976603b` verified via `git ls-remote --tags origin`; deployment `27984620…` and rollbacks `79ec2cf1…`, `0cd88108…` read from wrangler logs; live site 200 | met |

## Bottleneck cost model (GNAR-76, 2026-12-16)

Static analysis of the consumer and API paths plus targeted confirmations of each hypothesis,
at commit `976603b` on `opstree-Latitude-3410`, serialised through
`flock ~/.capy/work/scalability.lock`, every event synthetic. Write-up: `reports/GNAR-74.md`.

| File | What it shows | Status |
|---|---|---|
| `evidence/scalability/device/diagnosis/README.md` | Exact environment, the isolated broker it used (`gnar76ls`, port 19293), the one command that regenerates every file, and the limits of the sample | met |
| `evidence/scalability/device/diagnosis/sqlite_commits.json` | Raw commit latency per durability setting (rollback+FULL 7.10 ms, WAL+FULL 3.05 ms, WAL+NORMAL 0.024 ms) and per-event cost when K events share a transaction (8.40 ms at 1 → 0.095 at 100) | met |
| `evidence/scalability/device/diagnosis/consumer_cost.json` | Product-shaped `Silver.apply` + counters with one variable changed: validation alone 0.34 ms/event; real shape 24.38 ms/event (41.0/s); WAL+FULL 8.96 (111.6/s); WAL+NORMAL 1.05 (954.6/s); the `count(*)` guard 0.012–0.045 ms | met |
| `evidence/scalability/device/diagnosis/kafka_split.json` | Real `consume_one` on a real broker: Kafka side 1.25 ms/event alone, product path 26.15 ms/event (38.2/s, reproduces 38.5/s), batching the offset commit changes nothing, WAL+NORMAL gives 2.34 ms/event (428/s) | met |
| `evidence/scalability/device/diagnosis/flushes_per_event.json` | `strace -f -c`: 640 `fdatasync` calls for 50 events = **12.8 durable flushes per event** | met |
| `evidence/scalability/device/diagnosis/api_probe_cost.json` | `/health/snapshot` per probe: three `AdminClient` metadata probes at ~55 ms each, 170.1 ms total, 6004.7 ms with the broker dead, 0.81 ms with no broker configured; SQLite probes 0.5 ms | met |
| `evidence/scalability/device/diagnosis/read_contention.json` | Reader process vs writer process: rollback journal p95 1002 ms with 7 failed reads out of 101; WAL p95 0.87 ms with none | met |
| `scripts/load/diagnose_cost.py` | Committed harness (`sqlite-commits`, `consumer`, `kafka`, `api`, `contention`, `flushes`), stdlib + `requirements.txt` only, no new dependency, no product change | met |
## V2 Phase 1: audit, feasibility, design contract and concepts (GNAR-77, 2026-12-28)

| File | What it records | Status |
|---|---|---|
| `docs/V2_INVENTORY.md`, `docs/V2_CREATIVE_DIRECTION.md`, `docs/V2_ASSISTANT.md`, `docs/V2_PLAN.md`, `docs/V2_SKILLS.md` | Phase 1 contracts: route/engine/API preservation, the Optical Bench direction, the Lens state machine, the phase plan and ownership map, the skill audit. | docs |
| `evidence/v2_phase1_feasibility_2026-12-28.md` | V1 baseline bundle 475.19 kB JS / 138.98 kB gzip + 79.32 kB CSS / 13.04 kB; local Lighthouse mobile 70–76 perf, 100 a11y, CLS 0; Three.js/R3F spike lazy chunk 947.40 kB / 254.35 kB gzip; no-WebGL fallback verified; ruleset 10 rules v1. | real (this device) |
| `evidence/v2_phase1_design_check_2026-12-28.txt` | `scripts/design_check.py` on the new `v2` token namespace (parity, contrast both appearances, CVD, scale checks) and `build_tokens.py --check`. | real |
| `evidence/v2_phase1_concepts_2026-12-28.md` / `.json` | 28 concept screenshots (7 pages × light/dark × 1440/390): axe 0, overflow 0. | real |
| `renders/v2-concepts/` | The seven rendered concept pages, shared CSS, fonts, capture script and `shots/`. | artefact |

## V2 vertical slice: Flume (GNAR-82, 2026-12-28)

| File | What it records | Status |
|---|---|---|
| `renders/v2-slice/` | Flume vertical slice: landing (pipeline is the viewport), pipeline lab + 30-second failure/recovery walkthrough, dimensional Lens companion, onboarding, representative workspace, V1/Prism comparison, capture and recording harnesses. No product route, token, engine or API contract changed. | artefact |
| `evidence/v2_slice_capture_2026-12-28.md` / `.json` | `node renders/v2-slice/capture.mjs`: 36 captures (9 surfaces × light/dark × 1440×900 / 390×844), axe 0, overflow 0 px, console errors 0 on the final run. | real (this device) |
| `evidence/v2_slice_feasibility_2026-12-28.md` / `.json` | `node renders/v2-slice/feasibility/measure.mjs`: Three.js + R3F 315.7 kB gzip, Three.js + GLTFLoader 160.1 kB gzip, light WebGL orb 4.3 kB gzip, light WebGL channel 6.6 kB gzip, Canvas 2D 0.7 kB, SVG/CSS 0.4 kB, with first-frame timings (SwiftShader). | real (this device) |
| `evidence/v2_slice_recording_2026-12-28.md` | `node renders/v2-slice/record.mjs`: continuous CDP screencast of the tour encoded to `renders/v2-slice/walkthrough.mp4`. | real (this device) |
| `docs/V2_SKILLS.md` §5 | Skills loaded in this thread and the decision each changed. | docs |
| Re-run (revision 2, 2026-12-28) | The same harness after the founder review: **78 captures** (13 cases × light/dark × 1440/768/390, full-page) with pixel-coverage assertions, plus **14/14** robustness checks (playback changes pixels, 4× theme toggle, resize, real `WEBGL_lose_context` loss → Canvas 2D fallback with state preserved, client-side navigation). `renders/v2-slice/fallback.mp4` records the deliberate context loss. | real (this device) |

## V2 art-direction targets: Flume (GNAR-82, 2026-12-29)

| File | What it records | Status |
|---|---|---|
| `renders/v2-artboards/` | Art-direction review package: `index.html` gallery, `png/` (12 rendered targets), `gl/` (mechanism and Lumen fragment shaders, shader runner), artboard pages (`landing`, `mechanisms`, `states`, `lumen`, `workspace`, `system`), `artboard.css`, `render.mjs`, self-hosted fonts. No product code or slice change. | artefact |
| `evidence/v2_artboards_render_2026-12-29.md` | `node renders/v2-artboards/render.mjs` under headless Chrome + SwiftShader: all 12 targets captured, exit 0, 285.6 s; PIL size and colour-diversity check for every PNG. | real (this device) |
| `docs/V2_ART_DIRECTION.md` | Direction statement, what each target decides, the five mechanisms, the three Lumen bodies, the visual system values, the weakest target, how to re-render. | docs |

## V2 art-direction refinement: Flume final targets (GNAR-82, 2026-12-29)

| File | What it records | Status |
|---|---|---|
| `renders/v2-artboards/` | Refined package: desktop/tablet/mobile landings × light+dark, mechanism sheet, five-state matrix, Pebble eight-state sheet, workspace expanded+collapsed × light+dark, before/after comparison, visual system; source stills in `src/`, previous pass in `archive/`, shaders + render scripts. | artefact |
| `evidence/v2_artboards_refinement_2026-12-29.md` | `node render-src.mjs` (34 + follow-up frames, exit 0) and `node render.mjs` (15 artboards); PIL size/colour check; feasibility numbers (shader bytes, asset bytes, Blender Cycles baseline). | real (this device) |
| `docs/V2_ART_DIRECTION.md` | Direction, deliverable table, mechanism and Pebble state notes, daylight rig, workspace behaviour, weakest target, re-render commands. | docs |
| `docs/V2_ARTBOARD_FEASIBILITY.md` | Asset pipeline, measured costs (shader bytes, CPU render times, asset sizes, Blender baseline), options and an engineer-day estimate. | measurement + estimate |

## V2 Phase 2A — Flume foundation (GNAR-83, 2026-12-29)

| File | What it records | Status |
|---|---|---|
| `evidence/v2_phase2a_2026-12-29.md` | Phase 2A commands and results: token build/check, `npm test`, `npm run build` sizes, harness 81/81, Lighthouse mobile, bundle delta, what the founder fixes change. | real (this device) |
| `renders/v2-phase2a/results.json` | Raw output of `node frontend/scripts/phase2a-harness.mjs` (checks, metrics, shot list). | real (this device) |
| `renders/v2-phase2a/shots/` | 17 screenshots: landing desktop/tablet/mobile × light/dark, failure, recovery, `?nogl=1`, forced WebGL, after context loss, Pebble 40 px sheet, onboarding × themes. | artefact |
| `renders/v2-phase2a/interaction.mp4` | 45 s interaction recording: scenarios, recovery, theme switch, stage selection, mobile pager keyboard/tabs, onboarding flow. | artefact |
| `frontend/scripts/phase2a-harness.mjs` | Re-runnable harness (build first). | script |
| `evidence/v2_phase2a_perf_2026-12-29.md` | Lighthouse mobile performance after the code-split, font subset and landing first-paint shell: 98 / 100 / 98 on `/`, plus the CSS reset specificity fix found while verifying. | real (this device) |

## V2 Phase 2B — interactive pipeline (GNAR-83, 2026-12-29)

| File | What it records | Status |
|---|---|---|
| `evidence/v2_phase2b_2026-12-29.md` | Phase 2B scope, commands, harness 86/86 and unit-test results, bundle impact, limitations. | real (this device) |
| `renders/v2-phase2b/results.json` | Raw output of `node frontend/scripts/phase2b-harness.mjs` (86 checks, metrics). | real (this device) |
| `renders/v2-phase2b/shots/` | 11 screenshots of the pipeline laboratory: three layouts × both themes, record explanation, source failure and recovery, normal steady state, mobile dark. | artefact |
| `renders/v2-phase2b/interaction.mp4` | 45 s recording of the lab: scenarios, stepping, stage inspection, record explanation, recovery, playback, theme switch, mobile. | artefact |
| `frontend/scripts/phase2b-harness.mjs`, `phase2b-record.mjs` | Re-runnable harness and recording (build first). | script |
| `evidence/v2_phase2b_perf_2026-12-29.md` | Landing Lighthouse mobile on the final Phase 2B dist: 98 / 98 / 98, with the host-contention runs recorded alongside. | real (this device) |
| `evidence/v2_phase2_perf_before_after_2026-12-29.md` | Before/after performance gate: Lighthouse (score, LCP, TBT, CLS, FCP, bytes), bundle sizes and memory for the pre-split build (`cf10bab`) and the current build. | real (this device) |
| `evidence/v2_phase2b_followup_2026-12-29.md` | Founder-review follow-up: mechanism hit areas, honest untracked record path, timeline scrubbing and speed, Lumen's four answers with contextual navigation, both-renderer sweep, context-loss continuity, swipe; harness 110/110, tests 222/222. | real (this device) |

## V2 Phase 2C — Engineering Workspace (GNAR-83, 2026-12-29)

| File | What it records | Status |
|---|---|---|
| `evidence/v2_phase2c_2026-12-29.md` | Phase 2C scope, commands, harness 39/39 on two hosts, V1 harness pass, comparison with the approved workspace artboard, limits. | real (this device) |
| `renders/v2-phase2c/results.json` | Raw output of `node frontend/scripts/phase2c-harness.mjs`. | real (this device) |
| `renders/v2-phase2c/shots/` | 15 screenshots: workspace desktop/tablet/mobile × both themes, static local-setup × both themes, recorded run, each rail view. | artefact |
| `renders/v2-phase2c/interaction.mp4` | 36 s recording: overview, window switch, sources, quarantine, alerts, recorded run, theme switch, mobile. | artefact |
| `frontend/scripts/phase2c-harness.mjs`, `phase2c-record.mjs` | Re-runnable harness (starts the local API itself) and recording. | script |

## V2 Phase 2D — integration and release readiness (GNAR-83, 2026-12-29/30)

| File | What it records | Status |
|---|---|---|
| `evidence/v2_phase2d_2026-12-29.md` | Phase 2D scope, commands, `npm test` 224/224, harness 84/84, V1 release gate 5/5 with the retired harnesses named, Lighthouse mobile per public route, bundle sizes, the `#ws` CLS miss, the `a11y-check` order dependency. | real (this device) |
| `renders/v2-phase2d/results.json` | Raw output of `node frontend/scripts/phase2d-harness.mjs` (84 checks, metrics). | real (this device) |
| `renders/v2-phase2d/shots/` | Phase 2D screenshots: V2 routes on both themes and three breakpoints, folded-hash landings, V1 screens, offline API setup, recorded run. | artefact |
| `renders/v2-phase2d/lighthouse/*.json` | Full Lighthouse mobile JSON for `/`, `#lab`, `#onboarding`, `#ws`. | real (this device) |
| `frontend/scripts/phase2d-harness.mjs` | Re-runnable integration harness (build first). | script |
| `docs/V2_PARITY_MATRIX.md`, `docs/V2_DEPLOY_READINESS.md` | V1→V2 capability map with named gaps; the deploy path and rollback anchors, documented and not executed. | docs |

## V2 release candidate — acceptance, soak, reliability (GNAR-83, 2026-12-30)

| File | What it records | Status |
|---|---|---|
| `evidence/v2_rc_acceptance_2026-12-30.md` | Clean install → live Wikimedia ingestion → API → V2 workspace; USGS source added, validated, previewed, started, paused, resumed, disconnected through the UI; restart persistence; the 90-minute soak (60,011 → 99,043 events, 37–39 MB API RSS); broker outage, API offline, refresh, context loss, malformed records; Lighthouse on the candidate build; V1 contrast provenance; findings F1 (fixed) and F2 (open). | real (this device) |
| `renders/v2-phase2d/interaction.mp4`, `interaction-marks.json` | End-to-end 63 s tour recorded by `frontend/scripts/phase2d-record.mjs` against the live runtime. | artefact |
| `renders/v2-phase2d/artboard-comparison.html` / `.png` | Integrated build against the approved artboards. | artefact |
| `renders/v2-phase2d/lighthouse/rc-*.json`, `ws-sustained-ingestion.json` | Lighthouse mobile for `/`, `#lab`, `#onboarding`, `#ws` on the candidate build with live ingestion (100 / 98 / 98 / 95 perf; `#ws` CLS 0.0085). | real (this device) |
| `docs/V2_RELEASE_CANDIDATE.md`, `docs/V2_FOUNDER_CHECKLIST.md` | Handover: preview, route map, parity, acceptance pointers, deploy/rollback, founder click-through list. | docs |

## V2 review round — fixes (GNAR-83, 2026-12-30)

| File | What it records | Status |
|---|---|---|
| `evidence/v2_review_fixes_2026-12-30.md` | Finding-by-finding disposition of the four independent reviews (P0 1–4, P1 5–14, P2s), the re-verification numbers (231/231 tests, 313 Python, 81/110/39/83 harnesses, gate 5/5, Lighthouse 99/97/97/93, `#ws` CLS 0.004). | real (this device) |
| `renders/v2-phase2d/lighthouse/rc-*.json` | Lighthouse mobile on the fixed build for `/`, `#lab`, `#onboarding`, `#ws`. | real (this device) |

## V2 release remediation (GNAR-83, 2026-12-30)

| File | What it records | Status |
|---|---|---|
| `evidence/v2_remediation_2026-12-30.md` | Finding-by-finding disposition of the founder remediation order (A1–A4, B, C), the before/after probe table, and the verification run on the candidate commit. | real (this device) |
| `evidence/v2_ledger_contracts_2026-12-30.md` | The accounting boundary of every counter on the lab and the workspace, and the six runtime states. | docs |
| `evidence/remediation_probe_public_2026-12-30.json` | The probe run against the public build (`https://livelens.pages.dev`) that carries the defects. | real (this device) |
| `evidence/remediation_probe_candidate_2026-12-30.json` | The same probe run against the candidate `dist/`. | real (this device) |
| `renders/v2-remediation/lighthouse/rc-{home,lab,arch}.json` | Lighthouse mobile on the candidate build: `/` 95, `#lab` 97, `#architecture` 98, accessibility 100, CLS ≤ 0.006. | real (this device) |

## QA #1 fixes (GNAR-83, 2026-12-31)

| File | What it records | Status |
|---|---|---|
| `evidence/v2_qa1_fixes_2026-12-31.md` | Disposition of GNAR-88 (2 P1, 6 P2, 5 P3) with the re-verification against a scratch build; live stale/no-reading runtime-state check. | real (this device) |
| `evidence/qa1_fix_probe_2026-12-31.json` | `frontend/scripts/qa1-fix-probe.mjs` output for the landing links, mobile nav, header width, disclaimer surface, references and tab order. | real (this device) |

## QA #2 read contention (GNAR-83, 2026-12-31)

| File | What it records | Status |
|---|---|---|
| `evidence/v2_qa2_readpath_2026-12-31.md` | Lock duty (82 %), read path before/after (fail rate, p50/p95/p99/max), HTTP 503 rate after the change, and why WAL needs sign-off. | real (this device) |
| `evidence/readpath_compare_2026-12-31.json`, `evidence/readpath_api_sample_after_2026-12-31.json` | Raw samples behind the tables. | real (this device) |

## QA #2 fixes and final candidate (GNAR-83, 2026-12-31)

| File | What it records | Status |
|---|---|---|
| `evidence/v2_qa2_fixes_2026-12-31.md` | Disposition of GNAR-89 (P0-1, P1-1..3, P2/P3), GNAR-88's CLS regression and the landing disclaimer; verification at the final candidate `082a4d0`. | real (this device) |
| `renders/v2-remediation/lighthouse/rc-{home,lab,arch,ws}.json` | Lighthouse mobile on the final candidate (`#ws` CLS 0.0085). | real (this device) |
| `renders/v2-remediation/shots/landing-1440-disclaimer-below-mechanisms.png` | Landing at 1440×900 with the disclaimer below the mechanisms. | artefact |
