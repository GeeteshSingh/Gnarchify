# Bronze event envelope contract (v1)

Status: frozen for V1. Owner: Phase A (GNAR-4). Consumers: adapters (V1-08), Silver (V1-11), DLQ/replay (V1-10, V1-15).
Machine-readable definition: [`bronze_envelope.schema.json`](bronze_envelope.schema.json) (JSON Schema 2020-12).
Admission is `src/livelens/contract.py:validate_record`, which requires `jsonschema==4.26.0` (`requirements.txt`) and
fails closed if the schema cannot be loaded.

This document fixes what every record written to Bronze must contain and how its identity is derived. Bronze is
append-only and is written **before** any classification: an adapter that has bytes from a source must be able to
write a valid envelope without asking the detector anything.

## 1. Envelope

| Field | Type | Required | Semantics |
|---|---|---|---|
| `schema_version` | string, const `bronze.envelope/1` | yes | Version of *this* envelope, not of the source payload. |
| `source_id` | string | yes | Stable source identifier, `^[a-z0-9]+(\.[a-z0-9-]+)+$`. Assigned once per configured source, never derived from the payload and never changed by classification. Examples: `wikimedia.recentchange`, `usgs.earthquake.summary`, `upload.csv`. |
| `event_id` | string, `^sha256:[0-9a-f]{64}$` | yes | Deterministic identity of **this observation**, derived only from source-stable fields (§2). Two deliveries of the same observation produce the same `event_id`; a genuine revision is a different observation and gets a different one. |
| `entity_id` | string, `^sha256:[0-9a-f]{64}$` | yes | Identity of the **object the observation is about**, stable across revisions (§2). USGS: the earthquake. Wikimedia: the page as observed. CSV: the row. Silver uses it for latest-state semantics; `event_id` is for delivery-level dedup. |
| `event_time` | string, RFC 3339 UTC | yes | Time the source says the event happened (see §3 for the basis). |
| `event_time_basis` | enum `source_declared`, `source_modified`, `file_mtime`, `unknown` | yes | Provenance of `event_time`, so Silver never has to guess what a timestamp means. |
| `ingest_time` | string, RFC 3339 UTC | yes | Adapter clock at receipt, millisecond precision. **Never** part of `event_id` or `entity_id`, never used for ordering or dedup. |
| `retention_class` | enum `short_24h` | yes | The retention boundary this record was written under (§4). V1 has exactly one class; the field exists so a later per-source policy can diverge without re-keying identities. |
| `source_schema` | string or null | yes (may be null) | Schema id declared by the source payload (`$schema`), e.g. `/mediawiki/recentchange/1.0.0`. Null when the source declares none. |
| `payload` | object | yes | Byte-exact raw payload (§4). |
| `payload.encoding` | enum `utf-8`, `base64` | yes | `utf-8` when the received bytes are valid UTF-8 and stored as text; `base64` for any other bytes. |
| `payload.media_type` | string | yes | As received, e.g. `application/json`, `text/csv`, `text/event-stream-frame`. |
| `payload.bytes` | integer ≥ 0, ≤ 1048576 | yes | Length of the original bytes. Payloads over 1 MiB are quarantined (`Q_PAYLOAD_TOO_LARGE`), never truncated. |
| `payload.sha256` | string, 64 lowercase hex | yes | SHA-256 of the original bytes; lets replay and dedup verify byte-exactness. |
| `payload.data` | string | yes | The original bytes: UTF-8 text verbatim for `encoding=utf-8`, standard base64 otherwise. No re-serialisation, no key sorting, no whitespace changes. |
| `hints` | object | yes | Non-authoritative, advisory only (§5). |
| `hints.transport` | enum `SSE`, `WEBSOCKET`, `HTTP_POLL`, `FILE_TAIL`, `FILE_STATIC`, `UNKNOWN` | yes | What the adapter observed. Never a classification input and never a reason to reconnect. |
| `hints.workload` | enum `STREAMING`, `MICRO_BATCH`, `BATCH`, `UNKNOWN` or null | yes | **Always null in Bronze.** Workload classification is downstream; it never gates, reorders, delays or drops ingestion. |
| `producer` | object | yes | Replay metadata (§6). |
| `producer.adapter_id` | string | yes | Adapter implementation identity, e.g. `wikimedia.recentchange.sse`. |
| `producer.adapter_version` | string | yes | Version of the adapter code that produced this record. |
| `producer.instance_id` | string (UUID) | yes | One per adapter process start; distinguishes restarts in replay. |
| `producer.host` | string | yes | Hostname of the producing machine. |
| `producer.sequence` | integer ≥ 0 | yes | Per-instance, strictly increasing produce sequence. Gaps are visible; they are not a loss claim on their own. |
| `producer.endpoint` | string or null | yes | Requested URL, query string redacted of any credential. |
| `producer.cursor` | string or null | yes | Position for resumption: for the Wikimedia stream, the raw SSE `id:` value (a JSON array of per-datacenter Kafka positions, e.g. `[{"topic":"eqiad...","offset":-1},{"topic":"codfw...","timestamp":1796501105093}]`), sent back as `Last-Event-ID`; for USGS, the `generated` timestamp plus the `ETag`/`Last-Modified` pair; for bounded files, `file_sha256=<hex>;row=<n>` plus an optional bounded `;header=<url-safe-base64 of the first 8 header names>` token so Silver can label CSV row cells without a raw-file lookup. The token is adapter metadata inside the existing 1,024-character limit and is not identity. |
| `producer.attempt` | integer ≥ 1 | yes | Fetch attempt number for this position. |
| `producer.http_status` | integer or null | yes | Upstream status for the fetch that yielded this record. |
| `producer.etag`, `producer.last_modified` | string or null | yes | Upstream validators as received, for conditional re-fetch. |

Unknown fields are rejected (`additionalProperties: false`). Adding a field is a version bump of the envelope.

## 2. Deterministic identity: two levels

Bronze carries two identities, because "which observation is this" and "which object is this about" are different
questions. Confirming that a redelivery is the same bytes is the first; answering "what is the current state of this
earthquake" is the second.

- `event_id` identifies **one observation** of a source object. It is stable across redelivery (same bytes, new
  ingest time, new attempt, new connection) and **changes when the source publishes a genuine revision**.
- `entity_id` identifies the **object** itself and does not change when the object is revised.

Both are `sha256:<hex>` over a namespaced, source-stable tuple. Neither may contain ingest time, adapter instance,
attempt number, partition, offset or host, and neither may depend on another record.

| `source_id` | `entity_id` | `event_id` | Why this is stable, and what changes it |
|---|---|---|---|
| `wikimedia.recentchange` | `sha256("wikimedia.page\|<wiki>\|<namespace>\|<title>")` | `sha256("wikimedia.recentchange\|<meta.domain>\|<rc_id>")`; fallback `sha256("wikimedia.recentchange\|<wiki>\|<meta.id>")` when `rc_id` is absent (4 of 489 captured events) | A recent-change row is never revised, so the observation is the fact: `rc_id` is its primary key within one wiki and the domain makes it unique across ~1,000 wikis. Redelivery after a reconnect, a replay from a stream position, or a duplicate produce all yield the same `event_id`. The page identity lets Silver answer "what changed on this page last" without guessing. A page move yields a new `entity_id`: stated limitation. |
| `usgs.earthquake.summary` | `sha256("usgs.earthquake\|<feature.id>")` | `sha256("usgs.earthquake.summary\|<feature.id>\|<properties.updated>\|<observation_digest>")` | `observation_digest` is the lowercase SHA-256 hex of canonical JSON for `{"properties": feature.properties, "geometry": feature.geometry}` (sorted keys, UTF-8, no whitespace). The same observation redelivered keeps its ID; a changed update time or changed observation content gets a new ID while retaining the entity ID. USGS describes `updated` as its most recent update time, not a guarantee that every content change has a unique timestamp. Silver breaks equal `updated` ties by lexicographically greatest event ID: deterministic, not evidence of which observation is newer. |
| `upload.csv` | `sha256("upload.row\|<file_sha256>\|<row_number>")` | same as `entity_id` | A file is an immutable bounded input and a row is not revised in place. Re-reading the same file re-yields the same ids; editing the file yields a new file hash and therefore new ids, which is correct. `row_number` counts data rows after the header, starting at 1. |

Implementations live in `src/livelens/contract.py`; `tests/test_contract.py` pins each rule, including the redelivery
invariance (same payload, different ingest time and attempt → same ids) and the USGS revision behaviour (changed
`updated` → new `event_id`, unchanged `entity_id`).

## 3. Time semantics

- `event_time` is the source's own clock, parsed from the payload (`meta.dt` for Wikimedia, `properties.time` in epoch
  milliseconds for USGS, the timestamp column for CSV). It is the only time Silver uses for windows and lateness.
- `ingest_time` is the adapter's clock at receipt. It measures pipeline freshness, never event ordering.
- `event_time_basis: source_modified` is used when the source only exposes a modification time (USGS `properties.updated`).
  `file_mtime` is used for bounded files with no time column. `unknown` means the source offers nothing usable; such
  records are still admitted to Bronze and are never silently dropped, but Silver must exclude them from event-time
  windows and count them (`Q_EVENT_TIME_INVALID` is only for unparseable values).
- No clock synchronisation is assumed between adapter and source. A negative ingestion delay (event_time ahead of
  ingest_time) is recorded as-is, not clamped, so a skew problem stays visible.

## 4. Raw payload retention: a window, not a deletion deadline

Bronze is one Kafka topic configured `retention.ms=86400000`, `segment.bytes=67108864`,
`segment.ms=3600000`, `cleanup.policy=delete`, with the broker's retention check every 60 s
(`log.retention.check.interval.ms=60000`). Those settings describe when data *becomes eligible*; Kafka deletes
closed segments on a periodic check, never individual records at their age. Measured on this host
(`evidence/retention_mechanism_2026-12-06.md`): with `retention.ms=2000`, records were still readable at t+30 s and
disappeared only at the first check after 60 s, all of them at once.

**What the system guarantees**

- No raw payload is written anywhere except the Bronze topic: no file sink, no database row, no log line, no copy.
- The topic is configured with a 24-hour window, hourly segment rolls and a 60-second check, so in steady state the
  oldest raw bytes are about a day old and no older data accumulates.
- `payload.data` is byte-exact as received (verified by `payload.sha256` and `payload.bytes`), and the 1 MiB cap is
  enforced before the write.

**What it does not guarantee, and is not claimed**

- Not a per-record 24-hour deletion deadline. The real lifetime of a record is at least the retention window and can
  be longer: up to one open segment, up to one check interval, plus any broker downtime. A stopped broker deletes
  nothing.
- Not secure erasure. Deleting a log segment frees filesystem blocks; snapshots, backups and any copy outside the
  topic are outside this mechanism. The contract never describes Bronze payloads as deleted, erased or anonymised
  within a deadline.
- Not an archive. After the window the raw bytes are gone and `PIPELINE_REPLAY` cannot rebuild them; a replay fixture
  is a separate artefact with its own provenance.

**Personal-data consequence.** For `wikimedia.recentchange`, `user`, `comment` and `parsedcomment` exist only inside
the raw payload, so their lifetime is the same window: **expected around a day, not guaranteed within a day**, and
never projected, logged or exported outside it (§7). If a hard deadline is ever required, the enforceable design is
shorter segments, a shorter check interval, a dedicated per-source topic with its own `retention_class`, no volume
snapshots, and a threat model that excludes disk-level recovery — a V2 decision with its own ADR, because none of it
is secure erasure either.

## 5. Hints are not authority

`hints.transport` and `hints.workload` exist so the dashboard and detector have something to display and compare
against. They are written at ingest time and never rewritten. No adapter may open, close, throttle or reorder a
connection because of a hint, and a wrong hint cannot change what lands in Bronze. Bronze always records
`hints.workload: null`; the workload label, once computed, lives in the Gold/classification stream with its own
provenance. Transport is an observation of the adapter's own behaviour (SSE connection, poll interval, file tail),
which is why it is allowed at ingest. The JSON Schema enforces the null: a Bronze record with any other
`hints.workload` value fails validation, so the rule cannot drift into a convention.

## 6. Producer metadata for replay

A replay harness (V1-15, PIPELINE_REPLAY) must be able to rebuild the exact same Bronze bytes and explain where they
came from. These fields are sufficient for that and are the only ones replay may depend on:

`adapter_id`, `adapter_version`, `instance_id`, `sequence`, `endpoint`, `cursor`, `attempt`, `http_status`,
`etag`, `last_modified`, plus `source_id`, `event_id`, `event_time`, `payload.sha256`. For the Wikimedia stream the cursor
is a *set* of per-datacenter positions, so replay must restore all of them; replaying one datacenter's position alone
can duplicate events that the other datacenter also published.

Replay **cannot** reconstruct: the server's internal request id, TLS session, timing jitter, or events the adapter never
received. A replay that starts from a recorded cursor and yields the same `(event_id, payload.sha256)` set is a
byte-identity check; it is not proof of live-feed completeness and must not be described as such.

## 7. Personal data and minimisation

Wikimedia `recentchange` is public data about public edits, and three fields still carry personal data:

| Field in payload | What it is | Minimisation rule |
|---|---|---|
| `user` (MediaWiki `rc_user_text`) | Editor username; per MediaWiki docs, the **IP address of an unregistered editor**. Since the 2024 temporary-account rollout anonymous edits usually carry a temporary account name instead, but the field must be treated as an IP-capable field. | Never projected into Silver or Gold. Not displayed, not exported, not logged. |
| `comment`, `parsedcomment` (`rc_comment`) | Free text written by the editor, may contain names or other personal data. | Not projected by default. If a feature needs it, it is truncated (200 chars), escaped on render, and never exported. |
| `title` | Page name, may itself be a person's name (biographies). | Allowed, as it is the subject of public analytics, but never combined with editor identity. |

There is no separate `ip` field in the recentchange stream schema (verified against
`mediawiki/recentchange/1.0.1`); the DB column `rc_ip` exists but is not published in the stream.

Retention rule applied (and the only one): editor identifiers exist only inside the raw payload, which exists only
in the Bronze topic and is subject to the retention window of §4. That window is configured at 24 hours, but it is
**not a deletion deadline** — Kafka deletes whole closed segments on a periodic check, so the real lifetime is at
least the window and may be longer. In practice the identifiers are expected to live about a day; the system promises
no maximum and performs no erasure, so this text does not claim either. Gold aggregates must be identifier-free by
construction, which is the part that does not depend on timing.

Licence and attribution obligations for the payload content are in `docs/DATA_SOURCES.md`; enrichers must keep the
source label on every display that shows Wikimedia text.

## 8. Versioning

- `schema_version` is a constant per envelope revision and lives in the record. Silver rejects an unknown version
  with `Q_UNSUPPORTED_SCHEMA_VERSION` rather than guessing.
- Additive change (new optional field) → new minor document revision, no envelope version bump only if the field is
  optional *and* old readers reject unknown fields (they do not); therefore **any** change, including additive, bumps
  `schema_version` to `bronze.envelope/2` and adds a registry version. There is exactly one producer of Bronze, so a
  flag day is cheap and ambiguity is expensive.
- Breaking change → new version and a new topic (`livelens.bronze.raw.v2`); the old topic is drained, never rewritten.
- `source_schema` tracks the upstream schema independently. A source schema change that removes or retypes a field
  used in identity is a breaking event: the adapter must fail loudly and quarantine, not silently re-key.

## 9. Kafka mapping

| Concern | Value |
|---|---|
| Topic | `livelens.bronze.raw.v1`, 3 partitions, replication factor 1 (single node), `cleanup.policy=delete`, `retention.ms=86400000` |
| Record key | `event_id` as ASCII bytes — partitions a source's events consistently and makes key-based inspection trivial |
| Value | the envelope as UTF-8 JSON, exactly as validated by the schema |
| Headers | `schema-version` = `schema_version`, `source-id` = `source_id` (headers are convenience, never authority) |
| Schema registry | Apicurio, group `livelens`, artifact `bronze-envelope`, type `JSON`, content = `bronze_envelope.schema.json` |

## 10. Quarantine and DLQ reason codes

Amendment 2026-12-06: a rejected Bronze record is quarantined as bounded diagnostic metadata:
reason code, bounded declared source (or `unknown`), topic, partition, offset and a tagged SHA-256 digest of the broker value.
The digest input is `0x00` for a null Kafka value and `0x01` followed by the value bytes otherwise,
so a tombstone is distinguishable from any byte value. The raw envelope
and editor identifiers are never copied outside Bronze. Phase B stores metadata durably in SQLite before
committing the broker offset; if this fails, the offset is not committed. Metadata cannot provide byte-exact
replay after Bronze retention. A source frame rejected before Bronze has no broker offset and stops the adapter;
pre-Bronze quarantine is not yet implemented. The reason-code vocabulary remains closed.

| Code | Stage | Meaning | Operator action |
|---|---|---|---|
| `Q_PAYLOAD_TOO_LARGE` | adapter | payload exceeds 1 MiB | inspect source, raise cap only with an ADR |
| `Q_ENCODING_INVALID` | adapter | bytes are not valid UTF-8 although the source declares text | stop and investigate; pre-Bronze quarantine is not yet implemented |
| `Q_SCHEMA_INVALID` | Silver | payload does not parse as its declared `source_schema` | fix parser or source schema mapping |
| `Q_SOURCE_SCHEMA_UNKNOWN` | Silver | `source_schema` is not one this build knows | add support; do not guess |
| `Q_UNSUPPORTED_SCHEMA_VERSION` | Silver | envelope `schema_version` is not one this build knows | upgrade consumer |
| `Q_MISSING_FIELD` | Silver | a required source field is absent | inspect a sample of the source |
| `Q_FIELD_TYPE` | Silver | a field has the wrong JSON type | inspect a sample of the source |
| `Q_FIELD_TOO_LARGE` | Silver | a parsed field exceeds its cap (e.g. title > 4 KiB) | inspect and, if legitimate, raise the cap with a test |
| `Q_EVENT_TIME_INVALID` | Silver | `event_time` is unparseable or outside ±10 years of now | inspect; clock or source defect |
| `Q_EVENT_ID_MISMATCH` | Silver | declared `event_id` differs from the id derived from the payload | adapter bug: stop and trace, never reconcile by trusting the record |
| `D_SERIALIZATION_FAILED` | adapter | envelope could not be serialised (should be impossible) | code defect; alert |
| `D_PRODUCE_REJECTED` | adapter | broker rejected the record (e.g. `MESSAGE_TOO_LARGE`) | check broker limits against the 1 MiB cap |
| `D_PRODUCE_TIMEOUT` | adapter | no ack within the producer timeout | retry with the same `event_id`; duplicates are harmless |

## 11. Delivery guarantee and offset/commit behaviour

The design rules are fixed here; the measured behaviour is narrower and is stated as such.

**Design rules (not yet verified end to end)**

- The producer runs with `enable.idempotence=true` and `acks=all`, so a retried produce inside one producer session
  does not create a duplicate.
- The adapter's rule is **sink-then-commit**: publish to Bronze, wait for the ack, then advance the source cursor
  (SSE offset, HTTP validator pair, file position). A crash between the ack and the cursor advance re-reads and
  re-produces the record, so the same `event_id` is written twice.
- The consumer's rule is **sink-then-commit** too: write the Silver result (or quarantine record), then commit the
  offset with `enable.auto.commit=false`.

**Measured in V1-07 (and nothing more)**

The round trip establishes exactly two things: admission refuses malformed records on the producing path, and the
consumer's offset behaviour matches the sink-then-commit rule — a session that stops before committing leaves no
offset and the next session re-reads every retained record, while a commit after the read reaches the log end and a
restart re-delivers nothing (`evidence/admission_roundtrip_2026-12-06.md`).

It does **not** establish at-least-once into Bronze. Nothing here kills a producer mid-flight, restarts an SSE
connection from its cursor, or exercises a durable Silver sink; the adapter path is V1-08 and the duplicate-injection
proof is V1-14/V2-05. No exactly-once or effectively-once claim is made anywhere, and none may be made until those
tests exist. The intended guarantee, once those tests pass, is at least once into Bronze with `event_id` dedup
downstream.

## 12. Conformance for Phase B

An implementation conforms when, for every Bronze write:

1. the record passes `livelens.contract.validate_record` — the frozen schema **and** the semantic checks — and a
   failure quarantines the record rather than producing it;
2. `event_id` and `entity_id` equal the values recomputed from the payload by the §2 rules
   (`Q_EVENT_ID_MISMATCH` otherwise);
3. `payload.sha256` and `payload.bytes` match `payload.data` after decoding;
4. `hints.workload` is null and no field derived from classification appears in the record;
5. `schema_version` is exactly `bronze.envelope/1` and `retention_class` is `short_24h`;
6. `entity_id` is stable for a USGS event across revisions while `event_id` changes, verified against
   `src/livelens/contract.py`.
