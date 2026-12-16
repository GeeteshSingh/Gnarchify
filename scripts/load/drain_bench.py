#!/usr/bin/env python3
"""Clean consumer-capacity measurement: preload a topic with N synthetic events,
then time how fast the real Silver consumer drains it with no producer competing.

Polling the SQLite projection slows the single writer, so the count is sampled only
every ``--poll`` seconds (default 3) and the drain rate is N / wall-time-to-complete.
This isolates the consumer's maximum sustained insert rate from producer pressure.

  python scripts/load/drain_bench.py --count 20000 --out results.json
"""

from __future__ import annotations

import argparse
import json
import os
import signal
import sqlite3
import subprocess
import sys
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


def count(db):
    try:
        con = sqlite3.connect(f"file:{db}?mode=ro", uri=True, timeout=2)
        n = con.execute("SELECT count(*) FROM events").fetchone()[0]
        con.close()
        return n
    except sqlite3.Error:
        return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--bootstrap", default="127.0.0.1:19193")
    ap.add_argument("--count", type=int, default=20000)
    ap.add_argument("--tag", default="")
    ap.add_argument("--poll", type=float, default=3.0)
    ap.add_argument("--max-wait", type=float, default=300.0)
    ap.add_argument("--out", required=True)
    ap.add_argument("--python", default=sys.executable)
    args = ap.parse_args()
    if args.count > 95000:
        raise SystemExit("count must stay under Silver capacity (100k)")
    tag = args.tag or str(args.count)
    topic = f"livelens.bronze.drain.{tag}"
    group = f"gnar70-drain-{tag}-{uuid.uuid4().hex[:6]}"
    work = Path(os.path.expanduser("~/.capy/work/GNAR-70"))
    db = str(work / f"drain-{tag}-{uuid.uuid4().hex[:6]}.sqlite3")

    t0 = time.time()
    recs = synth_events.records(args.count, seed=f"drain{tag}")
    gen_s = time.time() - t0

    admin = AdminClient({"bootstrap.servers": args.bootstrap})
    try:
        admin.delete_topics([topic], operation_timeout=10)[topic].result(timeout=10)
    except Exception:
        pass
    admin.create_topics([NewTopic(topic, num_partitions=1, replication_factor=1)])[topic].result(timeout=15)

    prod = Producer({"bootstrap.servers": args.bootstrap, "acks": "all", "enable.idempotence": True,
                     "linger.ms": 5, "queue.buffering.max.messages": 300000})
    pt0 = time.time()
    for _eid, value in recs:
        prod.produce(topic, value=value, partition=0)
        prod.poll(0)
    prod.flush(120)
    preload_s = time.time() - pt0

    env = dict(os.environ, PYTHONPATH=str(ROOT / "src"))
    log = open(work / f"drain-consumer-{tag}.log", "wb")
    cons = subprocess.Popen([args.python, "-m", "livelens", "consumer", "--db", db,
                             "--bootstrap", args.bootstrap, "--topic", topic, "--group", group],
                            env=env, stdout=log, stderr=subprocess.STDOUT)
    deadline = time.time() + 20
    while time.time() < deadline and not os.path.exists(db):
        time.sleep(0.05)
    start = time.time()
    load_start = open("/proc/loadavg").read().split()[:3]
    traj = []
    last, last_change = 0, start
    done = False
    while time.time() - start < args.max_wait:
        time.sleep(args.poll)
        n = count(db)
        now = time.time()
        if n is None:
            continue
        traj.append({"t": round(now - start, 1), "stored": n})
        if n != last:
            last, last_change = n, now
        if n >= args.count:
            done = True
            break
        if now - last_change > 15 and n > 0:
            break
    elapsed = time.time() - start
    cons.send_signal(signal.SIGTERM)
    try:
        cons.wait(timeout=10)
    except subprocess.TimeoutExpired:
        cons.kill()
    log.close()
    final = count(db) or last
    result = {
        "track": "C", "mode": "preload_drain", "synthetic": True,
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
        "topic": topic, "group": group, "db": db, "count": args.count,
        "loadavg_before_drain": load_start,
        "generation_seconds": round(gen_s, 2), "generation_rate": round(args.count / gen_s, 1),
        "preload_seconds": round(preload_s, 2), "preload_rate": round(args.count / preload_s, 1),
        "drain_seconds": round(elapsed, 1), "stored": final, "completed": done,
        "sustained_inserts_per_sec": round(final / elapsed, 1) if elapsed else None,
        "loadavg_start": open("/proc/loadavg").read().split()[:3],
        "loadavg_end": open("/proc/loadavg").read().split()[:3],
        "trajectory": traj,
    }
    Path(args.out).write_text(json.dumps(result, indent=2))
    print(json.dumps({k: result[k] for k in ("count", "stored", "drain_seconds",
                                             "sustained_inserts_per_sec", "preload_rate", "completed")}))


if __name__ == "__main__":
    main()
