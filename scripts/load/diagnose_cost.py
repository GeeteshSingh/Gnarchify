#!/usr/bin/env python3
"""Bottleneck cost model — targeted confirmations (GNAR-76).

The scalability tracks already measured the *rates*: pipeline ~38-39 events/s sustained,
API ~2 ok req/s under `RequestBudget` (`docs/SCALABILITY.md`). This harness answers the
different question — **where the per-event and per-request time actually goes** — with
the smallest measurements that can settle each static hypothesis:

  sqlite-commits  raw SQLite commit latency per durability setting, and per-event cost
                  when K events share one transaction (no product code involved)
  consumer        the product's own `Silver.apply` / consumer-counter shape, with one
                  variable changed at a time (journal mode, synchronous, extra commits)
  kafka           the real `consume_one` path against a real broker, with the Kafka
                  offset commit batched or the SQLite flush relaxed, to separate them
  api             per-probe cost of `/health/snapshot`, against a reachable broker and
                  against a dead port
  contention      do projection reads block behind the consumer's commits, rollback
                  journal vs WAL (separate processes, so no shared GIL)

Usage (always under the shared lock, as every measurement in this repository is):

  flock ~/.capy/work/scalability.lock -c \
    ".venv/bin/python scripts/load/diagnose_cost.py all --out evidence/scalability/device/diagnosis"

`kafka` and `api` need a broker; pass `--bootstrap`. Nothing here contacts a third party,
every event is synthetic (`scripts/load/synth_events.py`) and every result file is labelled
`synthetic: true`. No product code is modified: the harness only *calls* it.
"""

from __future__ import annotations

import argparse
import json
import multiprocessing as mp
import os
import sqlite3
import statistics
import sys
import threading
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(ROOT / "src"))
sys.path.insert(0, str(HERE))

import synth_events  # noqa: E402
from livelens import contract, health, pipeline, silver  # noqa: E402

WORK = Path(os.environ.get("GNAR76_WORK", Path.home() / ".capy/work/GNAR-76")) / "db"


def stamp():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def temp_db(tag):
    WORK.mkdir(parents=True, exist_ok=True)
    return str(WORK / f"{tag}-{uuid.uuid4().hex[:6]}.sqlite3")


def write(directory, name, payload):
    directory.mkdir(parents=True, exist_ok=True)
    payload.setdefault("generated_at", stamp())
    payload.setdefault("synthetic", True)
    path = directory / name
    path.write_text(json.dumps(payload, indent=1))
    print(f"wrote {path}")


# ------------------------------------------------------------------ sqlite-commits

def sqlite_commits(directory, args):
    """One vs many events per commit, across durability settings."""
    commit_matrix = []
    for label, pragmas in (
        ("rollback journal, synchronous=OFF", ["PRAGMA synchronous=OFF"]),
        ("rollback journal, synchronous=NORMAL", ["PRAGMA synchronous=NORMAL"]),
        ("rollback journal, synchronous=FULL", ["PRAGMA synchronous=FULL"]),
        ("WAL, synchronous=FULL", ["PRAGMA journal_mode=WAL", "PRAGMA synchronous=FULL"]),
        ("WAL, synchronous=NORMAL", ["PRAGMA journal_mode=WAL", "PRAGMA synchronous=NORMAL"]),
    ):
        path = temp_db("commit")
        db = sqlite3.connect(path)
        for pragma in pragmas:
            db.execute(pragma)
        db.execute("CREATE TABLE t (id TEXT PRIMARY KEY, v TEXT NOT NULL)")
        db.commit()
        began = time.perf_counter()
        for i in range(args.events):
            with db:
                db.execute("INSERT INTO t VALUES (?, ?)", (f"a{i}", "x" * 300))
        elapsed = time.perf_counter() - began
        samples = []
        for i in range(60):
            began = time.perf_counter()
            with db:
                db.execute("INSERT INTO t VALUES (?, ?)", (f"b{i}", "x" * 300))
            samples.append((time.perf_counter() - began) * 1000)
        samples.sort()
        db.close()
        os.unlink(path)
        commit_matrix.append({"label": label, "ms_per_commit": round(elapsed / args.events * 1000, 3),
                              "median_commit_ms": round(samples[len(samples) // 2], 3),
                              "p95_commit_ms": round(samples[int(len(samples) * 0.95)], 3)})
        print(json.dumps(commit_matrix[-1]), flush=True)

    batch_matrix = []
    for events_per_commit, pragmas in ((1, ()), (5, ()), (20, ()), (100, ()),
                                       (100, ("PRAGMA journal_mode=WAL",))):
        path = temp_db("batch")
        db = sqlite3.connect(path)
        for pragma in pragmas:
            db.execute(pragma)
        db.execute("PRAGMA synchronous=FULL")
        db.executescript("""
            CREATE TABLE events (event_id TEXT PRIMARY KEY, entity_id TEXT NOT NULL,
                event_time TEXT NOT NULL, ingest_time TEXT NOT NULL, payload_sha256 TEXT NOT NULL,
                semantic_sha256 TEXT, source_id TEXT);
            CREATE TABLE event_display (event_id TEXT PRIMARY KEY, source_id TEXT, display_json TEXT);
            CREATE TABLE minute_counts (minute TEXT PRIMARY KEY, count INTEGER);
            CREATE INDEX events_source_ingest
                ON events(source_id, julianday(ingest_time) DESC, event_id DESC);
        """)
        began = time.perf_counter()
        for i in range(args.batch_events):
            if events_per_commit == 1:
                db.execute("BEGIN")
            db.execute("INSERT INTO events VALUES (?,?,?,?,?,?,?)",
                       (f"e{i}", f"n{i}", "2026-12-16T10:00:00Z", "2026-12-16T10:00:01Z",
                        "a" * 64, "b" * 64, "wikimedia.recentchange"))
            db.execute("INSERT OR REPLACE INTO event_display VALUES (?,?,?)",
                       (f"e{i}", "wikimedia.recentchange", '{"a":1}'))
            db.execute("INSERT INTO minute_counts VALUES (?, 1) "
                       "ON CONFLICT(minute) DO UPDATE SET count = count + 1",
                       ("2026-12-16T10:00:00Z",))
            if events_per_commit == 1:
                db.commit()
            elif (i + 1) % events_per_commit == 0:
                db.commit()
        db.commit()
        elapsed = time.perf_counter() - began
        db.close()
        os.unlink(path)
        batch_matrix.append({"events_per_commit": events_per_commit,
                             "journal": "WAL" if pragmas else "rollback",
                             "ms_per_event": round(elapsed / args.batch_events * 1000, 3),
                             "events_per_s": round(args.batch_events / elapsed, 1)})
        print(json.dumps(batch_matrix[-1]), flush=True)

    write(directory, "sqlite_commits.json", {
        "harness": "scripts/load/diagnose_cost.py sqlite-commits",
        "command": f"flock ~/.capy/work/scalability.lock -c '.venv/bin/python "
                   f"scripts/load/diagnose_cost.py sqlite-commits --out {directory}'",
        "scope": "raw SQLite on the same disk; no product code, one row per commit",
        "sqlite_version": sqlite3.sqlite_version,
        "commit_latency": commit_matrix, "events_per_commit": batch_matrix})


# ------------------------------------------------------------------ consumer

def consumer(directory, args):
    records = [synth_events.build(i, seed="gnar76cost") for i in range(args.events)]
    sizes = [len(json.dumps(r, separators=(",", ":")).encode()) for r in records]
    payload_sizes = [len(contract.decode_payload(r["payload"])) for r in records]
    findings = contract.validate_record(records[0])
    if findings:
        raise SystemExit(f"synthetic record refused: {findings}")
    variants = []

    def timed(label, body):
        began = time.perf_counter()
        body()
        elapsed = time.perf_counter() - began
        variants.append({"variant": label, "events": len(records), "wall_s": round(elapsed, 3),
                         "ms_per_event": round(elapsed / len(records) * 1000, 3),
                         "events_per_s": round(len(records) / elapsed, 1)})
        print(json.dumps(variants[-1]), flush=True)

    def shape(pragmas=(), writes=True):
        def run():
            store = silver.Silver(temp_db("consumer"))
            for pragma in pragmas:
                store.db.execute(pragma)
            for rec in records:
                store.consumer_heartbeat()
                store.apply(rec)
                if writes:
                    store.consumer_progress()
            store.close()
        return run

    timed("V0 validate_record only (compiled validator, no database)", lambda: [
        contract.validate_record(rec) for rec in records])
    timed("V1 heartbeat + apply + progress, rollback + synchronous=FULL (product path)", shape())
    timed("V2 apply only (one transaction per event)", shape(writes=False))
    timed("V3 V1 with WAL + synchronous=FULL", shape(("PRAGMA journal_mode=WAL",)))
    timed("V4 V1 with WAL + synchronous=NORMAL", shape(("PRAGMA journal_mode=WAL",
                                                        "PRAGMA synchronous=NORMAL")))
    timed("V5 V1 with synchronous=OFF (no flush at all)", shape(("PRAGMA synchronous=OFF",)))

    scans = []
    store = silver.Silver(temp_db("scan"))
    population = [synth_events.build(i, seed="gnar76scan")
                  for i in range(max(args.scan_rows))]
    store.db.execute("PRAGMA synchronous=OFF")
    filled = 0
    for target in args.scan_rows:
        while filled < target:
            store.apply(population[filled])
            filled += 1
        reps = 200
        began = time.perf_counter()
        for _ in range(reps):
            store.db.execute("SELECT count(*) FROM events").fetchone()
        scans.append({"rows": target,
                      "ms_per_count_star": round((time.perf_counter() - began) / reps * 1000, 4)})
    store.close()

    write(directory, "consumer_cost.json", {
        "harness": "scripts/load/diagnose_cost.py consumer",
        "command": f"flock ~/.capy/work/scalability.lock -c '.venv/bin/python "
                   f"scripts/load/diagnose_cost.py consumer --out {directory}'",
        "scope": "Silver.apply + the consumer counters only; no Kafka in any variant",
        "events": len(records),
        "record_bytes_median": statistics.median(sizes),
        "payload_bytes_median": statistics.median(payload_sizes),
        "variants": variants, "capacity_guard_count_star": scans})


# ------------------------------------------------------------------ flushes

def flush_child(count):
    """Child process for the `flushes` subcommand: the product's 3-commit shape, N events."""
    store = silver.Silver(temp_db("flush"))
    for i in range(count):
        record = synth_events.build(i, seed="gnar76flush")
        store.consumer_heartbeat()
        store.apply(record)
        store.consumer_progress()
    store.close()


def flushes(directory, args):
    """Count the durable flush syscalls one event actually costs, via strace."""
    import re
    import shutil
    import subprocess

    strace = shutil.which("strace")
    payload = {
        "harness": "scripts/load/diagnose_cost.py flushes",
        "command": f"flock ~/.capy/work/scalability.lock -c '.venv/bin/python "
                   f"scripts/load/diagnose_cost.py flushes --events {args.flush_events} "
                   f"--out {directory}'",
        "scope": "fdatasync/fsync syscalls issued by the consumer's per-event shape "
                 "(heartbeat + apply + progress), counted with strace -f -c",
        "events": args.flush_events,
    }
    if strace is None:
        payload["result"] = "not run: strace is not installed on this host"
    else:
        completed = subprocess.run(
            [strace, "-f", "-c", "-e", "trace=fdatasync,fsync",
             sys.executable, str(Path(__file__).resolve()), "_flush-child",
             str(args.flush_events)],
            capture_output=True, text=True)
        summary = (completed.stderr or completed.stdout).splitlines()
        payload["strace_output"] = summary[-6:]
        for line in summary:
            match = re.match(r"\s*[\d.]+\s+[\d.]+\s+\d+\s+(\d+)\s+\d*\s*(fdatasync|fsync)", line)
            if match:
                payload.setdefault("syscalls", {})[match.group(2)] = int(match.group(1))
        total = sum(payload.get("syscalls", {}).values())
        if total:
            payload["syscalls_per_event"] = round(total / args.flush_events, 2)
    write(directory, "flushes_per_event.json", payload)


# ------------------------------------------------------------------ kafka

def _topic(bootstrap, records):
    from confluent_kafka import Producer
    from confluent_kafka.admin import AdminClient, NewTopic

    topic = f"gnar76.cost.{uuid.uuid4().hex[:5]}"
    admin = AdminClient({"bootstrap.servers": bootstrap})
    admin.create_topics([NewTopic(topic, num_partitions=1, replication_factor=1)])[topic].result(
        timeout=15)
    prod = Producer({"bootstrap.servers": bootstrap, "acks": "all", "enable.idempotence": True,
                     "linger.ms": 5})
    for _event_id, value in records:
        prod.produce(topic, value=value, partition=0)
        prod.poll(0)
    prod.flush(120)
    return topic


def _drain(bootstrap, topic, limit, store, commit_every):
    client = pipeline.consumer(bootstrap, f"gnar76-cost-{uuid.uuid4().hex[:6]}", topic)
    seen, last = 0, None
    began = time.perf_counter()
    while seen < limit:
        message = client.poll(5.0)
        if message is None or message.error():
            break
        record = json.loads(message.value())
        store.consumer_heartbeat()
        store.apply(record)
        store.consumer_progress()
        seen += 1
        last = message
        if seen % commit_every == 0:
            client.commit(message=last, asynchronous=False)
    if last is not None:
        client.commit(message=last, asynchronous=False)
    elapsed = time.perf_counter() - began
    client.close()
    return {"messages": seen, "wall_s": round(elapsed, 3),
            "ms_per_event": round(elapsed / seen * 1000, 3) if seen else None,
            "events_per_s": round(seen / elapsed, 1) if elapsed else None}


class NoopStore:
    """Counts nothing, stores nothing: isolates the Kafka side of consume_one's shape."""

    def consumer_heartbeat(self):
        pass

    def consumer_progress(self):
        pass

    def consumer_retriable_error(self, code):
        pass

    def apply(self, record):
        return True

    def quarantine(self, *a, **k):
        pass


def kafka(directory, args):
    records = synth_events.records(args.events, seed="gnar76kafka")
    variants = []

    def run(label, store_factory, commit_every, pragmas=()):
        topic = _topic(args.bootstrap, records)
        store = store_factory()
        for pragma in pragmas:
            store.db.execute(pragma)
        outcome = _drain(args.bootstrap, topic, args.events, store, commit_every)
        if isinstance(store, silver.Silver):
            store.close()
        variants.append(dict(variant=label, **outcome))
        print(json.dumps(variants[-1]), flush=True)

    run("no store, synchronous Kafka commit per message", NoopStore, 1)
    run("no store, synchronous Kafka commit every 50", NoopStore, 50)
    run("product path: Silver + sync Kafka commit per message", lambda: silver.Silver(temp_db("k")), 1)
    run("product path with the Kafka commit batched every 50",
        lambda: silver.Silver(temp_db("k")), 50)
    run("product path with SQLite WAL + synchronous=NORMAL",
        lambda: silver.Silver(temp_db("k")), 1,
        ("PRAGMA journal_mode=WAL", "PRAGMA synchronous=NORMAL"))

    write(directory, "kafka_split.json", {
        "harness": "scripts/load/diagnose_cost.py kafka",
        "command": f"flock ~/.capy/work/scalability.lock -c '.venv/bin/python "
                   f"scripts/load/diagnose_cost.py kafka --bootstrap {args.bootstrap} "
                   f"--out {directory}'",
        "scope": "real broker, real consume loop; one synthetic event per message",
        "broker": args.bootstrap, "events": args.events, "variants": variants})


# ------------------------------------------------------------------ api

def api(directory, args):
    db = temp_db("api")
    store = silver.Silver(db)
    for i in range(args.api_events):
        store.apply(synth_events.build(i, seed="gnar76api"))
    store.close()

    reachable = {"LIVELENS_KAFKA_BOOTSTRAP": args.bootstrap, "LIVELENS_DB": db}
    dead = {"LIVELENS_KAFKA_BOOTSTRAP": args.dead_port, "LIVELENS_DB": db}
    # A broker-less environment is a third case: no probe configured at all.
    unconfigured = {"LIVELENS_DB": db}

    def timed(fn, reps=5):
        samples = []
        result = None
        for _ in range(reps):
            began = time.perf_counter()
            result = fn()
            samples.append((time.perf_counter() - began) * 1000.0)
        samples.sort()
        return {"ms_median": round(samples[len(samples) // 2], 2),
                "ms_min": round(samples[0], 2), "ms_max": round(samples[-1], 2),
                "reps": reps, "result": result.get("result"),
                "reason": (result.get("reason") or "")[:100]}

    payload = {
        "harness": "scripts/load/diagnose_cost.py api",
        "command": f"flock ~/.capy/work/scalability.lock -c '.venv/bin/python "
                   f"scripts/load/diagnose_cost.py api --bootstrap {args.bootstrap} "
                   f"--dead-port {args.dead_port} --out {directory}'",
        "scope": "build_snapshot() in-process: every probe /health/snapshot performs",
        "events_in_projection": args.api_events,
        "reachable_broker": {
            "probe_broker": timed(lambda: health.probe_broker(reachable)),
            "probe_topic_bronze": timed(lambda: health.probe_topic(pipeline.BRONZE)(reachable)),
            "probe_topic_dlq": timed(
                lambda: health.probe_topic(pipeline.QUARANTINE_TOPIC, absent="grey")(reachable)),
            "probe_silver": timed(lambda: health.probe_silver(reachable)),
            "probe_gold": timed(lambda: health.probe_gold(reachable)),
            "probe_registry_unconfigured": timed(lambda: health.probe_registry(reachable)),
            "build_snapshot_total": timed(lambda: health.build_snapshot(env=reachable)),
        },
        "dead_broker": {
            "probe_broker": timed(lambda: health.probe_broker(dead), reps=3),
            "build_snapshot_total": timed(lambda: health.build_snapshot(env=dead), reps=3),
        },
        "no_broker_configured": {
            "build_snapshot_total": timed(lambda: health.build_snapshot(env=unconfigured)),
        },
        "cheap_alternative": {
            "note": "the two SQLite probes alone are what a broker-free snapshot would need",
            "probe_silver": timed(lambda: health.probe_silver(reachable)),
            "probe_gold": timed(lambda: health.probe_gold(reachable)),
        },
    }
    write(directory, "api_probe_cost.json", payload)


# ------------------------------------------------------------------ contention

def _writer(path, count, mode):
    store = silver.Silver(path)
    if mode == "wal":
        store.db.execute("PRAGMA journal_mode=WAL")
    for i in range(count):
        record = synth_events.build(i, seed="gnar76xp")
        store.consumer_heartbeat()
        store.apply(record)
        store.consumer_progress()
    store.close()


def _reader(path, seconds, out):
    env = {"LIVELENS_DB": path}
    latencies, errors, deadline = [], 0, time.time() + seconds
    while time.time() < deadline:
        began = time.perf_counter()
        try:
            if health.probe_silver(env)["result"] != "pass":
                errors += 1
        except Exception:
            errors += 1
        latencies.append((time.perf_counter() - began) * 1000)
        time.sleep(0.005)
    latencies.sort()
    out.put({"reads": len(latencies), "p50_ms": round(latencies[len(latencies) // 2], 2),
             "p95_ms": round(latencies[int(len(latencies) * 0.95)], 2),
             "max_ms": round(latencies[-1], 2), "errors": errors})


def contention(directory, args):
    cases = {}
    for mode in ("rollback", "wal"):
        path = temp_db(f"xproc-{mode}")
        silver.Silver(path).close()
        queue = mp.Queue()
        reader = mp.Process(target=_reader, args=(path, args.contention_seconds, queue))
        reader.start()
        time.sleep(0.5)
        writer = mp.Process(target=_writer, args=(path, args.contention_events, mode))
        writer.start()
        writer.join()
        reader.join()
        cases[mode] = queue.get()
        print(mode, json.dumps(cases[mode]), flush=True)
    write(directory, "read_contention.json", {
        "harness": "scripts/load/diagnose_cost.py contention",
        "command": f"flock ~/.capy/work/scalability.lock -c '.venv/bin/python "
                   f"scripts/load/diagnose_cost.py contention --out {directory}'",
        "scope": "one reader process polling probe_silver while another process writes "
                 f"{args.contention_events} events; separate processes, no shared GIL",
        "seconds": args.contention_seconds, "writer_events": args.contention_events,
        "cases": cases})


# ------------------------------------------------------------------ main

def main():
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("mode", choices=("sqlite-commits", "consumer", "kafka", "api",
                                        "contention", "flushes", "all", "_flush-child"))
    parser.add_argument("--out", default="evidence/scalability/device/diagnosis")
    parser.add_argument("--bootstrap", default="127.0.0.1:19293")
    parser.add_argument("--dead-port", default="127.0.0.1:19299")
    parser.add_argument("--events", type=int, default=300)
    parser.add_argument("--batch-events", type=int, default=600)
    parser.add_argument("--api-events", type=int, default=1000)
    parser.add_argument("--contention-events", type=int, default=400)
    parser.add_argument("--contention-seconds", type=float, default=10.0)
    parser.add_argument("--scan-rows", default="1000,5000,20000")
    parser.add_argument("--flush-events", type=int, default=50)
    args = parser.parse_args()
    args.scan_rows = [int(x) for x in args.scan_rows.split(",")]
    directory = Path(args.out)

    if args.mode in ("sqlite-commits", "all"):
        sqlite_commits(directory, args)
    if args.mode in ("consumer", "all"):
        consumer(directory, args)
    if args.mode in ("kafka", "all"):
        kafka(directory, args)
    if args.mode in ("api", "all"):
        api(directory, args)
    if args.mode in ("contention", "all"):
        contention(directory, args)
    if args.mode in ("flushes", "all"):
        flushes(directory, args)


if __name__ == "__main__":
    if len(sys.argv) > 2 and sys.argv[1] == "_flush-child":
        flush_child(int(sys.argv[2]))
    else:
        main()
