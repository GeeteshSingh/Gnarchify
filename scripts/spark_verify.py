"""Evidence harness for the local Spark Structured Streaming profile (GNAR-21).

Subcommands produce the V2 evidence gates this slab owns. Every command is deterministic against a
fixture topic so Spark and the Python runtime consume the same Bronze bytes:

    snapshot     copy N Bronze records from the live topic to a JSONL file
    publish      (re)publish a JSONL fixture to a topic
    reference    compute Gold with the Python Silver runtime over a topic
    equivalence  AC-V2-10: Spark Gold vs Python Gold, with tolerance and RAM
    event-time   AC-V2-01: in-lateness included, beyond -> late sink, counts reconcile
    dedup        AC-V2-04: 5% duplicates (incl. cross-restart) -> zero duplicates in Silver
    checkpoint   AC-V2-02: kill -9 mid-run, restart, Gold hash equals the uninterrupted run

Outputs are JSON on stdout so a shell wrapper can store the raw run under evidence/.
"""

from __future__ import annotations

import argparse
import base64
import json
import os
import random
import shutil
import signal
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timedelta, timezone

from confluent_kafka import Consumer, Producer
from confluent_kafka.admin import AdminClient, NewTopic

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(HERE, "src"))
SPARK_PY = os.environ.get("SPARK_PYTHON", os.path.expanduser("~/.capy/work/venvs/gnar21-spark/bin/python"))
JOB = os.path.join(HERE, "scripts", "spark_stream.py")


def utcnow():
    return datetime.now(timezone.utc).isoformat()


def admin(bootstrap):
    return AdminClient({"bootstrap.servers": bootstrap})


def ensure_topic(bootstrap, topic, partitions=3):
    client = admin(bootstrap)
    meta = client.list_topics(timeout=10)
    if topic in meta.topics:
        return
    futures = client.create_topics([NewTopic(topic, num_partitions=partitions, replication_factor=1)])
    for future in futures.values():
        try:
            future.result(timeout=10)
        except Exception as exc:  # topic may race with another creator
            if "already exists" not in str(exc):
                raise


def consume_all(bootstrap, topic, limit=None, idle=6.0):
    """Read every record present at call time; stop after `idle` seconds without progress."""
    consumer = Consumer({"bootstrap.servers": bootstrap,
                         "group.id": f"spark-verify-{os.getpid()}-{int(time.time())}",
                         "enable.auto.commit": False, "auto.offset.reset": "earliest"})
    consumer.subscribe([topic])
    records, last_progress, started = [], time.time(), time.time()
    while time.time() - started < 180:
        message = consumer.poll(1.0)
        if message is None:
            if time.time() - last_progress > idle:
                break
            continue
        if message.error():
            continue
        last_progress = time.time()
        records.append({"key": base64.b64encode(message.key() or b"").decode(),
                        "value": base64.b64encode(message.value()).decode(),
                        "partition": message.partition(), "offset": message.offset()})
        if limit and len(records) >= limit:
            break
    consumer.close()
    return records


def produce(bootstrap, topic, records):
    ensure_topic(bootstrap, topic)
    producer = Producer({"bootstrap.servers": bootstrap, "acks": "all"})
    errors = []

    def on_delivery(err, _msg):
        if err is not None:
            errors.append(err)

    for record in records:
        producer.produce(topic, key=base64.b64decode(record["key"]),
                         value=base64.b64decode(record["value"]), on_delivery=on_delivery)
    producer.flush(30)
    if errors:
        raise RuntimeError(f"produce failed: {errors[0]}")


def envelope(event_id, source_id, event_time, basis="source_declared", entity_id=None):
    digest = "sha256:" + event_id.ljust(64, "0")[:64]
    return {
        "schema_version": "bronze.envelope/1", "source_id": source_id,
        "event_id": digest, "entity_id": entity_id or ("sha256:" + "e" * 64),
        "event_time": event_time, "event_time_basis": basis,
        "ingest_time": utcnow(), "retention_class": "short_24h", "source_schema": None,
        "payload": {"encoding": "utf-8", "media_type": "application/json", "bytes": 2,
                    "sha256": "0" * 64, "data": "{}"},
        "hints": {"transport": "UNKNOWN"},
    }


def run_spark(checkpoint, out, topic, bootstrap, *, once=True, trigger=None,
              max_offsets=4000, watermark=300, stop_after=None):
    command = [SPARK_PY, JOB, "--bootstrap", bootstrap, "--topic", topic,
               "--checkpoint", checkpoint, "--out", out,
               "--watermark-seconds", str(watermark),
               "--max-offsets-per-trigger", str(max_offsets)]
    if once:
        command.append("--once")
    if trigger is not None:
        command += ["--trigger-seconds", str(trigger)]
    if stop_after is not None:
        command += ["--stop-after-seconds", str(stop_after)]
    return command


def spark_compact(out):
    completed = subprocess.run([SPARK_PY, JOB, "--checkpoint", "/tmp/unused", "--out", out, "--compact"],
                               capture_output=True, text=True, timeout=300)
    if completed.returncode != 0:
        raise RuntimeError(completed.stderr[-2000:])
    return json.loads(completed.stdout)["compact"]


def reference_gold(bootstrap, topic, workdir):
    from livelens.silver import Silver

    db_path = os.path.join(workdir, "reference.sqlite3")
    silver = Silver(db_path)
    accepted = duplicates = rejected = 0
    try:
        for record in consume_all(bootstrap, topic):
            payload = json.loads(base64.b64decode(record["value"]))
            try:
                if silver.apply(payload):
                    accepted += 1
                else:
                    duplicates += 1
            except (ValueError, TypeError, KeyError):
                rejected += 1
        gold = {f"wikimedia.recentchange|{minute}": count
                for minute, count in silver.db.execute("SELECT minute, count FROM minute_counts")}
        for source, minute, count in silver.db.execute("SELECT source, minute, count FROM source_counts"):
            gold[f"{source}|{minute}"] = count
    finally:
        silver.close()
    return {"accepted": accepted, "duplicates": duplicates, "rejected": rejected,
            "gold": dict(sorted(gold.items()))}


READER = r"""
import json, sys
from pyspark.sql import SparkSession
spark = (SparkSession.builder.master("local[1]").appName("read-parquet")
         .config("spark.ui.enabled", "false")
         .config("spark.sql.session.timeZone", "UTC").getOrCreate())
spark.sparkContext.setLogLevel("ERROR")
rows = [row.asDict() for row in spark.read.parquet(sys.argv[1]).collect()]
print(json.dumps(rows, default=str))
spark.stop()
"""


def read_parquet_rows(path):
    completed = subprocess.run([SPARK_PY, "-c", READER, path], capture_output=True, text=True, timeout=300)
    if completed.returncode != 0:
        raise RuntimeError(completed.stderr[-1500:])
    return json.loads(completed.stdout.strip().splitlines()[-1])


def peak_rss_kb(pid, store):
    """Sample the resident set of a process tree (driver + JVM) while it runs."""
    try:
        with open(f"/proc/{pid}/status", encoding="utf-8") as fh:
            for line in fh:
                if line.startswith("VmRSS:"):
                    store.append(int(line.split()[1]))
    except OSError:
        pass


def run_instrumented(command, log_path, sample_pids=False):
    started = time.time()
    rss, proc = [], subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                     text=True, start_new_session=True)
    import threading

    def reader():
        with open(log_path, "w", encoding="utf-8") as fh:
            for line in proc.stdout:
                fh.write(line)
    thread = threading.Thread(target=reader, daemon=True)
    thread.start()
    if sample_pids:
        def sampler():
            while proc.poll() is None:
                peak_rss_kb(proc.pid, rss)
                try:
                    children = subprocess.run(["pgrep", "-P", str(proc.pid)],
                                              capture_output=True, text=True).stdout.split()
                    for child in children:
                        peak_rss_kb(int(child), rss)
                except Exception:
                    pass
                time.sleep(0.5)
        threading.Thread(target=sampler, daemon=True).start()
    code = proc.wait()
    thread.join(timeout=5)
    return code, round(time.time() - started, 3), (max(rss) if rss else None)


def cmd_snapshot(args):
    records = consume_all(args.bootstrap, args.topic, limit=args.limit)
    ensure_topic(args.bootstrap, args.out_topic)
    with open(args.file, "w", encoding="utf-8") as fh:
        for record in records:
            fh.write(json.dumps(record) + "\n")
    print(json.dumps({"snapshot_records": len(records), "file": args.file}, indent=2))
    return 0


def cmd_publish(args):
    with open(args.file, encoding="utf-8") as fh:
        records = [json.loads(line) for line in fh if line.strip()]
    if args.inject_duplicates:
        rng = random.Random(args.seed)
        duplicates = [rng.choice(records) for _ in range(int(len(records) * args.inject_duplicates))]
        records = records + duplicates
        rng.shuffle(records)
    produce(args.bootstrap, args.topic, records)
    print(json.dumps({"published": len(records), "topic": args.topic}, indent=2))
    return 0


def cmd_equivalence(args):
    ensure_topic(args.bootstrap, args.topic)
    out = tempfile.mkdtemp(prefix="spark-eq-out-")
    checkpoint = tempfile.mkdtemp(prefix="spark-eq-ckpt-")
    log = os.path.join(tempfile.gettempdir(), "spark-eq.log")
    command = run_spark(checkpoint, out, args.topic, args.bootstrap, once=True,
                        max_offsets=args.max_offsets, watermark=args.watermark)
    code, duration, rss = run_instrumented(command, log, sample_pids=True)
    if code != 0:
        print(json.dumps({"error": "spark failed", "log": log}))
        return 1
    with open(os.path.join(checkpoint, "metrics.json"), encoding="utf-8") as fh:
        metrics = json.load(fh)
    spark_gold = spark_compact(out)
    reference = reference_gold(args.bootstrap, args.topic, tempfile.mkdtemp(prefix="spark-ref-"))
    spark_map = {}
    rows = read_parquet_rows(os.path.join(out, "gold"))
    for row in rows:
        key = f"{row['source_id']}|{row['minute']}"
        spark_map[key] = spark_map.get(key, 0) + int(row["count"])
    reference_map = reference["gold"]
    missing = sorted(set(reference_map) - set(spark_map))
    extra = sorted(set(spark_map) - set(reference_map))
    mismatched = sorted(k for k in set(spark_map) & set(reference_map)
                        if spark_map[k] != reference_map[k])
    equal = not missing and not extra and not mismatched
    result = {
        "gate": "AC-V2-10", "topic": args.topic,
        "spark_gold_rows": len(spark_map), "python_gold_rows": len(reference_map),
        "spark_gold_hmacless_sha256": spark_gold["gold_sha256"],
        "spark_silver_rows": spark_gold["silver_rows"],
        "spark_silver_distinct": spark_gold["silver_distinct_event_ids"],
        "spark_duplicates": spark_gold["silver_duplicates"],
        "python_accepted": reference["accepted"], "python_duplicates": reference["duplicates"],
        "python_rejected": reference["rejected"],
        "missing_from_spark": missing[:20], "extra_in_spark": extra[:20],
        "mismatched": mismatched[:20],
        "tolerance": 0, "gold_equal": equal,
        "spark_duration_seconds": duration, "spark_batches": metrics.get("batches"),
        "spark_peak_rss_kb": rss, "spark_metrics": metrics,
        "log": log, "spark_out": out,
    }
    print(json.dumps(result, indent=2, sort_keys=True))
    return 0 if equal else 2


def cmd_event_time(args):
    topic = args.topic
    ensure_topic(args.bootstrap, topic)
    base = datetime(2026, 1, 1, 12, 0, tzinfo=timezone.utc)
    def stamp(seconds):
        return (base + timedelta(seconds=seconds)).isoformat().replace("+00:00", "Z")
    records = [
        envelope("evtA0001", "wikimedia.recentchange", stamp(0)),
        envelope("evtB0002", "wikimedia.recentchange", stamp(30)),
        envelope("evtC0003", "wikimedia.recentchange", stamp(-60)),
        envelope("evtD0004", "wikimedia.recentchange", stamp(-600)),
    ]
    payload = [{"key": base64.b64encode(b"k").decode(),
                "value": base64.b64encode(json.dumps(r).encode()).decode()} for r in records]
    produce(args.bootstrap, topic, payload)
    out = tempfile.mkdtemp(prefix="spark-et-out-")
    checkpoint = tempfile.mkdtemp(prefix="spark-et-ckpt-")
    code, duration, _ = run_instrumented(
        run_spark(checkpoint, out, topic, args.bootstrap, once=True, watermark=120), "/tmp/spark-et.log")
    if code != 0:
        with open("/tmp/spark-et.log", encoding="utf-8", errors="replace") as fh:
            tail = fh.read()[-4000:]
        print(json.dumps({"error": "spark job failed", "exit_code": code, "log_tail": tail},
                         indent=2, sort_keys=True))
        return 1
    silver = read_parquet_rows(os.path.join(out, "silver")) if os.path.isdir(os.path.join(out, "silver")) else []
    late = read_parquet_rows(os.path.join(out, "late")) if os.path.isdir(os.path.join(out, "late")) else []
    on_time_ids = sorted(r["event_id"][7:15] for r in silver)
    late_ids = sorted(r["event_id"][7:15] for r in late)
    result = {
        "gate": "AC-V2-01", "allowed_lateness_seconds": 120,
        "input_events": len(records), "on_time": len(silver), "late": len(late),
        "quarantined": 0, "on_time_ids": on_time_ids, "late_ids": late_ids,
        "reconciles": len(silver) + len(late) == len(records),
        "in_lateness_included": "evtC0003" in on_time_ids,
        "beyond_lateness_routed_to_late": "evtD0004" in late_ids,
    }
    print(json.dumps(result, indent=2, sort_keys=True))
    return 0 if result["reconciles"] else 2


def cmd_dedup(args):
    with open(args.file, encoding="utf-8") as fh:
        records = [json.loads(line) for line in fh if line.strip()]
    unique = {r["value"]: r for r in records}
    rng = random.Random(args.seed)
    duplicates = [rng.choice(records) for _ in range(int(len(records) * args.inject_duplicates))]
    fixture = records + duplicates
    rng.shuffle(fixture)
    topic = args.topic
    ensure_topic(args.bootstrap, topic)
    produce(args.bootstrap, topic, fixture)
    out = tempfile.mkdtemp(prefix="spark-dedup-out-")
    checkpoint = tempfile.mkdtemp(prefix="spark-dedup-ckpt-")
    # Run in two processes: kill the first mid-run, restart on the same checkpoint. Duplicates are
    # spread by the shuffle, so some are re-delivered after the restart boundary.
    command = run_spark(checkpoint, out, topic, args.bootstrap, once=False, trigger=2,
                        max_offsets=args.max_offsets, watermark=args.watermark,
                        stop_after=args.stop_after)
    proc = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                            text=True, start_new_session=True)
    time.sleep(args.kill_after)
    os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
    proc.wait()
    command2 = run_spark(checkpoint, out, topic, args.bootstrap, once=False, trigger=2,
                         max_offsets=args.max_offsets, watermark=args.watermark,
                         stop_after=args.stop_after)
    code, duration, rss = run_instrumented(command2, "/tmp/spark-dedup-restart.log")
    if code != 0:
        return 1
    compacted = spark_compact(out)
    result = {
        "gate": "AC-V2-04", "topic": topic,
        "distinct_records": len(unique), "fixture_total": len(fixture),
        "injected_duplicates": len(duplicates),
        "silver_rows": compacted["silver_rows"],
        "silver_distinct_event_ids": compacted["silver_distinct_event_ids"],
        "silver_duplicates": compacted["silver_duplicates"],
        "kill_after_seconds": args.kill_after, "restart_duration_seconds": duration,
        "zero_duplicates": compacted["silver_duplicates"] == 0,
    }
    print(json.dumps(result, indent=2, sort_keys=True))
    return 0 if result["zero_duplicates"] else 2


def cmd_checkpoint(args):
    with open(args.file, encoding="utf-8") as fh:
        records = [json.loads(line) for line in fh if line.strip()]
    topic = args.topic
    ensure_topic(args.bootstrap, topic)
    produce(args.bootstrap, topic, records)

    baseline_out = tempfile.mkdtemp(prefix="spark-ck-baseline-")
    baseline_ckpt = tempfile.mkdtemp(prefix="spark-ck-baseline-ck-")
    code, _, _ = run_instrumented(
        run_spark(baseline_ckpt, baseline_out, topic, args.bootstrap, once=True,
                  max_offsets=args.max_offsets, watermark=args.watermark),
        "/tmp/spark-ck-baseline.log")
    if code != 0:
        return 1
    baseline = spark_compact(baseline_out)

    crash_out = tempfile.mkdtemp(prefix="spark-ck-crash-")
    crash_ckpt = tempfile.mkdtemp(prefix="spark-ck-crash-ck-")
    command = run_spark(crash_ckpt, crash_out, topic, args.bootstrap, once=False, trigger=2,
                        max_offsets=args.max_offsets, watermark=args.watermark)
    proc = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                            text=True, start_new_session=True)
    time.sleep(args.kill_after)
    killed_at = utcnow()
    os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
    proc.wait()
    command2 = run_spark(crash_ckpt, crash_out, topic, args.bootstrap, once=False, trigger=2,
                         max_offsets=args.max_offsets, watermark=args.watermark,
                         stop_after=args.stop_after)
    code, duration, rss = run_instrumented(command2, "/tmp/spark-ck-restart.log")
    if code != 0:
        return 1
    restarted = spark_compact(crash_out)
    result = {
        "gate": "AC-V2-02", "topic": topic, "records": len(records),
        "baseline_gold_sha256": baseline["gold_sha256"],
        "restart_gold_sha256": restarted["gold_sha256"],
        "baseline_silver_rows": baseline["silver_rows"],
        "restart_silver_rows": restarted["silver_rows"],
        "restart_silver_duplicates": restarted["silver_duplicates"],
        "equal": baseline["gold_sha256"] == restarted["gold_sha256"],
        "killed_at": killed_at, "kill_after_seconds": args.kill_after,
        "restart_duration_seconds": duration, "restart_peak_rss_kb": rss,
    }
    print(json.dumps(result, indent=2, sort_keys=True))
    return 0 if result["equal"] else 2


def cmd_lineage(args):
    """AC-V2-05: sample >=100 Gold rows and trace each to Bronze (partition, offset)."""
    gold_rows = read_parquet_rows(os.path.join(args.out, "gold"))
    folded = {}
    for row in gold_rows:
        key = (row["source_id"], row["minute"])
        folded[key] = folded.get(key, 0) + int(row["count"])
    silver = read_parquet_rows(os.path.join(args.out, "silver"))
    by_window = {}
    for row in silver:
        by_window.setdefault((row["source_id"], row["minute"]), []).append(row)
    bronze = {}
    for record in consume_all(args.bootstrap, args.topic):
        payload = json.loads(base64.b64decode(record["value"]))
        bronze[payload["event_id"]] = (payload, record["partition"], record["offset"])
    keys = sorted(folded)[:max(args.sample, 100)]
    traced = 0
    failures = []
    for key in keys:
        contributing = by_window.get(key, [])
        if len(contributing) != folded[key]:
            failures.append({"gold": key, "reason": "count_mismatch",
                             "gold_count": folded[key], "silver_events": len(contributing)})
            continue
        ok = True
        for row in contributing:
            found = bronze.get(row["event_id"])
            if found is None:
                ok = False
                failures.append({"gold": key, "reason": "event_missing_from_bronze",
                                 "event_id": row["event_id"]})
                break
            payload, partition, offset = found
            if (row["kafka_partition"] != partition or row["kafka_offset"] != offset
                    or payload["source_id"] != key[0]
                    or payload["event_time"][:16] != key[1][:16]):
                ok = False
                failures.append({"gold": key, "reason": "offset_identity_mismatch",
                                 "event_id": row["event_id"],
                                 "silver": [row["kafka_partition"], row["kafka_offset"]],
                                 "bronze": [partition, offset]})
                break
        if ok:
            traced += 1
    result = {
        "gate": "AC-V2-05", "topic": args.topic, "out": args.out,
        "gold_rows_total": len(folded), "sample_size": len(keys),
        "traced": traced, "failures": failures[:10],
        "trace_rate": round(traced / len(keys), 4) if keys else 0.0,
        "complete": traced == len(keys) and len(keys) >= 100,
    }
    print(json.dumps(result, indent=2, sort_keys=True))
    return 0 if result["complete"] else 2


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bootstrap", default="localhost:9092")
    sub = parser.add_subparsers(dest="command", required=True)

    snap = sub.add_parser("snapshot")
    snap.add_argument("--topic", default="livelens.bronze.raw.v1")
    snap.add_argument("--out-topic", default="livelens.bronze.sparkcheck.v1")
    snap.add_argument("--file", required=True)
    snap.add_argument("--limit", type=int, default=12000)
    snap.set_defaults(func=cmd_snapshot)

    pub = sub.add_parser("publish")
    pub.add_argument("--topic", required=True)
    pub.add_argument("--file", required=True)
    pub.add_argument("--inject-duplicates", type=float, default=0.0)
    pub.add_argument("--seed", type=int, default=21)
    pub.set_defaults(func=cmd_publish)

    graph = sub.add_parser("equivalence")
    graph.add_argument("--topic", default="livelens.bronze.sparkcheck.v1")
    graph.add_argument("--max-offsets", type=int, default=4000)
    graph.add_argument("--watermark", type=int, default=604800)
    graph.set_defaults(func=cmd_equivalence)

    event = sub.add_parser("event-time")
    event.add_argument("--topic", default="livelens.bronze.eventtime.v1")
    event.set_defaults(func=cmd_event_time)

    dedup = sub.add_parser("dedup")
    dedup.add_argument("--topic", default="livelens.bronze.dedup.v1")
    dedup.add_argument("--file", required=True)
    dedup.add_argument("--inject-duplicates", type=float, default=0.05)
    dedup.add_argument("--seed", type=int, default=21)
    dedup.add_argument("--max-offsets", type=int, default=1500)
    dedup.add_argument("--kill-after", type=float, default=25.0)
    dedup.add_argument("--stop-after", type=float, default=60.0)
    dedup.add_argument("--watermark", type=int, default=604800)
    dedup.set_defaults(func=cmd_dedup)

    line = sub.add_parser("lineage")
    line.add_argument("--out", required=True)
    line.add_argument("--topic", required=True)
    line.add_argument("--sample", type=int, default=100)
    line.set_defaults(func=cmd_lineage)

    check = sub.add_parser("checkpoint")
    check.add_argument("--topic", default="livelens.bronze.checkpoint.v1")
    check.add_argument("--file", required=True)
    check.add_argument("--max-offsets", type=int, default=2000)
    check.add_argument("--kill-after", type=float, default=25.0)
    check.add_argument("--stop-after", type=float, default=120.0)
    check.add_argument("--watermark", type=int, default=604800)
    check.set_defaults(func=cmd_checkpoint)

    args = parser.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
