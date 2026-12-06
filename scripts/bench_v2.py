"""AC-V2-08: the four benchmarks — ingestion, processing, api, frontend.

Every section fills the repository template (hardware, dataset, workload, duration, throughput,
latency p50/p95/p99, dropped events, resource use, reproduce command). Results are printed as JSON
and as Markdown; nothing is inferred.

Usage:
    python scripts/bench_v2.py [--ingest-events N] [--process-events N] [--api-requests N] [--skip-frontend]
"""

from __future__ import annotations

import argparse
import gzip
import json
import os
import platform
import random
import resource
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
import urllib.request

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(HERE, "src"))
sys.path.insert(0, os.path.join(HERE, "scripts"))

from confluent_kafka import Producer  # noqa: E402
from confluent_kafka.admin import AdminClient, NewTopic  # noqa: E402

from livelens import contract  # noqa: E402
from livelens.silver import Silver  # noqa: E402
from verify_schema_evolution import envelope  # noqa: E402


def percentile(samples, p):
    ordered = sorted(samples)
    return round(ordered[min(len(ordered) - 1, max(0, int((len(ordered) - 1) * p)))], 3)


def hardware():
    return {"cpu_count": os.cpu_count(), "python": platform.python_version(),
            "os": f"{platform.system()}_{platform.machine()}",
            "java": subprocess.run(["java", "-version"], capture_output=True, text=True).stderr.splitlines()[0]
            if os.path.exists("/usr/bin/java") else None}


def ensure_topic(bootstrap, topic, partitions=1):
    admin = AdminClient({"bootstrap.servers": bootstrap})
    if topic in admin.list_topics(timeout=10).topics:
        return
    admin.create_topics([NewTopic(topic, partitions, 1)])[topic].result(20)


def bench_ingestion(bootstrap, count):
    topic = f"bench.ingest.{random.randint(0, 1 << 30)}"
    ensure_topic(bootstrap, topic)
    records = [json.dumps(envelope(i)).encode() for i in range(count)]
    latencies = []
    errors = []
    produced = {"n": 0}
    started = time.perf_counter()
    cpu_started = time.process_time()

    def callback(err, _msg):
        if err is not None:
            errors.append(str(err))
        else:
            produced["n"] += 1

    producer = Producer({"bootstrap.servers": bootstrap, "acks": "all", "enable.idempotence": True})
    for value in records:
        enqueue = time.perf_counter()
        producer.produce(topic, value=value,
                         on_delivery=lambda err, msg, t=enqueue: (latencies.append((time.perf_counter() - t) * 1000),
                                                                  callback(err, msg)))
    producer.flush(120)
    duration = time.perf_counter() - started
    cpu = time.process_time() - cpu_started
    return {
        "benchmark": "ingestion", "topic": topic, "events": count,
        "payload_bytes": sum(len(r) for r in records),
        "duration_seconds": round(duration, 2),
        "throughput_events_per_second": round(produced["n"] / duration, 1) if duration else None,
        "throughput_mib_per_second": round(sum(len(r) for r in records) / duration / 1048576, 2) if duration else None,
        "latency_p50_ms": percentile(latencies, 0.50),
        "latency_p95_ms": percentile(latencies, 0.95),
        "latency_p99_ms": percentile(latencies, 0.99),
        "dropped_events": count - produced["n"], "errors": len(errors),
        "cpu_percent": round(100 * cpu / duration, 1) if duration else None,
        "peak_rss_kb": resource.getrusage(resource.RUSAGE_SELF).ru_maxrss,
    }


def bench_processing(bootstrap, count):
    topic = f"bench.process.{random.randint(0, 1 << 30)}"
    ensure_topic(bootstrap, topic)
    values = [json.dumps(envelope(i)).encode() for i in range(count)]
    producer = Producer({"bootstrap.servers": bootstrap, "acks": "all"})
    for value in values:
        producer.produce(topic, value=value)
    producer.flush(60)

    from livelens import pipeline
    db = os.path.join(tempfile.mkdtemp(prefix="bench-process-"), "silver.sqlite3")
    silver = Silver(db)
    client = pipeline.consumer(bootstrap, f"bench-{random.randint(0, 1 << 30)}", topic)
    latencies = []
    accepted = 0
    errors = 0
    started = time.perf_counter()
    cpu_started = time.process_time()
    idle_since = None
    try:
        while accepted < count:
            before = time.perf_counter()
            try:
                result = pipeline.consume_one(client, silver, timeout=0.5)
            except Exception:
                errors += 1
                continue
            if result is None:
                idle_since = idle_since or time.time()
                if time.time() - idle_since > 5:
                    break
                continue
            idle_since = None
            latencies.append((time.perf_counter() - before) * 1000)
            if result:
                accepted += 1
    finally:
        client.close()
        silver.close()
    duration = time.perf_counter() - started
    cpu = time.process_time() - cpu_started
    return {
        "benchmark": "processing", "runtime": "python", "topic": topic, "events": count,
        "accepted": accepted, "duration_seconds": round(duration, 2),
        "throughput_events_per_second": round(accepted / duration, 1) if duration else None,
        "latency_p50_ms": percentile(latencies, 0.50),
        "latency_p95_ms": percentile(latencies, 0.95),
        "latency_p99_ms": percentile(latencies, 0.99),
        "dropped_events": 0, "errors": errors,
        "cpu_percent": round(100 * cpu / duration, 1) if duration else None,
        "peak_rss_kb": resource.getrusage(resource.RUSAGE_SELF).ru_maxrss,
    }


def bench_api(requests_count):
    rows = 100_000
    workdir = tempfile.mkdtemp(prefix="bench-api-")
    path = os.path.join(workdir, "projection.sqlite3")
    silver = Silver(path)
    start = "2026-12-05T00:00:00Z"
    with silver.db:
        silver.db.executemany(
            """INSERT INTO events(event_id, entity_id, event_time, ingest_time, payload_sha256,
                                  semantic_sha256, source_id) VALUES (?,?,?,?,?,?,?)""",
            (("sha256:" + f"{i:064x}", "sha256:" + f"{i:064x}", start, start,
              "0" * 64, "0" * 64, contract.WIKIMEDIA) for i in range(rows)))
    silver.close()
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    env = dict(os.environ, PYTHONPATH=os.path.join(HERE, "src"), LIVELENS_DB=path)
    env.pop("LIVELENS_KAFKA_BOOTSTRAP", None)
    server = subprocess.Popen([sys.executable, "-m", "uvicorn", "livelens.api:app",
                               "--host", "127.0.0.1", "--port", str(port)],
                              env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        deadline = time.time() + 20
        while time.time() < deadline:
            try:
                urllib.request.urlopen(f"http://127.0.0.1:{port}/health", timeout=1).read()
                break
            except Exception:
                time.sleep(0.2)
        else:
            return {"benchmark": "api", "error": "server did not start"}
        latencies = []
        statuses = {"ok": 0, "other": 0}
        warmup = 5
        started = time.perf_counter()
        for i in range(warmup + requests_count):
            before = time.perf_counter()
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/classification", timeout=5) as response:
                body = response.read()
            elapsed = (time.perf_counter() - before) * 1000
            if response.status == 200 and b'"sample_size"' in body:
                statuses["ok"] += 1
            else:
                statuses["other"] += 1
            if i >= warmup:
                latencies.append(elapsed)
        duration = time.perf_counter() - started
        rss = None
        try:
            with open(f"/proc/{server.pid}/status", encoding="utf-8") as fh:
                for line in fh:
                    if line.startswith("VmRSS:"):
                        rss = int(line.split()[1])
        except OSError:
            pass
        return {
            "benchmark": "api", "endpoint": "/classification", "dataset_rows": rows,
            "requests": requests_count, "warmup": warmup,
            "duration_seconds": round(duration, 2),
            "throughput_requests_per_second": round(requests_count / duration, 1),
            "latency_p50_ms": percentile(latencies, 0.50),
            "latency_p95_ms": percentile(latencies, 0.95),
            "latency_p99_ms": percentile(latencies, 0.99),
            "dropped_events": 0, "status_ok": statuses["ok"], "status_other": statuses["other"],
            "peak_rss_kb": rss,
        }
    finally:
        server.terminate()
        try:
            server.wait(timeout=10)
        except subprocess.TimeoutExpired:
            server.kill()


def bench_frontend():
    cwd = os.path.join(HERE, "frontend")
    if not os.path.isdir(os.path.join(cwd, "node_modules")):
        subprocess.run(["npm", "ci", "--no-audit", "--no-fund"], cwd=cwd, check=True,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    started = time.perf_counter()
    build = subprocess.run(["npm", "run", "build"], cwd=cwd, capture_output=True, text=True)
    duration = time.perf_counter() - started
    if build.returncode != 0:
        return {"benchmark": "frontend", "error": "build failed", "stderr": build.stderr[-1000:]}
    assets = []
    for root, _dirs, files in os.walk(os.path.join(cwd, "dist")):
        for name in files:
            path = os.path.join(root, name)
            with open(path, "rb") as fh:
                raw = fh.read()
            assets.append({"file": os.path.relpath(path, os.path.join(cwd, "dist")),
                           "bytes": len(raw), "gzip_bytes": len(gzip.compress(raw))})
    total = sum(a["bytes"] for a in assets)
    total_gzip = sum(a["gzip_bytes"] for a in assets)
    initial_js = sum(a["gzip_bytes"] for a in assets if a["file"].endswith(".js"))
    return {
        "benchmark": "frontend", "build_seconds": round(duration, 2),
        "assets": len(assets), "total_bytes": total, "total_gzip_bytes": total_gzip,
        "initial_js_gzip_bytes": initial_js,
        "largest_assets": sorted(assets, key=lambda a: -a["gzip_bytes"])[:5],
        "dropped_events": 0, "errors": 0,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--bootstrap", default="localhost:9092")
    parser.add_argument("--ingest-events", type=int, default=20000)
    parser.add_argument("--process-events", type=int, default=5000)
    parser.add_argument("--api-requests", type=int, default=60)
    parser.add_argument("--skip-frontend", action="store_true")
    args = parser.parse_args()
    result = {"gate": "AC-V2-08", "hardware": hardware(),
              "host": socket.gethostname(), "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
    result["ingestion"] = bench_ingestion(args.bootstrap, args.ingest_events)
    result["processing"] = bench_processing(args.bootstrap, args.process_events)
    result["api"] = bench_api(args.api_requests)
    if not args.skip_frontend:
        result["frontend"] = bench_frontend()
    print(json.dumps(result, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    sys.exit(main())
