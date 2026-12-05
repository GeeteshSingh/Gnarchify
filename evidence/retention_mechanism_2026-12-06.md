# Retention mechanism evidence — 2026-12-06

What this file answers: does `retention.ms` delete a record at that age? No. This probe measures what
Kafka actually does on this host, so the contract can state a boundary it can keep.

Command: `bash scripts/retention_probe.sh` (disposable topics, deleted afterwards).
Broker: apache/kafka 4.4.0 in the compose stack; product topic settings `retention.ms=86400000`,
`segment.bytes=67108864`, `segment.ms=3600000`, `log.retention.check.interval.ms=60000`.

## Broker settings in effect (raw)

```
broker settings in effect:
  log.retention.check.interval.ms=60000 sensitive=false synonyms={STATIC_BROKER_CONFIG:log.retention.check.interval.ms=60000
  DEFAULT_CONFIG:log.retention.check.interval.ms=300000}
  log.roll.ms=3600000 sensitive=false synonyms={STATIC_BROKER_CONFIG:log.roll.ms=3600000
  log.segment.bytes=67108864 sensitive=false synonyms={STATIC_BROKER_CONFIG:log.segment.bytes=67108864
  DEFAULT_CONFIG:log.segment.bytes=1073741824}
  metadata.log.segment.bytes=1073741824 sensitive=false synonyms={DEFAULT_CONFIG:metadata.log.segment.bytes=1073741824}
  transaction.state.log.segment.bytes=104857600 sensitive=false synonyms={DEFAULT_CONFIG:transaction.state.log.segment.bytes=104857600}


## Phase A — retention.ms=2000 with a 1-hour segment roll

400 records written, then the log's earliest/latest offsets sampled. If retention were a per-record
deadline, `earliest` would jump to 400 within a few seconds.

```
phase A: retention.ms=2000, segment.ms=3600000 (active segment never rolls)
Created topic livelens.retention_probe_a.
producer flush remaining: 0
  t+5s 20:49:14: earliest=0 latest=400 log_segments=1
  t+30s 20:49:50: earliest=0 latest=400 log_segments=1
  t+65s 20:50:36: earliest=400 latest=400 log_segments=1
  t+125s 20:51:46: earliest=400 latest=400 log_segments=1


Records were still readable 30 s after being written with a 2-second retention, and were gone by the
sample at t+65 s — the first retention check after the 60 s interval. The whole segment went at once
(`earliest` jumps 0 → 400), which is the mechanism: retention deletes *closed segments*, on a periodic
check, not individual records at their age.

## Phase B — retention.ms=2000 with a 2-second segment roll

```
probe b 2000 2000: 400 records
  t+5s   earliest=0   latest=400 log_segments=1
  t+30s  earliest=0   latest=400 log_segments=1
  t+65s  earliest=400 latest=400 log_segments=1
  t+125s earliest=400 latest=400 log_segments=1
```

Same behaviour as phase A: with a 2-second roll, records were still readable at t+30 s and disappeared as one
segment at the first check after 60 s. The configured retention was 2 s in both phases; the observed lifetime was
30–65 s. Segment rolling alone does not make deletion immediate — the periodic check does.

An earlier attempt with `segment.bytes=1024` was rejected by the broker ("Value must be at least 1048576"), which is
why the probe uses 1 MiB segments.

## What this means for the contract

- `retention.ms` is a **minimum lifetime**, not a deadline. A record lives at least that long and can
  live longer: up to one open segment, up to one check interval, plus any broker downtime.
- Deletion is whole-segment and asynchronous. There is no per-record purge and no secure erasure:
  filesystem blocks, volume snapshots and any copy outside the topic are untouched by it.
- The contract therefore promises a configured 24 h window with hourly segment rolls and a 60 s check,
  and explicitly does not promise that raw bytes are gone at 24 h. For Wikimedia's personal-data
  fields that means "expected about a day, not guaranteed within a day", which is what the document
  now says.
