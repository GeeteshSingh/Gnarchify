# ADR-005: Spark Structured Streaming as a second V2 runtime

Status: Proposed. Date: 2026-12-06. Owner: GNAR-21. Supersedes nothing.

## Context

The V1 pipeline is a Python consumer (`src/livelens/__main__.py consumer`) that reads the Bronze
Kafka topic `livelens.bronze.raw.v1`, applies the frozen envelope contract
(`src/livelens/contract.py`), and writes a durable Silver projection plus annual/minute Gold
aggregates into SQLite (`src/livelens/silver.py`, ADR-003). V2 names an *optional* Spark Structured
Streaming profile (`docs/MASTER_SPEC.md` §5–§6) and AC-V2-10 asks only that, *if approved*, the same
input yields Gold equal to the Python runtime within a stated tolerance with RAM measured. The
Founder's V1 Preview release exception and this thread's brief authorize introducing Spark for V2;
`CREW.md` otherwise lists Spark as a stop-and-report item, so this ADR is the required justification.

## Decision

Add Spark Structured Streaming **as a second, local-only runtime beside the Python consumer**, not a
replacement.

- Runtime: PySpark 4.0.1 from pip, `local[2]`, driver 2 GiB, shuffle partitions 4, Kafka connector
  `spark-sql-kafka-0-10_2.13:4.0.1`. No paid service, no cloud control plane, no cluster.
- Input: the same Bronze topic `livelens.bronze.raw.v1` (or a byte-identical fixture topic snapshot
  of it). The job reads the envelope's `event_id`, `entity_id`, `source_id`, `event_time`,
  `event_time_basis`, `ingest_time`; it never re-derives identities.
- Output: Silver rows over `event_id` and Gold rows `(source_id, minute, count)` as Parquet under
  `--out/{silver,gold,late,quarantine}/batch_id=NNNN`. `--compact` folds Gold into one deterministic
  table and prints its SHA-256.
- Checkpoint: local directory `--checkpoint/spark/` (Spark offsets) plus `--checkpoint/state/state.sqlite3`
  (dedup seen-set, routing watermark, committed-batch ledger).
- Job: `scripts/spark_stream.py`. Evidence harness: `scripts/spark_verify.py`.

## What stays in Python

The Python runtime remains the reference implementation and the contract owner. Spark does **not**
take over: source adapters and producers (bounded sources, CSV spool, USGS poll), the JSON-Schema
admission gate (`contract.validate_record`), payload decoding and semantic digests, the anomaly
detector and override audit, the read API and health probes, retry/quarantine topic handling, and Gold
serving from SQLite. Spark recomputes only the Silver projection and the Gold minute aggregates from
already-admitted envelopes.

## Equivalence contract

Given the same Bronze input (same envelope bytes on the same topic), the Spark runtime must produce
Gold rows equal to the Python runtime's `minute_counts` ∪ `source_counts`:

- rows compared as `(source_id, minute, count)`; `minute` is UTC `yyyy-MM-ddTHH:mm:00Z`;
- only `event_time_basis == "source_declared"` events contribute to Gold, exactly as the Python
  `Silver.apply` does (non-`upload.csv` sources must be `source_declared`); this restriction is
  applied at admission so the two runtimes see the same accepted set;
- tolerance: **0 differing rows** (no count may differ, none may be missing or extra) on the
  measured 12,000-event fixture. A larger dataset may need a documented tolerance if a clock skew
  or heat-shuffle case appears; none was observed.

Measured: `evidence/spark_equivalence_2026-12-06.json` (AC-V2-10).

## Consequences and limits

- Local single-node `foreachBatch` routing is used so the routing watermark and the beyond-lateness
  sink are observable and a `kill -9` restart is exactly-once; Spark's native watermark aggregation
  is the production path this does not exercise. State is a driver-side SQLite seen-set, acceptable
  for the measured ~10^4–10^5 event range, not for production scale.
- This slab does not implement schema evolution (AC-V2-03), lineage (AC-V2-05), or the Azure mapping
  (AC-V2-11). It is a foundation, not the full V2 migration.
- Spark is **not deployed to Azure or Databricks**. This ADR records a local proof only; the mapping
  document and any deployment are separate, later work.

## Alternatives considered

- **Replace the Python consumer with Spark.** Rejected: the detector, override audit and API are
  Python; Spark would force a rewrite outside V2 scope.
- **Spark as batch-only over Parquet.** Rejected: the acceptance criterion is event time,
  watermarks, checkpoints and live Kafka, which need Structured Streaming.
- **Delta Lake.** Rejected for this slab: adds a non-stdlib dependency with no measured benefit at
  this volume; Parquet plus a deterministic compaction is enough for the equivalence proof.
