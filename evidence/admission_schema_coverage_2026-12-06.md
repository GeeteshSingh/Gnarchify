# Admission schema coverage evidence — 2026-12-06

Third round of the V1-07 measurement, after the re-review of `e48a699`. It records the fix to finding 2 (a
handwritten validator that did not enforce the frozen schema) and finding 3 (CSV rejected before its cursor could be
read). Earlier evidence files are unchanged: `compose_roundtrip_2026-12-06.md` (first run) and
`admission_roundtrip_2026-12-06.md` (second run).

What the admission boundary does now, in `livelens.contract.validate_record`:

1. runs the frozen JSON Schema (`Draft202012Validator` with a format checker) — required fields, nested shapes, types,
   enums, lengths, patterns, numeric bounds, `additionalProperties: false` at every level, `format: date-time`;
2. then the semantics a schema cannot express — `payload.bytes` and `payload.sha256` against the decoded bytes,
   `event_time` within ten years of now, and `event_id`/`entity_id` recomputed from the payload (CSV dispatches on
   `source_id` before any JSON parsing and derives identity from the cursor);
3. `produce()` calls `contract.require_admitted()` itself, so a caller cannot bypass the gate.

Command:

```
docker compose down -v && docker compose up -d
~/.capy/work/venvs/gnar4/bin/python scripts/roundtrip_demo.py --input ~/.capy/work/gnar4/src/capture.jsonl
```

Raw output:

```
bootstrap=localhost:9092 registry=http://localhost:8081 topic=livelens.bronze.raw.v1
topic: livelens.bronze.raw.v1 created with 3 partitions; policy verified {'retention.ms': '86400000', 'segment.bytes': '67108864', 'segment.ms': '3600000', 'cleanup.policy': 'delete'}
schema: schema livelens/bronze-envelope/1 registered (globalId=1); read back 7813 bytes identical
admission: 234 admitted, 6 refused, codes={"Q_EVENT_TIME_INVALID": 2, "Q_SCHEMA_INVALID": 4}
  refused: injected/0: Q_EVENT_TIME_INVALID: event_time is not parseable: 'not-a-date'
  refused: injected/1: Q_SCHEMA_INVALID: payload.sha256 does not match the bytes
  refused: injected/2: Q_SCHEMA_INVALID: payload.bytes 1 != decoded 1300
  refused: injected/3: Q_EVENT_TIME_INVALID: event_time is not parseable: 'not-a-date'
  refused: injected/4: Q_SCHEMA_INVALID: payload.sha256 does not match the bytes
csv admission: raw row admitted=True, malformed cursor refused=True
assert ok: a valid raw CSV row is admitted by source (no JSON parsing)
assert ok: a CSV record with a malformed cursor is refused
assert ok: no genuine record was refused
assert ok: every injected record was refused and nothing else
produce run 1: {"submitted": 234, "produced": 234, "flush_remaining": 0, "errors": [], "seconds": 0.523, "events_per_s": 447.4, "offset_ranges": {"0": [0, 87], "1": [0, 73], "2": [0, 71]}}
assert ok: produce run 1 reported no delivery errors
assert ok: produce run 1 flushed every queued message
assert ok: produce run 1 delivered every admitted record
produce run 2 (same events replayed from the same cursor: duplicate injection): {"submitted": 234, "produced": 234, "flush_remaining": 0, "errors": [], "seconds": 0.529, "events_per_s": 442.6, "offset_ranges": {"0": [88, 175], "1": [74, 147], "2": [72, 143]}}
assert ok: produce run 2 flushed cleanly
assert ok: produce run 2 delivered every record
pass 1 (pass1-stop-before-commit): consumed=100 committed=none log_end={'0': 176, '1': 148, '2': 144}
assert ok: pass 1 read the first batch
assert ok: pass 1 committed no offset
pass 2 (restart, same group, nothing committed): re-read 468 records (234 distinct event_ids)
assert ok: pass 2 re-read every retained record
pass 3 (consume all, then commit): consumed=468 committed={'0': 176, '1': 148, '2': 144} log_end={'0': 176, '1': 148, '2': 144}
assert ok: pass 3 consumed every retained record
assert ok: committed offsets equal the log end after the commit
pass 4 (restart after commit): redelivered=0
assert ok: a restart after the commit re-delivers nothing
pass 3 distinct event_ids: 234 of 468 records -> 234 duplicate deliveries that dedup on event_id collapses
assert ok: duplicate deliveries collapse to the admitted record count
pass 1 sample: [('sha256:d2dee80c8e72de8c8f690b1546015744fa58e7a1e0c98466a26d2a5606fb4f90', 2, 0), ('sha256:22ea05d230000e507c55eb936f9af9d6b77027e2c624160327a1903ea921106b', 2, 1)]
group: livelens-roundtrip-1796504630
ASSERTIONS OK
```

## The three reproductions from the re-review

Each mutation is now refused by admission, and the JSON Schema refuses the same records (they are pinned in
`tests/test_contract.py::SchemaCoverageRegressionTest`):

| Mutation | Schema verdict | Admission verdict |
|---|---|---|
| `hints.extra` added | invalid (`additionalProperties`) | refused, `Q_FIELD_TYPE` |
| `producer.sequence = -1` | invalid (`minimum: 0`) | refused, `Q_FIELD_TYPE` |
| `payload.media_type = ""` | invalid (`minLength: 1`) | refused, `Q_FIELD_TYPE` |
| `event_time = "not-a-date"` | invalid with a format checker | refused, `Q_EVENT_TIME_INVALID` |
| `payload.sha256` wrong | valid (schema cannot see it) | refused, `Q_SCHEMA_INVALID` |
| `payload.bytes = 1` for 1,300 bytes | valid (schema checks only the declared number) | refused, `Q_SCHEMA_INVALID` |
| unknown source id | valid pattern, unknown value | refused, `Q_SOURCE_SCHEMA_UNKNOWN` |

## CSV

```
csv admission: raw row admitted=True, malformed cursor refused=True
```

The row is raw text (`time,latitude,...`), not JSON; it is admitted by source dispatch and its identity comes from
`producer.cursor` (`file_sha256=...;row=2`). A record whose cursor does not carry both parts is refused.

## What this does not establish

The verified counts are still admission and offset behaviour only. No producer kill, no source-cursor restart, no
durable Silver sink, no end-to-end losslessness. The contract now says exactly that in §11 instead of claiming a
demonstrated guarantee.
