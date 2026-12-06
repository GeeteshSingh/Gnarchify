# AC-V2-01 event-time routing — Spark local profile

Date: 2026-12-06 (UTC). Thread: GNAR-21.
Hardware: 8 vCPU, 15.4 GiB RAM (8 GiB swap), Linux x86_64, NVMe disk.
Versions: Python 3.12.3, pyspark 4.0.1, OpenJDK 21.0.13.1, Apache Kafka 4.4.0 (KRaft, docker),
spark-sql-kafka-0-10_2.13:4.0.1, live topic `livelens.bronze.eventtime.gnar21.v2`.

Command:

```
python scripts/spark_verify.py event-time --topic livelens.bronze.eventtime.gnar21.v2
```

Input: four synthetic Bronze envelopes with `event_time_basis=source_declared` at +0 s, +30 s,
−60 s and −600 s from a base time; 120 s allowed lateness. The +30 s event sets the routing
watermark, so the cutoff is base − 90 s.

Raw output (`/tmp/spark-et.log`, parsed):

```json
{
  "allowed_lateness_seconds": 120,
  "beyond_lateness_routed_to_late": true,
  "gate": "AC-V2-01",
  "in_lateness_included": true,
  "input_events": 4,
  "late": 1,
  "late_ids": ["evtD0004"],
  "on_time": 3,
  "on_time_ids": ["evtA0001", "evtB0002", "evtC0003"],
  "quarantined": 0,
  "reconciles": true
}
```

Spark stream metrics for the same run:

```json
{"batches": 1, "duplicates": 0, "events_in": 4, "gold_rows": 2, "late": 1,
 "on_time": 3, "quarantined": 0, "reconciles": 4, "duration_seconds": 32.204}
```

Result: the −60 s event is inside allowed lateness (cutoff −90 s) and is included; the −600 s event
is beyond it and goes to the `late/` sink; 4 in = 3 on-time + 1 late + 0 quarantined.
