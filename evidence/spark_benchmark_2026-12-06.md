# Comparative benchmark: Python Silver runtime vs Spark local profile

Date: 2026-12-06 (UTC). Thread: GNAR-21. Commit: `GNAR-21-v2-foundations` head at merge time.

```
Benchmark: processing (Silver + Gold)      Commit: GNAR-21-v2-foundations      Date: 2026-12-06 UTC
Hardware: 8 vCPU, 15.4 GiB RAM, NVMe, Linux x86_64 (opstree-Latitude-3410)
OS: Ubuntu (kernel 6.x)     Runtimes: Python 3.12.3, pyspark 4.0.1, OpenJDK 21.0.13.1, Kafka 4.4.0
Dataset: 12,000 Bronze envelopes copied from livelens.bronze.raw.v1 into
         livelens.bronze.sparkcheck.gnar21.v1; 11,766 distinct event_id, 234 duplicates
Workload: parse envelope, admit, dedup by event_id, write Silver, fold per-minute Gold
Duration: Python 103.5 s (single pass); Spark 61.1 s wall including JVM start, 4 micro-batches
Throughput: Python 115.9 ev/s; Spark 196.5 ev/s
Latency p50/p95/p99: Python 7.459 / 11.887 / 15.399 ms per event (Silver.apply);
                     Spark 10.098 / 20.209 / 20.209 s per micro-batch (batch, not per event)
Dropped events: 0 both     Errors: 0 both
CPU %: Python 12.7 (single core)   Memory: Python 97,200 KiB peak RSS;
                                       Spark 1,237,204 KiB peak driver RSS
Notes/limits: single machine, local[2], driver 1 GiB; Spark's per-batch gold_rows 15 are the
              pre-fold partial rows, which compact to the same 9 Gold rows as Python
              (evidence/spark_equivalence_2026-12-06.md). Python latency is per event, Spark
              latency is per micro-batch; they are not the same unit.
Reproduce: python scripts/spark_bench.py --topic livelens.bronze.sparkcheck.gnar21.v1
Raw output: this file (JSON below) and /tmp/bench2.json during the run
```

```json
{
  "python": {"records": 12000, "accepted": 11766, "duplicates": 234, "rejected": 0,
             "gold_rows": 9, "duration_seconds": 103.5, "throughput_events_per_second": 115.9,
             "latency_p50_ms": 7.459, "latency_p95_ms": 11.887, "latency_p99_ms": 15.399,
             "peak_rss_kb": 97200, "cpu_percent": 12.7, "dropped_events": 0},
  "spark": {"records": 12000, "accepted": 11766, "duplicates": 234, "rejected": 0,
            "gold_rows": 15, "batches": 4, "duration_seconds": 61.073,
            "throughput_events_per_second": 196.5,
            "batch_p50_seconds": 10.098, "batch_p95_seconds": 20.209,
            "batch_p99_seconds": 20.209, "peak_rss_kb": 1237204, "dropped_events": 0}
}
```

Interpretation: on this single machine, the Spark profile is about 1.7× the Python runtime's
throughput and uses about 12.7× the peak resident memory (JVM + connector). That is a local
comparison on 10^4 events, not a distributed-processing claim; the Python runtime remains the V1
reference and the Spark profile is opt-in.
