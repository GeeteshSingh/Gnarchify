"""V1-07 round-trip proof: admission -> Kafka produce -> consume -> measured offset behaviour.

Runs against the compose stack in this repository (docker-compose.yml) and the Apicurio Registry it
starts. Every record passes `livelens.contract.validate_record` before it is produced; invalid records
are counted by reason code and never sent. Every expectation is asserted, and the script exits non-zero
if an assertion fails.
"""

from __future__ import annotations

import argparse
import copy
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
from confluent_kafka.admin import AdminClient, ConfigResource, NewTopic

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))
from livelens import contract  # noqa: E402

BOOTSTRAP = os.environ.get("LIVELENS_BOOTSTRAP", "localhost:9092")
REGISTRY = os.environ.get("LIVELENS_REGISTRY", "http://localhost:8081")
TOPIC = os.environ.get("LIVELENS_TOPIC", "livelens.bronze.raw.v1")

RETENTION_MS = 24 * 3600 * 1000
SEGMENT_BYTES = 64 * 1024 * 1024
SEGMENT_MS = 3600 * 1000
TOPIC_POLICY = {"retention.ms": str(RETENTION_MS), "segment.bytes": str(SEGMENT_BYTES),
                "segment.ms": str(SEGMENT_MS), "cleanup.policy": "delete"}


def now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def envelope(payload: dict, source_id: str, event_id: str, entity_id: str, event_time: str, seq: int) -> dict:
    raw = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    return {
        "schema_version": contract.SCHEMA_VERSION,
        "source_id": source_id,
        "event_id": event_id,
        "entity_id": entity_id,
        "event_time": event_time,
        "event_time_basis": "source_declared",
        "ingest_time": now_iso(),
        "retention_class": contract.RETENTION_CLASS,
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


def synthetic_events(count: int):
    for i in range(count):
        yield {
            "$schema": "/mediawiki/recentchange/1.0.0",
            "meta": {"dt": now_iso(), "domain": "en.wikipedia.org", "id": str(uuid.uuid4()),
                     "stream": "mediawiki.recentchange"},
            "id": 3554000000 + i,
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
    """Create the topic if needed and verify its retention/segment policy in both cases."""
    admin = AdminClient({"bootstrap.servers": BOOTSTRAP})
    md = admin.list_topics(timeout=10)
    if TOPIC in md.topics and md.topics[TOPIC].error is None:
        # Deterministic run: remove leftovers from any previous attempt and wait for the deletion.
        admin.delete_topics([TOPIC])[TOPIC].result(timeout=20)
        for _ in range(60):
            md = admin.list_topics(timeout=10)
            if TOPIC not in md.topics or md.topics[TOPIC].error is not None:
                break
            time.sleep(0.5)
        else:
            raise SystemExit(f"could not delete existing topic {TOPIC}")
    created = False
    if TOPIC not in md.topics or md.topics[TOPIC].error is not None:
        fs = admin.create_topics([NewTopic(TOPIC, num_partitions=3, replication_factor=1, config=TOPIC_POLICY)])
        for _, f in fs.items():
            try:
                f.result(timeout=15)
                created = True
            except Exception as exc:  # topic may be created concurrently
                if "already exists" not in str(exc):
                    raise
    res = ConfigResource(ConfigResource.Type.TOPIC, TOPIC)
    last_error: Exception | None = None
    for _ in range(40):
        try:
            cfg = admin.describe_configs([res])[res].result(timeout=15)
            break
        except Exception as exc:  # metadata for a just-created topic is not instant
            last_error = exc
            time.sleep(0.5)
    else:
        raise SystemExit(f"topic {TOPIC} never became describable: {last_error}")
    actual = {k: cfg[k].value for k in TOPIC_POLICY}
    if actual != TOPIC_POLICY:
        raise SystemExit(f"topic policy mismatch on {TOPIC}: expected {TOPIC_POLICY}, found {actual}")
    md = admin.list_topics(timeout=10)
    parts = len(md.topics[TOPIC].partitions)
    return (f"{TOPIC} {'created' if created else 'exists'} with {parts} partitions; "
            f"policy verified {actual}")


def ensure_schema() -> str:
    with open(contract.SCHEMA_PATH, encoding="utf-8") as fh:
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
    version = created.get("version", {})
    get = f"{REGISTRY}/apis/registry/v3/groups/livelens/artifacts/{artifact_id}/versions/{version.get('version')}/content"
    with urllib.request.urlopen(get, timeout=20) as resp:
        fetched = resp.read()
    if fetched != schema_text.encode():
        raise SystemExit("registry returned different schema bytes than the repository file")
    return (f"schema livelens/{artifact_id}/{version.get('version')} registered "
            f"(globalId={version.get('globalId')}); read back {len(fetched)} bytes identical")


def admit(records: list[dict], inject_invalid: int) -> tuple[list[dict], dict[str, int], int, list[str]]:
    """Admission gate: validate every record; count rejections by code; never produce a rejected one."""
    admitted: list[dict] = []
    rejected: dict[str, int] = {}
    refused = 0
    details: list[str] = []
    for rec in records:
        findings = contract.validate_record(rec, now=contract.utcnow())
        if findings:
            refused += 1
            for finding in findings:
                rejected[finding["code"]] = rejected.get(finding["code"], 0) + 1
            details.append(f"{findings[0]['code']}: {findings[0]['detail']}")
        else:
            admitted.append(rec)
    for i in range(inject_invalid):
        bad = copy.deepcopy(records[i % len(records)])
        if i % 3 == 1:
            bad["payload"]["sha256"] = "0" * 64
        elif i % 3 == 2:
            bad["payload"]["bytes"] = 1
        else:
            bad["event_time"] = "not-a-date"
        findings = contract.validate_record(bad, now=contract.utcnow())
        if not findings:
            raise SystemExit("injected invalid record was admitted: the admission gate is broken")
        refused += 1
        for finding in findings:
            rejected[finding["code"]] = rejected.get(finding["code"], 0) + 1
        details.append(f"injected/{i}: {findings[0]['code']}: {findings[0]['detail']}")
    return admitted, rejected, refused, details


def produce(records: list[dict], rate: float | None = None) -> dict:
    delivered: list[tuple[str, int, int]] = []
    errors: list[str] = []

    def on_delivery(err, msg):
        if err is not None:
            errors.append(str(err))
        else:
            delivered.append((msg.key().decode(), msg.partition(), msg.offset()))

    # The producer itself refuses anything that does not pass admission, so a future caller
    # cannot bypass the gate by calling produce() directly.
    try:
        contract.require_admitted(records, now=contract.utcnow())
    except ValueError as exc:
        raise SystemExit(f"produce() refused an unadmitted record: {exc}")

    p = Producer({"bootstrap.servers": BOOTSTRAP, "enable.idempotence": True, "acks": "all",
                  "client.id": "livelens-roundtrip-producer"})
    started = time.perf_counter()
    for i, env in enumerate(records):
        if rate:
            behind = started + (i / rate) - time.perf_counter()
            if behind > 0:
                time.sleep(behind)
        p.produce(TOPIC, key=env["event_id"].encode(), value=json.dumps(env, ensure_ascii=False).encode(),
                  headers={"schema-version": env["schema_version"], "source-id": env["source_id"]},
                  on_delivery=on_delivery)
        p.poll(0)
    flush_remaining = p.flush(30)
    elapsed = time.perf_counter() - started
    per_part: dict[int, list[int]] = {}
    for _, part, off in delivered:
        per_part.setdefault(part, []).append(off)
    return {
        "submitted": len(records),
        "produced": len(delivered),
        "flush_remaining": flush_remaining,
        "errors": errors,
        "seconds": round(elapsed, 3),
        "events_per_s": round(len(delivered) / elapsed, 1) if elapsed else None,
        "offset_ranges": {str(k): [min(v), max(v)] for k, v in sorted(per_part.items())},
    }


def consume_pass(group: str, limit: int | None, commit: bool, label: str) -> dict:
    """One consumer session.

    ``commit=False`` then ``close()`` is the closest in-process equivalent of a process that stops
    before committing its offsets. It measures offset commitment, not adapter or source loss.
    """
    c = Consumer({
        "bootstrap.servers": BOOTSTRAP,
        "group.id": group,
        "auto.offset.reset": "earliest",
        "enable.auto.commit": False,
        "client.id": f"livelens-roundtrip-{label}",
    })
    c.subscribe([TOPIC])
    seen: list[tuple[str, int, int]] = []
    deadline = time.time() + 25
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
    end = {}
    for tp in c.assignment():
        _, high = c.get_watermark_offsets(tp, timeout=10)
        end[str(tp.partition)] = high
    c.close()
    return {"label": label, "group": group, "consumed": len(seen), "committed": committed,
            "log_end": end, "messages": seen}


def csv_smoke() -> tuple[bool, bool]:
    """Admission for a real CSV row, dispatched by source (no JSON parsing) and a bad-cursor refusal."""
    import base64  # noqa: F401  (kept for symmetry with the envelope builder)

    row = b"time,latitude,longitude,depth,mag\n2026-12-05T19:46:24.630Z,38.7,-122.7,1.3,1.85\n"
    file_sha = hashlib.sha256(b"whole-file").hexdigest()
    good = envelope({"$schema": None}, contract.UPLOAD_CSV,
                    contract.csv_event_id(file_sha, 2), contract.csv_entity_id(file_sha, 2),
                    "2026-12-05T19:46:24.630Z", 0)
    good.update(source_schema=None, event_time_basis="source_declared")
    good["payload"] = {"encoding": "utf-8", "media_type": "text/csv", "bytes": len(row),
                       "sha256": hashlib.sha256(row).hexdigest(), "data": row.decode("utf-8")}
    good["producer"].update(adapter_id="upload.csv", endpoint=None, cursor=f"file_sha256={file_sha};row=2")
    accepted = not contract.validate_record(good, now=contract.utcnow())

    bad = copy.deepcopy(good)
    bad["producer"]["cursor"] = "row=2"
    refused = bool(contract.validate_record(bad, now=contract.utcnow()))
    return accepted, refused


def check(condition: bool, message: str, failures: list[str]) -> None:
    print(f"assert {'ok' if condition else 'FAILED'}: {message}")
    if not condition:
        failures.append(message)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--count", type=int, default=200)
    ap.add_argument("--input", help="JSONL file of raw source events (one per line)")
    ap.add_argument("--produce-only", action="store_true", help="measure produce rate only (ADR-001 load probe)")
    ap.add_argument("--rate", type=float, default=None, help="throttle produce to this many events/s")
    ap.add_argument("--inject-invalid", type=int, default=6,
                    help="records that must be refused by admission (never produced)")
    args = ap.parse_args()

    print(f"bootstrap={BOOTSTRAP} registry={REGISTRY} topic={TOPIC}")
    print("topic:", ensure_topic())
    print("schema:", ensure_schema())

    raw_events = list(file_events(args.input)) if args.input else list(synthetic_events(args.count))
    records = [envelope(ev, contract.WIKIMEDIA, contract.wikimedia_event_id(ev),
                        contract.wikimedia_entity_id(ev), ev["meta"]["dt"], seq)
               for seq, ev in enumerate(raw_events)]

    admitted, rejected, refused, details = admit(records, args.inject_invalid)
    print(f"admission: {len(admitted)} admitted, {refused} refused, codes={json.dumps(rejected)}")
    for detail in details[:5]:
        print("  refused:", detail)

    failures: list[str] = []
    csv_ok, csv_refused = csv_smoke()
    print(f"csv admission: raw row admitted={csv_ok}, malformed cursor refused={csv_refused}")
    check(csv_ok, "a valid raw CSV row is admitted by source (no JSON parsing)", failures)
    check(csv_refused, "a CSV record with a malformed cursor is refused", failures)
    check(len(admitted) == len(records), "no genuine record was refused", failures)
    check(refused == args.inject_invalid, "every injected record was refused and nothing else", failures)

    prod = produce(admitted, args.rate)
    print("produce run 1:", json.dumps(prod))
    check(prod["errors"] == [], "produce run 1 reported no delivery errors", failures)
    check(prod["flush_remaining"] == 0, "produce run 1 flushed every queued message", failures)
    check(prod["produced"] == len(admitted), "produce run 1 delivered every admitted record", failures)
    if args.produce_only:
        print(f"produce-only mode: {prod['produced']} records at {prod['events_per_s']} events/s")
        return 0 if not failures else 1

    prod2 = produce(admitted)
    print("produce run 2 (same events replayed from the same cursor: duplicate injection):", json.dumps(prod2))
    check(prod2["errors"] == [] and prod2["flush_remaining"] == 0, "produce run 2 flushed cleanly", failures)
    check(prod2["produced"] == len(admitted), "produce run 2 delivered every record", failures)

    group = f"livelens-roundtrip-{int(time.time())}"
    first_batch = min(100, len(admitted))
    p1 = consume_pass(group, limit=first_batch, commit=False, label="pass1-stop-before-commit")
    print(f"pass 1 ({p1['label']}): consumed={p1['consumed']} committed={p1['committed'] or 'none'} "
          f"log_end={p1['log_end']}")
    check(p1["consumed"] == first_batch, "pass 1 read the first batch", failures)
    check(p1["committed"] == {}, "pass 1 committed no offset", failures)

    p2 = consume_pass(group, limit=None, commit=False, label="pass2-restart")
    print(f"pass 2 (restart, same group, nothing committed): re-read {p2['consumed']} records "
          f"({len({m[0] for m in p2['messages']})} distinct event_ids)")
    check(p2["consumed"] == 2 * len(admitted), "pass 2 re-read every retained record", failures)

    p3 = consume_pass(group, limit=None, commit=True, label="pass3-commit")
    print(f"pass 3 (consume all, then commit): consumed={p3['consumed']} committed={p3['committed']} "
          f"log_end={p3['log_end']}")
    check(p3["consumed"] == 2 * len(admitted), "pass 3 consumed every retained record", failures)
    check(p3["committed"] == p3["log_end"], "committed offsets equal the log end after the commit", failures)

    p4 = consume_pass(group, limit=None, commit=False, label="pass4-after-commit")
    print(f"pass 4 (restart after commit): redelivered={p4['consumed']}")
    check(p4["consumed"] == 0, "a restart after the commit re-delivers nothing", failures)

    uniq = {m[0] for m in p3["messages"]}
    print(f"pass 3 distinct event_ids: {len(uniq)} of {p3['consumed']} records -> "
          f"{p3['consumed'] - len(uniq)} duplicate deliveries that dedup on event_id collapses")
    check(len(uniq) == len(admitted), "duplicate deliveries collapse to the admitted record count", failures)
    print("pass 1 sample:", p1["messages"][:2])
    print("group:", group)
    print("ASSERTIONS OK" if not failures else f"ASSERTIONS FAILED: {failures}")
    return 0 if not failures else 1


if __name__ == "__main__":
    INSTANCE = str(uuid.uuid4())
    sys.exit(main())
