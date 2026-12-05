# Bronze event envelope contract (v1)

Status: frozen for V1. Owner: Phase A (GNAR-4). Consumers: adapters (V1-08), Silver (V1-11), DLQ/replay (V1-10, V1-15).
Machine-readable definition: [`bronze_envelope.schema.json`](bronze_envelope.schema.json) (JSON Schema 2020-12).

This document fixes what every record written to Bronze must contain and how its identity is derived. Bronze is
append-only and is written **before** any classification: an adapter that has bytes from a source must be able to
write a valid envelope without asking the detector anything.

## 1. Envelope

| Field | Type | Required | Semantics |
|---|---|---|---|
| `schema_version` | string, const `bronze.envelope/1` | yes | Version of *this* envelope, not of the source payload. |
| `source_id` | string | yes | Stable source identifier, `^[a-z0-9]+(\.[a-z0-9-]+)+$`. Assigned once per configured source, never derived from the payload and never changed by classification. Examples: `wikimedia.recentchange`, `usgs.earthquake.summary`, `upload.csv`. |
| `event_id` | string, `^sha256:[0-9a-f]{64}$` | yes | Deterministic identity, derived only from source-stable fields (§2). Two deliveries of the same source event produce the same `event_id`. |
| `event_time` | string, RFC 3339 UTC | yes | Time the source says the event happened (see §3 for the basis). |
| `event_time_basis` | enum `source_declared`, `source_modified`, `file_mtime`, `unknown` | yes | Provenance of `event_time`, so Silver never has to guess what a timestamp means. |
| `ingest_time` | string, RFC 3339 UTC | yes | Adapter clock at receipt, millisecond precision. **Never** part of `event_id`, never used for ordering or dedup. |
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
| `producer.cursor` | string or null | yes | Position for resumption: for the Wikimedia stream, the raw SSE `id:` value (a JSON array of per-datacenter Kafka positions, e.g. `[{"topic":"eqiad...","offset":-1},{"topic":"codfw...","timestamp":1796501105093}]`), sent back as `Last-Event-ID`; for USGS, the `generated` timestamp plus the `ETag`/`Last-Modified` pair; for bounded files, the byte range or last row number. |
| `producer.attempt` | integer ≥ 1 | yes | Fetch attempt number for this position. |
| `producer.http_status` | integer or null | yes | Upstream status for the fetch that yielded this record. |
| `producer.etag`, `producer.last_modified` | string or null | yes | Upstream validators as received, for conditional re-fetch. |

Unknown fields are rejected (`additionalProperties: false`). Adding a field is a version bump of the envelope.

## 2. Deterministic event identity

`event_id` is a SHA-256 over a namespaced, source-stable tuple, formatted `sha256:<hex>`. It must not contain ingest
time, adapter instance, attempt number, partition, offset, host, or anything else that changes on redelivery.

| `source_id` | Identity tuple | Why it is stable |
|---|---|---|
| `wikimedia.recentchange` | `wikimedia.recentchange\|<meta.domain>\|<id>` where `id` is `rc_id` | `rc_id` is the recent-changes primary key, unique within one wiki and immutable. Including the domain makes it unique across ~1,000 wikis. Redelivery after a reconnect, a replay from a stream offset, or a duplicate at-least-once produce all yield the same id. If `id` is null (schema allows it), fall back to `wikimedia.recentchange\|<wiki>\|<meta.id>` and record the fallback in `producer.cursor`; the fallback is a distinct id space only for those rare events. |
| `usgs.earthquake.summary` | `usgs.earthquake.summary\|<feature.id>` | USGS re-publishes the same earthquake as magnitudes and locations are revised. Identity is the *event*, not the observation, so revisions collapse to one `event_id` in Silver (keep the row with the greatest `properties.updated`). This is intentional: a revision is the same event, and counting revisions as new earthquakes would overstate the feed. |
| `upload.csv` | `upload.csv\|<file_sha256>\|<row_number>` | A file is a bounded, immutable input. Re-reading the same file re-yields the same ids; editing the file yields a new file hash and therefore new ids, which is the correct behaviour. `row_number` counts data rows after the header, starting at 1. |

Any new source must add its rule here **and** in the same commit to a unit test that computes the id twice from the
same input and once from a redelivery-shaped variant (different ingest time, different attempt) and asserts equality.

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

## 4. Raw payload retention (byte-exact)

- `payload.data` holds the exact bytes received, plus `payload.sha256` and `payload.bytes` so a reader can verify it.
  Adapters must not parse-then-re-serialise: JSON whitespace, key order, unicode escaping and invalid-but-tolerated
  content all survive.
- 1 MiB cap per payload (feeds deliver about 1–3 KB per Wikimedia event and about 0.7 KB per USGS feature; measured in
  `docs/DATA_SOURCES.md`). A larger payload is quarantined whole, not truncated.
- Retention: the Kafka topic keeps raw Bronze for 24 hours (compose `retention.ms`). A source whose payload carries
  personal data (`wikimedia.recentchange`) gets no longer raw retention in V1; see §7.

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

Retention rule applied: Bronze keeps the byte-exact payload in Kafka for at most 24 hours, and any materialised
copy must not outlive 7 days for `wikimedia.recentchange`. Editor identifiers never leave Bronze in any projection.
This satisfies byte-exact replay for recent data while keeping the product inside Wikimedia's own 90-day
data-retention guideline for non-public data (`Policy:Data_retention_guidelines`, checked 2026-12-06).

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

A record that fails validation is written to the quarantine topic (`livelens.bronze.quarantine.v1`) with the original
envelope embedded and an `error` object; it is never dropped. Duplicates are not errors: Silver drops them and counts
them separately (`dedup_dropped_total`). The reason-code vocabulary is closed — a new code is a contract change.

| Code | Stage | Meaning | Operator action |
|---|---|---|---|
| `Q_PAYLOAD_TOO_LARGE` | adapter | payload exceeds 1 MiB | inspect source, raise cap only with an ADR |
| `Q_ENCODING_INVALID` | adapter | bytes are not valid UTF-8 although the source declares text | keep the bytes base64-encoded and quarantine |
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

What is implemented and measured (V1-07, `evidence/compose_roundtrip_2026-12-06.md`):

- The producer runs with `enable.idempotence=true` and `acks=all`, so a retried produce inside one producer session does
  not create a duplicate.
- The adapter's rule is **sink-then-commit**: it publishes a record to Bronze, waits for the broker ack, and only then
  advances its source cursor (SSE offset, HTTP validator pair, file position). A crash between ack and cursor advance
  re-reads and re-produces the record: the same `event_id` is written twice.
- The consumer's rule is **sink-then-commit** too: it writes the Silver result (or quarantine record), then commits the
  offset with `enable.auto.commit=false`. A crash between the write and the commit re-processes the same record, and
  Silver deduplicates on `event_id`.

Therefore the guarantee into Bronze is **at least once**. The round-trip evidence shows exactly this: a consumer that
commits after a first batch and stops without committing the rest sees the remaining records again on restart, and
distinct `event_id` values collapse those duplicates. **Exactly-once is not claimed and is not tested.** Kafka
transactions were not used and no test kills processes at every stage; the duplicate-injection proof is V2-05.

Silver can claim *effectively once* only after the duplicate-injection test (V1-14/V2-05) passes end to end.

## 12. Conformance for Phase B

An implementation conforms when, for every Bronze write:

1. the record validates against `bronze_envelope.schema.json` (fail closed, quarantine `Q_SCHEMA_INVALID`);
2. `event_id` equals the value recomputed from the payload by the §2 rule (`Q_EVENT_ID_MISMATCH` otherwise);
3. `payload.sha256` and `payload.bytes` match `payload.data` after decoding;
4. `hints.workload` is null and no field derived from classification appears in the record;
5. `schema_version` is exactly `bronze.envelope/1`.
