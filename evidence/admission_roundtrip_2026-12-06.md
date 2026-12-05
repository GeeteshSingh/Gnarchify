# Admission and offset evidence — 2026-12-06

Second round of the V1-07 measurement, after review findings 2 and 3. Supersedes
`evidence/compose_roundtrip_2026-12-06.md` §5–§6 for delivery and validation claims; that earlier file is kept
unedited as the record of the first run.

What the code under test does now:

- every record passes `livelens.contract.validate_record` before it is produced (decoded size against declared size,
  payload hash, RFC 3339 parseability and a 10-year sanity bound, source/retention/transport enums, workload null, and
  recomputed `event_id`/`entity_id`);
- three deliberately invalid records are injected through the same gate and must be refused;
- every expectation is asserted (`produce flush == 0`, delivered == admitted, offsets equal log end, restart after
  commit re-delivers nothing) and the script exits non-zero if one fails;
- the topic is deleted and recreated so the run is deterministic, and its retention/segment policy is verified at run
  time rather than assumed.

Command:

```
docker compose down -v && docker compose up -d
~/.capy/work/venvs/gnar4/bin/python scripts/roundtrip_demo.py --input ~/.capy/work/gnar4/src/capture.jsonl
```

Raw output (stdout is buffered to the file, so it appears only when the process exits):

```
bootstrap=localhost:9092 registry=http://localhost:8081 topic=livelens.bronze.raw.v1
topic: livelens.bronze.raw.v1 created with 3 partitions; policy verified {'retention.ms': '86400000', 'segment.bytes': '67108864', 'segment.ms': '3600000', 'cleanup.policy': 'delete'}
schema: schema livelens/bronze-envelope/1 registered (globalId=1); read back 7813 bytes identical
admission: 234 admitted, 3 refused, codes={"Q_EVENT_TIME_INVALID": 1, "Q_SCHEMA_INVALID": 2}
  refused: injected/0: Q_EVENT_TIME_INVALID: event_time is not parseable: 'not-a-date'
  refused: injected/1: Q_SCHEMA_INVALID: payload.sha256 does not match the bytes
  refused: injected/2: Q_SCHEMA_INVALID: payload.bytes 1 != decoded 1300
assert ok: no genuine record was refused
assert ok: every injected record was refused and nothing else
produce run 1: {"submitted": 234, "produced": 234, "flush_remaining": 0, "errors": [], "seconds": 0.524, "events_per_s": 446.7, "offset_ranges": {"0": [0, 87], "1": [0, 73], "2": [0, 71]}}
assert ok: produce run 1 reported no delivery errors
assert ok: produce run 1 flushed every queued message
assert ok: produce run 1 delivered every admitted record
produce run 2 (same events replayed from the same cursor: duplicate injection): {"submitted": 234, "produced": 234, "flush_remaining": 0, "errors": [], "seconds": 0.532, "events_per_s": 439.6, "offset_ranges": {"0": [88, 175], "1": [74, 147], "2": [72, 143]}}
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
pass 1 sample: [('sha256:43e3e29ee8fafed5a28fdccec1940933dabc238bda1f1eb5795f177f98dca763', 1, 0), ('sha256:10143be8ef2fd9a53416f9de9f6ddc380474c780dc05908626065c9519fe1592', 1, 1)]
group: livelens-roundtrip-1796504341
ASSERTIONS OK
```

## What this measures, and what it does not

- Admission: three injected records were refused (`Q_EVENT_TIME_INVALID`, `Q_SCHEMA_INVALID`) while all 234 genuine
  records were admitted. The gate ran inside the producing script, not only in unit tests.
- Offsets: the session that stops before committing leaves no committed offset and the next session in the same group
  re-reads all 468 retained records; after the commit, committed offsets equal the log end and a restart re-delivers
  nothing. 234 distinct `event_id`s across 468 records is the duplicate-injection outcome.
- Not measured, and not claimed: adapter-to-broker at-least-once under a killed producer, an SSE source-cursor
  checkpoint and resume, a durable Silver sink, or end-to-end losslessness. Those belong to V1-08/V1-11/V1-14. The
  "stop before commit" session is an in-process close, not a `kill -9`.
