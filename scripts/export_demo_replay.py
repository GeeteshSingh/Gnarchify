"""Capture one public USGS snapshot and export verified aggregate-only static replay files."""

import argparse
import hashlib
import json
import os
import tempfile
import uuid
from pathlib import Path

from confluent_kafka.admin import AdminClient, NewTopic

from livelens import bounded_sources, contract, demo_replay, pipeline, silver


def copy_recorded_input(capture_topic, replay_topic, expected, producer):
    consumer = pipeline.consumer("localhost:9092", "demo-capture-" + uuid.uuid4().hex, capture_topic)
    identities = []
    try:
        for _ in range(60):
            message = consumer.poll(1)
            if message is None:
                continue
            if message.error() or message.value() is None:
                raise RuntimeError("recorded input unavailable")
            record = json.loads(message.value())
            if record.get("source_id") != contract.USGS or contract.validate_record(record):
                raise RuntimeError("recorded input rejected")
            pipeline.send(producer, replay_topic, record)
            identities.append((record["event_id"], record["payload"]["sha256"]))
            if len(identities) == expected:
                break
    finally:
        consumer.close()
    if len(identities) != expected:
        raise RuntimeError("recorded input incomplete")
    return hashlib.sha256(contract.canonical_json(sorted(identities))).hexdigest()


def replay_projection(topic, db_path, expected):
    store = silver.Silver(db_path)
    consumer = pipeline.consumer("localhost:9092", "demo-replay-" + uuid.uuid4().hex, topic)
    try:
        seen = 0
        for _ in range(60):
            result = pipeline.consume_one(consumer, store)
            if result is not None:
                seen += 1
            if seen == expected:
                break
        if seen != expected or store.db.execute("SELECT count(*) FROM quarantine").fetchone()[0]:
            raise RuntimeError("pipeline replay incomplete")
        events = store.db.execute("""SELECT event_id, entity_id, event_time, semantic_sha256, source_id
            FROM events ORDER BY event_id""").fetchall()
        windows = store.db.execute("""SELECT source, minute, count FROM source_counts
            ORDER BY source, minute""").fetchall()
        latest = store.db.execute("SELECT entity_id, updated, event_id FROM usgs_latest ORDER BY entity_id").fetchall()
        digest = hashlib.sha256(contract.canonical_json(
            {"events": events, "windows": windows, "latest": latest})).hexdigest()
        rows = [{"minute": minute, "count": count} for source, minute, count in windows if source == contract.USGS]
        if len(events) != sum(row["count"] for row in rows):
            raise RuntimeError("pipeline replay count mismatch")
        return digest, len(events), rows
    finally:
        consumer.close()
        store.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", required=True, help="new directory for public aggregate artifacts")
    parser.add_argument("--poll-db", default=os.path.expanduser("~/.capy/work/livelens-usgs-verification.sqlite3"))
    args = parser.parse_args()
    output = Path(args.output)
    if output.exists():
        raise SystemExit("output directory already exists; refusing overwrite")
    suffix = uuid.uuid4().hex
    capture = "livelens.bronze.demo.capture." + suffix
    replay = "livelens.bronze.demo.replay." + suffix
    admin = AdminClient({"bootstrap.servers": "localhost:9092"})
    config = {"retention.ms": "86400000", "segment.ms": "3600000", "segment.bytes": "67108864"}
    pending = admin.create_topics([NewTopic(capture, 1, 1, config=config), NewTopic(replay, 1, 1, config=config)])
    for future in pending.values():
        future.result(30)
    state = bounded_sources.PollState(args.poll_db)
    try:
        records = bounded_sources.poll_usgs(state=state, instance_id=str(uuid.uuid4()), host="local-verification")
        if not records:
            state.failed(bounded_sources.USGS_URL, "empty_smoke")
            raise RuntimeError("USGS returned no observations")
        recorded_at = records[0]["ingest_time"]
        if any(record["ingest_time"] != recorded_at for record in records):
            state.failed(bounded_sources.USGS_URL, "fetch_or_schema")
            raise RuntimeError("capture receipt times disagree")
        producer = pipeline.producer("localhost:9092")
        bounded_sources.publish_usgs(records, state=state, producer=producer, topic=capture)
    finally:
        state.close()
    input_digest = copy_recorded_input(capture, replay, len(records), producer)
    with tempfile.TemporaryDirectory() as tmp:
        first = replay_projection(replay, os.path.join(tmp, "first.db"), len(records))
        second = replay_projection(replay, os.path.join(tmp, "second.db"), len(records))
    if first != second:
        raise RuntimeError("independent projections differ")
    files = demo_replay.artifacts(recorded_at=recorded_at, input_count=len(records), unique_count=first[1],
                                  input_sha256=input_digest, projection_sha256=first[0], windows=first[2])
    demo_replay.verify(files)
    output.mkdir(mode=0o755)
    for name, content in files.items():
        with (output / name).open("xb") as stream:
            stream.write(content)
            stream.flush()
            os.fsync(stream.fileno())
    print(f"mode=DEMO_REPLAY origin=recorded_usgs_https observations={len(records)} unique={first[1]} windows={len(first[2])} independent_runs_match=true artifact_integrity=valid raw_payloads_exported=0")
    print("scope=public aggregate static files; Kafka raw retention is limited; hashes do not authenticate source origin")


if __name__ == "__main__":
    main()
