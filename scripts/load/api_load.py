#!/usr/bin/env python3
"""Track B API load generator: a read-heavy (95/5) mix against the local read-only API.

Drives ``offered_rate`` requests/second for ``duration`` seconds at a fixed
concurrency, using ``http.client`` keep-alive connections, and records per-request
status, latency and error class. It never contacts a third party; the base URL is
the local API. A cumulative summary is written as JSON, plus a per-second bucket
timeseries so throughput and error classes can be read over time.

  python scripts/load/api_load.py --base http://127.0.0.1:18010 --rate 20 \
      --duration 15 --concurrency 16 --out results.json

The mix is intentionally read-only because the product's API is read-only on the
default path; the 5% "heavy" slice exercises analytics/health probes that do the
most work.
"""

from __future__ import annotations

import argparse
import http.client
import json
import queue
import random
import statistics
import threading
import time
import urllib.parse
from datetime import datetime, timezone

READ_ROUTES = [
    ("/health/snapshot", 2),
    ("/sources", 3),
    ("/explore/tiers", 2),
    ("/explore/silver?limit=50", 8),
    ("/explore/bronze?limit=50", 8),
    ("/classification", 4),
    ("/metrics/windows", 4),
    ("/v3/data-quality", 3),
    ("/v3/lineage?limit=20", 3),
    ("/health", 4),
]
HEAVY_ROUTES = [
    ("/metrics/analytics?window_minutes=1", 1),
    ("/metrics/analytics?window_minutes=5", 1),
    ("/metrics/analytics?window_minutes=60", 1),
    ("/metrics/anomalies", 1),
    ("/explore/silver/export.csv?limit=200", 1),
]
HEAVY_SHARE = 0.05


def pick():
    pool = HEAVY_ROUTES if random.random() < HEAVY_SHARE else READ_ROUTES
    total = sum(w for _, w in pool)
    r = random.uniform(0, total)
    acc = 0.0
    for path, w in pool:
        acc += w
        if r <= acc:
            return path
    return pool[-1][0]


def now_iso():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://127.0.0.1:18010")
    ap.add_argument("--rate", type=float, required=True)
    ap.add_argument("--duration", type=float, default=15.0)
    ap.add_argument("--concurrency", type=int, default=8)
    ap.add_argument("--timeout", type=float, default=30.0)
    ap.add_argument("--tag", default="")
    ap.add_argument("--out", required=True)
    ap.add_argument("--label", default="")
    args = ap.parse_args()

    u = urllib.parse.urlsplit(args.base)
    host, port = u.hostname, u.port or 80

    jobs: queue.Queue = queue.Queue()
    results = []
    lock = threading.Lock()
    started = time.time()
    slots = max(1, int(round(args.rate * args.duration)))
    interval = 1.0 / args.rate
    for k in range(slots):
        jobs.put(started + k * interval)

    def worker():
        conn = http.client.HTTPConnection(host, port, timeout=args.timeout)
        while True:
            try:
                scheduled = jobs.get_nowait()
            except queue.Empty:
                return
            delay = scheduled - time.time()
            if delay > 0:
                time.sleep(delay)
            path = pick()
            start = time.time()
            status, err, size = None, None, 0
            try:
                conn.request("GET", path, headers={"Connection": "keep-alive"})
                resp = conn.getresponse()
                body = resp.read()
                status, size = resp.status, len(body)
            except Exception as exc:  # noqa: BLE001 - classify, don't crash the harness
                err = type(exc).__name__
                try:
                    conn.close()
                except Exception:
                    pass
                conn = http.client.HTTPConnection(host, port, timeout=args.timeout)
            with lock:
                results.append((start, (time.time() - start) * 1000.0, status, err, path, size))

    threads = [threading.Thread(target=worker, daemon=True) for _ in range(args.concurrency)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    elapsed = time.time() - started
    # buckets
    buckets = {}
    for start, lat, status, err, path, size in results:
        sec = int(start - started)
        b = buckets.setdefault(sec, {"offered": 0, "ok": 0, "r429": 0, "r503": 0, "other": 0,
                                     "errors": 0, "lat": []})
        b["offered"] += 1
        b["lat"].append(lat)
        if err:
            b["errors"] += 1
        elif status == 200:
            b["ok"] += 1
        elif status == 429:
            b["r429"] += 1
        elif status == 503:
            b["r503"] += 1
        else:
            b["other"] += 1
    ts = []
    for sec in sorted(buckets):
        b = buckets[sec]
        ts.append({"second": sec, "offered": b["offered"], "ok": b["ok"], "r429": b["r429"],
                   "r503": b["r503"], "other": b["other"], "errors": b["errors"],
                   "p50": round(statistics.median(b["lat"]), 1),
                   "p95": round(sorted(b["lat"])[min(len(b["lat"]) - 1, int(0.95 * len(b["lat"])))], 1)})

    ok_lat = sorted(lat for _s, lat, st, err, _p, _z in results if err is None and st == 200)
    total = len(results)
    ok_count = sum(1 for r in results if r[3] is None and r[2] == 200)
    status_counts = {}
    for r in results:
        key = r[3] if r[3] else str(r[2])
        status_counts[key] = status_counts.get(key, 0) + 1

    def pct(vals, p):
        if not vals:
            return None
        return round(vals[min(len(vals) - 1, int(round((p / 100.0) * (len(vals) - 1))))], 1)

    summary = {
        "track": "B", "synthetic_client": True, "label": args.label, "generated_at": now_iso(),
        "base": args.base, "offered_rate": args.rate, "duration_s": args.duration,
        "concurrency": args.concurrency, "elapsed_s": round(elapsed, 2),
        "requests_attempted": total, "requests_ok": ok_count,
        "success_rate": round(ok_count / total, 4) if total else None,
        "achieved_ok_per_sec": round(ok_count / elapsed, 2) if elapsed else None,
        "offered_per_sec": round(total / elapsed, 2) if elapsed else None,
        "status_counts": status_counts,
        "latency_ms_ok": {"p50": pct(ok_lat, 50), "p95": pct(ok_lat, 95), "p99": pct(ok_lat, 99),
                          "max": round(ok_lat[-1], 1) if ok_lat else None, "n": len(ok_lat)},
        "per_second": ts,
    }
    with open(args.out, "w") as fh:
        json.dump(summary, fh, indent=2)
    print(json.dumps({k: summary[k] for k in (
        "label", "offered_rate", "offered_per_sec", "achieved_ok_per_sec", "success_rate",
        "status_counts", "latency_ms_ok")}))


if __name__ == "__main__":
    main()
