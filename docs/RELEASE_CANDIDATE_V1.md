# V1 release candidate

> **Superseded by [docs/PREVIEW_RELEASE_V1.md](PREVIEW_RELEASE_V1.md).** This release-candidate
> record is kept as history. The V1 Preview ships at `6e44d3c` (tag `v1.0.0-rc.1`, CI run 47681112656)
> with the same gate state — 13 met, 1 not met (AC-V1-10) — released with an explicit exception.

**Release hash:** `a5c2a08388b7fd8ab3c0366ca7f6793d0e7474e8`
**CI:** run [47644649736](https://github.com/GeeteshSingh/Gnarchify/actions/runs/47644649736), both jobs
green on that commit (`evidence/ci_github_run_release_2026-12-06.log`)
**Gate:** 13 of 14 criteria met, 1 not met (AC-V1-10), 0 partial
**Date:** 2026-12-06

This report is the release view of the same facts recorded in `docs/ACCEPTANCE_CRITERIA.md`,
`STATUS.md` and `docs/EVIDENCE.md`. Where they disagree, the acceptance table wins and the
disagreement is a bug.

---

## 1. What V1 is

LiveLens ingests public event feeds, classifies how work is delivered, projects idempotent
Silver/Gold tables and shows the result in a read-only dashboard, with every claim backed by a stored
command.

- **Sources.** Wikimedia RecentChanges over SSE, the USGS `all_hour` GeoJSON summary by gated
  one-shot poll, and CSV through a validated digest-named spool (`--confirm-publish`).
- **Admission and transport.** A frozen Bronze envelope contract, enforced by
  `livelens.contract.validate_record` on every record at the producing boundary, then Apache Kafka
  4.4.0 (KRaft) with Apicurio Registry 3.3.6, both Apache-2.0 and digest-pinned.
- **Projection.** One consumer commits an offset only after the SQLite transaction persists the
  observation and its minute count, or bounded quarantine metadata. Silver counts 100,000 events and
  100,000 quarantine rows; reaching either cap stops consumption rather than evicting.
- **API and UI.** A read-only FastAPI service (`/health`, `/health/snapshot`, `/metrics/*`,
  `/classification`, `/provenance`, `/sources/*`, `/limits`) and a React dashboard with four screens —
  Overview, Pipeline Health, Source Inspector, Alerts — in light and dark appearances, plus a
  hash-verified historical replay mode.
- **Classification and overrides.** A deterministic workload classifier (`STREAMING`,
  `MICRO_BATCH`, `BATCH`, `UNKNOWN`) reading arrival timestamps only, and an operator override with an
  append-only, hash-chained audit trail that never touches connections, offsets or stored records.
- **Replay.** `PIPELINE_REPLAY` through a real broker for determinism, and an aggregate-only
  `DEMO_REPLAY` artifact that serves fixed bytes with no analytics backend.

Default path: no paid service, no API key, no LLM, no telemetry.

## 2. The 14 gates

Read at the release hash. "Met" is always scoped: it says what was measured, not that the system is
production-ready.

| ID | Criterion (short) | Status | Evidence |
|---|---|---|---|
| AC-V1-01 | Fresh clone, one command, stack **and** dashboard, under 10 min on a 4 GB machine | **met in scope** — one `scripts/local_up.py` starts broker, consumer, API and dashboard (Vite as a supervised child); `/health/snapshot` at 29 s, dashboard 200 at 33 s; under a hard 4 GiB cgroup cap (swap off, broker 1024 MiB) `/health` at 19 s, dashboard +5 s, 81 s end to end, peak **654 MiB of 4096**. Host is 8 vCPU / 15.4 GiB, not a physical 4 GB box | `evidence/one_command_dashboard_check_2026-12-06_b.log`, `evidence/4gb_start_2026-12-06_b.log` |
| AC-V1-02 | All unit and integration tests pass in CI, output stored | **met in scope** — run 47644649736: secret scan, 235 Python tests (5 broker tests skipped by design), hermetic re-run, design/a11y checks, triaged `pip-audit`, 38 frontend tests, build, `npm audit`; replay job green | `evidence/ci_github_run_release_2026-12-06.log` |
| AC-V1-03 | Detector held-out: strict ≥0.95, macro-F1 ≥0.90, recall ≥0.85, metrics published | **met, synthetic only** — 1.000 strict/lenient, all recalls 1.000, latency, flaps and change detection published; the suite is easy by its own admission | `evidence/detector_eval_heldout.md`, `docs/DETECTOR_EVAL.md` |
| AC-V1-04 | Stress map published, degraded regions listed as limits | **met, synthetic** — seven sweeps; regions listed in the README's known limitations | `evidence/stress_sweep.md`, `README.md` |
| AC-V1-05 | Calibration reported, claimed only with ≥10 held-out errors | **met** — zero strict errors, so calibration is stated as "not demonstrated" | `evidence/detector_eval_heldout.md` |
| AC-V1-06 | ≥3 real traces per source type, rule committed before scoring, confusion matrix published | **met as conformance** — three captures (Wikimedia SSE 33,922 arrivals; USGS GeoJSON 24 polls at 60 s with one reset; three bounded CSV bodies), labels committed first, 9/9 agreement. Labels use the detector's own cut-offs | `evidence/real_feed_classification_2026-12-06.md`, `evidence/captures/`, `docs/REAL_FEED_VALIDATION.md` |
| AC-V1-07 | Label-flip invariant: ≥20 flips over a 10,000-event replay, no loss, no duplicates, one connection per source | **met within the harness scope** — 10,000 events through the real SSE adapter and broker with 21 audited forced label changes; sent = consumed = inserted = distinct `event_id` = 10,000, 0 duplicates, exactly 1 adapter connection, 1 assignment, 0 revokes. Flips are forced overrides; events are synthetic | `evidence/label_flip_invariants_10k_2026-12-06.log` |
| AC-V1-08 | Replay determinism: three runs, one content hash | **met** — `--runs 3`, three identical projections, digest `d10db6c6…`; asserted in the suite and re-run independently | `evidence/replay_determinism_2026-12-06.log`, `evidence/pipeline_replay_determinism_2026-12-06.log` |
| AC-V1-09 | Override: actor+reason, wins over automatic labels, shadow transitions, verified chain, tamper test fails | **met at API scope** — real handlers: 422 without actor, override wins with `computed_label` preserved, clearing restores it with history, `chain_valid: true`, append-only triggers, a rewritten entry gives 503 and `chain_valid: false`. Audit head is not anchored outside the writer | `evidence/classification_overrides_2026-12-06.log`, `evidence/override_integrity_2026-12-06.log`, `docs/OVERRIDE_CONTRACT.md` |
| AC-V1-10 | Anomaly: every ≥5σ spike within 2 windows, ≤1 false alarm per 1,000 clean windows, delay reported | **not met** — v2 `1c6a8834334bf7e0`: 0.83 / 1.05 / 0.97 false alarms per 1,000 at means 25 / 250 / 2500, upper 95% bounds 1.30 / 1.57 / 1.46; +5σ recall 100%, precision 0.84–0.92, delay 0, first 60 windows unscored. Pre-registered v3 measured 0.70 / 0.88 / 0.70 (upper 1.14 / 1.36 / 1.14) and was rejected; v2 stays the default | `evidence/anomaly_evaluation_heldout_2026-12-06.md`, `evidence/anomaly_evaluation_heldout_v3_2026-12-06.md`, `docs/ANOMALY_ESTIMATOR.md` |
| AC-V1-11 | Four screens, probe-derived Pipeline Health, light/dark, replay banner, e2e | **met** — four screens from the projection and `/health/snapshot`, every state probe-derived (no timers or uptime), light/dark/system with both appearances contrast-measured, sticky NOT LIVE banner, override control with its audit trail in the Source Inspector (server-derived `from_label`, 409 on disagreement, 503 when the chain fails, optimistic row replaced by the server entry), axe 0 violations | `evidence/health_snapshot_2026-12-06.log`, `evidence/frontend_a11y_matrix_painted_2026-12-06.json`, `evidence/hig3-*.png` |
| AC-V1-12 | DEMO_REPLAY serves with no backend, banner present, hash equals its pipeline run | **met, one snapshot** — three artifacts, SHA-256 chain verified, sticky banner over the same bytes. File integrity, not source authenticity | `evidence/demo_replay_verified_capture_2026-12-06.log` |
| AC-V1-13 | Secret scan clean, `pip-audit` and `npm audit` stored, upload tests pass | **met** — gitleaks over full history and tree in both CI jobs with one described exemption and no findings; `pip-audit` triaged, 0 open advisories; `npm audit --audit-level=high` 0; upload/CSV bounds tested | `evidence/secret_scan_2026-12-06.log`, `evidence/audit_python_2026-12-06.log`, `evidence/audit_npm_2026-12-06.log` |
| AC-V1-14 | README quickstart, architecture and data-flow diagrams, ADRs, STATUS, capabilities re-run | **met** — README quickstart with Mermaid architecture and data-flow diagrams; ADR-001 to ADR-004; STATUS current with history in CHANGELOG; capabilities re-run on the real host | `README.md`, `docs/adr/`, `CHANGELOG.md` |

## 3. Reproduce in about two hours

Measured times are from the evidence files on the 2026-12-06 host (8 vCPU, 15.4 GiB, Docker 29.1.3,
Python 3.12, Node 22). First-run container and package downloads are the only large variable.

```sh
git clone https://github.com/GeeteshSingh/Gnarchify && cd Gnarchify
git checkout a5c2a08388b7fd8ab3c0366ca7f6793d0e7474e8

python3 -m venv .venv && .venv/bin/pip install -r requirements.txt -r requirements-dev.txt
cd frontend && npm ci && cd ..                     # ~35 s
```

| # | Command | What it proves | Measured |
|---|---|---|---|
| 1 | `.venv/bin/python scripts/verify_secrets.py` | no secret in history or tree | ~3 s |
| 2 | `PYTHONPATH=src .venv/bin/python -m unittest discover -s tests` | 235 tests, 5 broker tests skipped | ~50 s |
| 3 | `python scripts/design_check.py` | token parity, WCAG contrast pairs, ramp separation | <1 s |
| 4 | `bash scripts/verify_fresh_clone.sh --source . --ref main` | a fresh clone reaches `/health` with one command | 57 s |
| 5 | `LIVELENS_PROJECT=demo LIVELENS_SOURCE=none .venv/bin/python scripts/local_up.py` | broker, consumer, API **and** dashboard from one command; then `curl /health/snapshot` | ~35 s |
| 6 | `bash scripts/measure_4gb_start.sh --ref main` | the same run inside a 4 GiB cgroup, peak 654 MiB | ~85 s |
| 7 | `PYTHONPATH=src .venv/bin/python scripts/verify_pipeline_replay.py --runs 3` | three projections, one digest | ~2 s + broker |
| 8 | `PYTHONPATH=src .venv/bin/python scripts/verify_label_flip_invariants_10k.py` | 10,000 events, 21 flips, no duplicates | ~2 min |
| 9 | `PYTHONPATH=src .venv/bin/python scripts/evaluate_anomaly_heldout.py` | the AC-V1-10 numbers above | ~1 min |
| 10 | `PYTHONPATH=src .venv/bin/python scripts/evaluate_real_feeds.py --date 2026-12-06` | real-feed conformance from committed captures | ~10 s |
| 11 | `PYTHONPATH=src .venv/bin/python scripts/evaluate_detector.py --split heldout` | held-out synthetic metrics | ~1 min |
| 12 | `python3 scripts/verify_demo_replay.py --directory evidence/demo_replay_usgs_verified_2026-12-06 --serve-check` | replay artifacts verify and serve | ~5 s |

Steps 1–3, 5 and 12 need no network beyond the initial installs; steps 4, 6, 7 and 8 need Docker; the
detector and real-feed steps are offline against committed fixtures and captures. Add reading time;
the whole set is comfortably inside two hours on a laptop.

## 4. Honest limitations

**Anomaly detection misses its target.** The stable estimator (v2) produces 0.83 / 1.05 / 0.97 false
alarms per 1,000 held-out windows at means 25 / 250 / 2500 — straddling the target of 1 rather than
clearing it — with upper 95% confidence bounds of 1.30 / 1.57 / 1.46. Recall at +5σ is 100% with
0.84–0.92 precision and 0 delay, and the first 60 windows after a restart are unscored. A
pre-registered v3 attempt (0.70 / 0.88 / 0.70, upper 1.14 / 1.36 / 1.14) was rejected by the same rule.
No tuning followed the freeze; AC-V1-10 is recorded not met.

**The 4 GiB figure is a cgroup cap, not a 4 GB machine.** The measured run puts every host process in
a `systemd` scope with `MemoryMax=4G` and swap disabled, and caps the broker container at 1024 MiB. It
peaks at 654 MiB on an 8 vCPU / 15.4 GiB host. It says the stack fits in 4 GiB; it does not say it was
run on a 4 GB laptop.

**Detector and calibration scope.** Every accuracy figure is synthetic and true by construction. The
adversarial round and the real-feed round are conformance checks: the labelling rule and the detector
share their cut-offs, and the real-feed labels are human judgements under the same rule on one day.
Calibration is "not demonstrated" because the held-out suite has zero strict errors. Confidence is an
uncalibrated heuristic score. The detector has named bad regions (period jitter ≥0.6, two-event
batches, spread/period 0.25, rate ratios ≥64, sparse rates ≤0.1 events/s, the 900 s boundary), where
`UNKNOWN` is the correct answer rather than a failure.

**The CSV trust boundary is content, not network.** A file is validated whole under caps (1 MiB,
1,000 rows, 64 columns, 4,096-character fields), written to a digest-named `0600` spool with `O_EXCL`
under a crash-released lock, and only published when re-read through that spool, with
`--confirm-publish`. Broker endpoints are operator configuration and are never derived from input.
There is **no egress isolation**: an internal Docker network reached a host-gateway listener, so
publishing must target a broker the operator controls.

**No screen-reader pass, and automated scans are not WCAG conformance.** axe reports zero violations
across the audited screens, states and appearances, and a painted-surface contrast probe measures the
real text colours. That is not a conformance claim: there is no screen-reader transcript, no
whole-state audit with assistive technology, and no independent accessibility review.

**Delivery, correctness and capacity are narrower than they look.** No end-to-end at-least-once,
effectively-once or no-loss claim; the only measured delivery behaviour is offset commit/re-delivery
around the broker. The label-flip invariant uses forced overrides on synthetic events. Pre-Bronze
quarantine keeps a reason code and digest, never payload bytes. State never expires and SQLite accepts
one consumer. Single node, replication factor 1, no failover. The API's request budget is per process.
No SSE endpoint, no distributed rate limits, no Azure/Databricks mapping (V2). Kafka retention is a
24-hour eligibility window, not a deletion deadline, and a stopped broker deletes nothing.

## 5. What this release does not claim

- It is not production telemetry, not a hosted service, and not a capacity plan.
- It is not an accuracy claim on real feeds, and not a calibrated confidence.
- It is not exactly-once, effectively-once or lossless.
- It is not WCAG 2.2 AA conformance, and not an independent security assessment; the secret scan and
  dependency audits are automated gates, not a review.
- The single anomaly criterion it misses is stated with its numbers rather than rounded away.
