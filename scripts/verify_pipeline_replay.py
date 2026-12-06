"""Synthetic USGS pipeline replay through local Kafka, not a completeness claim.

LIVELENS_KAFKA_BOOTSTRAP (default localhost:9092) points it at a broker; CI uses a service container
published on 9092, a local run can use any free port.
"""

import argparse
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
    latest = store.db.execute("SELECT entity_id, updated, event_id FROM usgs_latest ORDER BY entity_id").fetchall()
    return hashlib.sha256(contract.canonical_json({"events": events, "windows": windows, "latest": latest})).hexdigest()


def bootstrap():
    return os.environ.get("LIVELENS_KAFKA_BOOTSTRAP", "localhost:9092")


def consume_all(topic, db_path, expected):
    store = silver.Silver(db_path)
    consumer = pipeline.consumer(bootstrap(), "replay-" + uuid.uuid4().hex, topic)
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
    parser = argparse.ArgumentParser()
    parser.add_argument("--runs", type=int, default=2, help="independent projections to compare")
    runs = parser.parse_args().runs
    if runs < 2:
        raise SystemExit("--runs must be at least 2")
    topic = "livelens.test.replay." + uuid.uuid4().hex
    admin = AdminClient({"bootstrap.servers": bootstrap()})
    admin.create_topics([NewTopic(topic, 1, 1, config={"retention.ms": "3600000"})])[topic].result(30)
    fixed = datetime(2026, 12, 5, 20, 7, tzinfo=timezone.utc)
    features = [
        {"type": "Feature", "id": "synthetic-a", "properties": {"time": 1796501100000, "updated": 1796501100000},
         "geometry": {"type": "Point", "coordinates": [0, 0, 1]}},
        {"type": "Feature", "id": "synthetic-b", "properties": {"time": 1796501160000, "updated": 1796501160000},
         "geometry": {"type": "Point", "coordinates": [1, 1, 2]}},
    ]
    raw = json.dumps({"type": "FeatureCollection", "features": features}, separators=(",", ":")).encode()
    records = bounded_sources.usgs_records(raw, received_at=fixed, endpoint="https://example.test/feed",
                                           instance_id="123e4567-e89b-12d3-a456-426614174000", host="test-host")
    producer = pipeline.producer(bootstrap())
    for record in records + records[:1]:
        pipeline.send(producer, topic, record)
    with tempfile.TemporaryDirectory() as tmp:
        digests = [consume_all(topic, os.path.join(tmp, f"run-{index}.db"), 3) for index in range(runs)]
    if len(set(digests)) != 1:
        raise RuntimeError(f"synthetic replay digest mismatch: {digests}")
    print(f"label=PIPELINE_REPLAY source=synthetic-usgs broker_records=3 unique=2 duplicates=1 "
          f"runs={runs} runs_match=true digest={digests[0]}")
    print("digests=" + ",".join(digests))
    print("scope=local Kafka and fresh SQLite projections; not live-feed completeness or crash-proof exactly-once")


if __name__ == "__main__":
    main()
