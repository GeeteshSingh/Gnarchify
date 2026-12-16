# Milestone backlog and dependency graph

Status legend: DONE (executed, evidence stored) | TODO | BLOCKED(reason) = cannot be executed in the current environment | NOT STARTED.
"DONE" means verified by a command run in this repository. Nothing here is marked DONE on the basis of intent.

## V1: Core

| ID | Task | Depends on | Status | Evidence / note |
|---|---|---|---|---|
| V1-00 | Capability audit | none | DONE | re-run on the real platform 2026-12-06: `docs/CAPABILITIES.md`, `evidence/capability_audit_2026-12-06.md` |
| V1-01 | Repo skeleton, docs scaffolding, git init | V1-00 | DONE | this repository |
| V1-02 | Transport detector | V1-01 | DONE | `tests/test_detect.py` |
| V1-03 | Workload detector, hysteresis tracker, audit log, calibrator | V1-01 | DONE (synthetic) | tests, `evidence/detector_eval_*.md` |
| V1-04 | Fixtures, eval harness, stress sweep, detector micro-benchmark | V1-03 | DONE | `evidence/` |
| V1-04a | Adversarial detector round: written labelling rule, independently authored fixtures (8 categories), frozen-config evaluation | V1-04 | DONE (synthetic) | `docs/DETECTOR_LABELLING_RULE.md`, `docs/DETECTOR_EVAL.md`, `evidence/detector_adversarial_2026-12-06.md` |
| V1-05 | ADR-001: broker, registry, licences, RAM | V1-00 | DONE (awaiting human approval at merge) | `docs/adr/ADR-001-broker-and-registry.md`; Apache Kafka 4.4.0 + Apicurio 3.3.6, both Apache-2.0, 0.61 GiB idle |
| V1-06 | `DATA_SOURCES.md`: verify endpoints, terms, rate limits, attribution | V1-00 | DONE | `docs/DATA_SOURCES.md`, `evidence/data_sources_2026-12-06.md` |
| V1-07 | docker compose: broker + registry, resource limits | V1-05 | DONE | `docker-compose.yml`, `scripts/roundtrip_demo.py`, `evidence/compose_roundtrip_2026-12-06.md` |
| V1-08 | Adapters (SSE, HTTP poll, CSV/file); Bronze append before classification | V1-06 | PARTIAL | Wikimedia SSE with a durable cursor, one-shot USGS with poll state, CSV via an immutable digest-named spool behind `--confirm-publish`, consumer health counters; pre-Bronze DLQ quarantine (V1-08a). Missing: CSV egress isolation. `evidence/csv_spool_2026-12-06.log`, `evidence/consumer_health_2026-12-06.log` |
| V1-08a | Pre-Bronze quarantine | V1-08 | DONE | bounded DLQ `livelens.quarantine.raw.v1` carrying reason code, source and payload digest only (cap 1,000 per source process; no payload bytes); Silver keeps its own metadata quarantine. `evidence/pre_bronze_quarantine_2026-12-06.log` |
| V1-09 | Record real captures; written labelling rule; real-feed classification validation | V1-06, V1-08 | DONE (2026-12-06) | Nine labelled windows on real captures (Wikimedia SSE 420 s / 33,922 arrivals; USGS GeoJSON 24 polls at 60 s, one reset recorded; three bounded CSV bodies), labels committed before scoring, frozen config `b8fb072880a5cc1c` agrees 9/9. Conformance to the labeler's rule, not independent accuracy; no calibration. `evidence/real_feed_classification_2026-12-06.md`, `evidence/captures/`, `docs/REAL_FEED_VALIDATION.md` |
| V1-10 | Schemas, DLQ, producer/consumer | V1-07, V1-08 | PARTIAL | Frozen schema enforced on every record at the producing boundary, consumer commits after the SQLite transaction, bounded quarantine metadata, plus a bounded pre-Bronze DLQ topic (`livelens.quarantine.raw.v1`) carrying reason code and digest only. Missing: nothing from the original scope; DLQ mirroring is best-effort with no delivery confirmation. `evidence/admission_schema_coverage_2026-12-06.md` |
| V1-11 | Silver: parse, validate, dedup on deterministic `event_id`, quarantine | V1-08 | PARTIAL | Three-source SQLite projection with two-level identity, USGS deterministic latest state, metadata quarantine. Missing: capacity is 100,000 events with no expiry and a single consumer. `tests/test_silver.py`, `evidence/phase_c_usgs_live_2026-12-06.log` |
| V1-12 | Gold: windows, source health, anomaly detection (EWMA/MAD) | V1-11 | PARTIAL | Source-separated minute windows plus an uncalibrated rolling-MAD score over observed windows. Two frozen estimators were held-out evaluated. v2 (`1c6a8834334bf7e0`): 0.83–1.05 false alarms per 1,000 (upper CI >1), 100% +5σ recall, 0.84–0.92 precision, 0 delay. Pre-registered v3 (`a098c344b3000014`, 240-window max): 0.70–0.88 per 1,000 with upper CI 1.14–1.36, 100% recall, 0.76–0.84 precision, 0 delay — rejected by the upper-CI rule; v2 stays the default. AC-V1-10 remains not met; legacy MAD measured 10.5–13.3 per 1,000. No further tuning. Missing: EWMA, persisted alerts, source liveness. `evidence/anomaly_evaluation_2026-12-06.md`, `evidence/api_rate_tests_2026-12-06.log` |
| V1-13 | API (REST + SSE) | V1-12 | PARTIAL | Read-only REST diagnostics with a per-process 120-burst / 2-per-second / 8-in-flight budget, consumer and broker probes, indexed classification query (p50 9.5 ms, p95 22.1 ms on 100,000 synthetic rows, single client). Missing: an SSE endpoint, distributed limits, throughput benchmark. `evidence/api_query_2026-12-06.log`, `evidence/api_rate_tests_2026-12-06.log` |
| V1-13b | Classification overrides with an append-only audit trail | V1-13 | DONE | `POST/GET /classification/override`: actor and reason required, from/to label, hash-chained append-only history, clear, 200 entries per source, inside the request budget; never touches connections, offsets or records; `docs/OVERRIDE_CONTRACT.md`, `evidence/classification_overrides_2026-12-06.log` |
| V1-13a | Typed read-only health snapshot for the Pipeline Health UI | V1-13 | DONE | `GET /health/snapshot` (`livelens.health/1`): probe-derived status per component, freshness deadlines, dependency impact (green→amber only, never invented red), bounded metrics, data-flow vs control topology, replay emitted exactly as recorded. `docs/HEALTH_CONTRACT.md`, `evidence/health_snapshot_followups_2026-12-06.log` |
| V1-14 | Invariant test: forced label flips cause no loss, no duplicates, no reconnects | V1-08, V1-10, V1-11 | DONE | 10,000 events through the real SSE adapter (local server), real broker and one consumer group with 21 audited forced label changes: 10,000 sent = consumed = inserted = Bronze watermark = distinct Silver `event_id`, 0 duplicates, exactly 1 adapter connection, 1 assignment and 0 revokes. Flips are forced overrides; synthetic events. The earlier 85-event organic flip run is kept unedited. `evidence/label_flip_invariants_10k_2026-12-06.log`, `evidence/label_flip_invariants_2026-12-06.log` |
| V1-15 | PIPELINE_REPLAY harness + determinism hash test | V1-08, V1-11, V1-12 | DONE | three independent projections produce one digest (`--runs 3`, `d10db6c6…`), asserted in-suite; synthetic plus one recorded USGS snapshot. Missing: a full-source replay proof. `evidence/replay_determinism_2026-12-06.log` |
| V1-16 | Minimal dashboard (Overview, Pipeline Health, Source Inspector, Alerts) | V1-13, V1-13a, V1-16a | PARTIAL | Four screens over the projection and `/health/snapshot`: every Pipeline Health state is probe-derived (no timers or uptime), light/dark/system appearances come from one semantic token set with both measured for contrast, fixture and historical-replay modes, sticky replay banner. Override-with-audit-trail UI shipped under V1-16b. `evidence/health_snapshot_2026-12-06.log`, `evidence/frontend_hig_states_2026-12-06.log`, `evidence/hig-{light,dark}-1440x900-pipeline.png` |
| V1-16a | Design system: identity, semantic + machine-readable tokens, three-screen IA, style tile | V1-20 | DONE | `design-system/MASTER.md`, `tokens.json`, `tokens.css`, `style-tile.html`; `evidence/design_system_2026-12-06.md` |
| V1-16b | Classification override with its audit trail in the dashboard | V1-13b, V1-16 | DONE | Source Inspector control on `/classification/override`: POST body `{source, actor, reason, from_label, to_label}` driven end to end (body captured off the wire and asserted), optimistic row replaced by the API's answer, server stamp and entry digest rendered, append-only `history` table newest-first with `chain_valid`, author saved per browser but never the timestamp; the control is offered only when the GET route advertises a writable store and disables itself with the reason when it answers 503. A 503 `override history integrity check failed` reply surfaces as an error and rolls the optimistic row back with the stored history unchanged. axe 0 violations and painted-surface contrast 0 failures in both appearances at 1440x900 and 390x844. `evidence/frontend_override_ui_2026-12-06.json`, `evidence/frontend_override_readonly_2026-12-06.json`, `evidence/override-ui-*.png`, `frontend/scripts/override-check.mjs` |
| V1-16d | UAT honesty fixes: computed-label caption, stale wording, action sets, real consumer lag, bounded failure cause, `updated_at`, replay route | V1-16c | DONE | Single-source `/classification` caption; truthful stale/failure wording; only valid actions per state (Connect duplicate removed); `/ingest/state` real consumer-group lag with explicit reason; bounded stderr tail into `last_error` + `logs/source-<id>.log`; `updated_at` moves on transitions; `#replay` hash route with back/forward. `evidence/gnar31_uat_honesty_2026-12-07.md`, `evidence/gnar31/harness.json` |
| V1-16e | UAT honesty follow-up: whole-line adapter tails, bounded-backoff auto-retry, stalled-publish naming and per-source retry/abandon | V1-16d | DONE | `_stderr_tail` keeps whole lines; `useObservation` retries 3/6/12/30 s; CSV publish stuck >900 s is named in `/health/snapshot` and `/ingest/state`, marked failed, recoverable via `POST /sources/{id}/publish/{retry,abandon}` with data retained. `evidence/gnar31_followup_2026-12-07.md`, `evidence/gnar31f/` |
| V1-16f | Health reason honesty: every component says what is true and why; legacy batches listed and abandonable | V1-16e | DONE | Amber names its degraded dependency and cause; unmonitored components say "not a fault"; stale gives age/freshness; absent source reads absent. `/ingest/state.batches` lists ownerless legacy batches, abandonable by digest. `evidence/gnar31_reason_honesty_2026-12-07.md`, `evidence/gnar31r/` |
| V1-16c | Data Sources workspace: add, validate, preview, start, pause, resume, disconnect, edit, remove | V1-16 | DONE (UI against the documented contract) | Source Inspector screen gains a management workspace for Wikimedia SSE, USGS polling and CSV upload. The contract exposes no generic-URL kind, so none is offered. 13 frontend unit tests cover every control's request and rendered state; a browser harness against a reference contract server asserts rendered state equals the server's state at each step, one request per double click, failed validation detail, permission refusal, upload type rejection and removal that keeps data (`purge_data=false`); 12 axe cases 0 violations, painted contrast min 5.10:1 in both themes. The GNAR-25 FastAPI backend was not on `main` when this ran; the reference server is named in the evidence. `evidence/sources_ui_2026-12-07.md`, `docs/SOURCES_UI.md` |
| V1-17 | DEMO_REPLAY export + static build | V1-15, V1-16 | PARTIAL | Aggregate-only public-USGS artifacts, allowlisted loopback server with SHA-256 chain, sticky `NOT LIVE` banner in the replay view; GNAR-24 supervises that origin in `local_up.py` (default committed artifacts), fills the replay workspace at 1440x900/390x844, and distinguishes unavailable/unpublished/integrity-failure. Missing: a built `dist/` served against the artifacts — only the dev server is verified. `evidence/demo_replay_verified_capture_2026-12-06.log`, `evidence/local_run_rel1_2026-12-06.log` |
| V1-18 | CI workflow running PIPELINE_REPLAY | V1-15 | DONE | `.github/workflows/ci.yml`: job `verify` (cached `ubuntu-latest`, SHA-pinned actions) runs the Python suite, design/a11y checks, triaged `pip-audit`, `npm ci`/`test`/`build`/`audit`; job `replay` runs `scripts/verify_pipeline_replay.py --runs 2` against a single-node KRaft Kafka service. Green on `main` `2a671db` as Actions run 47612879291 (verify 51 s, replay 40 s). The 5 `LIVELENS_TEST_KAFKA` tests still skip in `verify`; the broker path is the `replay` job. `evidence/ci_github_run_2026-12-06.log` |
| V1-19 | V1 gate: evidence pack, fresh-clone test | all V1 | PARTIAL | `scripts/verify_fresh_clone.sh` clones into a temp dir, builds a venv from `requirements.txt`, starts the isolated stack on free ports with `LIVELENS_SOURCE=none`, gets `/health` 200 and tears down without touching other projects: PASS in 55 s from clone to `/health` on the 2026-12-06 host (venv 31 s, stack reachable at +50 s), checkout left clean, its own container and volume removed and the pre-existing stacks re-verified (`evidence/fresh_clone_2026-12-06.log`); re-verified after merging `origin/main` at `8b4bd91`: PASS in 57 s (`evidence/fresh_clone_2026-12-06_b.log`). 4 GiB memory-capped run of the same script plus the dashboard: `/health` in 23 s, dashboard 200 in 11 s, 94 s end to end, peak 636 MiB of 4096 across three runs at 636–743 MiB (`evidence/4gb_start_2026-12-06.log`); the script aborts rather than reporting if the projection is contaminated, a port already answers `/health`, or a pre-existing container is gone. The dashboard is now a supervised child of the same command, so the timed budget is one command: `/health/snapshot` 29 s and dashboard 200 at 33 s from a fresh clone (`evidence/one_command_dashboard_check_2026-12-06_b.log`), and 81 s with peak 654 MiB of 4096 under the 4 GiB cap (`evidence/4gb_start_2026-12-06_b.log`). Missing: a physical 4 GB machine (a cgroup cap on an 8 vCPU / 15.4 GiB host) and the rest of the gate pack |
| V1-20 | Vet and pin the three approved skills; project `AGENTS.md` | V1-01 | DONE | `docs/SKILL_VETTING.md`, `docs/SKILL_EFFECTIVENESS.md`, `evidence/skill_pin_2026-12-06.md` |
| V1-21 | Data Explorer: bounded tiers, server-side filters, keyset paging, safe CSV export | V1-16a | DONE | `docs/DATA_EXPLORER_CONTRACT.md`; `tests/test_explore.py` 11/11; `evidence/explorer_harness_2026-12-07.log`; screenshots `evidence/explorer_*.png` |
| V1-21a | Data Explorer: sanitised per-source display fields, bounded record detail view, export columns | V1-21 | DONE | Allow-listed, bounded, sanitised fields stored per event in Silver (`event_display`) for Wikimedia, USGS and upload CSV; nulls render as `not provided`; older rows stay listable and exportable. `tests/test_fields.py`, extended `tests/test_explore.py`, `evidence/explorer_fields_harness_2026-12-07.log`, `evidence/explorer_fields_*.png`, `evidence/explorer_fields_export.csv` |

**Next executable, in order:** V1-10 (anomaly evaluation), the AC-V1-07 scale run (20 forced flips over
10,000 events), a secret scan, then V1-19 (gate pack incl. a 4 GB
timed fresh clone with the dashboard). Statuses read at `main` `2a671db`.

## V2: Production engineering

| ID | Task | Depends on |
|---|---|---|
| V2-01 | ADR-003 physical storage; Parquet layers + serving store | V1-19 |
| V2-02 | Event time, watermarks, late-data policy | V2-01 |
| V2-03 | Checkpointing and restart equivalence | V2-01 |
| V2-04 | Schema evolution (additive and breaking) | V2-01 |
| V2-05 | Duplicate-injection proof; stated delivery semantics | V2-01 |
| V2-06 | Lineage Gold to Bronze offsets | V2-01 |
| V2-07 | Data-quality framework with quarantine and reconciliation | V2-01 |
| V2-08 | Chaos and recovery evidence | V2-02, V2-03, V2-05 |
| V2-09 | Four separate benchmarks | V2-08 |
| V2-10 | Resource limits, retention, bounded queues, rate limiting, upload validation | V1-19 |
| V2-11 | Optional Spark Structured Streaming profile (human approval first) | V2-02..V2-05 |
| V2-12 | Local-to-Azure/Databricks mapping document | V2-01 |
| V2-13 | V2 gate | all V2 |

## V3: AI-ready and polish

| ID | Task | Depends on | Status | Evidence / note |
|---|---|---|---|---|
| V3-01 | Read-only MCP server with the eight tools | V2-13 | TODO | |
| V3-02 | Rule-based investigator over the MCP tools | V3-01 | TODO | |
| V3-03 | Prompt-injection and read-only enforcement tests | V3-01 | TODO | |
| V3-04 | UI polish list with cost/benefit; skill vetting for impeccable | V2-13 | TODO | |
| V3-05 | Decide on deferred features (palette, export, scrub, themes) | V3-04 | TODO | |
| V3-06 | Two-minute demo | V3-02, V3-05 | PARTIAL | GNAR-23 captured the demo recording (115 frames / 120.2 s) and the web-quality measurement on the DEMO_REPLAY build; ledger at `docs/CLAIMS_LEDGER.md`. `evidence/demo_2min_frames_2026-12-07.md`, `evidence/web_quality_2026-12-07.md` |
| V3-07 | Claims ledger to resume statements | V3-06 | DONE | `docs/CLAIMS_LEDGER.md` maps every `docs/RESUME_ACHIEVEMENTS.md` number to evidence; `evidence/demo_2min_frames_2026-12-07.md` |
| V3-08 | V3 gate | all V3 | TODO | |

## Dependency graph

```mermaid
flowchart LR
  subgraph V1[V1 Core]
    V1_00[V1-00 Capability audit] --> V1_01[V1-01 Skeleton]
    V1_01 --> V1_02[V1-02 Transport]
    V1_01 --> V1_03[V1-03 Workload detector]
    V1_03 --> V1_04[V1-04 Eval harness]
    V1_00 --> V1_05[V1-05 ADR-001 broker]
    V1_00 --> V1_06[V1-06 Data sources]
    V1_05 --> V1_07[V1-07 Compose]
    V1_06 --> V1_08[V1-08 Adapters]
    V1_06 --> V1_09[V1-09 Real captures]
    V1_08 --> V1_09
    V1_07 --> V1_10[V1-10 Schemas + DLQ]
    V1_08 --> V1_10
    V1_08 --> V1_11[V1-11 Silver]
    V1_11 --> V1_12[V1-12 Gold + anomalies]
    V1_12 --> V1_13[V1-13 API]
    V1_08 --> V1_14[V1-14 Label-flip invariants]
    V1_10 --> V1_14
    V1_11 --> V1_14
    V1_08 --> V1_15[V1-15 PIPELINE_REPLAY]
    V1_11 --> V1_15
    V1_12 --> V1_15
    V1_13 --> V1_16[V1-16 Dashboard]
    V1_15 --> V1_17[V1-17 DEMO_REPLAY]
    V1_16 --> V1_17
    V1_15 --> V1_18[V1-18 CI]
    V1_09 --> V1_19[V1-19 V1 gate]
    V1_14 --> V1_19
    V1_17 --> V1_19
    V1_18 --> V1_19
  end
  subgraph V2[V2 Production engineering]
    V2_01[V2-01 Storage ADR] --> V2_02[V2-02 Event time]
    V2_01 --> V2_03[V2-03 Checkpoint]
    V2_01 --> V2_05[V2-05 Dedup proof]
    V2_02 --> V2_08[V2-08 Chaos]
    V2_03 --> V2_08
    V2_05 --> V2_08
    V2_08 --> V2_09[V2-09 Benchmarks]
    V2_03 --> V2_11[V2-11 Spark optional]
    V2_09 --> V2_13[V2-13 V2 gate]
  end
  subgraph V3[V3 AI-ready and polish]
    V3_01[V3-01 MCP read-only] --> V3_02[V3-02 Investigator]
    V3_01 --> V3_03[V3-03 Injection tests]
    V3_02 --> V3_06[V3-06 Demo]
    V3_06 --> V3_08[V3-08 V3 gate]
  end
  V1_19 --> V2_01
  V2_13 --> V3_01
```

V3 status (GNAR-22, 2026-12-07): V3-01, V3-02 and V3-03 are done in the `GNAR-22-mcp` worktree with
evidence in `docs/EVIDENCE.md` (`evidence/mcp_*_2026-12-07.*`) and docs in `docs/MCP_SERVER.md`.
V3-04 onward remain with the Lighthouse/demo threads. No merge was performed.

## Ingestion control plane (GNAR-25, 2026-12-07)

| ID | Task | Depends on | Status | Evidence / note |
|---|---|---|---|---|
| V2-25a | Persisted source registry + lifecycle HTTP API + startup provisioning (`docs/INGESTION_CONTROL_CONTRACT.md`) | V1 | DONE | `src/livelens/sources.py`, `src/livelens/ingest_control.py`, `src/livelens/ingest_worker.py`, `src/livelens/api.py`; screenshot-free HTTP transcript `evidence/ingest_control_http_cycle_2026-12-07.md`; tests `tests/test_{source_registry,ingest_control,ingest_worker}.py` |
| V2-25b | `generic.url` source kind | V2-25a | NOT STARTED | Deferred: needs a new Bronze `source_id` in the envelope schema, Silver `derived_ids`, detector and UI filters (ADR-level). |

## Analytics and alert configuration (GNAR-29, 2026-12-07)

| ID | Task | Depends on | Status | Evidence / note |
|---|---|---|---|---|
| V2-29a | Overview analytics configuration: source from `GET /sources`, 1/5/15/60-minute windows, measured event rate and recorded window counts from additive `GET /metrics/analytics` | V2-25a | DONE | `src/livelens/analytics.py`, `src/livelens/api.py`, `frontend/src/analytics.ts`, `frontend/src/routes/Overview.tsx`; tests `tests/test_analytics.py`, `frontend/scripts/analytics.test.mjs`; evidence `evidence/analytics_*_2026-12-07.*` |
| V2-29b | Anomaly-evidence panel on Overview for the selected source and window size | V2-29a | DONE | Latest score vs threshold, flagged windows and 60-window warm-up from existing `GET /metrics/anomalies`; the frozen detector still scores only native 1-minute windows (shown in the UI). |
| V2-29c | Persisted alert configuration (threshold, acknowledgement, history) | V2-29b | NOT STARTED | Not shipped: no backend write endpoint and the anomaly threshold is frozen (`1c6a8834334bf7e0`), so a persisted control could not drive anything real. Needs an alert-store ADR. |
| V2-30 | Phase 4 Workspace Home (idle/active/failure from real state) and read-only Quarantine, Data quality, Consumer & recovery screens; Source Inspector becomes a per-source detail view | V1-16c, V2-29c | DONE | Three home variants chosen from `GET /sources` + `GET /ingest/state`; new screens read only `/v3/dead-letters`, `/v3/data-quality`, `/v3/consumer-lag`, `/v3/recovery` and say "not measured" where the API does not return a value. 14 frontend unit tests; browser harness against the live control plane passes idle→active→failure, each screen's numbers equal its endpoint, axe 0 and painted contrast 0 in both themes at 1440 and 390. `evidence/gnar37_workspace_2026-12-14.md` |

## Public landing + IA shell (GNAR-34, 2026-12-14)

| ID | Task | Depends on | Status | Evidence / note |
|---|---|---|---|---|
| UI-34 | Public landing page at `/`, Playground route, and a Workspace IA shell with a shared LIVE/RECORDED/SIMULATION mode indicator | V1-16 | DONE | Static landing + playground (no backend), six workspace screens under a Workspace group with historical hashes unchanged (`#replay` keeps its NOT LIVE banner). Shared `ModeIndicator` (prop-driven, keyboard explanation) and `PipelineStages` (five real stages). Unit tests 94/94; browser harness axe 0 / painted contrast 0 in both themes, no overflow at 390. `evidence/landing_ia_2026-12-14.md`, `evidence/impeccable_critique_2026-12-14.md`, `evidence/{landing,playground,workspace}-*-2026-12-14.png` |
| UI-35 | Deterministic playground engine, playback controls, four scenarios, five-stage journey, SIMULATION labelling | UI-34 | DONE | Seeded client-only engine (no `Math.random`, no backend) with four scenarios: normal, source failure, quarantine, backlog. Play/pause/resume/reset/step, 0.5×/1×/2×, keyboard operable, reduced motion respected. Every record is RECORDED with provenance or SYNTHETIC. Unit tests 9/9; harness walks all four scenarios (32 step captures, 16 theme/viewport captures), zero backend requests, axe 0 / painted contrast 0 at 1440 and 390 in light and dark. `docs/PLAYGROUND_SCENARIOS.md`, `evidence/playground_2026-12-14.md`, `evidence/playground_2026-12-14/` |

## Playground architecture feasibility checker (GNAR-36, 2026-12-14)

| ID | Task | Depends on | Status | Evidence / note |
|---|---|---|---|---|
| UI-36 | Deterministic architecture feasibility checker at `#playground/architecture`: design-input form, four starter architectures, and a 10-rule engine defined in `architecture-rules.v1.json` (error/warning/recommendation/passed/insufficient/NA, expandable findings, computable-only resource estimates) | V1-16, UI-34 | DONE | Pure rule engine `frontend/src/playground/checker.ts` shared by UI and tests; `frontend/src/routes/ArchitectureChecker.tsx`; route in `routes.ts`. 112/112 unit tests (16 rule-engine + routing), build clean; Journey B harness with axe 0 / painted contrast 0 at 1440 and 390 in both themes, keyboard-operable, no backend calls. `evidence/architecture_checker_2026-12-14.md`, `evidence/architecture_checker_2026-12-14/` |

## Playground + checker as interactive workspaces (GNAR-41, 2026-12-15)

| ID | Task | Depends on | Status | Evidence / note |
|---|---|---|---|---|
| UI-41 | Restructure the Playground (P0) into a first-viewport working surface and the Architecture checker (P2) into a three-column workspace; add a capture harness that asserts route identity and measured first-viewport fit | UI-35, UI-36 | DONE | Playground: compact header, scenario + source selectors, full playback controls, clickable/keyboard five-stage flow, selected-stage explanation, step status and reconciliation all inside 1440x900 with no scroll; provenance copy moved to one expandable SIMULATION section. Checker: config / derived diagram / severity-grouped findings in three columns, stacking on mobile; versioned rules and limitations kept. Engine and rule set unchanged, no new dependency. Harness asserts unique h1 + `data-route`, no duplicate screenshot bytes, all nine P0 rects inside the viewport, one red + four amber failure propagation; 136/136 tests, axe 0 and painted contrast 0 in both themes at 1440 and 390. `evidence/ux_review_2026-12-15.md`, `evidence/ux_review_2026-12-15/`, `evidence/impeccable_critique_2026-12-15.md` |

## Playground counter semantics: pending vs quarantined (GNAR-46, 2026-12-15)

| ID | Task | Depends on | Status | Evidence / note |
|---|---|---|---|---|
| UI-46 | Fix the playground reconciliation to model received = accepted + quarantined + pending per step, so stored-but-unvalidated records are pending, not quarantined; label all three terms and pending reason on screen; add regression assertions | UI-35, UI-41 | DONE | Engine now authors `quarantined` per step and derives `pending`; `reconciliation` carries `received/accepted/quarantined/pending/validated/processed`. Normal step 3 renders `30 received = 12 accepted + 0 quarantined + 18 pending`. Quarantine-scenario reject counts corrected so the identity is exact (54 = 45 + 9 + 0 at the end). Unit tests 13/13 for the playground suite (149/149 full), including per-step identity, monotonic counters, quarantine-only-after-validation, and the exact Founder step. Harness re-captured 32 step captures + 16 theme/viewport captures, axe 0 / painted contrast 0 at 1440 and 390 in light and dark, zero non-local requests. `evidence/playground_counters_2026-12-15.md`, `evidence/playground_counters_2026-12-15/` |
| UI-49 | The recorded-runs route must make zero backend calls on the public site: render it outside the live workspace poller and show a `RECORDED` mode chip instead of a failed live probe | UI-41 | DONE | `Workspace` in `frontend/src/main.tsx` now branches: `#replay` renders its own shell with `<ModeIndicator mode="recorded" />` and no ingest effect; the other routes keep `LiveWorkspace` and poll unchanged. CDP request log on the built bundle: `#replay` went from two `/api/ingest/state` in 20 s to zero `/api` (only `/`, assets, `/manifest.json`, `/demo.json`, `/pipeline_run.json`), `#overview` unchanged at 11 `/api`; replay still verifies and renders 10 windows with the NOT LIVE banner and run hash. The stale GNAR-24 replay harness (selectors removed by GNAR-43) is restored to the current DOM with its six groups plus a new zero-`/api` check: red on `e2701d8`, 11/11 green on the branch. 149/149 frontend tests, 8 replay Python tests, route-identity harness 13/13. `evidence/gnar49_replay_zero_api_2026-12-15.md` |

## Playground counter scopes, failure CTA, recorded-run honesty (GNAR-52, 2026-12-15)

| ID | Task | Depends on | Status | Evidence / note |
|---|---|---|---|---|
| UI-52 | Label every counter with its run scope; assert both playground equations; deep-link failure CTAs to the failure scenario; relabel the static artifact as Recorded Run with an explicit window equation and unscored/MAD definitions; reserve the EVENT slot and pin stage/control geometry | UI-35, UI-46 | DONE | Counters read `run total, steps 1–N` with a scenario-level cumulative note; `#playground?scenario=source-failure` is the failure CTA target and the playground reads it; `#replay` is `Recorded Run` with `10 recorded windows = 0 scored + 10 unscored`; `[data-event-slot]` present in all five cards. Harness walks every step × theme × 1440/390 with 0.00 px geometry delta, axe 0, no overflow; 149/149 tests. `evidence/playground_scopes_gnar52_2026-12-15.md` |

## Architecture checker outcome copy and input honesty (GNAR-51, 2026-12-15)

| ID | Task | Depends on | Status | Evidence / note |
|---|---|---|---|---|
| UI-51 | Make the checker's outcomes honest: state what each passing rule measured (rule id + ruleset version + facts), block volume/retention projection from a bounded batch until a duration or total event count exists, label every estimate assumption, reject invalid numeric input inline instead of clamping, and drop production-readiness implication | UI-36, UI-41 | DONE | Engine adds `outcome` for passing rules, validates numeric input through one `parseNumberInput` path, and nulls rate/volume derivation for a bounded batch with no time basis; UI adds batch duration/total-events inputs, inline `field-error` `role="alert"` feedback, assumption lines per estimate, and "Not evaluated" wording for missing input. Extended `architecture-harness.mjs` asserts passing outcome content, blocked-then-unblocked projection, invalid-rate feedback with no clamped figure, and ruleset version from JSON; axe 0 / painted contrast 0 at 1440 and 390, keyboard tabs and inputs at 390, no overflow. `evidence/gnar51_reproduction_2026-12-15.md`, `evidence/before-gnar51-*.png`, `evidence/after-gnar51-*.png`, `evidence/gnar51-architecture-harness_2026-12-15.log` |

## Public workspace: explain the local runtime (GNAR-51, 2026-12-15)

| ID | Task | Depends on | Status | Evidence / note |
|---|---|---|---|---|
| UI-51B | On the public static host the Engineering Workspace must open a local-setup screen — real `scripts/local_up.py` commands, "Open recorded run", repo doc names, the probe's own error in diagnostics — instead of the failed dashboard, for every live workspace route; the landing/Workspace entry link must open Overview (`#home`), not Activity (`#overview`) | UI-41, UI-49 | DONE | `frontend/src/runtime.ts` + `RuntimeRequired.tsx` branch on the existing ingest probe (`unavailable && state === null`); `#replay` and the local live workspace are unchanged. Reproduced on https://livelens.pages.dev first (failing dashboard, entry link → Activity, parse error collapsed into a generic wall). Built bundle, no API: explanation present, no `The API did not answer`, `Open recorded run` → `#replay`, diagnostics carries `GET /api/ingest/state — …`, axe 0, no 390 overflow. With the preview stack live: probe 200, counters match the API (25,228 retained). 153/153 frontend tests, hierarchy harness 13/13. `evidence/gnar51-static_2026-12-15.md`, `evidence/gnar51-static_2026-12-15/` |

## Responsive overflow and the desktop checker pane (GNAR-56, 2026-12-15)

| ID | Task | Depends on | Status | Evidence / note |
|---|---|---|---|---|
| UI-56 | Kill the observed horizontal overflow at its root (not with a blanket `overflow-x: hidden`) and make the desktop architecture checker usable: independently scrolling configuration pane with a persistent Validate, stable neighbouring panes, keyboard-reachable scroll panes | UI-36, UI-51 | DONE | Reproduced on the live URL on `/#playground` at 768 and 1363 in both themes (`.pg-head` mode tooltip anchored `left:0` on a right-aligned chip); fixed by flipping that tooltip to `right:0` plus scoped `overflow-wrap:anywhere`. Desktop (≥1280 px): `.cw-col` scrolls independently with sticky `.cw-actions`; mobile tabs unchanged. `responsive-harness.mjs` in `gate-release.sh`: 64-case matrix at delta 0, pane geometry 0.00 px, Validate visible at both scroll extremes, findings in view after Validate, keyboard pane scroll, tab order to form/Validate/findings. 64/64 matrix, 161 frontend tests, build clean. `evidence/gnar56_responsive_2026-12-15.md`, `evidence/gnar56-responsive/` |
## P1 correctness: outcome wording, reconciliation scope, zero-pending (GNAR-55, 2026-12-15)

| ID | Task | Depends on | Status | Evidence / note |
|---|---|---|---|---|
| UI-55 | One shared rule-outcome formatter so a passing rule reads identically in the findings list, the per-rule detail and the verdict block; name the Clean stage in the playground reconciliation identity; omit any pending explanation when pending is zero; sweep all steps and presets | UI-51, UI-46, UI-52 | DONE | `formatRuleOutcome` in `frontend/src/playground/checker.ts` now produces one sentence per rule outcome (id + ruleset version + measured facts) for every status, consumed by the list summary, detail and `report.suitable`; a passing ARCH-007 no longer shows its failure-shaped title. Playground identity reads `N records reached Clean = accepted + quarantined + pending`, and the pending prose is dropped when `pending === 0`. Harnesses assert ARCH-007 text equality across paths, preset-to-result isolation, zero-pending explanation absence, the stage-named sentence, and per-step counter balance; 160/160 tests, tsc clean, axe 0. `evidence/GNAR-55/reproduction_2026-12-15.md`, `evidence/GNAR-55/` |

## Scalability validation: measured limits, consolidation, QA (GNAR-71, 2026-12-16)

| ID | Task | Depends on | Status | Evidence / note |
|---|---|---|---|---|
| OPS-71 | Independent QA and consolidation of the GNAR-69/70 scalability runs: verify claims by re-running committed harnesses, publish method + environment + measured tables, per-track limits and target verdicts, charts, and a 10k/50k/100k architecture note | GNAR-69, GNAR-70 | DONE | Consolidated at commit `24ccf83` on `opstree-Latitude-3410`. Verified: frontend HTTP 100% to 10,000 warm users / 99.947% at 15,000, one server process ~12–14k req/s; 64 browser contexts with 0 failures and CLS 0; pipeline sustained **~38–39 events/s** reproduced 3×. **Not reproduced:** the interim "~148 events/s sustained" pipeline figure — a `stored/offer-window` artifact; both full-drain runs land at ~38–39/s. **Corrected:** `scripts/load/api_load.py` recorded 0 requests (worker/feeder race) before the fix; API then pins at ~2.0 ok req/s from the per-process `RequestBudget`. Track D bounded resilience met (broker restart, slow consumer, upstream outage, traffic spike; no loss/duplication; OOM fault deliberately not run) per `track-d_*.json` and `reports/GNAR-70.md`. Docs `docs/SCALABILITY.md`, `docs/PERFORMANCE_LIMITS.md`, `docs/ARCHITECTURE_SCALE.md`; charts `docs/scalability/`; evidence `evidence/scalability/`. No production extrapolation. |

## V2 backlog: outstanding limitations after v1.0.0 (GNAR-72, 2026-12-16)

Recorded at release `v1.0.0` (`976603b`) so each item can be picked up cold. Size is a rough estimate
(S small, M medium, L large). None of these changes the shipped V1 behaviour; they are the debt the
measured limits and known limitations point at.

| ID | Task | Why it matters | Evidence path | Size |
|---|---|---|---|---|
| V2-01 | Raise pipeline consumer throughput past ~38–39 events/s: stop paying **three SQLite `synchronous=FULL` commits per event** — the event (`silver.py:154`), the consumer heartbeat (`silver.py:82`) and the consumer progress counter (`silver.py:100`) — by coalescing the two health-counter writes and batching event transactions; `journal_mode=WAL` is the smallest first step | The pipeline is the first real throughput ceiling; at ~38–39 ev/s a burst backs up as broker backlog (no loss, but latency grows). Measured (GNAR-76): **26.15 ms/event, ~92% of it three durable commits at 7.10 ms each** (12.8 `fdatasync` per event). The synchronous Kafka offset commit is **~5%** and batching it changed nothing (26.15 → 25.15 ms); per-event schema validation is **~1.3%** — neither is the cause. Lever anchors: WAL 7.10 → 3.05 ms/commit (~2.7×); one commit per event instead of three 24.4 → 17.3 ms; batched transactions 8.40 → 0.51 ms/event at 20 per commit (10–80×); `synchronous=NORMAL` reaches 428 ev/s but weakens OS-crash durability and needs the founder's approval | `reports/GNAR-74.md`; `evidence/scalability/device/diagnosis/consumer_cost.json`, `kafka_split.json`, `sqlite_commits.json`, `flushes_per_event.json`; rates in `docs/PERFORMANCE_LIMITS.md` | S–M |
| V2-02 | Decide the intended production API policy for `RequestBudget` (120 burst / 2 req/s / 8 in flight, per process): keep as a deliberate safety cap, externalise to a shared store, or raise behind a process pool | The API serves only ~2 req/s before returning 429/503; this is a design limit that caps real capacity regardless of hardware. The policy is undecided | `evidence/scalability/track-bc/qa/api_2rps.json`, `qa/api_20rps.json`; `src/livelens/api_limits.py` | M |
| V2-03 | Make `/health/snapshot` cheap and non-blocking: build **one** broker-metadata client per snapshot (or cache it behind a short TTL) instead of three, and lower the probe's socket timeout, so read p95 drops under the 300 ms target | Measured (GNAR-76): the page constructs **three `AdminClient`s per request at ~55 ms each** — 170.1 ms median with a healthy broker, **6004.7 ms with the broker dead** (three 2 s timeouts, held while occupying one of the eight inflight slots), 0.81 ms with no broker configured. The broker probe, not the SQLite work (0.5 ms), is the read tail | `evidence/scalability/device/diagnosis/api_probe_cost.json`; `reports/GNAR-74.md`; `docs/PERFORMANCE_LIMITS.md` | S |
| V2-03a | Stop projection reads blocking behind the consumer's writes: put the Silver projection in WAL (or otherwise separate the read path from the writer) and re-check the API's 1 s reader timeout | Measured (GNAR-76) across processes: under the default rollback journal a reader polling the projection while events are written sees **p95 1002 ms and 7 failures in 101 reads** (the 1 s `timeout`, then `database is locked`); under WAL, **p95 0.87 ms, max 19 ms, 0 failures in 1745 reads**. This is the most likely source of the unexplained bimodal read latency (p50 tens of ms, p95 hundreds) in the earlier load runs, and a busy-but-healthy projection currently reports as unavailable | `evidence/scalability/device/diagnosis/read_contention.json`; `reports/GNAR-74.md` | S |
| V2-04 | Restore keyboard focus after the workspace topbar swap so entry lands on a meaningful element instead of `<body>` | An accessibility edge: keyboard and screen-reader users lose their place on entering the workspace; visual focus order is otherwise intact | `frontend/src` workspace/topbar entry; noted in `STATUS.md` and `docs/KNOWN_LIMITATIONS.md` | S |
| V2-05 | Scope the secret scan to the ref under test instead of `--log-opts=--all`, so a leak introduced on any pushed branch stops reddening every PR and `main` | A commit on any pushed branch currently fails the scan for every other PR and `main`, blocking unrelated work; the check should fail the branch that introduced the leak | `scripts/verify_secrets.py:61` (`--log-opts=--all`); `.github/workflows/ci.yml` secret-scan step | S |
| V2-06 | Score the anomaly windows on the default path, or keep them explicitly unscored and restate AC-V1-10 as frozen-not-met | The recorded run and default path leave windows unscored (`10 recorded windows = 0 scored + 10 unscored`); AC-V1-10 is measured and missed and must stay stated as not-met unless a new freeze changes the estimator | `docs/ACCEPTANCE_CRITERIA.md` (AC-V1-10); `docs/ANOMALY_ESTIMATOR.md`; `#replay` window equation in `frontend/src` | M |
| V2-07 | Close the remaining SEO/metadata gap: add `og:image:alt` and `twitter:image:alt` (and review any other social-card fields) | Lighthouse SEO is 1.00 after GNAR-68 and the card renders, but the OG/Twitter image has no alt text, a minor accessibility and sharing quality gap | `frontend/index.html` (og/twitter meta block); `evidence/gnar68-release-hygiene/README.md` | S |
