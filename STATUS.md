# STATUS (resume from here)

Updated: 2026-12-06. Version: **V1 release candidate**. Gate: **not reached** — 12 met, 1 partial,
1 not met.

Read at `main` `f41747f` plus this branch's documentation commits. CI on the merged tree: see the
branch's latest run. History lives in `CHANGELOG.md`; per-criterion detail in
`docs/ACCEPTANCE_CRITERIA.md`; evidence index in `docs/EVIDENCE.md`.

## Gate

| | Criteria |
|---|---|
| **Met (12)** | 02 CI · 03 detector (synthetic) · 04 stress map (synthetic) · 05 calibration "not demonstrated" · 06 real-feed conformance · 07 label-flip invariant (harness scope) · 08 replay determinism · 09 override with audit chain (API) · 11 override-with-audit-trail UI · 12 DEMO_REPLAY (one snapshot) · 13 security basics · 14 docs |
| **Partial (1)** | 01 one-command start on a 4 GB machine |
| **Not met (1)** | 10 anomaly false-alarm target, after a frozen estimator fix |

## Verified results

Each row ran in this repository; the file holds the raw output. "Run" is the GitHub Actions run when
the proof is CI, otherwise the commit or date the file names.

| Result | Run / commit | Evidence |
|---|---|---|
| CI green, both jobs: secret scan, 229 Python tests (5 broker tests skipped by design), hermetic re-run, design/a11y checks, triaged `pip-audit`, 15 frontend tests, build, `npm audit`; `replay` job runs PIPELINE_REPLAY on a real KRaft broker | 47615996935 @ `15e878f` | `evidence/ci_github_run_2026-12-06.log` |
| Detector: held-out synthetic 1.000 strict/lenient, all recalls 1.000, latency and flap counts published | 2026-12-05 | `evidence/detector_eval_heldout.md` |
| Detector degrades in named regions (jitter ≥0.6, 2-event batches, spread/period 0.25, rate ratio ≥64, sparse ≤0.1/s, 900 s boundary) | 2026-12-05 | `evidence/stress_sweep.md` |
| Real feeds: 9 labelled windows on three captures, frozen detector agrees 9/9 — conformance, not accuracy | 2026-12-06 | `evidence/real_feed_classification_2026-12-06.md` |
| Replay determinism: `--runs 3` → one digest `d10db6c6…` from three independent projections | `15e878f` | `evidence/replay_determinism_2026-12-06.log`, `evidence/pipeline_replay_determinism_2026-12-06.log` |
| Label-flip invariant: 10,000 events through the real SSE adapter and a real broker while 21 label changes were forced; sent = consumed = inserted = distinct `event_id` = 10,000, 0 duplicates, 1 adapter connection, 1 assignment, 0 revokes | `f41747f` | `evidence/label_flip_invariants_10k_2026-12-06.log` |
| Anomaly estimator v2 (frozen `1c6a8834334bf7e0`), held-out: false alarms 0.83 / 1.05 / 0.97 per 1,000 (upper 95% 1.30 / 1.57 / 1.46), +5σ recall 100%, precision 0.84–0.92, delay 0 windows — **target not met** | `f41747f` | `evidence/anomaly_evaluation_heldout_2026-12-06.md`, `docs/ANOMALY_ESTIMATOR.md` |
| Overrides: actor/reason enforced, wins over the computed label with it preserved, append-only triggers, `chain_valid: true`, tampered store → 503 and `chain_valid: false` | 2026-12-06 | `evidence/classification_overrides_2026-12-06.log`, `evidence/override_integrity_2026-12-06.log` |
| **One command** from a fresh clone starts broker, consumer, API and dashboard: `/health/snapshot` 200 at 29 s, dashboard HTTP 200 at 33 s, proxy `/api/health` 200, `--status` reports the dashboard healthy; teardown leaves other projects alone | `GNAR-15-onestart` | `evidence/one_command_dashboard_check_2026-12-06_b.log` |
| The same one command under a hard 4 GiB cap: `/health` 19 s, dashboard +5 s, 81 s end to end, peak 654 MiB of 4096 | `GNAR-15-onestart` | `evidence/4gb_start_2026-12-06_b.log` |
| Secret scan: gitleaks over full history and tree, one described exemption, no findings; planted key/PAT caught in a throwaway clone | 2026-12-06 | `evidence/secret_scan_2026-12-06.log` |
| Dependency audits: `pip-audit` 0 open advisories (triaged, fails on untriaged/stale), `npm audit --audit-level=high` 0 | 2026-12-06 | `evidence/audit_python_2026-12-06.log`, `evidence/audit_npm_2026-12-06.log` |
| Pipeline Health snapshot: probe-derived statuses, dependency impact, replay from a recording, no secrets or paths | 2026-12-06 | `evidence/health_snapshot_2026-12-06.log`, `docs/HEALTH_CONTRACT.md` |
| DEMO_REPLAY: 10 observations through two matching projections, hash chain verifies, sticky NOT LIVE banner | 2026-12-06 | `evidence/demo_replay_verified_capture_2026-12-06.log` |
| Override UI: POST captured off the wire with no client timestamp and `from_label` equal to the computed label; the API derives `from_label` itself and refuses a mismatched claim `409` without appending; a store tampered on disk gives `chain_valid: false`, refuses writes `503` and disables the form; `pending` optimistic row replaced by the API entry (same id, stamp, digest); read-only with the store unset; axe 0 and painted contrast 0 at 1440x900 and 390x844 in both appearances | `GNAR-12-override` | `evidence/frontend_override_ui_2026-12-06_b.{log,json}`, `evidence/frontend_override_broken_chain_2026-12-06.json`, `evidence/frontend_override_readonly_2026-12-06_b.json` |
| CSV spool: 2 rows acknowledged, re-run deduplicated, immutable `0600` spool, no row content in output | 2026-12-06 | `evidence/csv_spool_2026-12-06.log` |
| Kafka + registry footprint: ≈0.61 GiB idle, 0.75 GiB at 500 events/s, digest-pinned, licence-verified | 2026-12-06 | `docs/adr/ADR-001-broker-and-registry.md`, `evidence/compose_roundtrip_2026-12-06.md` |

## Open blockers

1. **AC-V1-10** — the anomaly false-alarm target is not met (v2 0.83–1.05, v3 0.70–0.88 per 1,000,
   both with upper bounds above 1). Either accept it as not met or revise the criterion; no more
   tuning without a new freeze.
2. **AC-V1-01** — met in scope: a release start is one command (`scripts/local_up.py`, dashboard
   included). Still open: no physical 4 GB machine has run it; the 4 GiB figure is a cgroup cap on an
   8 vCPU / 15.4 GiB host.
3. **V1-19** — the gate pack: those runs, then one final reconciliation of this file,
   `docs/BACKLOG.md` and `docs/ACCEPTANCE_CRITERIA.md` against the release head.

## Next actions

1. Decide the anomaly criterion (`AC-V1-10`): accept the measured result as not met, or revise the
   target, with a new freeze and held-out run if the estimator changes.
2. `AC-V1-01` is decided and implemented on `GNAR-15-onestart` (`npm run dev` is now a supervised
   child of `scripts/local_up.py`); what remains is a run on a real 4 GB host.
3. Re-read the gate and close V1-19.

## Decisions awaiting a human

- ADR-001 approval at merge: Apache Kafka 4.4.0 (KRaft) + Apicurio Registry 3.3.6 (KafkaSQL), both
  Apache-2.0, 0.61 GiB idle. Licence hashes and measurements are in the ADR, so approval is a reading
  decision.
- Anomaly criterion: AC-V1-10 remains not met after frozen estimator v2 (`1c6a8834334bf7e0`):
  0.83–1.05 false alarms per 1,000 held-out windows with upper confidence bounds above 1, but 100%
  +5σ recall and 0.84–0.92 precision. A pre-registered v3 (`a098c344b3000014`, 240-window max) on
  unseen seeds and means gave 0.70–0.88 per 1,000 with upper bounds 1.14–1.36, so it too is rejected;
  v2 stays the default. Accept it as not met or revise the criterion; no further tuning
  without a new freeze and held-out run.
- Detector labelling rule v2: labels from producer semantics plus boundary fixtures at duty 0.25,
  CV 0.35, burst size 2, spread/period 0.25 and a 900 s period (`docs/DETECTOR_EVAL.md` §9). No
  threshold moves without the freeze procedure.

## Config freeze

Detector config hash `b8fb072880a5cc1c`. Anomaly estimator hash `1c6a8834334bf7e0`. Any threshold or
estimator change needs a new hash, a new dev-run log entry and a regenerated held-out suite.

## Known open issues

- Held-out suite is too easy; calibration not demonstrated. The adversarial and real-feed rounds are
  conformance checks because the rule and the detector share their cut-offs.
- Anomaly detection misses the false-alarm target at every held-out rate (0.83–1.05 per 1,000) and
  leaves the first 60 windows after a restart unscored; the legacy 20-window MAD was far worse
  (11.3–11.8 per 1,000, 0.28–0.30 precision).
- The label-flip run forces label changes through the override path; it does not prove organic
  arrival-driven flips under load.
- `periodic-flush-empty-cycles` flaps `UNKNOWN <-> MICRO_BATCH` 8 times before settling; a flap policy
  for decaying schedules needs an ADR, not a threshold edit.
- `ModeTracker` has an unused import (`BATCH`).
- Capacity stops ingestion at 100,000 events and 100,000 quarantine rows; state never expires, dedup
  state is permanent, and SQLite accepts one consumer.
- Pre-Bronze quarantine is metadata-only (reason code + digest), so a rejected frame cannot be
  replayed from the DLQ.
- CSV has no egress isolation; publishing is opt-in against an operator-configured broker.
- No end-to-end at-least-once, effectively-once or no-loss claim. The only delivery behaviour
  measured is offset commit/re-delivery around the broker.
- Single node, replication factor 1, no failover. The API's request budget is per process.
- No SSE endpoint on the API; no distributed rate limits; no Azure/Databricks mapping (V2).
