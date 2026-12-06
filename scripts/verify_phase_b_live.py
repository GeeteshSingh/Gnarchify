"""Bounded live smoke check; prints counts only, never source payloads or identifiers."""

import os
import tempfile
import uuid

from confluent_kafka.admin import AdminClient, NewTopic
from fastapi.testclient import TestClient

from livelens import api, pipeline, silver


def main():
    agent = os.environ.get("LIVELENS_USER_AGENT")
    if not agent:
        raise SystemExit("LIVELENS_USER_AGENT is required")
    bootstrap = "localhost:9092"
    topic = "livelens.bronze.smoke." + uuid.uuid4().hex
    admin = AdminClient({"bootstrap.servers": bootstrap})
    admin.create_topics([NewTopic(topic, 1, 1, config={
        "retention.ms": "86400000", "segment.ms": "3600000", "segment.bytes": "67108864"
    })])[topic].result(30)
    with tempfile.TemporaryDirectory() as tmp:
        state = pipeline.SourceState(os.path.join(tmp, "source.sqlite3"))
        try:
            count, _ = pipeline.source(
                "https://stream.wikimedia.org/v2/stream/recentchange",
                pipeline.producer(bootstrap), agent, state=state, limit=3, topic=topic,
            )
        finally:
            state.close()
        path = os.path.join(tmp, "silver.sqlite3")
        store = silver.Silver(path)
        consumer = pipeline.consumer(bootstrap, "livelens-smoke-" + uuid.uuid4().hex, topic)
        try:
            received = 0
            for _ in range(40):
                result = pipeline.consume_one(consumer, store)
                if result is not None:
                    received += 1
                if received == count:
                    break
            os.environ["LIVELENS_DB"] = path
            client = TestClient(api.app)
            health = client.get("/health")
            metrics = client.get("/metrics/windows")
            total = sum(row["count"] for row in metrics.json()["windows"])
            if count != 3 or received != 3 or total != 3 or health.status_code != 200:
                raise RuntimeError("live smoke count mismatch")
            print(f"bronze_acknowledged={count} silver_committed={received} gold_count={total} api_health={health.status_code}")
            print("source=wikimedia live=true payloads=withheld")
        finally:
            consumer.close()
            store.close()


if __name__ == "__main__":
    main()
