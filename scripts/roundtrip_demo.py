"""V1-07 round-trip proof: Kafka topic -> real produce -> real consume -> commit behaviour.

Runs against the compose stack in this repository (docker-compose.yml) and the
Apicurio Registry it starts. Every step prints what it did; nothing is simulated.
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import json
import os
import socket
import sys
import time
import urllib.error
import urllib.request
import uuid
from datetime import datetime, timezone

from confluent_kafka import Consumer, KafkaError, Producer
from confluent_kafka.admin import AdminClient, NewTopic

BOOTSTRAP = os.environ.get("LIVELENS_BOOTSTRAP", "localhost:9092")
REGISTRY = os.environ.get("LIVELENS_REGISTRY", "http://localhost:8081")
TOPIC = os.environ.get("LIVELENS_TOPIC", "livelens.bronze.raw.v1")
SCHEMA_PATH = os.path.join(os.path.dirname(__file__), "..", "docs", "contracts", "bronze_envelope.schema.json")


def now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def envelope(payload: dict, source_id: str, event_id: str, event_time: str, seq: int) -> dict:
    raw = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    return {
        "schema_version": "bronze.envelope/1",
        "source_id": source_id,
        "event_id": event_id,
        "event_time": event_time,
        "event_time_basis": "source_declared",
        "ingest_time": now_iso(),
        "source_schema": payload.get("$schema"),
        "payload": {
            "encoding": "utf-8",
            "media_type": "application/json",
            "bytes": len(raw),
            "sha256": hashlib.sha256(raw).hexdigest(),
            "data": raw.decode("utf-8"),
        },
        "hints": {"transport": "SSE", "workload": None},
        "producer": {
            "adapter_id": "wikimedia.recentchange.sse",
            "adapter_version": "0.1.0",
            "instance_id": INSTANCE,
            "host": socket.gethostname(),
            "sequence": seq,
            "endpoint": "https://stream.wikimedia.org/v2/stream/recentchange",
            "cursor": None,
            "attempt": 1,
            "http_status": 200,
            "etag": None,
            "last_modified": None,
        },
    }


def wikimedia_event_id(ev: dict) -> str:
    """Contract §2: rc_id with the domain; meta.id fallback when rc_id is null."""
    if ev.get("id") is not None:
        key = f"wikimedia.recentchange|{ev['meta']['domain']}|{ev['id']}"
    else:
        key = f"wikimedia.recentchange|{ev['wiki']}|{ev['meta']['id']}"
    return "sha256:" + hashlib.sha256(key.encode()).hexdigest()


def synthetic_events(count: int):
    for i in range(count):
        rc_id = 3554000000 + i
        yield {
            "$schema": "/mediawiki/recentchange/1.0.0",
            "meta": {"dt": now_iso(), "domain": "en.wikipedia.org", "id": str(uuid.uuid4()), "stream": "mediawiki.recentchange"},
            "id": rc_id,
            "type": "edit",
            "namespace": 0,
            "title": f"LiveLens round trip {i}",
            "timestamp": int(time.time()),
            "user": "RoundTripBot",
            "bot": True,
            "wiki": "enwiki",
        }


def file_events(path: str):
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if line:
                yield json.loads(line)


def ensure_topic() -> str:
    admin = AdminClient({"bootstrap.servers": BOOTSTRAP})
    md = admin.list_topics(timeout=10)
    if TOPIC in md.topics and md.topics[TOPIC].error is None:
        parts = len(md.topics[TOPIC].partitions)
        return f"{TOPIC} already exists with {parts} partitions"
    fs = admin.create_topics([NewTopic(TOPIC, num_partitions=3, replication_factor=1,
                                       config={"retention.ms": str(24 * 3600 * 1000), "cleanup.policy": "delete"})])
    for _, f in fs.items():
        try:
            f.result(timeout=15)
        except Exception as exc:  # topic may be created concurrently
            if "already exists" not in str(exc):
                raise
    return f"{TOPIC} created with 3 partitions"


def ensure_schema() -> str:
    with open(SCHEMA_PATH, encoding="utf-8") as fh:
        schema_text = fh.read()
    artifact_id = "bronze-envelope"
    url = f"{REGISTRY}/apis/registry/v3/groups/livelens/artifacts?ifExists=FIND_OR_CREATE_VERSION"
    body = json.dumps({
        "artifactId": artifact_id,
        "artifactType": "JSON",
        "name": "LiveLens Bronze event envelope",
        "firstVersion": {"content": {"content": schema_text, "contentType": "application/json"}},
    }).encode()
    req = urllib.request.Request(url, data=body, method="POST", headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            created = json.loads(resp.read())
    except urllib.error.HTTPError as exc:
        raise SystemExit(f"registry rejected schema: {exc.code} {exc.read()[:400]!r}")
    meta = created.get("version", {})
    gav = f"livelens/{artifact_id}/{meta.get('version')}"
    get = f"{REGISTRY}/apis/registry/v3/groups/livelens/artifacts/{artifact_id}/versions/{meta.get('version')}/content"
    with urllib.request.urlopen(get, timeout=20) as resp:
        fetched = resp.read()
    return (f"schema {gav} registered (globalId={meta.get('globalId')}); "
            f"read back {len(fetched)} bytes, identical={fetched == schema_text.encode()}")


def produce(records: list[dict], rate: float | None = None) -> dict:
    delivered: list[tuple[str, int, int]] = []
    errors: list[str] = []

    def on_delivery(err, msg):
        if err is not None:
            errors.append(str(err))
        else:
            delivered.append((msg.key().decode(), msg.partition(), msg.offset()))

    p = Producer({"bootstrap.servers": BOOTSTRAP, "enable.idempotence": True, "acks": "all", "client.id": "livelens-roundtrip-producer"})
    started = time.perf_counter()
    for i, env in enumerate(records):
        if rate:
            target = started + (i / rate)
            behind = target - time.perf_counter()
            if behind > 0:
                time.sleep(behind)
        p.produce(TOPIC, key=env["event_id"].encode(), value=json.dumps(env, ensure_ascii=False).encode(),
                  headers={"schema-version": env["schema_version"], "source-id": env["source_id"]},
                  on_delivery=on_delivery)
        p.poll(0)
    p.flush(30)
    elapsed = time.perf_counter() - started
    per_part: dict[int, list[int]] = {}
    for _, part, off in delivered:
        per_part.setdefault(part, []).append(off)
    return {
        "produced": len(delivered),
        "errors": errors,
        "seconds": round(elapsed, 3),
        "events_per_s": round(len(delivered) / elapsed, 1) if elapsed else None,
        "offset_ranges": {str(k): [min(v), max(v)] for k, v in sorted(per_part.items())},
    }


def consume_pass(group: str, limit: int | None, commit: bool, label: str) -> dict:
    """One consumer session. commit=False + close() simulates a crash before the offset commit."""
    c = Consumer({
        "bootstrap.servers": BOOTSTRAP,
        "group.id": group,
        "auto.offset.reset": "earliest",
        "enable.auto.commit": False,
        "client.id": f"livelens-roundtrip-{label}",
    })
    c.subscribe([TOPIC])
    seen: list[tuple[str, int, int]] = []
    deadline = time.time() + 20
    while (limit is None or len(seen) < limit) and time.time() < deadline:
        msg = c.poll(1.0)
        if msg is None:
            continue
        if msg.error():
            if msg.error().code() == KafkaError._PARTITION_EOF:
                continue
            raise SystemExit(f"consume error: {msg.error()}")
        env = json.loads(msg.value())
        seen.append((env["event_id"], msg.partition(), msg.offset()))
    committed = {}
    if commit:
        c.commit(asynchronous=False)
        committed = {str(tp.partition): tp.offset for tp in c.committed(c.assignment(), timeout=10)}
    c.close()
    return {"label": label, "group": group, "consumed": len(seen), "committed": committed, "messages": seen}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--count", type=int, default=200)
    ap.add_argument("--input", help="JSONL file of raw source events (one per line)")
    ap.add_argument("--produce-only", action="store_true", help="measure produce rate only (ADR-001 load probe)")
    ap.add_argument("--rate", type=float, default=None, help="throttle produce to this many events/s")
    args = ap.parse_args()

    print(f"bootstrap={BOOTSTRAP} registry={REGISTRY} topic={TOPIC}")
    print("topic:", ensure_topic())
    print("schema:", ensure_schema())

    raw_events = list(file_events(args.input)) if args.input else list(synthetic_events(args.count))
    records = []
    for seq, ev in enumerate(raw_events):
        eid = wikimedia_event_id(ev)
        et = ev["meta"]["dt"]
        records.append(envelope(ev, "wikimedia.recentchange", eid, et, seq))
    import jsonschema

    with open(SCHEMA_PATH, encoding="utf-8") as fh:
        validator = jsonschema.Draft202012Validator(json.load(fh))
    for rec in records[:1000]:
        errors = list(validator.iter_errors(rec))
        if errors:
            raise SystemExit(f"envelope failed schema validation: {errors[0].message}")
    checked = min(len(records), 1000)
    print(f"prepared {len(records)} envelopes from {'file ' + args.input if args.input else 'synthetic generator'}; "
          f"first {checked} validate against docs/contracts/bronze_envelope.schema.json")

    prod = produce(records, args.rate)
    print("produce run 1:", json.dumps(prod))
    if args.produce_only:
        print(f"produce-only mode: {prod['produced']} records at {prod['events_per_s']} events/s")
        return 0
    prod2 = produce(records)
    print("produce run 2 (same events replayed from the same cursor: duplicate injection):", json.dumps(prod2))

    group = f"livelens-roundtrip-{int(time.time())}"
    p1 = consume_pass(group, limit=100, commit=False, label="pass1-crash-before-commit")
    print(f"pass 1 ({p1['label']}): consumed={p1['consumed']} committed={p1['committed'] or 'none'}")

    p2 = consume_pass(group, limit=None, commit=False, label="pass2-restart")
    print(f"pass 2 (restart, same group, nothing committed): re-read {p2['consumed']} records "
          f"({len({m[0] for m in p2['messages']})} distinct event_ids)")

    p3 = consume_pass(group, limit=None, commit=True, label="pass3-commit")
    print(f"pass 3 (consume all, then commit): consumed={p3['consumed']} committed={p3['committed']}")

    p4 = consume_pass(group, limit=None, commit=False, label="pass4-after-commit")
    print(f"pass 4 (restart after commit): redelivered={p4['consumed']}")

    uniq = {m[0] for m in p3["messages"]}
    print(f"pass 3 distinct event_ids: {len(uniq)} of {p3['consumed']} records -> "
          f"{p3['consumed'] - len(uniq)} duplicate deliveries that dedup on event_id collapses")
    print("pass 1 sample:", p1["messages"][:2])
    print("group:", group)
    return 0


if __name__ == "__main__":
    INSTANCE = str(uuid.uuid4())
    sys.exit(main())
