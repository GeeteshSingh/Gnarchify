"""Pre-Bronze quarantine proof: rejected source frames land on a bounded DLQ, payload-free.

A real local HTTP server streams SSE frames (two unusable, one valid). The real source adapter
reads it through a real producer, and a real consumer reads back the quarantine topic. Only counts,
reason codes and digest lengths are printed; no frame content.
"""

import json
import tempfile
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from confluent_kafka.admin import AdminClient, NewTopic

from livelens import contract, pipeline, silver

BASE = Path(__file__).resolve().parents[1]
BOOTSTRAP = "localhost:9092"
BAD_FRAMES = 2


def stream(valid_event):
    frames = [b"id: bad-1\ndata: not json\n\n", b"id: bad-2\ndata: {}\n\n",
              b"id: good\ndata: " + json.dumps(valid_event).encode() + b"\n\n"]
    return b"".join(frames)


class Handler(BaseHTTPRequestHandler):
    payload = b""

    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        self.wfile.write(self.payload)
        self.wfile.flush()
        self.close_connection = True

    def log_message(self, *args):
        pass


WIKI_EVENT = {
    "$schema": "/mediawiki/recentchange/1.0.0",
    "meta": {"dt": "2026-12-05T20:05:05.092Z", "domain": "commons.wikimedia.org",
             "id": "b8ac9eea-a6ee-45cf-b9c4-212050c2ebe1", "stream": "mediawiki.recentchange",
             "topic": "codfw.mediawiki.recentchange", "partition": 0, "offset": 2217619113},
    "id": 3553912436, "type": "edit", "namespace": 6, "title": "File:Example.jpg",
    "timestamp": 1796501104, "user": "YeraC", "bot": False, "wiki": "commonswiki",
}


def main():
    event = dict(WIKI_EVENT)
    topic = "livelens.test.quarantine." + uuid.uuid4().hex
    admin = AdminClient({"bootstrap.servers": BOOTSTRAP})
    admin.create_topics([NewTopic(topic, 1, 1, config={"retention.ms": "3600000"})])[topic].result(30)
    dlq = "livelens.test.quarantine.dlq." + uuid.uuid4().hex
    admin.create_topics([NewTopic(dlq, 1, 1, config={"retention.ms": "3600000"})])[dlq].result(30)

    Handler.payload = stream(event)
    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    url = f"http://127.0.0.1:{server.server_address[1]}/recentchange"
    producer = pipeline.producer(BOOTSTRAP)
    with tempfile.TemporaryDirectory() as tmp:
        state = pipeline.SourceState(str(Path(tmp) / "source.db"))
        try:
            pipeline.source(url, producer, "test-agent", state=state, limit=1,
                            topic=topic, quarantine_topic=dlq, retry_delay=time.sleep)
            rejected, reason = state.db.execute("SELECT rejected, last_reason FROM source_state").fetchone()
        finally:
            state.close()
    server.shutdown()
    producer.flush(10)

    consumer = pipeline.consumer(BOOTSTRAP, "quarantine-verify-" + uuid.uuid4().hex, dlq)
    records = []
    try:
        deadline = time.monotonic() + 20
        while time.monotonic() < deadline and len(records) < BAD_FRAMES:
            message = consumer.poll(1.0)
            if message is None or message.error():
                continue
            records.append(json.loads(message.value()))
    finally:
        consumer.close()

    store = silver.Silver(str(Path(tempfile.mkdtemp()) / "bronze.db"))
    consumer = pipeline.consumer(BOOTSTRAP, "quarantine-bronze-" + uuid.uuid4().hex, topic)
    delivered = 0
    try:
        deadline = time.monotonic() + 20
        while time.monotonic() < deadline and delivered < 1:
            if pipeline.consume_one(consumer, store, timeout=1.0) is not None:
                delivered += 1
    finally:
        consumer.close()
    store.close()

    codes = sorted({record["reason_code"] for record in records})
    if (rejected, len(records), delivered) != (BAD_FRAMES, BAD_FRAMES, 1):
        raise RuntimeError(f"quarantine mismatch: rejected={rejected} dlq={len(records)} bronze={delivered}")
    if not set(codes) <= set(contract.SCHEMA["$defs"]["quarantine_reason_code"]["enum"]):
        raise RuntimeError(f"unknown reason code on the DLQ: {codes}")
    for record in records:
        if set(record) != {"schema_version", "kind", "source_id", "reason_code", "payload_sha256", "observed_at"}:
            raise RuntimeError(f"unexpected DLQ fields: {sorted(record)}")
        if len(record["payload_sha256"]) != 64:
            raise RuntimeError("DLQ digest is not a sha256")
    if rejected != BAD_FRAMES:
        raise RuntimeError("source rejection counter does not match the DLQ")
    print(json.dumps({
        "source_frames": BAD_FRAMES + 1, "source_rejected": rejected, "bronze_records": delivered,
        "dlq_records": len(records), "dlq_reason_codes": codes,
        "dlq_fields": sorted(records[0]), "dlq_digest_lengths": sorted({len(r["payload_sha256"]) for r in records}),
        "payload_bytes_on_dlq": False, "cap_per_process": pipeline.MAX_QUARANTINE_RECORDS,
        "scope": "local broker and a loopback SSE fixture; a rejected frame is counted in source_state "
                 "and mirrored once on the DLQ with no payload; not a delivery guarantee",
    }, indent=2))


if __name__ == "__main__":
    main()
