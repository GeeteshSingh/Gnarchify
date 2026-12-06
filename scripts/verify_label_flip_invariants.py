"""V1-14: forced label flips during live ingest, with loss, duplicate and reconnect checks.

Real broker, real consumer group, real API handler. Arrival timing is produced by actually
sleeping between sends: a steady phase, then periodic bursts, so the workload label flips
STREAMING -> MICRO_BATCH while events are still being ingested. The classification endpoint is
queried throughout. Aggregate output only.
"""

import json
import os
import tempfile
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path

from confluent_kafka.admin import AdminClient, NewTopic
from fastapi.testclient import TestClient

from livelens import api, bounded_sources, pipeline, silver

BASE = Path(__file__).resolve().parents[1]
BOOTSTRAP = "localhost:9092"
STEADY_EVENTS = 45
STEADY_SPACING = 0.05
BURSTS = 10
BURST_SIZE = 4
BURST_PERIOD = 3.0
EXPECTED = STEADY_EVENTS + BURSTS * BURST_SIZE


def feature(index):
    return {"type": "Feature", "id": f"synthetic-flip-{index:03d}",
            "properties": {"time": 1796501100000 + index, "updated": 1796501100000 + index},
            "geometry": {"type": "Point", "coordinates": [0, 0, 1]}}


def record(index, invocation):
    raw = json.dumps({"type": "FeatureCollection", "features": [feature(index)]},
                     separators=(",", ":")).encode()
    return bounded_sources.usgs_records(
        raw, received_at=datetime.now(timezone.utc), endpoint="https://example.test/feed",
        instance_id=invocation, host="label-flip-verify")[0]


def main():
    topic = "livelens.test.labels." + uuid.uuid4().hex
    admin = AdminClient({"bootstrap.servers": BOOTSTRAP})
    admin.create_topics([NewTopic(topic, 1, 1, config={"retention.ms": "3600000"})])[topic].result(30)
    invocation = str(uuid.uuid4())
    producer = pipeline.producer(BOOTSTRAP)
    rebalances = {"assigned": 0, "revoked": 0}

    def on_assign(client, partitions):
        rebalances["assigned"] += 1

    def on_revoke(client, partitions):
        rebalances["revoked"] += 1

    with tempfile.TemporaryDirectory() as tmp:
        os.environ["LIVELENS_DB"] = os.path.join(tmp, "projection.db")
        os.environ.pop("LIVELENS_KAFKA_BOOTSTRAP", None)
        os.environ.pop("LIVELENS_SOURCE_DB", None)
        store = silver.Silver(os.environ["LIVELENS_DB"])
        consumer = pipeline.consumer(BOOTSTRAP, "labels-" + uuid.uuid4().hex, topic)
        consumer.subscribe([topic], on_assign=on_assign, on_revoke=on_revoke)
        client = TestClient(api.app)
        seen = inserted = duplicates = 0
        labels = []
        sent = 0

        def drain(budget=0.0):
            nonlocal seen, inserted, duplicates
            deadline = time.monotonic() + budget
            while True:
                result = pipeline.consume_one(consumer, store, timeout=1.0 if budget else 0.0)
                if result is not None:
                    seen += 1
                    inserted += result is True
                    duplicates += result is False
                if not budget or time.monotonic() >= deadline:
                    break

        def classify():
            payload = client.get("/classification?source=usgs.earthquake.summary").json()
            if payload["sample_size"] >= 40 and (not labels or labels[-1] != payload["label"]):
                labels.append(payload["label"])
            return payload

        try:
            assigned = False
            for _ in range(20):
                consumer.poll(0.5)
                if consumer.assignment():
                    assigned = True
                    break
            if not assigned:
                raise RuntimeError("consumer was not assigned the test topic")
            next_send = time.monotonic()
            for index in range(STEADY_EVENTS):
                pipeline.send(producer, topic, record(index, invocation))
                sent += 1
                next_send += STEADY_SPACING
                if index % 5 == 4:
                    drain()
                    classify()
                time.sleep(max(0.0, next_send - time.monotonic()))
            producer.flush(10)
            drain(2.0)
            classify()

            for burst in range(BURSTS):
                for offset in range(BURST_SIZE):
                    pipeline.send(producer, topic, record(STEADY_EVENTS + burst * BURST_SIZE + offset, invocation))
                    sent += 1
                    time.sleep(0.01)
                drain(1.5)
                classify()
                time.sleep(max(0.0, BURST_PERIOD - 1.6))

            producer.flush(10)
            deadline = time.monotonic() + 20
            while seen < sent and time.monotonic() < deadline:
                drain(1.0)

            unique = store.db.execute("SELECT count(*), count(DISTINCT event_id) FROM events").fetchone()
            final = classify()
            member = consumer.memberid()
            stable = dict(rebalances)
        finally:
            consumer.close()
            store.close()
        os.environ.pop("LIVELENS_DB", None)

    if (sent, seen, inserted, duplicates) != (EXPECTED, EXPECTED, EXPECTED, 0):
        raise RuntimeError(f"label-flip ingest lost or duplicated events: sent={sent} seen={seen} "
                           f"inserted={inserted} duplicates={duplicates}")
    if unique != (EXPECTED, EXPECTED):
        raise RuntimeError(f"projection count mismatch: {unique}")
    if "STREAMING" not in labels or "MICRO_BATCH" not in labels:
        raise RuntimeError(f"labels did not flip: {labels}")
    if stable["revoked"] != 0 or stable["assigned"] != 1:
        raise RuntimeError(f"consumer rebalanced during ingest: {stable}")
    print(json.dumps({
        "events_sent": sent, "events_consumed": seen, "inserted": inserted, "duplicates": duplicates,
        "projection_rows": unique[0], "distinct_event_ids": unique[1],
        "labels_observed": labels, "final_label": final["label"], "final_sample_size": final["sample_size"],
        "rebalances_during_ingest": stable, "consumer_member_stable": bool(member),
        "scope": "local broker, synthetic USGS-shaped events, one consumer group; label flips are "
                 "driven by real arrival timing; no claim about live-feed completeness",
    }, indent=2))


if __name__ == "__main__":
    main()
