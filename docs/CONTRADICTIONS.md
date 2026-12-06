# Review of master prompt revision 1: contradictions and unnecessary complexity

## Bronze contract conflict found in Phase B

Contract §4 says raw payload exists only in the Bronze topic, while §10 requires the original
envelope (including raw personal data) in a separate quarantine topic. This is incompatible.
Resolved by Captain on 2026-12-06: quarantine stores only bounded diagnostic metadata and a digest,
durably before the broker offset commit. The contract is amended; raw replay remains limited by
Bronze retention. Pre-Bronze failures stop the adapter until separately addressed.

The Wikimedia Foundation's current User-Agent policy allows an operator-contact website as
well as email; `docs/DATA_SOURCES.md` says an email is required. The founder-approved public
profile was verified accessible with a public contact link; no contact address is reproduced here.

## USGS identity conflict found in Phase C

The original Bronze contract and DATA_SOURCES described `source|feature.id|updated`, but
`contract.py` and its tests already used `source|feature.id|updated|observation_digest`.
Captain resolved this on 2026-12-06 in favor of the existing executable content-aware rule;
the documents now match it. No existing event IDs were changed.

## Recorded replay topic mapping

The Bronze contract specifies the canonical `livelens.bronze.raw.v1` topic. The recorded
DEMO_REPLAY evidence uses two isolated, uniquely named Bronze capture/replay topics instead,
to avoid mixing a bounded proof run with the operational stream. Both use the same configured
24-hour retention eligibility and contain only public USGS data. This is a test-isolation
deviation from the fixed topic name, not proof that canonical-topic replay was exercised.

Reviewer stance: principal data architect, staff engineer, hiring manager. Each row is a defect in revision 1 and how revision 2 resolves it. "Found by" says whether the defect was spotted by reading the prompt or by running code.

| # | Defect in revision 1 | Why it matters | Resolution in revision 2 | Found by |
|---|---|---|---|---|
| 1 | "Ingestion adapts to the label" (continuous vs scheduled pull) | A label flip would reconfigure live connections: reconnect storms, loss or duplicates, the exact risks the prompt also forbade | Control plane and data plane split. One durable adapter per source writes Bronze before classification; the label only changes downstream policy (spec section 3.1) | Reading |
| 2 | Transport listed as a classification signal | SSE can be idle, polled HTTP can be a stream, a file can grow. Transport tells you how bytes arrive, not how work is delivered | Separate `transport.py` and `workload.py`; a unit test pins the classifier's signature to timestamps only | Reading, enforced by test |
| 3 | One "REPLAY" mode | A hosted demo that replays outputs would not exercise the pipeline, and CI that replays outputs proves nothing | PIPELINE_REPLAY (CI, real pipeline) vs DEMO_REPLAY (static, hash-linked to a real run) | Reading |
| 4 | "Kafka + Schema Registry" with a $0, open-source story | Apache Kafka ships no registry. Confluent's registry and Redpanda have non-Apache licences (verify) | ADR-001 with verified licence text; candidates named; human approval point | Reading |
| 5 | DuckDB for "recent history" plus an API reading it | Single-writer limit makes API reads a design problem | Physical storage deferred to ADR-003 with the limit named; V1 uses the minimum storage | Reading |
| 6 | "60 fps at 500 events/s" as one budget | Mixes ingestion, processing and rendering. A browser should never render raw events | Four separate benchmarks; UI renders aggregates | Reading |
| 7 | Three engines on the table (Python, Spark, ksqlDB) | Triple the surface for no extra hiring signal | Python default; Spark optional in V2 only; ksqlDB deferred | Reading |
| 8 | Command palette, PNG export, scrubbing, themes in the base scope | Polish before a working core is the classic portfolio failure | Deferred to V3 behind a cost/benefit check | Reading |
| 9 | Lighthouse and 60 fps budgets on a "hosted demo" with no definition of what it runs | Performance claims for a demo that may be static data | Budgets apply to the DEMO_REPLAY build, measured in V3 | Reading |
| 10 | "Dedup" and "idempotent" with no delivery-semantics statement | Invites an unproven exactly-once claim | Stated semantics; "effectively-once into Silver" only after a duplicate-injection test; no exactly-once claim without kill-at-every-stage proof | Reading |
| 11 | Milestones M0-M5 and no release boundaries | Nothing is shippable until the end | Three independently releasable versions with gates | Reading |
| 12 | "Log every label change" and, separately, "manual override" | Two logs, no audit guarantee | One append-only hash-chained audit log; overrides require actor and reason; automatic transitions continue in shadow (implemented and tested) | Reading, then code |
| 13 | Detector "tested on labelled fixtures" | Same author wrote fixtures and detector; ground truth by construction | Disjoint dev and held-out seeds, shifted parameters, run logs, plus a boundary stress sweep; real-feed validation task (V1-09) | Code: held-out scored 100%, which showed the fixtures were too easy |
| 14 | Calibration listed as a metric | With no errors, calibration is untestable | Rule: calibration claimed only if held-out has at least 10 strict errors; otherwise "not demonstrated" | Code: held-out ECE 0.000 was meaningless |
| 15 | Agents assumed to be independent with isolated worktrees | Capy.ai's actual capabilities are unknown and this sandbox has none | Capability audit gate; "single-agent review" disclosure | Reading, sandbox probe |
| 16 | LLM "explain this alert" in the core product | Credentials and cost in the default path | Moved to V3; rule-based investigator is the default and the tested one | Reading |
| 17 | Skill list contradicted "keep it small" | Context cost and instruction collisions | Max three skills, mapped to versions | Reading |
| 18 | "Zero cost" while naming free hosting that needs a card or sleeps | The constraint was ambiguous | "No card on the default path"; hosted backend optional and verified; DEMO_REPLAY otherwise | Reading |
| 19 | Resume statements allowed without a rule | Invites unsupported numbers | Claims ledger in `docs/EVIDENCE.md`; statements generated only from it | Reading |

## Tensions and gaps found while writing the Bronze contract (Phase A, 2026-12-06)

| # | Finding | Why it matters | Resolution applied | Found by |
|---|---|---|---|---|
| T1 | Spec §7 requires PIPELINE_REPLAY output to be "byte-identical across runs" by controlling clocks, but the Bronze envelope carries `ingest_time` from the adapter's wall clock | Two runs over the same recording would differ in that one field, so a naive whole-record hash comparison would fail every time | The replay harness injects the recorded ingest clock rather than reading the wall clock, and determinism is compared on `(event_id, payload.sha256)` plus the full envelope with the recorded `ingest_time`. Recorded in the contract §6 and left as an implementation requirement for V1-15. | Contract writing |
| T2 | Spec §6 lists Bronze metadata as "source id, ingest time, adapter version" and says nothing about event identity or raw-bytes retention | Without a stated identity rule, dedup in Silver would be a guess, and "at-least-once" would be untestable | Contract adds `event_id` (deterministic per source), `payload.sha256` + `payload.bytes` (byte-exactness), `source_schema`, `hints`, and producer cursor metadata | Contract writing |
| T3 | MediaWiki docs describe `rc_user` = 0 and `rc_user_text` = IP for anonymous edits; in 489 observed events `userid` was absent from the stream entirely and `user` was always a username or bot name | An identity rule that used `userid` would fail on every event; a privacy rule that ignored `user` could publish an IP | Identity uses `rc_id` (+ domain) only. `user` is treated as IP-capable and excluded from every projection (contract §7) | Live capture |
| T4 | USGS's own "Feed Lifecycle Policy" link returns HTTP 404 | The reference that would define feed stability is unavailable | Documented as unavailable; the 60 s poll is justified by the measured `cache-control: max-age=60` and the USGS FAQ instead | Live capture |
| T6 | A first draft of this contract keyed USGS identity on `feature.id` alone ("one earthquake, one id") | USGS publishes corrections (magnitude, location, status) under the same id. Keying on the entity would have made Silver dedup a magnitude revision against the original and silently keep the wrong one | Two-level identity: `entity_id` (earthquake) plus `event_id` (that revision, keyed by `properties.updated`). Both are pinned by tests; a revision that USGS publishes without bumping `updated` stays a documented limitation with a Silver-side audit | Captain review of PR #2 |
| T7 | "Byte-exact raw retention" and "personal-data minimisation" were stated together without a boundary | Both cannot be true of the same bytes for an unbounded time; claiming both would be dishonest | One boundary: the raw payload is byte-exact while it exists, exists only in the Bronze topic, and the topic is configured with a 24 h window. Nothing claims anonymisation | Captain review of PR #2 |
| T7a | A retention *setting* was then described as a 24 h deletion *deadline* | Kafka deletes whole closed segments on a periodic check; a 2 s retention left records readable for 30 s+ on this host, and a stopped broker deletes nothing. A deadline claim would have been false | Contract §4 rewritten as a window, not a deadline: measured mechanism, what is and is not guaranteed, "expected about a day, not guaranteed within a day", no erasure claim, hard-deadline design deferred to a V2 ADR | Independent review GNAR-9 finding 1, then measured |
| T8 | Schema registration and a 1,000-record schema pass were presented as enforcement | JSON Schema cannot check declared bytes against actual bytes or a hash, and treats `format: date-time` as an annotation; Kafka/Apicurio perform no validation on produce | Admission is now `livelens.contract.validate_record` on every record: decoded size, hash, RFC 3339 parseability and 10-year bound, source/retention/transport enums, workload null, recomputed ids. Tested through the producing path with injected invalid records, and by a battery that pins which layer rejects what | Independent review GNAR-9 finding 2 |
| T5 | Spec §11 makes the broker/registry choice a human approval point, while the crew brief assigns ADR-001 as build work | Building before approval could waste effort; blocking would stall Phase B | Implemented and measured, marked "Proposed — merge is the approval point", with the licence and footprint evidence in the ADR so approval is a reading decision | Reading |

| T9 | The first admission validator was handwritten and did not run the frozen schema, so records with a nested extra field, a negative `producer.sequence` or an empty `payload.media_type` passed admission while the schema rejected them; CSV was parsed as JSON before dispatch and so could never be admitted | "Validated" and "enforced" are different claims, and a second implementation of a contract drifts from the first | Admission runs the frozen schema with a format checker, then the semantics the schema cannot express, and dispatches CSV by source before any JSON parsing. `produce()` calls `require_admitted()` itself. The three reproductions are regressions in `tests/test_contract.py` | Re-review GNAR-9 of `e48a699` |
| T10 | Retention is asynchronous and segment-granular, so "bounded disk" and "reproducible from the source cursor" were assumptions rather than facts | A stopped broker deletes nothing, and a replay depends on the feed still serving the same window; neither is implemented | ADR-001 states the disk caveat and removes the reproduction claim; the contract §11 separates design rules from measured offset behaviour | Re-review GNAR-9 of `e48a699` |

## Defects found while executing V1 (code-level)

| # | Finding | Fix | Evidence |
|---|---|---|---|
| A | Burst threshold of 8x median gap split large bursts spuriously (Poisson tail), so 300-event scheduled batches were missed | Threshold raised to 20x | `evidence/dev_runs.log` runs 1-2 |
| B | Rate-modulated streams were read as "irregular bursts" once the threshold changed | Added duty-cycle feature: schedule-like bursts occupy a small fraction of time, rate modulation does not | dev run 3 |
| C | A single early burst was labelled STREAMING | Low-duty, unconfirmed bursts now yield UNKNOWN until structure is confirmed | dev run 3 |
| D | Small-sample CV let irregular polling look periodic early | `min_bursts` 4 to 6 | dev run 3 |
| E | Burst history of 128 kept stale regime data, so stream-to-micro changes were never detected | Burst history reduced to 10 | dev run 3 to 4 |
| F | Fixture bug: 1-second-period traces were shorter than the hysteresis window | Fixtures guarantee at least 120 s of data | dev run 4 |
| G | One unit test failed because the test harness stopped ticking before the last events (not a detector bug) | Harness ticks past the final arrival | test run 1 |

All of A to F were tuned or fixed on the dev split before the single held-out run.
