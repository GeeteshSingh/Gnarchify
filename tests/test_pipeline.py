import io
import json
import os
import tempfile
import threading
import unittest
import uuid
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest.mock import patch

from fastapi.testclient import TestClient

from livelens import api, pipeline, silver, wikimedia
from test_contract import WIKI_EVENT


class FrameTests(unittest.TestCase):
    def test_sse_frames_and_incomplete(self):
        self.assertEqual(list(pipeline.frames(io.BytesIO(
            b": heartbeat\nid: cursor\ndata: first\ndata: second\n\ndata: incomplete"
        ))), [(b"first\nsecond", "cursor")])

    def test_oversized_frame_fails_closed(self):
        with self.assertRaisesRegex(ValueError, "Q_PAYLOAD_TOO_LARGE"):
            list(pipeline.frames(io.BytesIO(b"data: " + b"x" * pipeline.MAX_FRAME + b"\n\n")))

    def test_invalid_value_is_quarantined_before_commit(self):
        class Message:
            def error(self): return None
            def value(self): return b"bad json"
            def topic(self): return "bronze"
            def partition(self): return 0
            def offset(self): return 4
        class Client:
            committed = False
            def poll(self, timeout): return Message()
            def commit(self, **kwargs): self.committed = True; return []
        client = Client()
        with tempfile.TemporaryDirectory() as tmp:
            store = silver.Silver(os.path.join(tmp, "db"))
            self.assertFalse(pipeline.consume_one(client, store))
            self.assertTrue(client.committed)
            rows = store.db.execute("SELECT topic, partition_id, offset_id, source, reason, digest FROM quarantine").fetchall()
            self.assertEqual(rows[0][:5], ("bronze", 0, 4, "wikimedia.recentchange", "Q_SCHEMA_INVALID"))
            self.assertEqual(len(rows[0][5]), 64)
            self.assertNotIn("bad json", repr(rows))
            store.close()

    def test_quarantine_failure_does_not_commit(self):
        class Message:
            def error(self): return None
            def value(self): return b"bad json"
            def topic(self): return "bronze"
            def partition(self): return 0
            def offset(self): return 4
        class Client:
            committed = False
            def poll(self, timeout): return Message()
            def commit(self, **kwargs): self.committed = True; return []
        class Store:
            def quarantine(self, *args): raise OSError("disk full")
        client = Client()
        with self.assertRaises(OSError):
            pipeline.consume_one(client, Store())
        self.assertFalse(client.committed)

    def test_commit_failure_then_redelivery_is_idempotent(self):
        now = datetime.now(timezone.utc)
        event = dict(WIKI_EVENT)
        event["meta"] = dict(event["meta"], dt=now.isoformat().replace("+00:00", "Z"))
        record = wikimedia.envelope(
            json.dumps(event).encode(), instance_id="123e4567-e89b-12d3-a456-426614174000",
            host="test-host", sequence=0, cursor=None, received_at=now,
        )
        class Message:
            def error(self): return None
            def value(self): return json.dumps(record).encode()
        class Client:
            fail = True
            def poll(self, timeout): return Message()
            def commit(self, **kwargs):
                if self.fail: raise OSError("commit failed")
                return []
        client = Client()
        with tempfile.TemporaryDirectory() as tmp:
            store = silver.Silver(os.path.join(tmp, "db"))
            with self.assertRaises(OSError):
                pipeline.consume_one(client, store)
            client.fail = False
            self.assertFalse(pipeline.consume_one(client, store))
            self.assertEqual(sum(count for _, count in store.counts()), 1)
            store.close()

    def test_api_reports_projection_only(self):
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {"LIVELENS_DB": os.path.join(tmp, "db")}):
            client = TestClient(api.app)
            self.assertEqual(client.get("/health").status_code, 503)
            store = silver.Silver(os.environ["LIVELENS_DB"])
            store.close()
            self.assertEqual(client.get("/health").json(), {"status": "ok", "scope": "projection only"})
            self.assertEqual(client.get("/metrics/windows").json(), {"windows": []})


@unittest.skipUnless(os.environ.get("LIVELENS_TEST_KAFKA") == "1", "set LIVELENS_TEST_KAFKA=1 for local broker")
class KafkaIntegrationTest(unittest.TestCase):
    def test_mock_sse_through_kafka_to_api(self):
        from confluent_kafka.admin import AdminClient, NewTopic

        topic = "livelens.test.phaseb." + uuid.uuid4().hex
        admin = AdminClient({"bootstrap.servers": "localhost:9092"})
        future = admin.create_topics([NewTopic(topic, 1, 1, config={"retention.ms": "3600000"})])[topic]
        future.result(20)
        event = dict(WIKI_EVENT)
        event["meta"] = dict(WIKI_EVENT["meta"], dt=datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"))
        event["user"] = "synthetic-user"
        event["title"] = "Synthetic test"
        body = b"id: mock-cursor\ndata: " + json.dumps(event).encode() + b"\n\n"

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream")
                self.end_headers()
                self.wfile.write(body)
            def log_message(self, *args): pass

        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        client = None
        try:
            endpoint = f"http://127.0.0.1:{server.server_port}/"
            producer = pipeline.producer("localhost:9092")
            self.assertEqual(pipeline.source(endpoint, producer, "LiveLensTestBot/0.1 (offline test)",
                                             limit=1, topic=topic), (1, "mock-cursor"))
            with tempfile.TemporaryDirectory() as tmp:
                path = os.path.join(tmp, "db")
                store = silver.Silver(path)
                client = pipeline.consumer("localhost:9092", "test-" + uuid.uuid4().hex, topic)
                result = None
                for _ in range(30):
                    result = pipeline.consume_one(client, store, timeout=1)
                    if result is not None:
                        break
                self.assertIs(result, True)
                with patch.dict(os.environ, {"LIVELENS_DB": path}):
                    response = TestClient(api.app).get("/metrics/windows")
                self.assertEqual(response.status_code, 200)
                self.assertEqual(sum(row["count"] for row in response.json()["windows"]), 1)
                store.close()
        finally:
            if client is not None:
                client.close()
            server.shutdown()
            server.server_close()
            thread.join()
