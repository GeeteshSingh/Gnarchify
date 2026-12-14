# Product overview — LiveLens

This is the narrative behind the product: who it is for, what each surface teaches, and how the
backend-free playground and checker on `main` actually relate to the real pipeline in `src/`. Every
claim here names the file or evidence that supports it; the measured release record is
[`PREVIEW_RELEASE_V1.md`](PREVIEW_RELEASE_V1.md), and the honest limits are consolidated in
[`KNOWN_LIMITATIONS.md`](KNOWN_LIMITATIONS.md). The repository is `main` at `2f59eb9`.

## Who it is for

LiveLens is written for four readers, and it tries to serve each one without lying to the others.

1. **Data and streaming engineers** who want to see a pipeline end to end — source adapter, broker,
   projection, API — and to read the honest reason a stage failed instead of a single red light. They
   care about offsets, idempotency, deduplication and quarantine, which is what `src/livelens/`
   implements and `docs/DELIVERY_SEMANTICS.md` measures.
2. **Reviewers, principal engineers and hiring managers** who judge engineering judgement, not just a
   green dashboard. They want delivery guarantees, named failure regions and the misses stated with
   numbers. That is the purpose of [`ACCEPTANCE_CRITERIA.md`](ACCEPTANCE_CRITERIA.md) and the
   AC-V1-10 exception in the release note.
3. **Learners** — students and career-switchers — who need to feel how streaming, micro-batching and
   backpressure behave before they have a cluster. The public playground exists for them: it runs the
   same five-stage model in the browser with no Docker, no account and no credential.
4. **Portfolio readers** — recruiters and colleagues skimming for sixty seconds — who need the
   one-screen story (what it is, what shipped, what it deliberately does not claim) before deciding
   whether to read deeper. The top of the [README](../README.md) is written for this reader first.

## The two experiences, and what each teaches

### Public experience — nothing to install

The landing page, the playground and the architecture checker are a static bundle. They make no
network request and need no runtime, so they are the lowest-friction way into the project.

- **Landing (`/`)** teaches the shape of the thing: the five-stage journey (Collect → Store → Clean →
  Analyse → Deliver), why workload classification only changes downstream policy and never a
  connection, and how a failure propagates downstream. It is built from the same `PipelineStages`
  component the playground uses, so the architecture on the marketing page cannot drift from the one
  in the sandbox. Source: `frontend/src/routes/Landing.tsx`, `frontend/src/PipelineStages.tsx`.
- **Playground (`#playground`)** teaches diagnosis. A visitor picks one of four scenarios, plays or
  steps through it, and watches five stage cards report their own state while the per-step text says
  what happened, what still works, and what the recovery is. Records arriving in each step are
  labelled **RECORDED** (with an `evidence/captures/…` provenance) or **SYNTHETIC** (fabricated bad
  rows, never shown as real). The engine is deterministic: the same scenario and step always produce
  the same output, asserted by `frontend/scripts/playground.test.mjs`. Reference:
  [`PLAYGROUND_SCENARIOS.md`](PLAYGROUND_SCENARIOS.md).
- **Architecture checker (`#playground/architecture`)** teaches judgement before build. A reader
  describes a pipeline (workload, engine, buffering, retention, delivery guarantee, …), optionally
  from one of four starter designs, and a versioned 10-rule set returns error / warning /
  recommendation / passed / insufficient-information / not-applicable findings, each expandable to
  the exact values it used. Rules are data in
  `frontend/src/playground/architecture-rules.v1.json`; the evaluator is a pure function in
  `frontend/src/playground/checker.ts`. It states plainly that it is a conceptual check, not a
  deployment plan. Evidence: `evidence/architecture_checker_2026-12-14/`.

### Engineering workspace — the local runtime

The workspace screens (`#home`, `#overview`, `#pipeline`, `#explore`, `#sources`, `#quarantine`,
`#quality`, `#consumers`, `#alerts`, `#replay`) read `/api/*` and recorded artifacts, so they need
`scripts/local_up.py`. They teach operation, not simulation: the Workspace home chooses idle / active
/ failure from real control-plane state, each evidence screen names the endpoint behind it, and where
the API has no value the screen renders **"not measured"** instead of a guess. Reference:
`frontend/src/routes/Home.tsx`, `evidence/gnar37_workspace_2026-12-14.md`.

## How the playground scenarios map to the real pipeline

The playground is a hand-authored simulation — it makes no promise about delivery, and every stage
count is fabricated and labelled `simulated`. But each scenario is modelled on a real path in
`src/livelens/`, and the records it shows are copied from real captures. This is the mapping.

| Playground scenario | Real path it models | Real records it draws on | Supporting evidence |
|---|---|---|---|
| Normal processing | Wikimedia RecentChanges over SSE → `pipeline.source()` + `wikimedia.envelope()` → admission gate → Bronze → Silver dedup → Gold windows → read-only API | `evidence/captures/wikimedia_sse_2026-12-06T050243Z.jsonl` | `evidence/label_flip_invariants_10k_2026-12-06.log` (sent = consumed = inserted = distinct ids over a real broker); `docs/DELIVERY_SEMANTICS.md` |
| Source connection failure | USGS `all_hour` GeoJSON poll via `bounded_sources.poll_usgs()` with durable poll state, retry/backoff, offsets kept across an outage | `evidence/captures/usgs_geojson_2026-12-06T043942Z.jsonl` | `evidence/real_feed_classification_2026-12-06.md`; `docs/HEALTH_CONTRACT.md` (amber names the degraded dependency) |
| Invalid and duplicate records | CSV upload → `csv_records()` → `publish_csv()` → `contract.validate_record()` → Silver quarantine with a closed reason-code set, dedup on deterministic `event_id` | `evidence/captures/usgs_csv_2026-12-06T040601Z.jsonl` plus SYNTHETIC bad rows | `evidence/csv_spool_2026-12-06.log` (digest-named `0600` spool, idempotent re-run); `docs/DATA_SOURCES.md` |
| Processing backlog | Kafka buffering and a single consumer; Store→Deliver queue up while Collect stays green; consumer-group lag reported by `/ingest/state` | recorded recent-change bursts | `docs/DELIVERY_SEMANTICS.md`; `/v3/consumer-lag` and `/v3/recovery` (evidence-file backed; report `available:false` on the default path) |

The quarantine reason codes the scenario exercises — `E_SCHEMA_MISSING_TIME`, `E_SCHEMA_MISSING_ID`,
`E_SCHEMA_BAD_TIME`, `E_SCHEMA_MISSING_MAGNITUDE`, `E_VALUE_NOT_NUMERIC`, `E_VALUE_OUT_OF_RANGE`,
`E_DUPLICATE_EVENT_ID` — are the same closed set the real admission gate emits, so a learner who reads
the scenario knows the vocabulary the pipeline actually uses.

What the mapping does **not** claim: that the playground runs the pipeline, that its counts are
measured, or that a green stage in the sandbox is evidence a real source is healthy. The chip on every
surface says SIMULATION, and the per-step text separates simulated timeline from recorded records.

## How the checker's rules map to real engineering decisions

The checker's ten rules are not arbitrary lint rules; each encodes a decision this repository made,
or a documented limit it accepts. That is why the checker is useful as a teaching surface and honest
as a critique surface at the same time.

| Rule | Decision the rule encodes | Where the real product makes it |
|---|---|---|
| ARCH-001 continuous job without progress/recovery strategy | A stateful consumer must commit progress durably | `pipeline.consume_one()` commits the Kafka offset **only after** the SQLite transaction; `docs/DELIVERY_SEMANTICS.md` |
| ARCH-002 event-time analytics without a late-event policy | Event-time windows silently drop late events without a policy | Event-time windows with a named late sink; the Spark profile measured 4 = 3 on-time + 1 late (`evidence/spark_event_time_2026-12-06.md`) |
| ARCH-003 / ARCH-004 broker retention vs capacity | Retention bytes = rate × size × retention must fit the broker with headroom | Single-node Kafka at replication factor 1 with an explicit 24 h retention-eligibility statement; `docs/DELIVERY_SEMANTICS.md` |
| ARCH-005 deduplication without an identity strategy | Dedup needs a deterministic key, not a random one | Silver dedups on a deterministic `event_id` derived by the envelope contract (`docs/contracts/`) |
| ARCH-006 exactly-once claimed without evidence | Never claim exactly-once across processing and sink without proof | The project explicitly does **not** claim exactly-once or lossless; `docs/DELIVERY_SEMANTICS.md`, `docs/KNOWN_LIMITATIONS.md` |
| ARCH-007 Kafka used for a bounded batch | A broker adds no value for a one-shot file | CSV is a bounded file spool, not Kafka (`evidence/csv_spool_2026-12-06.log`) |
| ARCH-008 Spark where the workload does not justify it | Spark only pays off above ~5 MB/s or ~2,000 events/s | ADR-005 keeps Spark opt-in and off the default path; measured ~222 events/s on a 12,000-record fixture (`evidence/spark_benchmark_2026-12-06.md`) |
| ARCH-009 unbounded in-memory buffering at high rate | Bounded queues, or memory is the outage | Bounded queues, capped field sizes and counted drops across adapters; `docs/MASTER_SPEC.md` security rules |
| ARCH-010 schema validation off for a volatile source | A source that can change shape needs validation | A frozen JSON Schema admission gate (`contract.validate_record()`, config hash `b8fb072880a5cc1c`) |

The checker also offers a **recommendation** (ARCH-008) rather than an error where a choice is
defensible but costly — mirroring the project's own habit of naming a trade-off (Spark, single-node,
CSV trust boundary) instead of hiding it. Its "insufficient information" result is the same discipline
the workspace uses when a probe returns nothing: the honest answer is "unknown", not a green tick.

## Where to read more

- The measured release record and the AC-V1-10 exception: [`PREVIEW_RELEASE_V1.md`](PREVIEW_RELEASE_V1.md)
- The consolidated limits: [`KNOWN_LIMITATIONS.md`](KNOWN_LIMITATIONS.md)
- The two-minute walkthrough: [`DEMO_SCRIPT.md`](DEMO_SCRIPT.md)
- The playground reference: [`PLAYGROUND_SCENARIOS.md`](PLAYGROUND_SCENARIOS.md)
- Delivery semantics: [`DELIVERY_SEMANTICS.md`](DELIVERY_SEMANTICS.md)
