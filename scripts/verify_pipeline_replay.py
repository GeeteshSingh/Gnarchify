"""Synthetic pipeline replay through local Kafka, never a live-feed completeness claim."""

import hashlib
import json
import os
import tempfile
import uuid
from datetime import datetime, timezone

from confluent_kafka.admin import AdminClient, NewTopic

from livelens import bounded_sources, contract, pipeline, silver


def projection_digest(store):
    events = store.db.execute(
        "SELECT event_id, entity_id, event_time, semantic_sha256, source_id FROM events ORDER BY event_id"
    ).fetchall()
    windows = store.db.execute(
        "SELECT source, minute, count FROM source_counts ORDER BY source, minute"
    ).fetchall()
    return hashlib.sha256(contract.canonical_json({"events": events, "windows": windows})).hexdigest()


def consume_all(topic, db_path, expected):
    store = silver.Silver(db_path)
    consumer = pipeline.consumer("localhost:9092", "replay-" + uuid.uuid4().hex, topic)
    try:
        seen = inserted = duplicates = 0
        for _ in range(60):
            result = pipeline.consume_one(consumer, store)
            if result is not None:
                seen += 1
                inserted += result is True
                duplicates += result is False
            if seen == expected:
                break
        if (seen, inserted, duplicates) != (expected, expected - 1, 1):
            raise RuntimeError("synthetic replay count mismatch")
        return projection_digest(store)
    finally:
        consumer.close()
        store.close()


def main():
    topic = "livelens.test.replay." + uuid.uuid4().hex
    admin = AdminClient({"bootstrap.servers": "localhost:9092"})
    admin.create_topics([NewTopic(topic, 1, 1, config={"retention.ms": "3600000"})])[topic].result(30)
    raw = b"time,value\n2026-12-05T20:05:00Z,synthetic-a\n2026-12-05T20:06:00Z,synthetic-b\n"
    fixed = datetime(2026, 12, 5, 20, 7, tzinfo=timezone.utc)
    records = bounded_sources.csv_records(raw, received_at=fixed, file_mtime=fixed,
                                          instance_id="123e4567-e89b-12d3-a456-426614174000", host="test-host")
    producer = pipeline.producer("localhost:9092")
    for record in records + records[:1]:
        pipeline.send(producer, topic, record)
    with tempfile.TemporaryDirectory() as tmp:
        first = consume_all(topic, os.path.join(tmp, "first.db"), 3)
        second = consume_all(topic, os.path.join(tmp, "second.db"), 3)
    if first != second:
        raise RuntimeError("synthetic replay digest mismatch")
    print("label=PIPELINE_REPLAY source=synthetic broker_records=3 unique=2 duplicates=1 digest=sha256 runs_match=true")
    print("scope=local Kafka and fresh SQLite projections; not live-feed completeness or crash-proof exactly-once")


if __name__ == "__main__":
    main()
