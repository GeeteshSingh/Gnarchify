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

    def test_tombstone_is_durably_quarantined(self):
        class Message:
            def error(self): return None
            def value(self): return None
            def topic(self): return "bronze"
            def partition(self): return 0
            def offset(self): return 5
        class Client:
            committed = False
            def poll(self, timeout): return Message()
            def commit(self, **kwargs): self.committed = True; return []
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "db")
            store = silver.Silver(path)
            client = Client()
            self.assertFalse(pipeline.consume_one(client, store))
            self.assertTrue(client.committed)
            store.close()
            store = silver.Silver(path)
            self.assertEqual(store.db.execute("SELECT reason FROM quarantine").fetchone(), ("Q_SCHEMA_INVALID",))
            store.close()

    def test_tombstone_quarantine_failure_does_not_commit(self):
        class Message:
            def error(self): return None
            def value(self): return None
            def topic(self): return "bronze"
            def partition(self): return 0
            def offset(self): return 5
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

    def test_collision_is_quarantined_before_commit(self):
        now = datetime.now(timezone.utc)
        event = dict(WIKI_EVENT)
        event["meta"] = dict(event["meta"], dt=now.isoformat().replace("+00:00", "Z"))
        kwargs = dict(instance_id="123e4567-e89b-12d3-a456-426614174000",
                      host="test-host", sequence=0, cursor=None, received_at=now)
        first = wikimedia.envelope(json.dumps(event).encode(), **kwargs)
        event["title"] = "a different title"
        second = wikimedia.envelope(json.dumps(event).encode(), **kwargs)
        class Message:
            def error(self): return None
            def value(self): return json.dumps(second).encode()
            def topic(self): return "bronze"
            def partition(self): return 0
            def offset(self): return 6
        class Client:
            committed = False
            def poll(self, timeout): return Message()
            def commit(self, **kwargs): self.committed = True; return []
        with tempfile.TemporaryDirectory() as tmp:
            store = silver.Silver(os.path.join(tmp, "db"))
            store.apply(first)
            client = Client()
            self.assertFalse(pipeline.consume_one(client, store))
            self.assertTrue(client.committed)
            self.assertEqual(store.db.execute("SELECT reason FROM quarantine").fetchone(), ("Q_EVENT_ID_MISMATCH",))
            self.assertEqual(sum(count for _, count in store.counts()), 1)
            store.close()

    def test_source_restart_and_failed_ack_preserve_cursor(self):
        now = datetime.now(timezone.utc)
        event = dict(WIKI_EVENT)
        event["meta"] = dict(event["meta"], dt=now.isoformat().replace("+00:00", "Z"))
        frame = b"id: cursor-1\ndata: " + json.dumps(event).encode() + b"\n\n"
        class Headers:
            def get_content_type(self): return "text/event-stream"
        class Response(io.BytesIO):
            headers = Headers()
        requests = []
        def open_mock(request, timeout):
            requests.append(request.get_header("Last-event-id"))
            return Response(frame if len(requests) == 1 else frame.replace(b"cursor-1", b"cursor-2"))
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "state.db")
            state = pipeline.SourceState(path)
            with patch.object(pipeline, "urlopen", open_mock), patch.object(pipeline, "send"):
                pipeline.source("http://localhost/mock", object(), "test", state=state, limit=1)
            state.close()
            state = pipeline.SourceState(path)
            with patch.object(pipeline, "urlopen", open_mock), patch.object(pipeline, "send", side_effect=RuntimeError("ack failed")):
                with self.assertRaises(RuntimeError):
                    pipeline.source("http://localhost/mock", object(), "test", state=state, limit=1)
            self.assertEqual(requests, [None, "cursor-1"])
            self.assertEqual(state.cursor("http://localhost/mock", pipeline.BRONZE), "cursor-1")
            state.close()

    def test_source_reconnects_with_acknowledged_cursor_and_backs_off(self):
        now = datetime.now(timezone.utc)
        event = dict(WIKI_EVENT)
        event["meta"] = dict(event["meta"], dt=now.isoformat().replace("+00:00", "Z"))
        frame = b"id: cursor-1\ndata: " + json.dumps(event).encode() + b"\n\n"
        class Headers:
            def get_content_type(self): return "text/event-stream"
        class Response(io.BytesIO):
            headers = Headers()
        requests, delays = [], []
        def open_mock(request, timeout):
            requests.append(request.get_header("Last-event-id"))
            return Response(frame if len(requests) == 1 else frame.replace(b"cursor-1", b"cursor-2"))
        with tempfile.TemporaryDirectory() as tmp:
            state = pipeline.SourceState(os.path.join(tmp, "state.db"))
            with patch.object(pipeline, "urlopen", open_mock), patch.object(pipeline, "send"):
                self.assertEqual(pipeline.source("http://localhost/mock", object(), "test", state=state,
                                                 limit=2, retry_delay=delays.append), (2, "cursor-2"))
            self.assertEqual(requests, [None, "cursor-1"])
            self.assertEqual(len(delays), 1)
            self.assertGreater(delays[0], 0)
            state.close()

    def test_malformed_source_frame_keeps_cursor_and_counts_rejection(self):
        class Headers:
            def get_content_type(self): return "text/event-stream"
        class Response(io.BytesIO):
            headers = Headers()
        with tempfile.TemporaryDirectory() as tmp:
            state = pipeline.SourceState(os.path.join(tmp, "state.db"))
            state.acknowledge("http://localhost/mock", pipeline.BRONZE, "prior")
            with patch.object(pipeline, "urlopen", return_value=Response(b"id: next\ndata: invalid\n\n")):
                with self.assertRaises(ValueError):
                    pipeline.source("http://localhost/mock", object(), "test", state=state, limit=1)
            self.assertEqual(state.cursor("http://localhost/mock", pipeline.BRONZE), "prior")
            self.assertEqual(state.db.execute("SELECT rejected FROM source_state").fetchone(), (1,))
            state.close()

    def test_checkpoint_failure_after_broker_ack_fails_closed(self):
        now = datetime.now(timezone.utc)
        event = dict(WIKI_EVENT)
        event["meta"] = dict(event["meta"], dt=now.isoformat().replace("+00:00", "Z"))
        frame = b"id: next\ndata: " + json.dumps(event).encode() + b"\n\n"
        class Headers:
            def get_content_type(self): return "text/event-stream"
        class Response(io.BytesIO):
            headers = Headers()
        with tempfile.TemporaryDirectory() as tmp:
            state = pipeline.SourceState(os.path.join(tmp, "state.db"))
            state.acknowledge("http://localhost/mock", pipeline.BRONZE, "prior")
            with patch.object(pipeline, "urlopen", return_value=Response(frame)), \
                 patch.object(pipeline, "send") as send, \
                 patch.object(state, "acknowledge", side_effect=RuntimeError("checkpoint failed")):
                with self.assertRaisesRegex(RuntimeError, "checkpoint failed"):
                    pipeline.source("http://localhost/mock", object(), "test", state=state, limit=1)
                send.assert_called_once()
            self.assertEqual(state.cursor("http://localhost/mock", pipeline.BRONZE), "prior")
            state.close()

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
            with tempfile.TemporaryDirectory() as tmp:
                state = pipeline.SourceState(os.path.join(tmp, "source.db"))
                self.assertEqual(pipeline.source(endpoint, producer, "LiveLensTestBot/0.1 (offline test)",
                                                 state=state, limit=1, topic=topic), (1, "mock-cursor"))
                state.close()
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
