import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from fastapi.testclient import TestClient

from livelens import api, ingest_control, sources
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
