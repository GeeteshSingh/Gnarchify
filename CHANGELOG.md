# Changelog

Narrative history for LiveLens. This file holds what used to be in `STATUS.md`; entries are copied
as they were written at the time and are **not** re-verified here. Some are superseded by later
entries. Current state is in `STATUS.md`, per-criterion status in `docs/ACCEPTANCE_CRITERIA.md`, and
the evidence index in `docs/EVIDENCE.md`.

## 2026-12-06 — V1 criterion runs: label-flip and anomaly (PR #3)

**AC-V1-07 met within the harness scope.** 10,000 synthetic Wikimedia-shaped events ran through the
real SSE adapter (local server), real Kafka broker and one consumer group while 21 label changes were
forced through the tracker's audited override path. Counters: 10,000 sent = consumed = inserted =
Bronze watermark = 10,000 distinct Silver `event_id`; 0 duplicates; exactly 1 adapter connection
(0 reconnects); 1 consumer assignment, 0 revokes. Evidence:
`evidence/label_flip_invariants_10k_2026-12-06.log`. The flips are forced overrides, not organic
arrival inference, and the events are synthetic.

**AC-V1-10 not met, after a frozen estimator fix.** Estimator v2 (`1c6a8834334bf7e0`: 3-sigma-clipped
std, 120-window max / 60 minimum, threshold 3.5 unchanged) was frozen before a held-out run on fresh
seeds and unseen means 25 / 250 / 2500. Held-out false alarms: 0.83 / 1.05 / 0.97 per 1,000 with upper
95% bounds 1.30 / 1.57 / 1.46, so the ≤1 target is not confirmed (mean 250 is above 1). +5σ recall is
100% at every mean, precision 0.84–0.92, delay 0 windows; the first 60 windows after a restart are
unscored and 5σ is detected 100% immediately after warm-up. The legacy 20-window MAD on the same data
measured 11.3–11.8 per 1,000, 91.5–97% recall and 0.28–0.30 precision. No further tuning; AC-V1-10 is
recorded not met with these numbers. `evidence/anomaly_evaluation_heldout_2026-12-06.md`,
`docs/ANOMALY_ESTIMATOR.md`.

## 2026-12-06 — Release-candidate documentation (GNAR-14, branch `GNAR-14-status`)

- `STATUS.md` rewritten as current state only; this file keeps the narrative.
- V1 acceptance matrix re-read against release candidate `15e878f` and CI run 47615996935.
- `docs/EVIDENCE.md` repaired: a broken code fence that swallowed the claims ledger, one duplicate
  accessibility row merged, two "not yet run on GitHub Actions" claims corrected, a stale
  "Not run (and why)" list replaced, and superseded rows marked.
- `scripts/local_up.py` re-tested from a clean worktree: it starts broker, consumer and API only, not
  the dashboard (`evidence/one_command_dashboard_check_2026-12-06.log`), so AC-V1-01 stays partial.

## 2026-12-06 — CI, secret scan, 4 GiB measurement, overrides, budget fix

- CI workflow green on GitHub Actions, including a broker-backed `replay` job; secret scanning added
  as a gate in both jobs (`evidence/secret_scan_2026-12-06.log`, run 47615996935).
- 4 GiB bounded start measured: fresh clone → `/health` 23 s → dashboard 200 at +11 s, 94 s end to
  end, peak 636 MiB inside a hard 4 GiB cap with swap disabled (`evidence/4gb_start_2026-12-06.log`).
- Classification overrides with an append-only, hash-chained audit store, wired into the API and
  enabled by default in the supervisor (`docs/OVERRIDE_CONTRACT.md`,
  `evidence/classification_overrides_2026-12-06.log`, `evidence/override_integrity_2026-12-06.log`).
- Request-budget exhaustion made `/classification` answer a 429 without a document, which broke a
  test; fixed and covered (`evidence/classification_budget_regression_2026-12-06.log`).

### V1 gate status at `2a671db` (first reading with a real CI artifact)

CI is green on `main`: GitHub Actions run 47612879291, both jobs, including a PIPELINE_REPLAY against
a real KRaft broker (`evidence/ci_github_run_2026-12-06.log`). The V1 acceptance table now reads:
**8 met, 5 partial, 1 not met** (`docs/ACCEPTANCE_CRITERIA.md`).

Met: AC-V1-02 (CI, with the 5 broker-guarded tests skipped by design), 03 and 04 (detector, synthetic
scope only), 05 (calibration reported as not demonstrated), 06 (real-feed conformance: nine labelled
windows on three captures, 9/9 agreement, labels from the same rule), 08 (three replay runs, one
digest), 12 (one recorded snapshot), 14 (docs, ADR-001 to ADR-004).

Partial: AC-V1-01 (fresh clone reaches `/health` in 57 s on an 8 vCPU host; 4 GB machine and the
dashboard are outside the timed budget), 07 (invariant proven at 85 events across three label changes,
not 20 flips over 10,000), 09 (override is detector behaviour only, audit head not anchored),
11 (four screens, both appearances and probe-derived Pipeline Health are verified; the
override-with-audit-trail UI is missing), 13 (both dependency audits are gated and stored; no secret
scan).

Not met: AC-V1-10 — no injected-spike sweep, no false-alarm rate over 1,000 clean windows, no
detection delay.

The release doc set (README, acceptance table, backlog, evidence index) was refreshed against this
head. `evidence/ci_github_run_2026-12-06.log`, `evidence/pipeline_replay_determinism_2026-12-06.log`
and `evidence/release_docs_check_2026-12-06_d.log` are new runs; no historical evidence file was
edited or re-run.

## 2026-12-06 — Real-feed validation (V1-09)

The synthetic-ground-truth gap is closed for arrival timing, and only that far. Real captures are in
`evidence/captures/` with per-file manifests (UTC start/end, duration, HTTP status, sizes, SHA-256):

- **Wikimedia RecentChanges SSE** — 420 s, 33,922 arrivals, one connection, no canary events observed (canaries are filtered if present),
  no personal-data fields retained (`a`, `w`, event identity/time, size, canary only).
- **USGS earthquakes GeoJSON** — 24 polls at 60 s, 250 arrivals across three 480 s windows; one poll
  (t=120 s) hit a TCP reset and is recorded as a delivery gap, not repaired.
- **USGS earthquakes CSV** — three complete bounded bodies, each read to end-of-input.

The labels were written from `docs/DETECTOR_LABELLING_RULE.md` and committed (`fe5d67a`, corrected by
`ffc0a71` before any score existed) before the scoring run. The frozen detector (`b8fb072880a5cc1c`,
tick 5 s, confirm 3) agrees with all nine labels: 3 STREAMING (SSE), 3 MICRO_BATCH (poll), 3 BATCH
(CSV). Raw uncalibrated scores: SSE 0.109 / 0.312 / 0.000; poll 0.500 / 0.583 / 0.583; CSV 1.000.

This is **conformance to the labeler's rule on real timing data**, not independent accuracy: the rule
and the detector share their cut-offs, the labeler is the harness operator, there is no ground truth
beyond the labels, and no calibration was fitted. The poll label is a joint product of the provider's
cadence and our 60 s poll. The R1-before-R2 ordering for bounded bodies is a documented rule
ambiguity. Full scope and limits: `docs/REAL_FEED_VALIDATION.md`; results:
`evidence/real_feed_classification_2026-12-06.md` / `.json`.

## 2026-12-06 — Phase B experimental slice (as written during Phase B)

An experimental bounded Wikimedia SSE → Kafka → SQLite Silver/minute Gold → FastAPI slice
has passed a three-event live smoke check and a local mock-SSE/broker test. SQLite commits
Silver and Gold together; consumer offsets are committed only after durable projection or
sanitized quarantine metadata. See `evidence/phase_b_live_final_2026-12-06.log` and
`evidence/phase_b_integration_final_2026-12-06.log`; the checkpoint rerun is in
`evidence/phase_b_checkpoint_tests_2026-12-06.log` and `evidence/phase_b_checkpoint_live_2026-12-06.log`.
This is not a production-ready service:
no pre-Bronze raw quarantine, classifier integration, verified source process liveness,
or automatic state expiry; fixed capacity stops ingestion rather than evicting.
There is no end-to-end at-least-once or effectively-once claim.

The review fixes add an acknowledged, durable SSE cursor with bounded retry, semantic collision
quarantine, and null-value quarantine. Cursor replay is upstream-dependent and incomplete-frame
failures stop at the last checkpoint; see `docs/PHASE_B_RUN.md`. Review-fix evidence is
`evidence/phase_b_review_fixes_2026-12-06.log` and `evidence/phase_b_review_live_2026-12-06.log`.

The API now reports timestamped broker metadata reachability, acknowledgement freshness,
capacity and explicitly unknown liveness/replay, plus operator-asserted (not verified) provenance.
Tests include process exit after SQLite projection before broker commit, then idempotent redelivery.
See `evidence/phase_b_api_checkpoint_2026-12-06.log`; this is not an end-to-end crash proof.

Phase C adds one-shot, 60-second-gated USGS polling and source-separated Silver/Gold counts;
five real USGS → Kafka → Silver → Gold → API smoke runs are recorded in
`evidence/phase_c_usgs_live_2026-12-06.log`, `evidence/phase_c_usgs_checkpoint_2026-12-06.log`,
`evidence/phase_c_verified_usgs_2026-12-06.log`, `evidence/phase_c_final_usgs_2026-12-06.log`,
and `evidence/phase_c_head_usgs_2026-12-06.log`.
USGS update-time meaning and the one-minute feed refresh were checked against provider documentation,
but a real revision was not observed. A failed or partially produced poll can miss a source snapshot.
See `evidence/phase_c_head_tests_2026-12-06.log` and `docs/PHASE_B_RUN.md`.

Review fixes reject FIFO, device and symlink CSV paths without blocking, and durably record bounded
USGS failure/uncertainty metadata before the next poll attempt. `/sources/usgs` reports uncertain
batches and potentially unacknowledged observed records, not an actual lost-event count. Process
death remains unresolved until restart accounting, and upstream/historical loss remains unknown.
See `evidence/phase_c_review_checkpoint_tests_2026-12-06.log` and
`evidence/phase_c_review_head_2026-12-06.log`.

CSV publication needs an enforceable local-only transport; loopback metadata preflight was
insufficient and network namespace creation was refused. It is therefore opt-in behind a validated
spool and an operator-configured broker (see below), with local validation always available.
Cooperating CSV batch-state owners are serialized by a crash-released host-local advisory lock.
Synthetic USGS `PIPELINE_REPLAY` passes through local Kafka and independent projections, not a live
completeness proof. See `evidence/phase_c_csv_ownership_final_2026-12-06.log`.

An internal-Docker-network canary reached a host-gateway listener; this does not establish a
safe CSV egress boundary, so publication stays opt-in, spool-gated and limited to a broker the
operator controls (see the CSV spool note below). The API now exposes an explicitly
instantaneous frozen-detector sample and an uncalibrated rolling-MAD heuristic over observed
windows. There is no classifier hysteresis/history or anomaly alerting; results are not source
health, calibrated confidence or real-world accuracy claims. See
`evidence/csv_internal_network_probe_2026-12-06.md` and
`evidence/phase_c_classifier_anomaly_2026-12-06.log`.

The API now has a constant-memory, per-process request/concurrency budget and an indexed
classification query. A one-command synthetic-only API preview is explicitly **not live** and
is not a verified `DEMO_REPLAY` or a full V1 launch. CSV publishing requires `--confirm-publish`,
a validated spool and an operator-controlled broker. See
`docs/PHASE_B_RUN.md`, `evidence/api_rate_tests_2026-12-06.log`,
`evidence/api_query_2026-12-06.log` and `evidence/synthetic_preview_2026-12-06.log`;
current rate limits are not distributed and the synthetic query measurement does not establish
production throughput or an SLA.

CSV publishing is re-enabled through an immutable spool (this supersedes the fail-closed notes above):
file content is untrusted, a complete file is validated under caps, written to a digest-named
`0600` spool file with `O_EXCL`, and only the publisher reads that spool and re-derives envelopes.
Broker endpoints remain operator configuration and are never derived from input; there is still no
egress-isolation guarantee, so publish only to a broker the operator controls. Bounds: 1 MiB file,
1,000 rows, 64 columns, 4,096-character fields, strict quoting, UTF-8 without NUL/BOM/control
bytes; rejects are counted by reason code with no content. Transport metadata changes are tolerated;
a changed spool is refused. Evidence: `evidence/csv_spool_2026-12-06.log`.

The reported workload label can now be overridden with an audited, append-only record:
`POST /classification/override` takes actor, reason, from/to label and a source, and
`GET /classification/override` returns the current override plus the full history. Entries are
hash-chained and the store refuses `UPDATE` and `DELETE` at the storage layer; a clear is another
entry, so nothing is erased. Overrides change only the reported label — `/classification` keeps
`computed_label` — and never touch source connections, broker offsets or stored records. Bounded to
200 entries per source and 8 sources, inside the request budget (`docs/OVERRIDE_CONTRACT.md`,
`evidence/classification_overrides_2026-12-06.log`).

A typed health snapshot now exists for the Pipeline Health UI: `GET /health/snapshot` returns
`livelens.health/1` with a status per component (sources per source id, kafka, bronze, silver, gold,
dlq, schema registry, api, dashboard), each with an observation time, freshness deadline, check
result and reason, dependency impact, bounded metrics and an evidence reference, plus an overall
status and a topology that separates data-flow from control edges. Green requires a fresh passing
check; red requires a direct failure of that component; dependency impact marks dependants amber and
never red; unknown, stale or unmonitored components are grey; replay mode reports only recorded
statuses and is grey otherwise. Replay reports statuses exactly as recorded and never recomputes dependency impact, the `api`
component reports measured budget tokens (`remaining`/`capacity`) and degrades only at zero, and the
supervisor accepts `LIVELENS_DATA_MODE=replay`. The health snapshot tests own every status they assert by patching the broker and topic probes, and
CI re-runs the whole suite with an empty `HOME` and no `LIVELENS_*` variables, so a shared default
environment can no longer hide behind a developer machine (`evidence/hermetic_suite_2026-12-06.log`).
Contract in `docs/HEALTH_CONTRACT.md`, live capture in
`evidence/health_snapshot_2026-12-06.log`.

V1-14 label-flip invariant: 85 events ingested through a real broker and consumer group while the
workload label flipped STREAMING → UNKNOWN → MICRO_BATCH — 85 sent, 85 consumed, 85 inserted,
0 duplicates, one assignment and no revoke (`evidence/label_flip_invariants_2026-12-06.log`); an
in-suite test guards the same invariant with crafted arrival timing.

V1-15 determinism: `scripts/verify_pipeline_replay.py --runs 3` produced one identical projection
digest across three independent Silver projections, and the suite now asserts three equal digests
(`evidence/replay_determinism_2026-12-06.log`).

Pre-Bronze quarantine: a rejected source frame is counted in `source_state` and mirrored once onto a
bounded DLQ topic as a reason code plus payload digest only — no payload bytes, cap 1,000 per source
process (`evidence/pre_bronze_quarantine_2026-12-06.log`). Silver-side quarantine is unchanged and
still covers everything that reached Bronze.

CSV writes are path-guarded: state and spool resolve under `LIVELENS_LOCAL_ROOT` by default, and
any relative path, working-directory path or repository path is refused before a byte is written,
so a default run cannot dirty the checkout (`evidence/csv_default_paths_2026-12-06.log`).

A rejected source frame is now counted and skipped instead of aborting the source process, so one
malformed upstream event cannot kill a live run (`evidence/local_orchestration_rejected_frame_2026-12-06.log`);
the earlier failure it fixes is kept at `evidence/local_orchestration_followup_2026-12-06.log`.

`/health` now carries a `consumer` component with a poll heartbeat and a retriable-error counter, and
`overall_status` degrades after 5 consecutive retriable errors or 30 seconds without a poll
(`evidence/consumer_health_2026-12-06.log`). This is a liveness and error signal only: a quiet
consumer is not evidence of delivery.

A one-command isolated local run now exists (`scripts/local_up.py`, contract in
`docs/LOCAL_RUN_CONTRACT.md`): parameterised loopback ports, per-project containers/volumes,
`runtime.json` health, graceful stop and non-destructive `--down`. Verified live: broker+consumer+
Wikimedia source+API, `overall_status=ok`, 355 events projected, clean SIGINT, volumes preserved
(`evidence/local_orchestration_2026-12-06.log`). The suite is now independent of ambient
`LIVELENS_*` variables and passed three consecutive runs with deliberately polluted environment
(`evidence/test_isolation_2026-12-06.log`).

An aggregate-only `DEMO_REPLAY` artifact now records one actual public USGS snapshot and two
matching independent Kafka→Silver/Gold replays. It is explicitly historical, includes receipt
time, attribution and hash links, and can be served as verified fixed bytes without an analytics
backend. Hashes verify integrity, not source authenticity; raw input may expire from Kafka.
The replay UI and persistent banner are not implemented. See
`evidence/demo_replay_verified_capture_2026-12-06.log` and
`evidence/demo_replay_review_checkpoint_2026-12-06.log`.

## 2026-12-06 — Done and verified (as written at the time)
- V1-00: capability audit re-run on the real platform (8 vCPU, 15.7 GiB, Docker, network, GitHub). `docs/CAPABILITIES.md`, `evidence/capability_audit_2026-12-06.md`.
- V1-01 to V1-04: skeleton, transport detector, workload detector + tracker + audit log + calibrator, fixtures, eval harness, stress sweep, detector micro-benchmark. 21 unit tests pass (sandbox host, 2026-12-05).
- V1-04a adversarial round (GNAR-5): written labelling rule (`docs/DETECTOR_LABELLING_RULE.md`, committed before any fixture), 27 fixtures in 8 categories by a separate author, frozen config `b8fb072880a5cc1c` unchanged. 30/30 strict, no confusions, UNKNOWN 10/10 correct, transport invariance proven (SSE = HTTP poll = file tail on one pattern). Margin audit shows the fixtures sit inside the decision regions, so this is a conformance check, not a generalisation claim. 47 unit tests pass. `evidence/detector_adversarial_2026-12-06.md`, `docs/DETECTOR_EVAL.md`.
- V1-05: ADR-001 accepted for implementation: Apache Kafka 4.4.0 (KRaft) + Apicurio Registry 3.3.6 (KafkaSQL), both Apache-2.0 with licence hashes, measured at ~0.61 GiB idle / 0.75 GiB at 500 events/s. Approval at merge.
- V1-06: Wikimedia SSE, USGS GeoJSON and USGS CSV verified live (status, headers, timings, payload schema, licence, User-Agent, attribution, personal-data fields). `docs/DATA_SOURCES.md`, `evidence/data_sources_2026-12-06.md`.
- V1-07: `docker-compose.yml` (Kafka 4.4.0 + Apicurio 3.3.6, digest-pinned, healthchecked, resource-limited, loopback-bound) boots from empty volumes; a real client registered the envelope schema, produced and consumed 234 real Wikimedia events (2× for duplicate injection) with offset/commit evidence. `evidence/compose_roundtrip_2026-12-06.md`.
- Review round 2 (GNAR-9 re-review of `e48a699`): admission now runs the frozen schema plus semantics at the producing boundary, with raw-CSV dispatch by source and regressions for nested extras, negative sequence and empty media type; contradictory 24 h/at-least-once claims removed from the contract, STATUS and ADR; 92 tests pass.
- Review round (GNAR-9): retention restated as a measured window with no deletion deadline (`evidence/retention_mechanism_2026-12-06.md`); real admission enforcement on every record (`contract.validate_record`, exercised through the producer with injected invalid records); USGS equal-timestamp collision closed by a content digest in `event_id`; delivery claims narrowed to measured offset behaviour. 31 contract tests, 78 total.
- V1-10 (contract half): Bronze envelope contract and JSON Schema frozen (`docs/contracts/`), with two-level identity per source (`entity_id` vs revision-scoped `event_id`, so USGS corrections are preserved), a retention window that claims no deletion deadline, closed quarantine reason codes, and a delivery section that separates design rules from measured behaviour. Identity rules in `src/livelens/contract.py`, enforcement in `tests/test_contract.py` (18 tests; 65 total). Adapter and DLQ wiring still TODO.
- V1-20: three skills vetted, two installed and pinned (ui-ux-pro-max, impeccable), ponytail folded into project `AGENTS.md`; see `docs/SKILL_VETTING.md`.
- V1-16a: design system produced once, before any frontend code: `design-system/MASTER.md` (identity, semantic state tokens, data-visualisation rules, three-screen IA, accessibility), `tokens.json`/`tokens.css` (146 tokens, parity-checked both ways), `style-tile.html` (self-contained render). Measured contrast and rendered geometry in `evidence/design_system_2026-12-06.md`. No application code exists yet.
- Planning artefacts: `docs/MASTER_SPEC.md`, `BACKLOG.md`, `RISK_REGISTER.md`, `ACCEPTANCE_CRITERIA.md`, `CONTRADICTIONS.md`, `CAPABILITIES.md`, `EVIDENCE.md`, `adr/ADR-002`.

## 2026-12-05 — Detector and early phases

- V1-00 capability audit, detector (transport + workload), fixtures, eval harness, stress sweep and
  micro-benchmark on the 2026-12-05 sandbox (1 vCPU, no network). 21 unit tests passed then.
- V1-04a adversarial round: written labelling rule committed before any fixture, 27 fixtures in 8
  categories by a separate author, frozen config `b8fb072880a5cc1c`, 30/30 strict. Recorded as
  conformance, not generalisation: the rule and the detector share their cut-offs.
- "Should work" was never accepted as a claim; anything without a stored command is marked not run.
