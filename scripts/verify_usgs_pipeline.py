"""One real USGS poll through an isolated local Kafka topic and SQLite projection."""

import os
import tempfile
import uuid

from confluent_kafka.admin import AdminClient, NewTopic
from fastapi.testclient import TestClient

from livelens import api, bounded_sources, pipeline, silver


def main():
    endpoint = "localhost:9092"
    topic = "livelens.bronze.usgs.smoke." + uuid.uuid4().hex
    admin = AdminClient({"bootstrap.servers": endpoint})
    admin.create_topics([NewTopic(topic, 1, 1, config={
        "retention.ms": "86400000", "segment.ms": "3600000", "segment.bytes": "67108864"
    })])[topic].result(30)
    state_path = os.environ.get("LIVELENS_USGS_STATE", os.path.expanduser("~/.capy/work/livelens-usgs-verification.sqlite3"))
    state = bounded_sources.PollState(state_path)
    try:
        records = bounded_sources.poll_usgs(state=state, instance_id=str(uuid.uuid4()), host="local-verification")
        if not records:
            state.failed(bounded_sources.USGS_URL, "empty_smoke")
            raise RuntimeError("USGS returned no events; smoke cannot demonstrate event traversal")
        producer = pipeline.producer(endpoint)
        bounded_sources.publish_usgs(records, state=state, producer=producer, topic=topic)
    finally:
        state.close()
    with tempfile.TemporaryDirectory() as tmp:
        path = os.path.join(tmp, "silver.sqlite3")
        store = silver.Silver(path)
        client = pipeline.consumer(endpoint, "usgs-smoke-" + uuid.uuid4().hex, topic)
        try:
            admitted = 0
            for _ in range(60):
                result = pipeline.consume_one(client, store)
                if result is not None:
                    if not result:
                        raise RuntimeError("USGS smoke record was duplicated or quarantined")
                    admitted += 1
                if admitted == len(records):
                    break
            os.environ["LIVELENS_DB"] = path
            response = TestClient(api.app).get("/metrics/windows?source=usgs.earthquake.summary")
            total = sum(row["count"] for row in response.json()["windows"])
            if admitted != len(records) or total != len(records) or response.status_code != 200:
                raise RuntimeError("USGS smoke count mismatch")
            print(f"source=usgs bronze_acknowledged={len(records)} silver_committed={admitted} gold_count={total} api_http={response.status_code} payloads=withheld")
        finally:
            client.close()
            store.close()


if __name__ == "__main__":
    main()
