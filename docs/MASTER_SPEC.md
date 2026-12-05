# LiveLens: Master Specification (revision 2)

Audience: the autonomous team (Captain plus role agents) and any human reviewer.
Status of this document: authoritative. If another file contradicts it, this file wins and the contradiction is a bug to log in `docs/CONTRADICTIONS.md`.

## 0. Positioning

LiveLens is an **adaptive real-time data engineering and AI-ready observability platform**.
It is not a generic analytics dashboard. Its purpose is to demonstrate senior data-engineering judgement: honest delivery semantics, measured behaviour, failure recovery, and evidence for every claim.

"AI-ready" means pipeline health, source classification, lag, data quality, lineage and recovery history are exposed as structured, machine-readable, read-only evidence that a person or an AI agent can query. It does not mean "has a chatbot". The default product works with no LLM and no credentials.

## 1. Non-negotiable constraints (retained from revision 1)

1. **Zero cost.** No paid services, no credit card on the default path, no API keys required. Verify free-tier terms before depending on any host. If no free host can run the backend, the hosted demo is DEMO_REPLAY only.
2. **Security.** No secrets in the repo. Public data only. No employer or client data. No telemetry. Pinned dependencies. `pip-audit` and `npm audit` in CI. External feed content, uploaded CSVs and third-party skills are **untrusted input** (see section 9).
3. **Evidence.** A claim is true only if a command was run and its real output is stored under `evidence/` and indexed in `docs/EVIDENCE.md`. "Should work" is forbidden. State what was not verified.
4. **Simplicity.** Add a technology only if an ADR shows a requirement it satisfies. Never add technology to lengthen the README.
5. **Skill vetting.** At most three skills, each vetted before install (official name, read every script, no network egress of project data, pinned, project-scoped, decision logged in `docs/SKILL_VETTING.md`). Allowed candidates: ui-ux-pro-max (V1 design tokens), impeccable (V3 polish), graphify (optional, local code-only, never hosted MCP). All others are off by default.
6. **Documentation.** README, ADRs, architecture and data-flow diagrams (Mermaid), `docs/EVIDENCE.md`, `STATUS.md`, `docs/BACKLOG.md` are maintained as work proceeds, not at the end.

## 2. Release structure

Three independently releasable versions. Each version, on a fresh clone, must be runnable with one documented command, pass its own tests, and be demonstrable. Do not start optional work for a later version before the current version's gate has evidence.

| Version | Theme | Must contain | Must NOT contain yet |
|---|---|---|---|
| **V1** Core | Ingest, detect, analyse, show, replay | Source adapters (SSE push, HTTP poll, CSV/file), Kafka-compatible broker, schemas and DLQ, logical Bronze/Silver/Gold in the simplest storage, workload detection, windowed analytics, anomaly detection, minimal dashboard (Overview, Source Inspector, Alerts), PIPELINE_REPLAY and DEMO_REPLAY, docker compose, CI | Spark, MCP, LLM features, command palette, PNG export, timeline scrubbing, multiple themes, ksqlDB |
| **V2** Production engineering | Prove it under stress | Optional Spark Structured Streaming profile, physical storage ADR implemented, event time and watermarks, checkpointing, schema evolution, dedup and idempotency proofs, lineage, data-quality framework with quarantine, chaos and recovery evidence, four separate benchmarks, resource limits, retention, rate limiting | MCP, AI investigation, UI polish features |
| **V3** AI-ready and polish | Make evidence queryable and the UI excellent | Read-only MCP server, rule-based investigator (LLM optional), UI polish (only features that pass a cost/benefit check), 2-minute demo, resume statements from verified results | Anything that modifies configuration or data |

Logical Bronze/Silver/Gold exist from V1 (minimal storage). V2 hardens them and justifies the physical choices. This resolves the revision-1 ambiguity.

## 3. Architecture principles

1. **Control plane and data plane are separate.** One durable adapter per source appends raw events to Bronze **before** any classification. Classification influences only downstream processing policy (window sizing, freshness wording, scheduling hints). It never opens, closes or reconfigures a source connection. This is what makes "a classification change cannot cause loss, reconnect storms or duplicates" provable rather than hoped for.
2. **Default runtime is lightweight Python** (asyncio adapters, `confluent-kafka` or equivalent client, FastAPI). Spark is an optional execution profile added only after V1's gate, and it must consume the same Bronze data and produce comparable Gold outputs.
3. **Delivery semantics are stated, not assumed.** Adapters give at-least-once into the broker. Silver dedup is idempotent on a deterministic `event_id`. Say "effectively-once into Silver" only after the duplicate-injection test passes end to end. Never claim exactly-once unless a test kills processes at every stage and shows no loss or duplication in the sink.
4. **Mappable to Azure/Databricks without paid infrastructure.** Every local component has a documented counterpart (see `docs/ARCHITECTURE_MAPPING.md`, V2): Kafka API to Event Hubs for Kafka, Parquet/Delta layers to ADLS Gen2 + Delta, Python or Spark jobs to Databricks jobs, Gold tables to Databricks SQL. The mapping is documentation and portable code, not a deployment.
5. **Broker and registry choice is an ADR with verified licences.** Apache Kafka has no schema registry of its own; Confluent Schema Registry and Redpanda carry non-Apache licences (verify). Candidates: Apache Kafka KRaft plus an Apache-2.0 registry, or Redpanda. Decide in ADR-001 using current licence text and measured RAM on the target machine.

## 4. Source detection (core differentiator)

Two separate modules.

**Transport detection** answers "how do bytes arrive": `SSE`, `WEBSOCKET`, `HTTP_POLL`, `FILE_TAIL`, `FILE_STATIC`, `UNKNOWN`. Implemented in `src/livelens/detect/transport.py`.

**Workload classification** answers "how is work delivered": `STREAMING`, `MICRO_BATCH`, `BATCH`, `UNKNOWN`. It consumes arrival timestamps and an explicit end-of-input flag only. It must not receive source identity or transport. A unit test enforces the function signatures.

Operational definitions (ADR-002) and the implemented algorithm live in `src/livelens/detect/workload.py`. Requirements:

- Cover ambiguous workloads, bursty streams, irregular polling, idle streams, growing files, delayed events and runtime behaviour changes.
- Dev and held-out fixture suites use disjoint seeds and shifted parameters. Thresholds are tuned on dev only. Every dev and held-out run is logged (`evidence/dev_runs.log`, `evidence/heldout_runs.log`). A changed config gets a new hash and a regenerated held-out suite.
- Report: confusion matrix, per-class precision and recall, classification latency (data seconds and events), flap count, change-detection delay, and confidence calibration (ECE with reliability table).
- **Calibration may be claimed only if the held-out set contains enough errors to test it** (at least 10 strict errors). With no errors, report "calibration not demonstrated".
- Synthetic ground truth is by construction. Real-feed validation (V1-09) is separate, labelled by a written rule, and reported without hiding disagreement.
- Manual overrides require actor and reason, take precedence, keep automatic transitions running in shadow, and are recorded in an append-only hash-chained audit log. State plainly that a hash chain is tamper-evident only if its head is anchored outside the writer's control.
- Hysteresis (confirm ticks) prevents flapping. An unconfirmed single-burst or low-duty pattern is UNKNOWN, not STREAMING.

## 5. Replay modes

| Mode | Input | Path | Used for |
|---|---|---|---|
| **PIPELINE_REPLAY** | Recorded raw events | Real adapters-replay shim, real broker, real transformations, real analytics | CI, determinism tests, recovery tests, benchmarks |
| **DEMO_REPLAY** | Verified historical outputs of a real PIPELINE run | Static files, no backend | Free hosted demo |

Rules: control clocks, timestamps and random seeds so PIPELINE_REPLAY output is byte-identical across runs (compare content hashes). Never present replayed data as currently live: the UI shows a persistent "Replay of a real run recorded on <date>" banner and freshness is computed against the recording, never the viewer's clock. DEMO_REPLAY files carry the hash of the PIPELINE_REPLAY run that produced them.

## 6. Data layers (logical, V1; physical decisions, V2)

- **Bronze:** immutable raw payloads plus ingest metadata (source id, ingest time, adapter version). Append-only, written before classification.
- **Silver:** parsed, validated, deduplicated, event-time normalised. Records that fail validation go to a quarantine/DLQ with reason codes, never silently dropped.
- **Gold:** windowed aggregates, source health, classification history, alerts, lineage.
V2 demonstrates: event-time processing with watermarks and late-data policy, checkpointing and restart, schema evolution (additive and breaking), dedup and idempotency, lineage from Gold back to Bronze offsets, and data-quality expectations as code with quarantine. ADR-003 justifies physical storage (candidates: Parquet files plus a small serving database; Delta only if it earns its place; note DuckDB's single-writer limit).

## 7. AI and MCP (V3 only)

- Read-only MCP server (FastMCP or another vetted implementation). Tools: `get_pipeline_health`, `get_source_classification`, `get_consumer_lag`, `get_data_quality_metrics`, `get_recent_anomalies`, `inspect_dead_letter_events`, `get_pipeline_lineage`, `get_recovery_history`.
- Every tool is side-effect free, bounded (pagination, row limits), returns structured output with evidence identifiers (offsets, timestamps, hashes), and treats stored feed content as untrusted data (never as instructions).
- No tool can change configuration, write data, restart services, delete anything, or call out to the network.
- The default app works with no LLM. A deterministic, rule-based investigator uses the same tools and returns an evidence-backed explanation; it is what CI tests. An LLM client (user-supplied key or local model) is optional and is never required for any acceptance criterion.
- Prompt-injection test: a poisoned event payload containing instructions must not change tool behaviour or investigator output beyond reporting it as data.

## 8. Autonomous execution integrity

Before assigning any task, Captain writes `docs/CAPABILITIES.md` from **actual probes**: subagents, isolated worktrees, terminal, Docker (and daemon), browser automation, GitHub access, CI, network, CPU, RAM, disk, language runtimes. Then:

- If independent reviewers or agents are unavailable, record "single-agent review" in the PR notes and compensate with a written review checklist plus automated checks. Do not claim independent review.
- Never fabricate agent identities, approvals, command output, screenshots, benchmark results or deployment status. Paste real output or write "not run".
- Acceptance is by executed tests and reproducible evidence only.
- Autonomy: continue through the backlog without asking. Stop only for (a) a genuine blocker that cannot be worked around (missing capability, failing verification that needs a human choice), (b) exhausted resources/credits (checkpoint first), or (c) a milestone decision listed as requiring approval (section 11). Update `STATUS.md` at every stop.

## 9. Security and robustness

- Treat feed payloads, uploaded CSVs and third-party skills as untrusted. Parse defensively; cap field sizes; never `eval`; escape on render; CSV-injection-safe exports.
- Upload validation: size limit, row limit, content-type and magic-byte checks, encoding check, schema check, quarantine on failure.
- Bounded queues everywhere, explicit backpressure policy (drop, block or spill) documented per queue with a counter for any dropped event. Dropped events are never silent.
- Rate limiting on the API and on upstream polling (respect each provider's terms; descriptive User-Agent; exponential backoff with jitter).
- Resource limits on every container (CPU, memory), retention policy per layer, disk-full behaviour tested.
- Safe failure: on dependency failure the system degrades visibly (banner, health endpoint) and never fabricates data.

## 10. Benchmarks (four, separate)

Each benchmark records: hardware, OS, runtime versions, dataset, workload shape, test duration, warm-up, throughput, latency (p50/p95/p99), dropped events, CPU and memory utilisation, command to reproduce, and raw output file. Never merge them into one number.

1. **Ingestion:** adapter to broker (events/s, loss, backoff behaviour).
2. **Processing:** broker to Silver/Gold (events/s, end-to-end latency, consumer lag under burst).
3. **API:** request latency and SSE fan-out under N clients.
4. **Frontend rendering:** frames, long tasks, memory under a defined aggregate message rate (render aggregates, not raw events).

Detector-only micro-benchmark (already measured, `evidence/bench_detector.md`) is **not** a pipeline benchmark and must be labelled as such.

## 11. Scope discipline and human approval points

Deferred until the relevant gate passes and a cost/benefit note exists: command palette, PNG export, timeline scrubbing, multiple themes, ksqlDB comparison, any new database or framework.

Human approval required for: broker/registry choice (ADR-001), enabling Spark (start of V2), adding any dependency with a non-OSI licence, publishing the repository, and making any claim in the README or resume statements.

## 12. Portfolio deliverables (final repository)

Two-minute demonstration; architecture and data-flow diagrams; technology decision matrix; actual benchmark results; failure and recovery evidence; data-quality and classification evaluation (including the stress map and known limits); local-to-Azure/Databricks mapping; trade-offs and known limitations; resume-ready achievement statements generated **only** from `docs/EVIDENCE.md`'s claims ledger, each citing its evidence file.

## 13. Planning artefacts (produced before further implementation)

`docs/BACKLOG.md` (milestones, tasks, dependency graph), `docs/RISK_REGISTER.md`, `docs/ACCEPTANCE_CRITERIA.md`, `docs/CONTRADICTIONS.md`, `docs/CAPABILITIES.md`, `docs/EVIDENCE.md`, `docs/adr/`.
