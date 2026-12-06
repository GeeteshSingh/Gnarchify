"""Comparative benchmark: Python Silver runtime vs the local Spark profile on identical input.

Fills the repository benchmark template (docs/ACCEPTANCE_CRITERIA.md) for both runtimes and prints
a Markdown table. Input is a fixed Bronze fixture topic, so both runtimes consume the same bytes.
"""

from __future__ import annotations

import argparse
import base64
import json
import os
import resource
import subprocess
import sys
import tempfile
import time

import confluent_kafka  # noqa: F401  (ensures the verify environment has the client)

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(HERE, "src"))
sys.path.insert(0, os.path.join(HERE, "scripts"))

import spark_verify as harness  # noqa: E402


def percentile(values, fraction):
    if not values:
        return 0.0
    ordered = sorted(values)
    index = min(len(ordered) - 1, int(round(fraction * (len(ordered) - 1))))
    return round(ordered[index], 3)


def python_run(bootstrap, topic):
    from livelens.silver import Silver

    workdir = tempfile.mkdtemp(prefix="bench-python-")
    silver = Silver(os.path.join(workdir, "silver.sqlite3"))
    latencies = []
    accepted = duplicates = rejected = 0
    started = time.perf_counter()
    cpu_started = time.process_time()
    records = harness.consume_all(bootstrap, topic)
    for record in records:
        payload = json.loads(base64.b64decode(record["value"]))
        tick = time.perf_counter()
        try:
            if silver.apply(payload):
                accepted += 1
            else:
                duplicates += 1
        except (ValueError, TypeError, KeyError):
            rejected += 1
        latencies.append((time.perf_counter() - tick) * 1000.0)
    duration = time.perf_counter() - started
    cpu = time.process_time() - cpu_started
    gold = 0
    gold += silver.db.execute("SELECT count(*) FROM minute_counts").fetchone()[0]
    gold += silver.db.execute("SELECT count(*) FROM source_counts").fetchone()[0]
    silver.close()
    return {
        "runtime": "python", "records": len(records), "accepted": accepted,
        "duplicates": duplicates, "rejected": rejected, "gold_rows": gold,
        "duration_seconds": round(duration, 2),
        "throughput_events_per_second": round(len(records) / duration, 1) if duration else None,
        "latency_p50_ms": percentile(latencies, 0.50),
        "latency_p95_ms": percentile(latencies, 0.95),
        "latency_p99_ms": percentile(latencies, 0.99),
        "peak_rss_kb": resource.getrusage(resource.RUSAGE_SELF).ru_maxrss,
        "cpu_percent": round(100 * cpu / duration, 1) if duration else None,
        "dropped_events": 0,
    }


def spark_run(bootstrap, topic, max_offsets):
    out = tempfile.mkdtemp(prefix="bench-spark-out-")
    checkpoint = tempfile.mkdtemp(prefix="bench-spark-ckpt-")
    command = harness.run_spark(checkpoint, out, topic, bootstrap, once=True,
                                max_offsets=max_offsets, watermark=604800)
    code, duration, rss = harness.run_instrumented(command, "/tmp/bench-spark.log", sample_pids=True)
    if code != 0:
        raise RuntimeError("spark benchmark failed; see /tmp/bench-spark.log")
    with open(os.path.join(checkpoint, "metrics.json"), encoding="utf-8") as fh:
        metrics = json.load(fh)
    batch = metrics.get("batch_seconds") or [0]
    return {
        "runtime": "spark", "records": metrics.get("events_in"), "accepted": metrics.get("on_time"),
        "duplicates": metrics.get("duplicates"), "rejected": metrics.get("quarantined"),
        "late": metrics.get("late"), "gold_rows": metrics.get("gold_rows"),
        "duration_seconds": duration,
        "throughput_events_per_second": round(metrics["events_in"] / duration, 1) if duration else None,
        "batch_p50_seconds": percentile(batch, 0.50),
        "batch_p95_seconds": percentile(batch, 0.95),
        "batch_p99_seconds": percentile(batch, 0.99),
        "peak_rss_kb": rss,
        "batches": metrics.get("batches"),
        "dropped_events": 0,
        "out": out,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--bootstrap", default="localhost:9092")
    parser.add_argument("--topic", default="livelens.bronze.sparkcheck.gnar21.v1")
    parser.add_argument("--max-offsets", type=int, default=4000)
    args = parser.parse_args()
    python = python_run(args.bootstrap, args.topic)
    spark = spark_run(args.bootstrap, args.topic, args.max_offsets)
    result = {"python": python, "spark": spark}
    print(json.dumps(result, indent=2, sort_keys=True))
    print("\n| metric | Python runtime | Spark (local) |")
    print("|---|---|---|")
    for key in ("records", "accepted", "duplicates", "rejected", "gold_rows",
                "duration_seconds", "throughput_events_per_second", "peak_rss_kb", "dropped_events"):
        print(f"| {key} | {python.get(key)} | {spark.get(key)} |")
    print(f"| latency_p50_ms | {python.get('latency_p50_ms')} | batch p50 {spark.get('batch_p50_seconds')} s |")
    print(f"| latency_p95_ms | {python.get('latency_p95_ms')} | batch p95 {spark.get('batch_p95_seconds')} s |")
    print(f"| latency_p99_ms | {python.get('latency_p99_ms')} | batch p99 {spark.get('batch_p99_seconds')} s |")
    return 0


if __name__ == "__main__":
    sys.exit(main())
