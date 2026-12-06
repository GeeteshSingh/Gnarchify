# AC-V2-10 Spark ↔ Python Gold equivalence — Spark local profile

Date: 2026-12-06 (UTC). Thread: GNAR-21.
Hardware: 8 vCPU, 15.4 GiB RAM, Linux x86_64, NVMe.
Versions: Python 3.12.3, pyspark 4.0.1, OpenJDK 21.0.13.1, Apache Kafka 4.4.0.
Input: 12,000 Bronze envelopes copied byte-for-byte from `livelens.bronze.raw.v1` into
`livelens.bronze.sparkcheck.gnar21.v1` (the fixture contains 234 duplicate `event_id`s, as the live
topic does). Allowed lateness 604800 s so every fixture event is in-lateness.

Command:

```
python scripts/spark_verify.py equivalence --topic livelens.bronze.sparkcheck.gnar21.v1
```

The Python side runs the real `livelens.silver.Silver` runtime over the same topic; the Spark side is
`scripts/spark_stream.py --once` followed by a deterministic Gold compaction and SHA-256.

Raw output:

```json
{
  "gate": "AC-V2-10",
  "gold_equal": true,
  "tolerance": 0,
  "spark_gold_rows": 9,
  "python_gold_rows": 9,
  "missing_from_spark": [],
  "extra_in_spark": [],
  "mismatched": [],
  "spark_gold_sha256": "ec87c3e25f7f9e07fd831dc23cec0623d2df784f21b711aeb24391ddfc9ea88f",
  "python_accepted": 11766,
  "python_duplicates": 234,
  "python_rejected": 0,
  "spark_silver_rows": 11766,
  "spark_silver_distinct": 11766,
  "spark_duplicates": 234,
  "spark_metrics": {
    "batches": 4, "events_in": 12000, "on_time": 11766, "late": 0,
    "quarantined": 0, "duplicates": 234, "reconciles": 12000,
    "duration_seconds": 54.178,
    "batch_seconds": [22.323, 11.178, 10.648, 6.435]
  },
  "spark_duration_seconds": 67.667,
  "spark_peak_rss_kb": 1199260
}
```

Result: 9 Gold rows on both runtimes, same keys and counts, 0 differing rows (tolerance 0). Spark
processed 12,000 events in 4 micro-batches; 234 duplicate `event_id`s were deduped, leaving 11,766
distinct Silver rows, equal to the Python runtime's 11,766 accepted events. Peak Spark driver RSS
1.17 GiB. The whole run is one machine: no distributed or cloud claim.
