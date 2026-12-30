import http.client
import io
import hashlib
import json
import multiprocessing
import os
import subprocess
import sys
import tempfile
import threading
import unittest
import uuid
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest.mock import patch

from fastapi.testclient import TestClient

from livelens import api, bounded_sources, contract, csv_ingest, pipeline, silver, wikimedia
from support import child_env, clean_env, reset_request_budget
from test_contract import USGS_FEATURE, WIKI_EVENT


def die_after_projection(path, record):
    class Message:
        def error(self): return None
        def value(self): return json.dumps(record).encode()
    class Client:
        def poll(self, timeout): return Message()
        def commit(self, **kwargs): os._exit(73)
    pipeline.consume_one(Client(), silver.Silver(path))


class LabelFlipInvariantTests(unittest.TestCase):
    def records(self):
        """Arrival pattern anchored near now: the detector judges idleness against wall clock."""
        base = datetime.now(timezone.utc) - timedelta(seconds=45)
        offsets, t = [], 0.0
        for _ in range(45):
            t += 0.05
            offsets.append(t)
        for _ in range(10):
            for step in range(4):
                t = t + (3.0 if step == 0 else 0.01)
                offsets.append(t)
        feature = dict(USGS_FEATURE)
        out = []
        for index, offset in enumerate(offsets):
            item = json.loads(json.dumps(feature))
            item["id"] = f"flip-{index:03d}"
            item["properties"] = dict(item["properties"], time=1796501100000 + index,
                                      updated=1796501100000 + index)
            raw = json.dumps({"type": "FeatureCollection", "features": [item]}, separators=(",", ":")).encode()
            out.append(bounded_sources.usgs_records(
                raw, received_at=base + timedelta(seconds=offset), endpoint="https://example.test/feed",
                instance_id="123e4567-e89b-12d3-a456-426614174000", host="test-host")[0])
        return out

    def test_label_flips_while_consuming_without_loss_or_duplicates(self):
        records = self.records()
        reset_request_budget()
        with tempfile.TemporaryDirectory() as tmp, clean_env({"LIVELENS_DB": os.path.join(tmp, "db")}):
            store = silver.Silver(os.environ["LIVELENS_DB"])
            client = TestClient(api.app)
            labels, results = [], []
            try:
                for record in records:
                    class Message:
                        def error(self): return None
                        def value(self): return json.dumps(record).encode()
                        def topic(self): return "bronze"
                        def partition(self): return 0
                        def offset(self): return 0
                    class Client:
                        def poll(self, timeout): return Message()
                        def commit(self, **kwargs): return []
                    results.append(pipeline.consume_one(Client(), store))
                    if len(results) % 5 and len(results) != 85:
                        continue
                    response = client.get("/classification?source=usgs.earthquake.summary")
                    self.assertEqual(response.status_code, 200, response.text)
                    payload = response.json()
                    self.assertIn("sample_size", payload)
                    self.assertIn("override_applied", payload)
                    self.assertIn("computed_label", payload)
                    if payload["sample_size"] >= 40 and (not labels or labels[-1] != payload["label"]):
                        labels.append(payload["label"])
                count, distinct = store.db.execute("SELECT count(*), count(DISTINCT event_id) FROM events").fetchone()
            finally:
                store.close()
            self.assertEqual(len(records), 85)
            self.assertEqual(results, [True] * 85)
            self.assertEqual((count, distinct), (85, 85))
            # The label must change mid-ingest; which labels appear depends on the wall clock the
            # detector judges idleness against, so only the change and the settled class are asserted.
            self.assertGreaterEqual(len(set(labels)), 2, labels)
            self.assertEqual(labels[-1], "MICRO_BATCH")


class PreBronzeQuarantineTests(unittest.TestCase):
    def source(self, payload, quarantine_topic="q", records=None, limit=1):
        class Headers:
            def get_content_type(self): return "text/event-stream"
        class Response(io.BytesIO):
            headers = Headers()
        class Producer:
            def produce(self, topic, key=None, value=None):
                records.append((topic, key, value))
        now = datetime.now(timezone.utc)
        event = dict(WIKI_EVENT)
        event["meta"] = dict(event["meta"], dt=now.isoformat().replace("+00:00", "Z"))
        stream = b"id: a\ndata: invalid\n\nid: b\ndata: " + json.dumps(event).encode() + b"\n\n"
        with tempfile.TemporaryDirectory() as tmp:
            state = pipeline.SourceState(os.path.join(tmp, "state.db"))
            with patch.object(pipeline, "urlopen", return_value=Response(stream)), \
                 patch.object(pipeline, "send"):
                result = pipeline.source("http://localhost/mock", Producer(), "test", state=state,
                                         limit=limit, quarantine_topic=quarantine_topic)
            state.close()
        return result

    def test_rejected_frame_produces_reason_and_digest_only(self):
        records = []
        self.assertEqual(self.source(None, records=records), (1, "b"))
        self.assertEqual(len(records), 1)
        topic, key, value = records[0]
        self.assertEqual(topic, "q")
        record = json.loads(value)
        self.assertEqual(record["kind"], "pre_bronze_rejection")
        self.assertEqual(record["source_id"], contract.WIKIMEDIA)
        self.assertIn(record["reason_code"], contract.SCHEMA["$defs"]["quarantine_reason_code"]["enum"])
        self.assertEqual(len(record["payload_sha256"]), 64)
        self.assertEqual(key, record["payload_sha256"].encode("ascii"))
        self.assertNotIn(b"invalid", value)
        self.assertEqual(set(record), {"schema_version", "kind", "source_id", "reason_code",
                                      "payload_sha256", "observed_at"})

    def test_no_quarantine_topic_keeps_counter_only(self):
        records = []
        self.source(None, quarantine_topic=None, records=records)
        self.assertEqual(records, [])

    def test_quarantine_capacity_is_bounded(self):
        records = []
        with patch.object(pipeline, "MAX_QUARANTINE_RECORDS", 0):
            self.source(None, records=records)
        self.assertEqual(records, [])


class ConsumerHealthTests(unittest.TestCase):
    def retriable_client(self):
        """Unknown-topic is the startup error the consumer must survive, and it is not retriable()."""
        class Message:
            def error(self):
                from confluent_kafka import KafkaError
                return KafkaError(KafkaError.UNKNOWN_TOPIC_OR_PART)
        class Client:
            def poll(self, timeout): return Message()
            def commit(self, **kwargs): return []
        return Client()

    def test_retriable_errors_accumulate_then_degrade_health(self):
        with tempfile.TemporaryDirectory() as tmp, clean_env({"LIVELENS_DB": os.path.join(tmp, "db")}):
            store = silver.Silver(os.environ["LIVELENS_DB"])
            try:
                client = self.retriable_client()
                for _ in range(pipeline.RETRIABLE_DEGRADE_THRESHOLD - 1):
                    self.assertIsNone(pipeline.consume_one(client, store, timeout=0))
                health = TestClient(api.app).get("/health").json()
                self.assertEqual(health["components"]["consumer"]["status"], "retrying")
                self.assertEqual(health["overall_status"],
                                 "degraded" if health["components"]["broker"]["status"] != "reachable"
                                 or health["components"]["source"]["status"] != "recent_ack" else "ok")
                pipeline.consume_one(client, store, timeout=0)
                counters = store.consumer_health()
                self.assertEqual(counters["consecutive_retriable"], pipeline.RETRIABLE_DEGRADE_THRESHOLD)
                self.assertEqual(counters["total_retriable"], pipeline.RETRIABLE_DEGRADE_THRESHOLD)
                health = TestClient(api.app).get("/health").json()
                self.assertEqual(health["components"]["consumer"]["status"], "degraded")
                self.assertEqual(health["overall_status"], "degraded")
                self.assertEqual(health["components"]["consumer"]["degrade_threshold"],
                                 pipeline.RETRIABLE_DEGRADE_THRESHOLD)
                store.consumer_progress()
                self.assertEqual(store.consumer_health()["consecutive_retriable"], 0)
                health = TestClient(api.app).get("/health").json()
                self.assertEqual(health["components"]["consumer"]["status"], "progressing")
            finally:
                store.close()

    def test_stale_heartbeat_degrades_health(self):
        with tempfile.TemporaryDirectory() as tmp, clean_env({"LIVELENS_DB": os.path.join(tmp, "db")}):
            store = silver.Silver(os.environ["LIVELENS_DB"])
            try:
                store.consumer_heartbeat()
                fresh = TestClient(api.app).get("/health").json()["components"]["consumer"]
                self.assertEqual(fresh["status"], "quiet")
                self.assertLess(fresh["heartbeat_age_seconds"], pipeline.CONSUMER_STALE_SECONDS)
                old = (datetime.now(timezone.utc)
                       - timedelta(seconds=pipeline.CONSUMER_STALE_SECONDS + 5)).isoformat(
                           timespec="milliseconds").replace("+00:00", "Z")
                with store.db:
                    store.db.execute("UPDATE consumer_health SET last_heartbeat_at=?", (old,))
                health = TestClient(api.app).get("/health").json()
                self.assertEqual(health["components"]["consumer"]["status"], "degraded")
                self.assertIn("not polled recently", health["components"]["consumer"]["reason"])
                self.assertGreater(health["components"]["consumer"]["heartbeat_age_seconds"],
                                   pipeline.CONSUMER_STALE_SECONDS)
            finally:
                store.close()

    def test_absent_counters_are_unknown_not_ok(self):
        with tempfile.TemporaryDirectory() as tmp, clean_env({"LIVELENS_DB": os.path.join(tmp, "db")}):
            silver.Silver(os.environ["LIVELENS_DB"]).close()
            consumer = TestClient(api.app).get("/health").json()["components"]["consumer"]
            self.assertEqual(consumer["status"], "unknown")
            self.assertIn("no consumer counters", consumer["reason"])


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
            self.assertEqual(rows[0][:5], ("bronze", 0, 4, "unknown", "Q_SCHEMA_INVALID"))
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
            def quarantine(self, *args, **kwargs): raise OSError("disk full")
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
            def quarantine(self, *args, **kwargs): raise OSError("disk full")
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

    def test_source_reconnects_when_the_chunked_stream_is_cut(self):
        now = datetime.now(timezone.utc)
        event = dict(WIKI_EVENT)
        event["meta"] = dict(event["meta"], dt=now.isoformat().replace("+00:00", "Z"))
        frame = b"id: cursor-1\ndata: " + json.dumps(event).encode() + b"\n\n"
        class Headers:
            def get_content_type(self): return "text/event-stream"
        class CutStream(io.BytesIO):
            headers = Headers()
            def readline(self, limit=-1):
                line = super().readline(limit)
                if not line:
                    raise http.client.IncompleteRead(b"")
                return line
        requests, delays = [], []
        def open_mock(request, timeout):
            requests.append(request.get_header("Last-event-id"))
            return CutStream(frame if len(requests) == 1 else frame.replace(b"cursor-1", b"cursor-2"))
        with tempfile.TemporaryDirectory() as tmp:
            state = pipeline.SourceState(os.path.join(tmp, "state.db"))
            with patch.object(pipeline, "urlopen", open_mock), patch.object(pipeline, "send"):
                self.assertEqual(pipeline.source("http://localhost/mock", object(), "test", state=state,
                                                 limit=2, retry_delay=delays.append), (2, "cursor-2"))
            self.assertEqual(requests, [None, "cursor-1"])
            self.assertEqual(len(delays), 1)
            state.close()

    def test_rejected_source_frame_is_counted_and_skipped(self):
        now = datetime.now(timezone.utc)
        event = dict(WIKI_EVENT)
        event["meta"] = dict(event["meta"], dt=now.isoformat().replace("+00:00", "Z"))
        class Headers:
            def get_content_type(self): return "text/event-stream"
        class Response(io.BytesIO):
            headers = Headers()
        stream = (b"id: bad\ndata: invalid\n\nid: good\ndata: "
                  + json.dumps(event).encode() + b"\n\n")
        with tempfile.TemporaryDirectory() as tmp:
            state = pipeline.SourceState(os.path.join(tmp, "state.db"))
            state.acknowledge("http://localhost/mock", pipeline.BRONZE, "prior")
            with patch.object(pipeline, "urlopen", return_value=Response(stream)), \
                 patch.object(pipeline, "send") as send:
                self.assertEqual(pipeline.source("http://localhost/mock", object(), "test",
                                                 state=state, limit=1), (1, "good"))
            self.assertEqual(send.call_count, 1)
            rejected, reason = state.db.execute(
                "SELECT rejected, last_reason FROM source_state").fetchone()
            self.assertEqual(rejected, 1)
            self.assertIn(reason, contract.SCHEMA["$defs"]["quarantine_reason_code"]["enum"])
            self.assertEqual(state.cursor("http://localhost/mock", pipeline.BRONZE), "good")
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
        with tempfile.TemporaryDirectory() as tmp, clean_env({"LIVELENS_DB": os.path.join(tmp, "db")}):
            client = TestClient(api.app)
            self.assertEqual(client.get("/health").status_code, 503)
            store = silver.Silver(os.environ["LIVELENS_DB"])
            store.close()
            health = client.get("/health").json()
            self.assertEqual(health["status"], "ok")
            self.assertEqual(health["overall_status"], "degraded")
            self.assertEqual(health["components"]["projection"]["status"], "readable")
            self.assertEqual(health["components"]["broker"]["status"], "unknown")
            self.assertEqual(client.get("/metrics/windows").json()["windows"], [])
            self.assertEqual(client.get("/provenance").json()["replay"]["status"], "unknown")
            self.assertEqual(client.get("/metrics/anomalies").json()["windows"], [])
            with patch.object(pipeline, "source") as source, patch.object(pipeline, "consumer") as consumer:
                classification = client.get("/classification").json()
                self.assertEqual(classification["label"], "UNKNOWN")
                self.assertEqual(classification["sample_size"], 0)
                self.assertEqual(classification["classification_kind"], "instantaneous_sample")
                self.assertEqual(classification["stability"], "not_established")
                self.assertIn("uncalibrated", classification["confidence_basis"])
                source.assert_not_called()
                consumer.assert_not_called()

    def test_source_health_reports_ack_and_rejection_without_cursor(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "source.db")
            state = pipeline.SourceState(path)
            state.acknowledge("http://localhost/mock", "test", "private-cursor")
            with clean_env({"LIVELENS_SOURCE_DB": path}):
                result = api.source_status()
                self.assertEqual(result["status"], "recent_ack")
                self.assertEqual(result["process_liveness"], "unknown")
                self.assertNotIn("private-cursor", repr(result))
                state.reject("http://localhost/mock", "test", "Q_SCHEMA_INVALID")
                self.assertEqual(api.source_status()["status"], "rejected")
                state.db.execute("UPDATE source_state SET acknowledged_at='2000-01-01T00:00:00Z', rejected_at=NULL")
                state.db.commit()
                self.assertEqual(api.source_status()["status"], "unknown")
            state.close()

    def test_anomaly_api_reports_only_scored_observed_windows(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "db")
            store = silver.Silver(path)
            from livelens import anomaly
            values = [2 + (i % 2) for i in range(anomaly.MIN_BASELINE)] + [100]
            with store.db:
                store.db.executemany("INSERT INTO minute_counts VALUES (?, ?)",
                                     [(f"2026-12-05T20:{i:02d}:00Z", count)
                                      for i, count in enumerate(values)])
            with clean_env({"LIVELENS_DB": path}):
                result = TestClient(api.app).get("/metrics/anomalies").json()
            self.assertTrue(result["windows"][-1]["is_anomaly"])
            self.assertIn("uncalibrated", result["calibration"])
            self.assertIn("missing minutes are not treated as zero", result["limitations"])
            store.close()

    def test_broker_probe_has_measurement_time_and_no_error_details(self):
        with clean_env({"LIVELENS_KAFKA_BOOTSTRAP": "localhost:9092"}):
            with patch.object(api, "AdminClient", side_effect=RuntimeError("private error")):
                result = api.broker_status()
                self.assertEqual(result["status"], "unavailable")
                self.assertIsNotNone(result["checked_at"])
                self.assertNotIn("private error", repr(result))

    def test_process_death_after_projection_redelivery_is_idempotent(self):
        now = datetime.now(timezone.utc)
        event = dict(WIKI_EVENT)
        event["meta"] = dict(event["meta"], dt=now.isoformat().replace("+00:00", "Z"))
        record = wikimedia.envelope(
            json.dumps(event).encode(), instance_id="123e4567-e89b-12d3-a456-426614174000",
            host="test-host", sequence=0, cursor=None, received_at=now,
        )
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "db")
            process = multiprocessing.Process(target=die_after_projection, args=(path, record))
            process.start()
            process.join(30)
            self.assertEqual(process.exitcode, 73)
            store = silver.Silver(path)
            self.assertFalse(store.apply(record))
            self.assertEqual(sum(count for _, count in store.counts()), 1)
            store.close()


@unittest.skipUnless(os.environ.get("LIVELENS_TEST_KAFKA") == "1", "set LIVELENS_TEST_KAFKA=1 for local broker")
class KafkaIntegrationTest(unittest.TestCase):
    def test_csv_real_ack_failure_then_retry_projects_once(self):
        from confluent_kafka.admin import AdminClient, NewTopic

        topic = "livelens.test.csvretry." + uuid.uuid4().hex
        admin = AdminClient({"bootstrap.servers": "localhost:9092"})
        admin.create_topics([NewTopic(topic, 1, 1, config={"retention.ms": "3600000"})])[topic].result(20)
        now = datetime.now(timezone.utc)
        raw = ("time,name\n" + now.isoformat() + ",synthetic-a\n" + now.isoformat() + ",synthetic-b\n").encode()
        kwargs = dict(received_at=now, file_mtime=now, instance_id=str(uuid.uuid4()), host="test-host", topic=topic)
        with tempfile.TemporaryDirectory() as tmp:
            state_path = os.path.join(tmp, "csv-state.db")
            state = csv_ingest.CsvState(state_path)
            producer = pipeline.producer("localhost:9092")
            spool_dir = os.path.join(tmp, "spool")
            records = bounded_sources.csv_records(raw, received_at=now, file_mtime=now,
                                                  instance_id=kwargs["instance_id"], host="test-host")
            real_send = pipeline.send
            calls = []
            def fail_second(client, dest, record, *, from_spool=False):
                calls.append(from_spool)
                if len(calls) == 2:
                    raise RuntimeError("injected failure")
                real_send(client, dest, record, from_spool=from_spool)
            with patch.object(pipeline, "send", side_effect=fail_second):
                with self.assertRaises(RuntimeError):
                    csv_ingest.publish_csv(raw, **kwargs, state=state, spool_dir=spool_dir, producer=producer)
            digest = hashlib.sha256(raw).hexdigest()
            self.assertEqual(calls, [True, True])
            self.assertEqual(state.db.execute("SELECT total, acknowledged, stage, uncertain_runs FROM csv_batches").fetchone(),
                             (2, 1, "failed", 1))
            state.close()
            state = csv_ingest.CsvState(state_path)
            self.assertEqual(csv_ingest.publish_csv(raw, **kwargs, state=state, spool_dir=spool_dir, producer=producer), 2)
            state.close()
            store = silver.Silver(os.path.join(tmp, "projection.db"))
            client = pipeline.consumer("localhost:9092", "csv-retry-" + uuid.uuid4().hex, topic)
            results = []
            try:
                for _ in range(40):
                    result = pipeline.consume_one(client, store, timeout=1)
                    if result is not None:
                        results.append(result)
                    if len(results) == 3:
                        break
                self.assertEqual(results.count(True), 2)
                self.assertEqual(results.count(False), 1)
                self.assertEqual(store.db.execute("SELECT sum(count) FROM source_counts WHERE source='upload.csv'").fetchone()[0], 2)
            finally:
                client.close()
                store.close()

    def test_synthetic_pipeline_replay_script(self):
        env = child_env(PYTHONPATH=os.path.join(os.path.dirname(__file__), "..", "src"))
        script = os.path.join(os.path.dirname(__file__), "..", "scripts", "verify_pipeline_replay.py")
        result = subprocess.run([sys.executable, script, "--runs", "3"], env=env,
                                capture_output=True, text=True, timeout=120, check=True)
        self.assertIn("label=PIPELINE_REPLAY source=synthetic", result.stdout)
        self.assertIn("runs=3 runs_match=true", result.stdout)
        digests = [line.split("=", 1)[1] for line in result.stdout.splitlines() if line.startswith("digests=")]
        self.assertEqual(len(digests), 1)
        values = digests[0].split(",")
        self.assertEqual(len(values), 3)
        self.assertEqual(len(set(values)), 1)
        self.assertEqual(len(values[0]), 64)

    def test_csv_cli_retry_through_kafka_is_idempotent(self):
        from confluent_kafka import TopicPartition
        from confluent_kafka.admin import AdminClient, NewTopic

        topic = "livelens.test.csv." + uuid.uuid4().hex
        admin = AdminClient({"bootstrap.servers": "localhost:9092"})
        admin.create_topics([NewTopic(topic, 1, 1, config={"retention.ms": "3600000"})])[topic].result(20)
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "synthetic.csv")
            with open(path, "wb") as stream:
                stream.write(b"name\nsynthetic-a\nsynthetic-b\n")
            state_path = os.path.join(tmp, "csv-state.db")
            env = child_env(PYTHONPATH=os.path.join(os.path.dirname(__file__), "..", "src"))
            command = [sys.executable, "-m", "livelens", "csv-ingest", "--file", path,
                       "--confirm-publish", "--csv-state", state_path, "--topic", topic]
            first = subprocess.run(command, env=env, capture_output=True, text=True, timeout=30, check=True)
            self.assertEqual(first.stdout.strip(), "csv_acknowledged=2 published=1")
            os.utime(path, (os.stat(path).st_atime, os.stat(path).st_mtime + 2))
            second = subprocess.run(command, env=env, capture_output=True, text=True, timeout=30, check=True)
            self.assertEqual(second.stdout.strip(), "csv_acknowledged=2 published=1")
            store = silver.Silver(os.path.join(tmp, "projection.db"))
            client = pipeline.consumer("localhost:9092", "csv-test-" + uuid.uuid4().hex, topic)
            results = []
            try:
                for _ in range(40):
                    result = pipeline.consume_one(client, store, timeout=1)
                    if result is not None:
                        results.append(result)
                    if len(results) == 4:
                        break
                self.assertEqual(results.count(True), 2)
                self.assertEqual(results.count(False), 2)
                self.assertEqual(store.db.execute("SELECT count(*) FROM events").fetchone()[0], 2)
                self.assertEqual(store.db.execute("SELECT count(*) FROM quarantine").fetchone()[0], 0)
            finally:
                client.close()
                store.close()

    def test_real_first_broker_ack_then_injected_second_failure_is_counted(self):
        from confluent_kafka.admin import AdminClient, NewTopic

        topic = "livelens.test.phasec." + uuid.uuid4().hex
        admin = AdminClient({"bootstrap.servers": "localhost:9092"})
        admin.create_topics([NewTopic(topic, 1, 1, config={"retention.ms": "3600000"})])[topic].result(20)
        now = datetime.now(timezone.utc)
        event = dict(USGS_FEATURE)
        event["properties"] = dict(USGS_FEATURE["properties"],
                                   time=int(now.timestamp() * 1000), updated=int(now.timestamp() * 1000))
        raw = json.dumps({"type": "FeatureCollection", "features": [event]}).encode()
        record = bounded_sources.usgs_records(raw, received_at=now, instance_id=str(uuid.uuid4()),
                                              host="test-host", endpoint="https://example.test/feed")[0]
        with tempfile.TemporaryDirectory() as tmp:
            state = bounded_sources.PollState(os.path.join(tmp, "poll.db"))
            state.claim(bounded_sources.USGS_URL, 1000)
            state.batch(bounded_sources.USGS_URL, 2)
            real_send = pipeline.send
            called = []
            def fail_second(producer, dest, item):
                called.append(True)
                if len(called) == 2:
                    raise RuntimeError("injected acknowledgement failure")
                real_send(producer, dest, item)
            with patch.object(pipeline, "send", side_effect=fail_second):
                with self.assertRaises(RuntimeError):
                    bounded_sources.publish_usgs([record, record], state=state,
                                                 producer=pipeline.producer("localhost:9092"), topic=topic)
            row = state.db.execute("SELECT acknowledged, potential_unacknowledged, unknown_loss_batches FROM polls").fetchone()
            self.assertEqual(row, (1, 1, 1))
            state.close()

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
                usgs = dict(USGS_FEATURE)
                usgs["properties"] = dict(USGS_FEATURE["properties"],
                                          time=int(datetime.now(timezone.utc).timestamp() * 1000),
                                          updated=int(datetime.now(timezone.utc).timestamp() * 1000))
                body_json = json.dumps({"type": "FeatureCollection", "features": [usgs]}).encode()
                records = bounded_sources.usgs_records(body_json, received_at=datetime.now(timezone.utc),
                                                        instance_id=str(uuid.uuid4()), host="test-host",
                                                        endpoint="https://example.test/feed")
                pipeline.send(producer, topic, records[0])
                other = None
                for _ in range(30):
                    other = pipeline.consume_one(client, store, timeout=1)
                    if other is not None:
                        break
                self.assertIs(other, True)
                now = datetime.now(timezone.utc)
                csv_bytes = ("time,name\n" + now.isoformat() + ",synthetic\n").encode()
                csv_record = bounded_sources.csv_records(csv_bytes, received_at=now, file_mtime=now,
                                                         instance_id=str(uuid.uuid4()), host="test-host")[0]
                with self.assertRaisesRegex(RuntimeError, "validated spool"):
                    pipeline.send(producer, topic, csv_record)
                producer.produce(topic, key=csv_record["event_id"].encode(), value=json.dumps(csv_record).encode())
                self.assertEqual(producer.flush(10), 0)
                csv_result = None
                for _ in range(30):
                    csv_result = pipeline.consume_one(client, store, timeout=1)
                    if csv_result is not None:
                        break
                self.assertIs(csv_result, True)
                with clean_env({"LIVELENS_DB": path, "LIVELENS_SOURCE_DB": os.path.join(tmp, "source.db"),
                                             "LIVELENS_KAFKA_BOOTSTRAP": "localhost:9092",
                                             "LIVELENS_DATA_MODE": "synthetic"}):
                    test_api = TestClient(api.app)
                    response = test_api.get("/metrics/windows")
                    usgs_response = test_api.get("/metrics/windows?source=usgs.earthquake.summary")
                    csv_response = test_api.get("/metrics/windows?source=upload.csv")
                    health = test_api.get("/health").json()
                    provenance = test_api.get("/provenance").json()
                    classification = test_api.get("/classification").json()
                    anomalies = test_api.get("/metrics/anomalies").json()
                self.assertEqual(response.status_code, 200)
                self.assertEqual(sum(row["count"] for row in response.json()["windows"]), 1)
                self.assertEqual(sum(row["count"] for row in usgs_response.json()["windows"]), 1)
                self.assertEqual(sum(row["count"] for row in csv_response.json()["windows"]), 1)
                self.assertEqual(health["overall_status"], "ok")
                self.assertEqual(health["components"]["broker"]["status"], "reachable")
                self.assertEqual(health["components"]["source"]["status"], "recent_ack")
                self.assertEqual(provenance["mode"], "synthetic")
                self.assertEqual(provenance["replay"]["status"], "unknown")
                self.assertEqual(classification["label"], "UNKNOWN")
                self.assertEqual(classification["sample_size"], 1)
                self.assertEqual(anomalies["windows"][0]["status"], "insufficient_baseline")
                store.close()
        finally:
            if client is not None:
                client.close()
            server.shutdown()
            server.server_close()
            thread.join()
