"""Local Spark Structured Streaming profile of the LiveLens Bronze -> Silver/Gold path.

This is the V2 *foundation* job, not a production deployment. It reads the same Bronze Kafka
topic the Python consumer reads (``livelens.bronze.raw.v1``), applies the same identity and
event-time rules, and writes the same Silver rows and Gold minute aggregates. It runs on a single
machine with `local[N]`, checkpoints to a local directory, and needs no paid service.

Design choices that the ADR (docs/adr/ADR-005-spark-runtime.md) records:

* Routing (on-time vs late vs quarantine), the dedup seen-set, the routing watermark and the
  committed-batch ledger are kept in a small SQLite file inside the checkpoint directory, so a
  ``kill -9`` plus restart is exactly-once and a beyond-watermark event lands in an explicit late
  sink instead of vanishing. Spark's own checkpoint protects the Kafka offsets.
* Spark SQL does the parsing, the max-event-time and the Gold aggregation. Python only reads the
  small per-batch doubles (seen ids, batch bounds) around it.
* Batch output is written under ``<out>/<layer>/batch_id=NNNN`` and a batch id is recorded as
  committed in the same SQLite transaction as the dedup state. A batch retried after a crash is
  therefore either skipped (already committed) or its output directory is deleted and rewritten.

Sinks: ``silver/`` accepted events, ``gold/`` per-(source, minute) counts, ``late/`` events older
than the routing watermark, ``quarantine/`` invalid envelopes. ``--compact`` folds the batch Gold
files into one deterministic table and prints its hash and reconciliation counts.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import sqlite3
import sys
import threading
import time
from datetime import datetime, timedelta, timezone

from pyspark.sql import SparkSession, functions as F
from pyspark.sql.types import (
    LongType,
    StringType,
    StructField,
    StructType,
)

ENVELOPE = StructType([
    StructField("schema_version", StringType()),
    StructField("source_id", StringType()),
    StructField("event_id", StringType()),
    StructField("entity_id", StringType()),
    StructField("event_time", StringType()),
    StructField("event_time_basis", StringType()),
    StructField("ingest_time", StringType()),
    StructField("payload", StructType([StructField("bytes", LongType())])),
])

SUPPORTED_BASES = ("source_declared", "source_modified", "file_mtime")
SUPPORTED_VERSIONS = ("bronze.envelope/1", "bronze.envelope/1.1")
LATE_REASON = "Q_LATE_BEYOND_WATERMARK"
INVALID_REASON = "Q_SCHEMA_INVALID"


def utcnow():
    return datetime.now(timezone.utc).isoformat()


class State:
    """Dedup seen-set, routing watermark and committed-batch ledger, in one SQLite file."""

    def __init__(self, path):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        self.db = sqlite3.connect(path)
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute("PRAGMA synchronous=FULL")
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS seen (event_id TEXT PRIMARY KEY);
            CREATE TABLE IF NOT EXISTS committed (batch_id INTEGER PRIMARY KEY);
            CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
        """)
        self.db.commit()

    def committed(self, batch_id):
        return self.db.execute("SELECT 1 FROM committed WHERE batch_id=?", (batch_id,)).fetchone() is not None

    def seen_set(self):
        return {row[0] for row in self.db.execute("SELECT event_id FROM seen")}

    def watermark(self):
        row = self.db.execute("SELECT value FROM meta WHERE key='max_event_time'").fetchone()
        return datetime.fromtimestamp(float(row[0]), timezone.utc) if row else None

    def commit(self, batch_id, new_ids, max_event_time):
        with self.db:
            self.db.execute("INSERT OR IGNORE INTO committed VALUES (?)", (batch_id,))
            if new_ids:
                self.db.executemany("INSERT OR IGNORE INTO seen VALUES (?)", ((i,) for i in new_ids))
            if max_event_time is not None:
                self.db.execute(
                    "INSERT INTO meta VALUES ('max_event_time', ?) "
                    "ON CONFLICT(key) DO UPDATE SET value=excluded.value", (str(max_event_time.timestamp()),))


def _write(df, root, layer, batch_id):
    if df.rdd.isEmpty():
        return 0
    path = os.path.join(root, layer, f"batch_id={batch_id:05d}")
    if os.path.isdir(path):
        shutil.rmtree(path)
    df.write.mode("overwrite").parquet(path)
    return df.count()


def build_parser(spark, args):
    raw = (spark.readStream.format("kafka")
           .option("kafka.bootstrap.servers", args.bootstrap)
           .option("subscribe", args.topic)
           .option("startingOffsets", args.starting_offsets)
           .option("maxOffsetsPerTrigger", str(args.max_offsets_per_trigger))
           .option("failOnDataLoss", "false")
           .load())
    parsed = (raw.select(
        F.from_json(F.col("value").cast("string"), ENVELOPE).alias("env"),
        F.col("partition").alias("kafka_partition"),
        F.col("offset").alias("kafka_offset"),
    ).select("env.*", "kafka_partition", "kafka_offset")
     .withColumn("event_time_ts", F.to_timestamp("event_time"))
     .withColumn("minute", F.concat(
         F.date_format(F.col("event_time_ts"), "yyyy-MM-dd'T'HH:mm:00"), F.lit("Z"))))
    return parsed


def make_processor(args, state_path, stats):
    def process(batch_df, batch_id):
        started = time.time()
        state = State(state_path)
        try:
            if state.committed(batch_id):
                stats["skipped_batches"] += 1
                return
            # Mirrors the Python Silver admission rule: every source except upload.csv must be
            # source_declared; upload.csv may also be file_mtime. Beyond-watermark routing is separate.
            basis_ok = ((F.col("source_id") == "upload.csv")
                        | (F.col("event_time_basis") == "source_declared"))
            version_ok = F.col("schema_version").isin(*SUPPORTED_VERSIONS)
            valid = (F.col("event_id").isNotNull()
                     & F.col("event_id").startswith("sha256:")
                     & F.col("entity_id").isNotNull()
                     & F.col("source_id").isNotNull()
                     & F.col("event_time_ts").isNotNull()
                     & F.col("payload").isNotNull()
                     & F.col("payload.bytes").isNotNull()
                     & F.col("event_time_basis").isin(*SUPPORTED_BASES)
                     & basis_ok & version_ok)
            valid_df = batch_df.filter(valid).cache()
            invalid_df = batch_df.filter(~valid)
            reason = (F.when(F.col("schema_version").isNull(), F.lit("Q_MISSING_FIELD"))
                      .when(~version_ok, F.lit("Q_UNSUPPORTED_SCHEMA_VERSION"))
                      .when(F.col("event_id").isNull() | F.col("source_id").isNull()
                            | F.col("entity_id").isNull() | F.col("payload").isNull(),
                            F.lit("Q_MISSING_FIELD"))
                      .when(F.col("payload.bytes").isNull(), F.lit("Q_FIELD_TYPE"))
                      .when(F.col("event_time_ts").isNull(), F.lit("Q_EVENT_TIME_INVALID"))
                      .otherwise(F.lit("Q_SCHEMA_INVALID")))
            n_invalid = _write(
                invalid_df.select("source_id", "event_id", "entity_id", "kafka_partition",
                                  "kafka_offset", "schema_version", "event_time_ts", "payload")
                .withColumn("topic", F.lit(args.topic))
                .withColumn("reason_code", reason), args.out, "quarantine", batch_id)

            previous = state.watermark()
            row = valid_df.agg(F.max("event_time_ts").alias("mx")).collect()[0]
            batch_max = row["mx"]
            if batch_max is not None and batch_max.tzinfo is None:
                # collect() from a Spark timestamp returns the JVM default timezone as a naive
                # datetime; attach the local zone and convert to UTC before comparing.
                batch_max = batch_max.astimezone(timezone.utc)
            max_seen = max([t for t in (previous, batch_max) if t is not None], default=None)
            if max_seen is None:
                stats["on_time"] += 0
                return
            cutoff = max_seen - timedelta(seconds=args.watermark_seconds)
            on_time_df = valid_df.filter(F.col("event_time_ts") >= F.lit(cutoff))
            late_df = valid_df.filter(F.col("event_time_ts") < F.lit(cutoff))

            seen = state.seen_set()
            candidate_ids = [r[0] for r in on_time_df.select("event_id").distinct().collect()]
            new_ids = [i for i in candidate_ids if i not in seen]
            if new_ids:
                dedup_df = (on_time_df.filter(F.col("event_id").isin(new_ids))
                            .dropDuplicates(["event_id"]))
            else:
                dedup_df = on_time_df.limit(0)
            duplicate_count = on_time_df.count() - len(new_ids)

            n_silver = _write(
                dedup_df.select("event_id", "entity_id", "source_id", "event_time",
                                "event_time_basis", "ingest_time", "minute",
                                "kafka_partition", "kafka_offset")
                .withColumn("topic", F.lit(args.topic)),
                args.out, "silver", batch_id)
            gold_df = (dedup_df.filter(F.col("event_time_basis") == "source_declared")
                       .groupBy("source_id", "minute").agg(F.count("*").alias("count")))
            n_gold = _write(gold_df, args.out, "gold", batch_id)
            n_late = _write(
                late_df.select("event_id", "entity_id", "source_id", "event_time",
                               "kafka_partition", "kafka_offset")
                .withColumn("topic", F.lit(args.topic))
                .withColumn("reason_code", F.lit(LATE_REASON)), args.out, "late", batch_id)

            state.commit(batch_id, new_ids, max_seen)
            valid_df.unpersist()
            stats["on_time"] += n_silver
            stats["late"] += n_late
            stats["quarantined"] += n_invalid
            stats["duplicates"] += duplicate_count
            stats["gold_rows"] += n_gold
            stats["batches"] += 1
            stats["batch_seconds"].append(round(time.time() - started, 3))
        finally:
            state.db.close()

    return process


def parse_args(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bootstrap", default="localhost:9092")
    parser.add_argument("--topic", default="livelens.bronze.raw.v1")
    parser.add_argument("--checkpoint", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--watermark-seconds", type=int, default=300)
    parser.add_argument("--starting-offsets", default="earliest")
    parser.add_argument("--max-offsets-per-trigger", type=int, default=4000)
    parser.add_argument("--trigger-seconds", type=float, default=None,
                        help="processingTime trigger; omit with --once for availableNow")
    parser.add_argument("--once", action="store_true", help="availableNow bounded run")
    parser.add_argument("--stop-after-seconds", type=float, default=None)
    parser.add_argument("--compact", action="store_true",
                        help="only compact gold/silver under --out and print hashes")
    parser.add_argument("--driver-memory", default="1g")
    return parser.parse_args(argv)


def compact(out):
    spark = (SparkSession.builder.master("local[1]").appName("livelens-spark-compact")
             .config("spark.ui.enabled", "false")
             .config("spark.sql.shuffle.partitions", "4")
             .config("spark.sql.session.timeZone", "UTC").getOrCreate())
    spark.sparkContext.setLogLevel("ERROR")
    try:
        gold = spark.read.parquet(os.path.join(out, "gold"))
        folded = gold.groupBy("source_id", "minute").agg(F.sum("count").alias("count"))
        lines = sorted(f"{r['source_id']}|{r['minute']}|{r['count']}"
                       for r in folded.collect())
        digest = hashlib.sha256("\n".join(lines).encode()).hexdigest()
        folded.orderBy("source_id", "minute").coalesce(1).write.mode("overwrite") \
            .option("header", True).csv(os.path.join(out, "gold_compacted"))
        silver = spark.read.parquet(os.path.join(out, "silver"))
        total = silver.count()
        distinct = silver.select("event_id").distinct().count()
        return {
            "gold_rows": len(lines),
            "gold_sha256": digest,
            "gold_total_events": sum(int(l.split("|")[2]) for l in lines),
            "silver_rows": total,
            "silver_distinct_event_ids": distinct,
            "silver_duplicates": total - distinct,
        }
    finally:
        spark.stop()


def main(argv=None):
    args = parse_args(argv)
    os.makedirs(args.checkpoint, exist_ok=True)
    os.makedirs(args.out, exist_ok=True)
    if args.compact:
        print(json.dumps({"compact": compact(args.out)}, indent=2, sort_keys=True))
        return 0

    spark = (SparkSession.builder.master("local[2]")
             .appName("livelens-spark-stream")
             .config("spark.ui.enabled", "false")
             .config("spark.driver.memory", args.driver_memory)
             .config("spark.sql.shuffle.partitions", "4")
             .config("spark.sql.session.timeZone", "UTC")
             .config("spark.sql.streaming.metricsEnabled", "true")
             .config("spark.jars.packages", "org.apache.spark:spark-sql-kafka-0-10_2.13:4.0.1")
             .getOrCreate())
    spark.sparkContext.setLogLevel("ERROR")

    parsed = build_parser(spark, args)
    stats = {"on_time": 0, "late": 0, "quarantined": 0, "duplicates": 0,
             "gold_rows": 0, "batches": 0, "skipped_batches": 0, "batch_seconds": []}
    state_path = os.path.join(args.checkpoint, "state", "state.sqlite3")
    stream = parsed.writeStream.foreachBatch(make_processor(args, state_path, stats))
    stream = stream.option("checkpointLocation", os.path.join(args.checkpoint, "spark"))
    if args.once:
        stream = stream.trigger(availableNow=True)
    else:
        stream = stream.trigger(processingTime=f"{args.trigger_seconds or 5} seconds")
    started = time.time()
    query = stream.start()
    if args.stop_after_seconds and not args.once:
        timer = threading.Timer(args.stop_after_seconds, query.stop)
        timer.daemon = True
        timer.start()
    query.awaitTermination()
    summary = dict(stats)
    summary.update({
        "duration_seconds": round(time.time() - started, 3),
        "events_in": stats["on_time"] + stats["late"] + stats["quarantined"] + stats["duplicates"],
        "reconciles": stats["on_time"] + stats["late"] + stats["quarantined"] + stats["duplicates"],
        "finished_at": utcnow(),
    })
    with open(os.path.join(args.checkpoint, "metrics.json"), "w", encoding="utf-8") as fh:
        json.dump(summary, fh, indent=2, sort_keys=True)
    print(json.dumps(summary, indent=2, sort_keys=True))
    spark.stop()
    return 0


if __name__ == "__main__":
    sys.exit(main())
