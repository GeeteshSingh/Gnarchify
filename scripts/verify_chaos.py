"""AC-V2-07 chaos scenarios with measured recovery.

Scenarios (each can run alone with --scenario):
  broker-restart  a dedicated single-node Kafka container is stopped and started; time from
                  restart request to the consumer's next committed message is measured
  poison          malformed values are interleaved with valid ones; the consumer must quarantine
                  each poison value with a reason code and keep consuming
  burst           10x the baseline batch is published at once; time to drain to zero lag measured
  upstream-outage a local SSE endpoint answers 503 for a window, then serves one valid frame; the
                  adapter must retry and recover
  disk-full       a child writer runs under RLIMIT_FSIZE to force a storage write failure (no root
                  is available for a tmpfs mount on this device); error visibility and recovery are
                  measured

Only what each run printed is stored; nothing is inferred. Docker and the local broker are used;
no paid resource.
"""

from __future__ import annotations

import argparse
import json
import os
import socket
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from confluent_kafka import Producer
from confluent_kafka.admin import AdminClient, NewTopic

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(HERE, "src"))

from livelens import contract, pipeline  # noqa: E402
from livelens.silver import Silver  # noqa: E402

IMAGE = "apache/kafka:4.4.0"


def ensure_topic(bootstrap, topic, partitions=1):
    admin = AdminClient({"bootstrap.servers": bootstrap})
    if topic in admin.list_topics(timeout=10).topics:
        return
    admin.create_topics([NewTopic(topic, partitions, 1)])[topic].result(20)


def produce_bytes(bootstrap, topic, values):
    producer = Producer({"bootstrap.servers": bootstrap, "acks": "all"})
    for value in values:
        producer.produce(topic, value=value)
    producer.flush(30)


def valid_record(index):
    from verify_schema_evolution import envelope
    return json.dumps(envelope(index)).encode()


class Consumer:
    """Run the real Python consumer loop in a thread and count committed messages."""

    def __init__(self, bootstrap, topic, db):
        self.bootstrap = bootstrap
        self.topic = topic
        self.db_path = db
        self.stop = threading.Event()
        self.count = 0
        self.last_at = None
        self.errors = []
        self.thread = threading.Thread(target=self._run, daemon=True)

    def _run(self):
        client = pipeline.consumer(self.bootstrap, f"chaos-{uuid.uuid4().hex}", self.topic)
        silver = Silver(self.db_path)
        try:
            while not self.stop.is_set():
                try:
                    if pipeline.consume_one(client, silver, timeout=0.3):
                        self.count += 1
                        self.last_at = time.time()
                except Exception as exc:  # surfaced, never swallowed silently
                    self.errors.append(str(exc)[:200])
                    time.sleep(0.2)
        finally:
            client.close()
            silver.close()

    def start(self):
        self.thread.start()
        return self

    def close(self):
        self.stop.set()
        self.thread.join(timeout=10)


def scenario_broker_restart():
    name = f"gnar21-chaos-{uuid.uuid4().hex[:8]}"
    bootstrap = "127.0.0.1:9192"
    env = [
        "-e", "KAFKA_NODE_ID=1", "-e", "KAFKA_PROCESS_ROLES=broker,controller",
        "-e", "KAFKA_LISTENERS=PLAINTEXT://0.0.0.0:9092,CONTROLLER://0.0.0.0:9093",
        "-e", f"KAFKA_ADVERTISED_LISTENERS=PLAINTEXT://{bootstrap}",
        "-e", "KAFKA_CONTROLLER_LISTENER_NAMES=CONTROLLER",
        "-e", "KAFKA_LISTENER_SECURITY_PROTOCOL_MAP=CONTROLLER:PLAINTEXT,PLAINTEXT:PLAINTEXT",
        "-e", "KAFKA_CONTROLLER_QUORUM_VOTERS=1@127.0.0.1:9093",
        "-e", "KAFKA_OFFSETS_TOPIC_REPLICATION_FACTOR=1",
        "-e", "KAFKA_TRANSACTION_STATE_LOG_REPLICATION_FACTOR=1",
        "-e", "KAFKA_TRANSACTION_STATE_LOG_MIN_ISR=1",
        "-e", "KAFKA_GROUP_INITIAL_REBALANCE_DELAY_MS=0",
        "-e", "KAFKA_AUTO_CREATE_TOPICS_ENABLE=true",
        "-e", "KAFKA_LOG_DIRS=/tmp/kraft-combined-logs",
        "-e", "KAFKA_HEAP_OPTS=-Xms256m -Xmx512m",
    ]
    container = None
    try:
        subprocess.run(["docker", "rm", "-f", name], capture_output=True)
        start = subprocess.run(["docker", "run", "-d", "--name", name,
                                "-p", "127.0.0.1:9192:9092", *env, IMAGE],
                               capture_output=True, text=True)
        if start.returncode != 0:
            return {"scenario": "broker-restart", "error": start.stderr[-500:]}
        container = name
        deadline = time.time() + 60
        while time.time() < deadline:
            try:
                AdminClient({"bootstrap.servers": bootstrap}).list_topics(timeout=3)
                break
            except Exception:
                time.sleep(1)
        else:
            return {"scenario": "broker-restart", "error": "chaos broker did not start"}
        topic = f"chaos.broker.{uuid.uuid4().hex[:8]}"
        ensure_topic(bootstrap, topic)
        db = os.path.join(tempfile.mkdtemp(prefix="chaos-broker-"), "s.sqlite3")
        consumer = Consumer(bootstrap, topic, db).start()
        produce_bytes(bootstrap, topic, [valid_record(i) for i in range(200)])
        deadline = time.time() + 30
        while consumer.count < 200 and time.time() < deadline:
            time.sleep(0.2)
        before = consumer.count
        restart_started = time.time()
        restart = subprocess.run(["docker", "restart", name], capture_output=True, text=True)
        produced = {time.time(): 0}
        produce_bytes(bootstrap, topic, [valid_record(1000 + i) for i in range(50)])
        deadline = time.time() + 120
        while consumer.count < 250 and time.time() < deadline:
            time.sleep(0.1)
        recovered = consumer.count >= 250
        return {
            "scenario": "broker-restart",
            "broker": "dedicated container on 127.0.0.1:9192",
            "restart_command_seconds": round(time.time() - restart_started, 2),
            "consumed_before_restart": before,
            "consumed_total": consumer.count,
            "recovered": recovered,
            "recovery_seconds": round(time.time() - restart_started, 2),
            "errors_surfaced": consumer.errors[:5],
        }
    finally:
        if container:
            subprocess.run(["docker", "rm", "-f", name], capture_output=True)


def scenario_poison(bootstrap):
    topic = f"chaos.poison.{uuid.uuid4().hex[:8]}"
    ensure_topic(bootstrap, topic)
    db = os.path.join(tempfile.mkdtemp(prefix="chaos-poison-"), "s.sqlite3")
    consumer = Consumer(bootstrap, topic, db).start()
    poison = [b"{not json", b"\x00\x01binary", b'{"schema_version":"nope"}'] * 10
    values = []
    for i in range(30):
        values.append(poison[i % len(poison)])
        values.append(valid_record(i))
    started = time.time()
    produce_bytes(bootstrap, topic, values)
    deadline = time.time() + 60
    while consumer.count < 30 and time.time() < deadline:
        time.sleep(0.1)
    time.sleep(1)
    consumer.close()
    import sqlite3
    with sqlite3.connect(consumer.db_path) as db:
        quarantined = db.execute("SELECT reason, count(*) FROM quarantine GROUP BY reason").fetchall()
    result = {
        "scenario": "poison",
        "poison_values": len(poison) * 10,
        "valid_values": 30,
        "consumed_valid": consumer.count,
        "quarantined": {reason: count for reason, count in quarantined},
        "quarantined_total": sum(count for _, count in quarantined),
        "recovered": consumer.count == 30,
        "recovery_seconds": round(time.time() - started, 2),
        "errors_surfaced": consumer.errors[:5],
    }
    return result


def scenario_burst(bootstrap):
    topic = f"chaos.burst.{uuid.uuid4().hex[:8]}"
    ensure_topic(bootstrap, topic)
    db = os.path.join(tempfile.mkdtemp(prefix="chaos-burst-"), "s.sqlite3")
    consumer = Consumer(bootstrap, topic, db).start()
    baseline = [valid_record(i) for i in range(100)]
    t0 = time.time()
    produce_bytes(bootstrap, topic, baseline)
    while consumer.count < 100 and time.time() - t0 < 60:
        time.sleep(0.05)
    baseline_seconds = time.time() - t0
    time.sleep(1)
    burst = [valid_record(500 + i) for i in range(1000)]
    t1 = time.time()
    produce_bytes(bootstrap, topic, burst)
    target = consumer.count + 1000
    while consumer.count < target and time.time() - t1 < 120:
        time.sleep(0.05)
    burst_seconds = time.time() - t1
    result = {
        "scenario": "burst",
        "baseline_events": 100, "baseline_drain_seconds": round(baseline_seconds, 2),
        "baseline_events_per_second": round(100 / baseline_seconds, 1),
        "burst_events": 1000, "burst_drain_seconds": round(burst_seconds, 2),
        "burst_events_per_second": round(1000 / burst_seconds, 1),
        "total_consumed": consumer.count,
        "recovered": consumer.count == 1100,
        "errors_surfaced": consumer.errors[:5],
    }
    consumer.close()
    return result


def scenario_upstream_outage(bootstrap):
    outage_cleared = {"at": None}
    frame = json.dumps({
        "$schema": "/mediawiki/recentchange/1.0.0",
        "meta": {"dt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
                 "domain": "en.wikipedia.org", "id": "chaos-test-1"},
        "id": 424242, "type": "edit", "title": "LiveLens chaos test",
        "namespace": 0, "wiki": "enwiki",
    }).encode()
    cleared_at = time.time() + 3

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            if time.time() < cleared_at:
                self.send_response(503)
                self.end_headers()
                return
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.end_headers()
            self.wfile.write(b"id: 1\ndata: " + frame + b"\n\n")
            self.wfile.flush()
            outage_cleared["at"] = time.time()

        def log_message(self, *args):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    port = server.server_address[1]
    threading.Thread(target=server.serve_forever, daemon=True).start()
    topic = f"chaos.upstream.{uuid.uuid4().hex[:8]}"
    ensure_topic(bootstrap, topic)
    state_db = os.path.join(tempfile.mkdtemp(prefix="chaos-upstream-"), "state.sqlite3")
    state = pipeline.SourceState(state_db)
    produced = []
    try:
        producer = pipeline.producer(bootstrap)
        started = time.time()
        count, _ = pipeline.source(f"http://127.0.0.1:{port}/stream", producer,
                                   "LiveLens chaos test (ops@example.invalid)", state=state,
                                   limit=1, topic=topic)
        elapsed = time.time() - started
        produced.append(count)
        return {
            "scenario": "upstream-outage",
            "outage_seconds": 3,
            "acknowledged": count,
            "elapsed_seconds": round(elapsed, 2),
            "recovery_after_clear_seconds": round(max(0.0, time.time() - cleared_at), 2),
            "recovered": count == 1,
        }
    finally:
        state.close()
        server.shutdown()


def scenario_disk_full():
    topic = f"chaos.disk.{uuid.uuid4().hex[:8]}"
    workdir = tempfile.mkdtemp(prefix="chaos-disk-")
    limited_db = os.path.join(workdir, "limited.sqlite3")
    child = r'''
import json, os, resource, signal, sys
signal.signal(signal.SIGXFSZ, signal.SIG_IGN)
sys.path.insert(0, os.environ["REPO_SRC"])
from livelens.silver import Silver
records = json.load(open(os.environ["RECORDS"]))
limit = int(os.environ["LIMIT_BYTES"])
resource.setrlimit(resource.RLIMIT_FSIZE, (limit, limit))
silver = Silver(os.environ["DB"])
processed = 0
error = None
try:
    for record in records:
        silver.apply(record)
        processed += 1
except Exception as exc:
    error = type(exc).__name__ + ": " + str(exc)[:160]
finally:
    try: silver.close()
    except Exception: pass
print(json.dumps({"processed": processed, "error": error}))
'''
    from verify_schema_evolution import envelope
    records = [envelope(i) for i in range(500)]
    records_path = os.path.join(workdir, "records.json")
    with open(records_path, "w", encoding="utf-8") as fh:
        json.dump(records, fh)
    env = dict(os.environ, REPO_SRC=os.path.join(HERE, "src"), RECORDS=records_path,
               DB=limited_db, LIMIT_BYTES="65536")
    started = time.time()
    run = subprocess.run([sys.executable, "-c", child], capture_output=True, text=True, env=env)
    failed = json.loads(run.stdout.strip().splitlines()[-1]) if run.stdout.strip() else {"error": run.stderr[-300:]}
    recovery_started = time.time()
    unlimited_db = os.path.join(workdir, "unlimited.sqlite3")
    from livelens.silver import Silver
    silver = Silver(unlimited_db)
    remaining = 0
    try:
        for record in records:
            if silver.apply(record):
                remaining += 1
    finally:
        silver.close()
    return {
        "scenario": "disk-full",
        "method": "RLIMIT_FSIZE 65536 bytes on a child writer; no root for a tmpfs mount on this device",
        "processed_before_failure": failed.get("processed"),
        "error_surfaced": failed.get("error"),
        "recovered_records": remaining,
        "recovered": bool(failed.get("error")) and remaining == len(records),
        "failure_seconds": round(recovery_started - started, 2),
        "recovery_seconds": round(time.time() - recovery_started, 2),
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--bootstrap", default="localhost:9092")
    parser.add_argument("--scenario", choices=("broker-restart", "poison", "burst",
                                               "upstream-outage", "disk-full", "all"),
                        default="all")
    args = parser.parse_args()
    runners = {
        "broker-restart": lambda: scenario_broker_restart(),
        "poison": lambda: scenario_poison(args.bootstrap),
        "burst": lambda: scenario_burst(args.bootstrap),
        "upstream-outage": lambda: scenario_upstream_outage(args.bootstrap),
        "disk-full": lambda: scenario_disk_full(),
    }
    selected = list(runners) if args.scenario == "all" else [args.scenario]
    results = []
    for name in selected:
        try:
            results.append(runners[name]())
        except Exception as exc:
            results.append({"scenario": name, "error": f"{type(exc).__name__}: {exc}"})
    print(json.dumps({"gate": "AC-V2-07", "results": results}, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    sys.exit(main())
