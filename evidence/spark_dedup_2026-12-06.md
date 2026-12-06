# AC-V2-04 duplicate injection, zero duplicates in Silver — Spark local profile

Date: 2026-12-06 (UTC). Thread: GNAR-21.
Hardware: 8 vCPU, 15.4 GiB RAM, Linux x86_64, NVMe.
Versions: Python 3.12.3, pyspark 4.0.1, OpenJDK 21.0.13.1, Apache Kafka 4.4.0.
Input: the 12,000-record Bronze fixture (11,766 distinct `event_id`s) plus 600 injected duplicates
(5%), shuffled so some duplicates are redelivered after the process restart boundary; published to
`livelens.bronze.dedup.gnar21.v1` (12,600 records).

Command:

```
python scripts/spark_verify.py dedup --file ~/.capy/work/gnar21/bronze_fixture_12000.jsonl \
  --topic livelens.bronze.dedup.gnar21.v1 --kill-after 25 --stop-after 70
```

The harness starts the streaming job, `SIGKILL`s its process group after 25 s, then restarts the
same job on the same checkpoint and output directory.

Raw output:

```json
{
  "gate": "AC-V2-04",
  "distinct_records": 11766,
  "fixture_total": 12600,
  "injected_duplicates": 600,
  "silver_rows": 11766,
  "silver_distinct_event_ids": 11766,
  "silver_duplicates": 0,
  "zero_duplicates": true,
  "kill_after_seconds": 25.0,
  "restart_duration_seconds": 82.442
}
```

Result: 0 duplicate `event_id`s in Silver after a real `SIGKILL` and restart, including duplicates
redelivered across that boundary. Delivery semantics are stated in `docs/DELIVERY_SEMANTICS.md`.
