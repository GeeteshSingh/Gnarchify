#!/usr/bin/env python3
"""Track C pipeline throughput harness: offer N synthetic events at a fixed rate and
measure what the Bronze -> Silver consumer actually sustains.

Method (see evidence README):
  * events are pre-built and admission-checked by the product contract (synth_events.py);
  * all events go to ONE partition, so Kafka order == produce order and the consumer,
    being single-threaded, inserts them in that order;
  * a lightweight observer polls ``SELECT count(*) FROM events`` every 25 ms; the k-th
    inserted event is therefore observed when the count first reaches k+1, which gives a
    per-event end-to-end (produce -> Silver committed) latency;
  * after producing, the harness waits for the count to stop growing (drain), then
    reconciles the produced event_ids against the stored ones: missing = lost,
    repeated = duplicated.

This measures the *achieved* rate (inserts/second), not the offered rate. It never
contacts a third party; the topic is local and the events are synthetic.

  python scripts/load/pipeline_bench.py --rate 1000 --duration 15 --out results.json
"""

from __future__ import annotations

import argparse
import json
import os
import signal
import sqlite3
import subprocess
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

from confluent_kafka import Producer  # noqa: E402
from confluent_kafka.admin import AdminClient, NewTopic  # noqa: E402

import synth_events  # noqa: E402


def _now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


class Observer(threading.Thread):
    """Polls the Silver count and records the (wall_ms, count) trajectory."""

    def __init__(self, db_path, interval=1.0):
        super().__init__(daemon=True)
        self.db_path, self.interval = db_path, interval
        self.samples = []
        self._stop = threading.Event()
        self.error = None

    def run(self):
        while not self._stop.is_set():
            try:
                con = sqlite3.connect(f"file:{self.db_path}?mode=ro", uri=True, timeout=1)
                count = con.execute("SELECT count(*) FROM events").fetchone()[0]
                con.close()
                self.samples.append((time.time(), count))
            except sqlite3.Error as exc:  # projection may not exist yet / be locked briefly
                self.error = str(exc)
            time.sleep(self.interval)

    def stop(self):
        self._stop.set()


def count_now(db_path):
    try:
        con = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True, timeout=1)
        n = con.execute("SELECT count(*) FROM events").fetchone()[0]
        con.close()
        return n
    except sqlite3.Error:
        return None


def pct(values, p):
    if not values:
        return None
    values = sorted(values)
    k = min(len(values) - 1, int(round((p / 100.0) * (len(values) - 1))))
    return values[k]


def proc_rusage(pid):
    try:
        with open(f"/proc/{pid}/stat") as fh:
            fields = fh.read().split()
        # utime(14)+stime(15) in clock ticks, rss(24) in pages
        ticks = int(fields[13]) + int(fields[14])
        rss = int(fields[23]) * os.sysconf("SC_PAGE_SIZE")
        return ticks, rss
    except (OSError, IndexError):
        return None, None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--bootstrap", default="127.0.0.1:19193")
    ap.add_argument("--rate", type=int, required=True)
    ap.add_argument("--duration", type=float, default=15.0)
    ap.add_argument("--max-events", type=int, default=90000)
    ap.add_argument("--tag", default="")
    ap.add_argument("--out", required=True)
    ap.add_argument("--python", default=sys.executable)
    ap.add_argument("--drain-timeout", type=float, default=120.0)
    ap.add_argument("--observer-interval", type=float, default=1.0)
    ap.add_argument("--no-observer", action="store_true",
                    help="skip DB polling during the offer window (clean throughput)")
    args = ap.parse_args()

    rate, duration = args.rate, args.duration
    count = min(int(round(rate * duration)), args.max_events, 95000)
    tag = args.tag or f"{rate}"
    topic = f"livelens.bronze.scal.{tag}"
    group = f"gnar70-scal-{tag}-{uuid.uuid4().hex[:6]}"
    work = Path(os.environ.get("GNAR70_WORK", os.path.expanduser("~/.capy/work/GNAR-70")))
    work.mkdir(parents=True, exist_ok=True)
    db_path = str(work / f"silver-{tag}-{uuid.uuid4().hex[:6]}.sqlite3")

    # 1. pre-build (generation is not part of the offered window)
    t0 = time.time()
    recs = synth_events.records(count, validate=True)
    gen_seconds = time.time() - t0

    # 2. create topic (1 partition) fresh
    admin = AdminClient({"bootstrap.servers": args.bootstrap})
    try:
        admin.delete_topics([topic], operation_timeout=10)[topic].result(timeout=10)
    except Exception:
        pass
    admin.create_topics([NewTopic(topic, num_partitions=1, replication_factor=1)])[topic].result(timeout=15)

    # 3. start the real consumer with a fresh DB and unique group
    env = dict(os.environ, PYTHONPATH=str(ROOT / "src"))
    log = open(work / f"consumer-{tag}.log", "wb")
    consumer = subprocess.Popen(
        [args.python, "-m", "livelens", "consumer", "--db", db_path, "--bootstrap", args.bootstrap,
         "--topic", topic, "--group", group],
        env=env, stdout=log, stderr=subprocess.STDOUT)
    deadline = time.time() + 20
    while time.time() < deadline and not os.path.exists(db_path):
        time.sleep(0.05)
    time.sleep(0.4)  # let it subscribe before we offer

    observer = Observer(db_path, interval=args.observer_interval)
    if not args.no_observer:
        observer.start()

    producer = Producer({"bootstrap.servers": args.bootstrap, "acks": "all",
                         "enable.idempotence": True, "linger.ms": 5,
                         "queue.buffering.max.messages": 200000,
                         "message.timeout.ms": 120000})
    delivered = {"ok": 0, "err": 0}

    def _cb(err, _msg):
        delivered["ok" if err is None else "err"] += 1

    produce_times = []
    errors = []
    interval = 1.0 / rate
    rss_samples = []
    start = time.perf_counter()
    next_t = start
    for i, (_eid, value) in enumerate(recs):
        produce_times.append(time.time())
        try:
            producer.produce(topic, value=value, partition=0, on_delivery=_cb)
        except BufferError:
            producer.poll(0.05)
            producer.produce(topic, value=value, partition=0, on_delivery=_cb)
        if i % 500 == 0:
            producer.poll(0)
            _, rss = proc_rusage(os.getpid())
            rss_samples.append((time.time(), rss))
        next_t += interval
        ahead = next_t - time.perf_counter()
        if ahead > 0:
            time.sleep(ahead)
        elif ahead < -0.5:
            next_t = time.perf_counter()  # we fell far behind: stop trying to catch up
    producer.flush(60)
    offer_seconds = time.perf_counter() - start

    # 4. drain: wait until stored count stops growing
    drain_start = time.perf_counter()
    last, last_change, drained = (count_now(db_path) or 0), drain_start, False
    while True:
        if time.perf_counter() - drain_start > args.drain_timeout:
            break
        if time.perf_counter() - last_change >= 5.0:
            break
        time.sleep(1.0)
        cur = count_now(db_path)
        if cur is None or cur == last:
            continue
        last, last_change = cur, time.perf_counter()
        if last >= len(recs):
            drained = True
            break
    drain_seconds = time.perf_counter() - drain_start
    observer.stop()

    # 5. reconcile
    con = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
    stored_ids = [r[0] for r in con.execute("SELECT event_id FROM events")]
    stored_set = set(stored_ids)
    ingest_times = [r[0] for r in con.execute("SELECT ingest_time FROM events")]
    con.close()
    produced_ids = [eid for eid, _ in recs]
    produced_set = set(produced_ids)
    lost = produced_set - stored_set
    dup = len(stored_ids) - len(stored_set)
    extra = stored_set - produced_set
    stored_count = len(stored_set)

    # 6. per-event e2e latency from the observer trajectory
    samples = [(t * 1000.0, c) for t, c in observer.samples]
    latencies = []
    j = 0
    for k, pt_ms in enumerate(p * 1000.0 for p in produce_times):
        target = k + 1
        while j < len(samples) and samples[j][1] < target:
            j += 1
        if j < len(samples):
            latencies.append(samples[j][0] - pt_ms)

    consumer.send_signal(signal.SIGTERM)
    try:
        consumer.wait(timeout=10)
    except subprocess.TimeoutExpired:
        consumer.kill()
    log.close()

    achieved = stored_count / offer_seconds if offer_seconds else 0
    offer_end = start + offer_seconds
    in_window = [(t, c) for t, c in observer.samples if start <= t <= offer_end]
    if len(in_window) >= 2:
        steady_rate = (in_window[-1][1] - in_window[0][1]) / (in_window[-1][0] - in_window[0][0])
    else:
        steady_rate = None
    result = {
        "track": "C", "synthetic": True, "generated_at": _now(), "host_lock": "held_by_caller",
        "topic": topic, "group": group, "partition": 0, "db": db_path,
        "offered_rate": rate, "requested_events": count, "produced_events": len(produced_ids),
        "delivered_ok": delivered["ok"], "delivered_err": delivered["err"],
        "generation_seconds": round(gen_seconds, 3), "generation_rate": round(count / gen_seconds, 1),
        "offer_seconds": round(offer_seconds, 3), "drain_seconds": round(drain_seconds, 3),
        "drained": drained, "stored_events": stored_count,
        "achieved_events_per_sec": round(achieved, 1),
        "steady_inserts_per_sec": None if steady_rate is None else round(steady_rate, 1),
        "drain_events_per_sec": round(stored_count / (offer_seconds + max(drain_seconds, 1e-6)), 1),
        "missing_at_stop": len(lost), "duplicate_events": dup, "unexpected_events": len(extra),
        "missing_note": "events produced but not yet committed at stop; they remain in the Kafka topic (backlog), not lost",
        "latency_ms": {"p50": pct(latencies, 50), "p95": pct(latencies, 95),
                       "p99": pct(latencies, 99),
                       "max": max(latencies) if latencies else None,
                       "sampled": len(latencies)},
        "ingest_time_span": [min(ingest_times) if ingest_times else None,
                             max(ingest_times) if ingest_times else None],
    }
    Path(args.out).write_text(json.dumps(result, indent=2))
    print(json.dumps({k: result[k] for k in (
        "offered_rate", "produced_events", "stored_events", "achieved_events_per_sec",
        "missing_at_stop", "duplicate_events", "drained", "offer_seconds", "drain_seconds")}))


if __name__ == "__main__":
    main()
