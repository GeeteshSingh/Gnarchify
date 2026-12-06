# Claims ledger

Every number that appears in `docs/RESUME_ACHIEVEMENTS.md`, the V3 web-quality notes, and the
two-minute demo is listed here with the evidence file that produced it and the command that
regenerates it. A claim with no entry here is not a claim yet. Historical evidence files are never
edited; new runs get new files and are indexed in `docs/EVIDENCE.md`.

Format: `CL-nn` — statement (numbers) — evidence — command.

| ID | Claim (numbers) | Evidence | Command |
|---|---|---|---|
| CL-01 | V1 platform shipped end to end; 13 of 14 V1 acceptance criteria met, 1 not met | `docs/ACCEPTANCE_CRITERIA.md`, `docs/PREVIEW_RELEASE_V1.md` | — (reconciled doc) |
| CL-02 | 235 Python tests `OK`, 5 broker tests skipped; 41 frontend tests; tsc + vite build; both audits pass in CI run 47681112656; same suite re-passes with empty `HOME` | `evidence/ci_github_run_release_2026-12-06.log`, `evidence/ci_hermeticity_2026-12-06.log` | CI `Tests, build and audits` job |
| CL-03 | gitleaks 8.30.1 over full history + working tree: 0 findings; planted key + PAT caught in a throwaway clone | `evidence/secret_scan_2026-12-06.log` | `python3 scripts/verify_secrets.py` |
| CL-04 | broker+consumer+API+dashboard inside `MemoryMax=4G` cgroup (swap off): peak 654 MiB of 4096; `/health` in 19 s, dashboard 5 s later (81 s clone→dashboard) | `evidence/4gb_start_2026-12-06_b.log` | `scripts/measure_4gb_start.sh` |
| CL-05 | one-command start from a fresh clone: `/health/snapshot` at 29 s, dashboard at 33 s | `evidence/one_command_dashboard_check_2026-12-06_b.log` | `scripts/local_up.py` + `scripts/verify_local_up.sh` |
| CL-06 | anomaly estimator: 100% recall at +5σ, 0 windows delay; false alarms 0.83 / 1.05 / 0.97 per 1,000 (upper 95% 1.30 / 1.57 / 1.46) vs ≤1 target; legacy 20-window MAD 11.3–11.8 per 1,000; AC-V1-10 not met, no post-freeze tuning | `evidence/anomaly_evaluation_heldout_2026-12-06.md`, `docs/ANOMALY_ESTIMATOR.md` | `scripts/evaluate_anomaly_heldout.py` |
| CL-07 | frozen classifier on real captures: 9/9 labelled windows agree (3 STREAMING / 3 MICRO_BATCH / 3 BATCH) | `evidence/real_feed_classification_2026-12-06.md` | `scripts/evaluate_real_feeds.py` |
| CL-08 | replay determinism: three independent projections, one digest `d10db6c6…` | `evidence/replay_determinism_2026-12-06.log` | `scripts/check_projection.py` |
| CL-09 | label-flip invariant over 10,000 real SSE events, 21 forced changes: sent=consumed=inserted=distinct=10,000, 0 duplicates, 1 connection, 0 revokes | `evidence/label_flip_invariants_10k_2026-12-06.log` | `scripts/verify_label_flip_invariants_10k.py` |
| CL-10 | override path: actor/reason enforced, computed label preserved, append-only triggers, `chain_valid:true`, tampered store refused with 503 | `evidence/classification_overrides_2026-12-06.log`, `evidence/override_integrity_2026-12-06.log` | `scripts/verify_override_audit.py` |
| CL-11 | accessibility baseline: 16 populated axe cases, 0 violations; painted contrast 5.29:1 light / 6.41:1 dark (AA 4.5:1); two viewports, both appearances | `evidence/gnar19_a11y_2026-12-06.json` | `frontend/scripts/a11y-check.mjs` |
| CL-12 | DEMO_REPLAY web quality (AC-V3-05): Lighthouse 12.8.2 mobile performance 95 / accessibility 100 / best-practices 96 (FCP 2.2 s, LCP 2.4 s, TBT 50 ms, CLS 0.026), desktop performance 100 / accessibility 100 / best-practices 96 (FCP 0.5 s, LCP 0.6 s, TBT 0 ms, CLS 0.001); initial JS 78,320 B gzip (78.54 kB, one chunk) ≤ 250 KB; axe-core 4.11.1 0 WCAG A/AA violations across 6 states (desktop+mobile × projection/replay-light/replay-dark) | `evidence/lighthouse_2026-12-07.md`, `evidence/lighthouse_mobile_2026-12-07.json`, `evidence/lighthouse_desktop_2026-12-07.json`, `evidence/web_quality_2026-12-07.md`, `evidence/web_quality_2026-12-07.json` | `npm install --prefix ~/.capy/work/lighthouse lighthouse@12.8.2`; `lighthouse http://127.0.0.1:8007/ [--preset=desktop] --chrome-flags="--headless=new --no-sandbox"`; `cd frontend && npm run build`; `node frontend/scripts/web-quality-probe.mjs` |
| CL-13 | two-minute demo (AC-V3-06): 115 real screenshots captured over 120.2 s driving the served DEMO_REPLAY build, assembled into a 119.2 s 1440×900 WebM; frames visible values — recorded_at 2026-12-06T01:59:53.065Z, 10 windows each count 1, threshold 3.5, baseline_min 5, baseline_limit 20, mad_scale 1.4826, "Hash links match" | `evidence/demo_2min_frames_2026-12-07.md`, `evidence/demo_frames_2026-12-07/demo_2min.webm`, `evidence/demo_frames_2026-12-07/index.json`, `evidence/demo_replay_usgs_verified_2026-12-06/demo.json` | `node frontend/scripts/demo-capture.mjs` (then `node frontend/scripts/demo-assemble.mjs`) |

## Demo figures, in detail

The DEMO_REPLAY screen shows these values; each comes from the verified artifact
`evidence/demo_replay_usgs_verified_2026-12-06/demo.json` (SHA-256 chain verified by
`scripts/verify_demo_replay.py`):

- `recorded_at` = `2026-12-06T01:59:53.065Z` — the recording time, not the viewer's clock.
- windows = **10**, each with `count` = **1** (10 observed records, 10 unique, 10 event-time windows).
- analysis `threshold` = **3.5**, `baseline_min` = **5**, `baseline_limit` = **20**,
  `mad_scale` = **1.4826**, method `rolling_mad_observed_windows`.
- anomaly statuses appear as `insufficient_baseline` / `zero_mad` (no scored anomaly in this snapshot).
- integrity chip **"Hash links match"**; manifest `demo_sha256` `b95bf0bb…`, `pipeline_run_sha256`
  `efb1faf3…`. Hashes verify file integrity, not source authenticity.
