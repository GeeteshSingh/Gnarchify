# AC-V2-05 Gold-to-Bronze lineage — Spark local profile

Date: 2026-12-06 (UTC). Thread: GNAR-21.
Hardware: 8 vCPU, 15.4 GiB RAM, Linux x86_64, NVMe.
Versions: Python 3.12.3, pyspark 4.0.1, OpenJDK 21.0.13.1, Apache Kafka 4.4.0.
Input: 120 real Bronze envelopes from the `upload.csv` source, ingested through the project's own
`python -m livelens csv-ingest` path into topic `livelens.bronze.lineage.gnar21.v1`, each row a
distinct UTC minute, so Gold has 120 rows. Allowed lateness 7200 s so every event is in-lateness.

Commands:

```
python -m livelens csv-ingest --file ~/.capy/work/gnar21/lineage_120.csv --confirm-publish \
  --topic livelens.bronze.lineage.gnar21.v1 --bootstrap localhost:9092 ...
python scripts/spark_stream.py --topic livelens.bronze.lineage.gnar21.v1 \
  --checkpoint /tmp/spark-lineage-ckpt --out /tmp/spark-lineage-out --once --watermark-seconds 7200
python scripts/spark_verify.py lineage --out /tmp/spark-lineage-out \
  --topic livelens.bronze.lineage.gnar21.v1 --sample 100
```

Raw stream metrics:

```json
{"batches": 1, "duplicates": 0, "events_in": 120, "gold_rows": 120, "late": 0,
 "on_time": 120, "quarantined": 0, "reconciles": 120, "duration_seconds": 41.809}
```

Raw lineage output:

```json
{
  "complete": true,
  "failures": [],
  "gate": "AC-V2-05",
  "gold_rows_total": 120,
  "sample_size": 100,
  "trace_rate": 1.0,
  "traced": 100,
  "topic": "livelens.bronze.lineage.gnar21.v1"
}
```

Each sampled Gold row `(source_id, minute, count)` is traced to the exact Silver events backing it;
for every contributing event the harness checks that the Silver `(kafka_partition, kafka_offset)`
equals the real Bronze message's partition and offset, that the `event_id` exists in Bronze, and
that the source and minute match. 100 sampled rows, 100 traced, 0 failures.
