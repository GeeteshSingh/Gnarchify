import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from fastapi.testclient import TestClient

from livelens import api, csv_ingest, ingest_control, sources
from support import clean_env, reset_request_budget


def multipart(filename, data, boundary="----livelensboundary"):
    body = (
        f"--{boundary}\r\n"
        f'Content-Disposition: form-data; name="file"; filename="{filename}"\r\n'
        "Content-Type: text/csv\r\n\r\n"
    ).encode() + data + f"\r\n--{boundary}--\r\n".encode()
    return body, f"multipart/form-data; boundary={boundary}"


CSV = b"id,name\n1,alpha\n2,beta\n3,gamma\n"


class ControlPlaneTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.env = {
            "LIVELENS_LOCAL_ROOT": str(self.root),
            "LIVELENS_SOURCES_DB": str(self.root / "sources.sqlite3"),
            "LIVELENS_CSV_STATE_DB": str(self.root / "csv-state.sqlite3"),
            "LIVELENS_TOPIC": "livelens.bronze.raw.v1",
        }
        self._env_cm = clean_env(self.env)
        self._env_cm.__enter__()
        reset_request_budget()
        self.client = TestClient(api.app)

    def tearDown(self):
        ingest_control.stop_all()
        ingest_control._RUNNING.clear()
        self._env_cm.__exit__(None, None, None)
        self.tmp.cleanup()

    def _upload(self):
        body, ctype = multipart("events.csv", CSV)
        response = self.client.post("/uploads/csv", content=body, headers={"content-type": ctype})
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def test_create_list_and_delete_configuration(self):
        response = self.client.post("/sources", json={
            "kind": "wikimedia.recentchange",
            "config": {"endpoint": "https://stream.wikimedia.org/v2/stream/recentchange",
                       "user_agent": "LiveLensBot/0.1 contact@example.org"}})
        self.assertEqual(response.status_code, 201, response.text)
        source_id = response.json()["id"]
        listing = self.client.get("/sources")
        self.assertEqual(listing.status_code, 200)
        self.assertEqual(listing.headers["cache-control"], "no-store")
        items = listing.json()["sources"]
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["state"], "inactive")
        self.assertTrue(items[0]["config_summary"]["user_agent_set"])
        self.assertNotIn("config", items[0])

        dedup = self.client.post("/sources", json={
            "kind": "wikimedia.recentchange",
            "config": {"endpoint": "https://stream.wikimedia.org/v2/stream/recentchange",
                       "user_agent": "LiveLensBot/0.1 contact@example.org"}})
        self.assertEqual(dedup.status_code, 200)
        self.assertEqual(dedup.json()["id"], source_id)

        patched = self.client.patch(f"/sources/{source_id}", json={"enabled": False})
        self.assertEqual(patched.status_code, 200)
        self.assertFalse(patched.json()["source"]["enabled"])

        removed = self.client.delete(f"/sources/{source_id}")
        self.assertEqual(removed.status_code, 200)
        self.assertTrue(removed.json()["data_retained"])
        self.assertEqual(self.client.get("/sources").json()["sources"], [])
        missing = self.client.delete(f"/sources/{source_id}")
        self.assertEqual(missing.status_code, 404)
        self.assertEqual(missing.json()["error"]["code"], "E_NOT_FOUND")

    def test_invalid_config_returns_structured_error(self):
        response = self.client.post("/sources", json={
            "kind": "wikimedia.recentchange",
            "config": {"endpoint": "http://127.0.0.1/x", "user_agent": "b"}})
        self.assertEqual(response.status_code, 422)
        self.assertEqual(response.json()["error"]["code"], "E_INVALID_CONFIG")
        self.assertEqual(response.json()["error"]["field"], "config.endpoint")
        bad_kind = self.client.post("/sources", json={"kind": "ftp", "config": {}})
        self.assertEqual(bad_kind.status_code, 422)

    def test_upload_validate_preview_and_purge_refusal(self):
        uploaded = self._upload()
        source_id = uploaded["id"]
        self.assertEqual(uploaded["source"]["kind"], "upload.csv")
        self.assertEqual(uploaded["source"]["config_summary"]["rows"], 3)

        validated = self.client.post(f"/sources/{source_id}/validate")
        self.assertEqual(validated.status_code, 200)
        self.assertTrue(validated.json()["ok"], validated.text)

        preview = self.client.post(f"/sources/{source_id}/preview")
        self.assertEqual(preview.status_code, 200)
        body = preview.json()
        self.assertTrue(body["ok"])
        self.assertEqual(len(body["records"]), 3)
        self.assertEqual(body["records"][0]["row"], 1)

        refused = self.client.delete(f"/sources/{source_id}")
        self.assertTrue(refused.json()["data_retained"])
        self.assertFalse(refused.json()["purged"])

    def test_upload_rejections(self):
        no_file, ctype = multipart("events.csv", CSV)
        wrong = self.client.post("/uploads/csv", content=b"not multipart",
                                 headers={"content-type": "text/plain"})
        self.assertEqual(wrong.status_code, 422)
        bad_csv = b"a,b\n1,2\n\x00bad\n"
        body, ctype = multipart("events.csv", bad_csv)
        rejected = self.client.post("/uploads/csv", content=body, headers={"content-type": ctype})
        self.assertEqual(rejected.status_code, 422)
        self.assertEqual(rejected.json()["error"]["code"], "E_UPLOAD_REJECTED")

    def test_lifecycle_transitions_drive_processes(self):
        source_id = self._upload()["id"]

        class Dummy:
            pid = 999999

            def poll(self):
                return None

        with mock.patch.object(ingest_control, "_spawn", return_value=Dummy()):
            started = self.client.post(f"/sources/{source_id}/start")
            self.assertEqual(started.status_code, 200)
            self.assertEqual(started.json()["source"]["state"], "connecting")
            self.assertTrue(ingest_control.is_running(source_id))

            paused = self.client.post(f"/sources/{source_id}/pause")
            self.assertEqual(paused.json()["source"]["state"], "paused")
            self.assertFalse(ingest_control.is_running(source_id))

            resumed = self.client.post(f"/sources/{source_id}/resume")
            self.assertEqual(resumed.json()["source"]["state"], "connecting")

            disconnected = self.client.post(f"/sources/{source_id}/disconnect")
            self.assertEqual(disconnected.json()["source"]["state"], "inactive")

    def test_ingest_state_is_explicit_and_no_store(self):
        self._upload()
        response = self.client.get("/ingest/state")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["cache-control"], "no-store")
        body = response.json()
        self.assertIn(body["data_mode"], ("live", "replay", "idle"))
        self.assertNotEqual(body["data_mode"], "unspecified")
        self.assertEqual(body["schema"], "livelens.ingest-control/1")
        self.assertEqual(len(body["sources"]), 1)
        self.assertIn("topic", body)
        self.assertIn("consumer", body)
        self.assertIn("projection", body)
        # No broker is configured in this test: lag must be an explicit null, not zero.
        self.assertFalse(body["projection"]["measured"])
        self.assertIsNone(body["projection"]["messages"])
        self.assertTrue(body["projection"]["reason"])

    def test_consumer_lag_reports_an_explicit_reason_without_a_broker(self):
        result = ingest_control._consumer_lag({})
        self.assertFalse(result["measured"])
        self.assertIsNone(result["messages"])
        self.assertIn("LIVELENS_KAFKA_BOOTSTRAP", result["reason"])

    def test_consumer_lag_measures_real_offsets(self):
        import types
        from types import SimpleNamespace

        class FakePartition:
            def __init__(self, topic, partition):
                self.topic, self.partition = topic, partition

        class FakeFuture:
            def __init__(self, value):
                self._value = value

            def result(self, timeout=None):
                return self._value

        class FakeAdmin:
            def __init__(self, conf):
                pass

            def list_topics(self, timeout=None):
                return SimpleNamespace(topics={"livelens.bronze.raw.v1": SimpleNamespace(partitions={0: None, 1: None})})

            def list_consumer_group_offsets(self, requests, request_timeout=None):
                group = requests[0].group
                offsets = SimpleNamespace(topic_partitions=[
                    SimpleNamespace(topic="livelens.bronze.raw.v1", partition=0, offset=7),
                    SimpleNamespace(topic="livelens.bronze.raw.v1", partition=1, offset=3)])
                return {group: FakeFuture(offsets)}

        class FakeConsumer:
            def __init__(self, conf):
                pass

            def get_watermark_offsets(self, tp, timeout=None, cached=False):
                return (0, 10) if tp.partition == 0 else (0, 9)

            def close(self):
                pass

        fake_kafka = types.ModuleType("confluent_kafka")
        fake_kafka.Consumer = FakeConsumer
        fake_kafka.TopicPartition = FakePartition
        fake_kafka.ConsumerGroupTopicPartitions = lambda group, parts=None: SimpleNamespace(group=group, parts=parts)
        fake_admin = types.ModuleType("confluent_kafka.admin")
        fake_admin.AdminClient = FakeAdmin
        env = {"LIVELENS_KAFKA_BOOTSTRAP": "broker:9092", "LIVELENS_PROJECT": "preview"}
        with mock.patch.dict("sys.modules", {"confluent_kafka": fake_kafka, "confluent_kafka.admin": fake_admin}):
            result = ingest_control._consumer_lag(env)
        self.assertTrue(result["measured"], result)
        # partition 0: 10-7=3; partition 1: 9-3=6
        self.assertEqual(result["messages"], 9)
        self.assertEqual(result["group"], "preview-consumer")

    def test_stderr_tail_keeps_whole_lines_within_the_budget(self):
        import tempfile
        from pathlib import Path
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "log"
            body = "\n".join(f"line {i}: " + "x" * 40 for i in range(1, 21)) + "\n"
            path.write_text(body)
            tail = ingest_control._stderr_tail(path)
            self.assertLessEqual(len(tail), 500)
            # whole lines only: no mid-token start or cut word
            self.assertTrue(tail.startswith("line "))
            self.assertTrue(tail.endswith("x"))
            lines = tail.splitlines()
            self.assertLessEqual(len(lines), 10)
            for line in lines:
                self.assertRegex(line, r"^line \d+: x+$")

    def test_stderr_tail_drops_partial_first_and_last_lines(self):
        import tempfile
        from pathlib import Path
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "log"
            body = ("HEADER-" + "y" * 20000 + "\nfirst complete\nsecond complete")
            path.write_text(body)
            tail = ingest_control._stderr_tail(path)
            self.assertNotIn("HEADER", tail)
            self.assertNotIn("yyy", tail)
            # no trailing newline => the unterminated last line is dropped
            self.assertEqual(tail, "first complete")

    def test_stderr_tail_strips_control_characters_and_caps_a_long_line(self):
        import tempfile
        from pathlib import Path
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "log"
            path.write_bytes(b"ok line\n\x1b[31mred\x00bell\x07\n" + b"z" * 1200 + b"\n")
            tail = ingest_control._stderr_tail(path)
            self.assertNotIn("\x00", tail)
            self.assertNotIn("\x07", tail)
            self.assertNotIn("\x1b", tail)
            self.assertLessEqual(len(tail), 500)
            # the last line alone exceeds the budget, so its bounded suffix is kept
            self.assertTrue(tail.startswith("z"))

    def test_stalled_publish_is_named_in_health_and_recovery_clears_it(self):
        digest = "c" * 64
        stage_at = (datetime.now(timezone.utc) - timedelta(minutes=20)).strftime("%Y-%m-%dT%H:%M:%S.000Z")
        recent = (datetime.now(timezone.utc) - timedelta(minutes=20)).strftime("%Y-%m-%dT%H:%M:%S+00:00")
        state = csv_ingest.CsvState(self.env["LIVELENS_CSV_STATE_DB"])
        state.db.execute(
            "INSERT INTO csv_batches(digest, file_mtime, total, acknowledged, stage, uncertain_runs, stage_at) "
            "VALUES (?, ?, ?, ?, 'publishing', 0, ?)",
            (digest, recent, 10, 3, stage_at))
        state.db.commit()
        state.close()
        reg = sources.SourceRegistry(self.env["LIVELENS_SOURCES_DB"])
        try:
            source_id, _ = reg.add(sources.CSV, {
                "digest": digest, "filename": "stuck.csv", "rows": 10,
                "spool_dir": str(self.root / "spool"), "file_mtime": recent})
        finally:
            reg.close()

        def upload_component(body):
            return next(c for c in body["components"] if c["id"] == "source:upload.csv")

        named = upload_component(self.client.get("/health/snapshot").json())
        self.assertIn(named["status"], ("amber", "fail"), named)
        self.assertIn(digest[:12], named["check"]["reason"])
        self.assertIn("stalled", named["check"]["reason"])
        self.assertNotEqual(named["check"]["reason"], "batch metadata readable")

        recovered = self.client.post(f"/sources/{source_id}/publish/abandon")
        self.assertEqual(recovered.status_code, 200, recovered.text)
        cleared = upload_component(self.client.get("/health/snapshot").json())
        self.assertEqual(cleared["status"], "green", cleared)
        self.assertIn("no unresolved batch", cleared["check"]["reason"])
        self.assertEqual(cleared["metrics"]["unresolved"], 0)
        self.assertEqual(cleared["metrics"]["uncertain_runs"], 0)

    def test_legacy_batch_without_owner_is_listed_and_abandonable_by_digest(self):
        digest = "d" * 64
        state = csv_ingest.CsvState(self.env["LIVELENS_CSV_STATE_DB"])
        state.db.execute(
            "INSERT INTO csv_batches(digest, file_mtime, total, acknowledged, stage, uncertain_runs, stage_at) "
            "VALUES (?, ?, ?, ?, 'publishing', 0, NULL)",
            (digest, "2026-12-06T20:30:00+00:00", 3, 0))
        state.db.commit()
        state.close()
        body = self.client.get("/ingest/state").json()
        batch = next(b for b in body["batches"] if b["digest"] == digest)
        self.assertIsNone(batch["source_id"])
        self.assertEqual(batch["acknowledged"], 0)
        self.assertEqual(batch["total"], 3)
        self.assertEqual(batch["stage"], "failed", batch)
        self.assertIn("stalled", batch["reason"])
        abandoned = self.client.post(f"/publish/{digest}/abandon")
        self.assertEqual(abandoned.status_code, 200, abandoned.text)
        self.assertFalse(any(b["digest"] == digest for b in self.client.get("/ingest/state").json()["batches"]))

    def test_failed_adapter_records_a_bounded_stderr_tail(self):
        spool = self.root / "absent-spool"
        reg = sources.SourceRegistry(self.env["LIVELENS_SOURCES_DB"])
        try:
            source_id, _ = reg.add(sources.CSV, {
                "digest": "a" * 64, "filename": "broken.csv", "rows": 1,
                "spool_dir": str(spool), "file_mtime": "2026-12-07T00:00:00+00:00"})
        finally:
            reg.close()
        process = ingest_control._spawn(source_id, self.env)
        process.wait(timeout=30)
        ingest_control.reap()
        item = self.client.get("/sources").json()["sources"][0]
        self.assertEqual(item["state"], "failed", item)
        self.assertIn("exited with status", item["last_error"])
        self.assertIn("FileNotFoundError", item["last_error"])
        self.assertLessEqual(len(item["last_error"]), 500)
        log_path = self.root / "logs" / f"source-{source_id}.log"
        self.assertTrue(log_path.exists())
        log_text = log_path.read_text(errors="replace")
        self.assertIn("Traceback", log_text)


if __name__ == "__main__":
    unittest.main()
