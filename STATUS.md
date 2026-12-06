# STATUS (resume from here)

Updated: 2026-12-06. Version in progress: **V1**. Gate not reached.

## V2 foundations (GNAR-21, 2026-12-06, branch `GNAR-21-v2-foundations`)

First V2 slab only: a local Spark Structured Streaming profile beside the Python consumer, plus
measurement. The V1 path is unchanged; Spark is an extra (`requirements-spark.txt`,
`scripts/spark_stream.py`, `scripts/spark_verify.py`) and is not imported by `scripts/local_up.py`,
the tests, or the CI `verify`/`replay` jobs. ADR: `docs/adr/ADR-005-spark-runtime.md`.

Metrics on this 8 vCPU / 15.4 GiB device, 12,000-record Bronze fixture (11,766 distinct events):

| Gate | Result | Evidence |
|---|---|---|
| AC-V2-01 event time | 4 = 3 on-time + 1 late + 0 quarantined; −60 s in lateness included, −600 s to late sink | `evidence/spark_event_time_2026-12-06.md` |
| AC-V2-02 checkpoint | identical Gold SHA-256 after `SIGKILL` + restart; 11,766 Silver rows both, 0 duplicates | `evidence/spark_checkpoint_equivalence_2026-12-06.md` |
| AC-V2-04 duplicates | 600 injected (5%) incl. restart boundary → 0 duplicate `event_id`s in Silver | `evidence/spark_dedup_2026-12-06.md` |
| AC-V2-05 lineage | 100 of 100 sampled Gold rows traced to exact Bronze partition/offset | `evidence/spark_lineage_2026-12-06.md` |
| AC-V2-10 equivalence | Spark Gold == Python Gold, 9 rows, 0 differing, tolerance 0; peak driver RSS 1.17 GiB | `evidence/spark_equivalence_2026-12-06.md` |

Measured: Spark processed 12,000 events in 4 micro-batches in 54.2 s (≈222 events/s), whole run 67.7 s
including JVM start. Comparative Python-vs-Spark table: `evidence/spark_benchmark_2026-12-06.md`.
Delivery semantics: `docs/DELIVERY_SEMANTICS.md`. Not done in this slab: schema evolution
(AC-V2-03), data-quality framework (06), chaos (07), the four full benchmarks (08), limits (09), and
the Azure mapping (11). Spark is **not deployed** to Azure or Databricks.

## Real-feed validation (V1-09, 2026-12-06)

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


## V1 gate status at `2a671db`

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

## Phase B in progress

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

## Done and verified (commands run, output stored)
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

## Blocked by environment
Nothing. The 2026-12-05 blockers (no Docker, no network, no packages) are gone. Every remaining
blocker is an open task or an unmerged branch, not a missing capability.

## Executable next, in order
1. V1-10 anomaly evaluation: injected ≥5σ spikes detected within 2 windows, ≤1 false alarm per 1,000
   clean windows, detection delay reported (AC-V1-10, the only not-met criterion).
2. AC-V1-07 at scale: 20 forced label flips over a 10,000-event replay with an adapter live.
3. AC-V1-09/11: wire the override into the pipeline, anchor the audit head outside the writer, add the
   override-with-audit-trail UI.
4. AC-V1-13: add a secret scan (CI step and local script) and store its output.
5. AC-V1-01/V1-19: repeat the timed fresh clone on a 4 GB machine with the dashboard included, then
   assemble the gate pack.

## Decisions awaiting a human
- ADR-001 approval at merge: Apache Kafka 4.4.0 (KRaft) + Apicurio Registry 3.3.6 (KafkaSQL), both Apache-2.0, 0.61 GiB idle. Licence hashes and measurements are in the ADR, so approval is a reading decision.
- Detector: the adversarial fixtures are in (V1-04a) and needed no config change; the open question they raise is the next round's design: labelling rule v2 with labels from producer semantics, plus boundary fixtures at duty 0.25, CV 0.35, burst size 2, spread/period 0.25 and a 900 s period (see `docs/DETECTOR_EVAL.md` section 9).

## Config freeze
Detector config hash `b8fb072880a5cc1c`. Any threshold change needs a new hash, a new dev run log entry, and a regenerated held-out suite.

## Known open issues
- Held-out suite is too easy; calibration not demonstrated.
- The adversarial round's labelling rule states the same cut-offs as the detector, so it could not test the rule itself; boundary fixtures and semantics-based labels are the next round (`docs/DETECTOR_EVAL.md` section 9).
- `periodic-flush-empty-cycles` flaps `UNKNOWN <-> MICRO_BATCH` 8 times before settling correctly; flap policy for decaying schedules needs an ADR, not a threshold edit.
- `ModeTracker` has an unused import (`BATCH`).
- The dashboard has no override-with-audit-trail UI, and its loading/error/stale states are covered
  only by earlier frontend logs, not by the current e2e script (AC-V1-11 partial).
- `pip-audit` and `npm audit` run in `.github/workflows/ci.yml` and their raw output is stored
  (`evidence/audit_python_2026-12-06.log`, `evidence/audit_npm_2026-12-06.log`). The 7 `starlette`
  advisories are **resolved**, not accepted: fastapi 0.165.2 + starlette 1.6.0 are pinned and
  `pip-audit -r requirements.txt` reports nothing (`evidence/fastapi_bump_2026-12-06.log`), so the
  triage file is empty. No stored secret scan yet (AC-V1-13 partial).
- No `pytest`; tests run with `python3 -m unittest`, locally and in CI. The CI run #1 failure was an
  environment dependency, not logic: `csv_ingest.CsvState` locked a hardcoded `~/.capy/work`, which
  does not exist on a GitHub runner, so 15 CSV tests died with FileNotFoundError. The lock now lives in
  the state database's own directory and the suite passes with `HOME` at an empty temp dir
  (`evidence/ci_hermeticity_2026-12-06.log`).
- The 5 `LIVELENS_TEST_KAFKA` tests are still skipped in CI; `scripts/verify_pipeline_replay.py` now
  runs there against a Kafka service container (`evidence/ci_replay_job_2026-12-06.log`).
