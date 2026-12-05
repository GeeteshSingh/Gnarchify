import copy
import io
import json
import multiprocessing
import os
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from unittest.mock import patch

from test_contract import USGS_FEATURE
from livelens import api, bounded_sources as bounded, contract, csv_ingest, pipeline, silver


NOW = datetime(2026, 12, 5, 20, 5, 6, tzinfo=timezone.utc)
ARGS = {"received_at": NOW, "instance_id": "123e4567-e89b-12d3-a456-426614174000", "host": "test-host"}


def die_after_first_usgs_ack(path):
    state = bounded.PollState(path)
    state.claim(bounded.USGS_URL, 1000)
    state.batch(bounded.USGS_URL, 3)
    state.acknowledged(bounded.USGS_URL)
    os._exit(41)


def die_after_first_csv_ack(path):
    state = csv_ingest.CsvState(path)
    state.begin("a" * 64, NOW.isoformat(), 2)
    state.acknowledged("a" * 64)
    os._exit(42)


class UsgsTests(unittest.TestCase):
    def document(self, feature):
        item = json.dumps(feature, ensure_ascii=False, indent=2)
        return ('{"type":"FeatureCollection","features":[\n' + item + '\n],"metadata":{}}').encode(), item.encode()

    def test_exact_feature_bytes_and_revision_identity(self):
        feature = copy.deepcopy(USGS_FEATURE)
        document, original = self.document(feature)
        record = bounded.usgs_records(document, endpoint="https://example.test/feed", **ARGS)[0]
        self.assertEqual(contract.decode_payload(record["payload"]), original)
        self.assertEqual(contract.validate_record(record), [])
        self.assertEqual(record["hints"]["workload"], None)
        repeated = bounded.usgs_records(document, endpoint="https://example.test/feed", **ARGS)[0]
        self.assertEqual(record["event_id"], repeated["event_id"])
        feature["properties"]["updated"] += 1
        revised = bounded.usgs_records(self.document(feature)[0], endpoint="https://example.test/feed", **ARGS)[0]
        self.assertEqual(record["entity_id"], revised["entity_id"])
        self.assertNotEqual(record["event_id"], revised["event_id"])
        feature["properties"]["mag"] = 3.0
        changed_content = bounded.usgs_records(self.document(feature)[0], endpoint="https://example.test/feed", **ARGS)[0]
        self.assertNotEqual(revised["event_id"], changed_content["event_id"])

    def test_bad_feed_fails_closed(self):
        for raw in (b'{"type":"FeatureCollection","features":[],"features":[]}',
                    b'{"type":"FeatureCollection","features":[{"id":"x"}]}',
                    b'{"type":"FeatureCollection","features":[NaN]}',
                    b"x" * (bounded.MAX_DOCUMENT + 1)):
            with self.subTest(size=len(raw)), self.assertRaises(ValueError):
                bounded.usgs_records(raw, endpoint="https://example.test/feed", **ARGS)
        feature = copy.deepcopy(USGS_FEATURE)
        feature["properties"]["updated"] = 2**63
        with self.assertRaisesRegex(ValueError, "Q_SOURCE_SCHEMA_UNKNOWN"):
            bounded.usgs_records(self.document(feature)[0], endpoint="https://example.test/feed", **ARGS)

    def test_silver_revisions_and_ties_are_deterministic(self):
        feature = copy.deepcopy(USGS_FEATURE)
        first = bounded.usgs_records(self.document(feature)[0], endpoint="https://example.test/feed", **ARGS)[0]
        feature["properties"]["mag"] = 3.0
        second = bounded.usgs_records(self.document(feature)[0], endpoint="https://example.test/feed", **ARGS)[0]
        self.assertNotEqual(first["event_id"], second["event_id"])
        with tempfile.TemporaryDirectory() as tmp:
            db = silver.Silver(os.path.join(tmp, "db"))
            self.assertTrue(db.apply(second))
            self.assertTrue(db.apply(first))
            self.assertFalse(db.apply(first))
            self.assertEqual(db.db.execute("SELECT event_id FROM usgs_latest").fetchone()[0],
                             max(first["event_id"], second["event_id"]))
            self.assertEqual(db.db.execute("SELECT sum(count) FROM source_counts WHERE source=?", (contract.USGS,)).fetchone()[0], 2)
            self.assertEqual(db.counts(), [])
            db.close()

    def test_silver_rejects_forged_event_time(self):
        record = bounded.usgs_records(self.document(USGS_FEATURE)[0], endpoint="https://example.test/feed", **ARGS)[0]
        record["event_time"] = "2026-12-05T20:05:05.000Z"
        with tempfile.TemporaryDirectory() as tmp:
            db = silver.Silver(os.path.join(tmp, "db"))
            with self.assertRaisesRegex(ValueError, "Q_EVENT_TIME_INVALID"):
                db.apply(record)
            self.assertEqual(db.db.execute("SELECT count(*) FROM events").fetchone()[0], 0)
            db.close()

    def test_poll_rate_limit_survives_restart_and_failure(self):
        class Headers:
            def get_content_type(self): return "application/json"
        class Response(io.BytesIO):
            headers = Headers()
        document, _ = self.document(USGS_FEATURE)
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "poll.db")
            state = bounded.PollState(path)
            with patch.object(bounded, "urlopen", return_value=Response(document)):
                self.assertEqual(len(bounded.poll_usgs(state=state, instance_id=ARGS["instance_id"],
                                                       host=ARGS["host"], clock=lambda: 1000)), 1)
            state.close()
            state = bounded.PollState(path)
            with patch.object(bounded, "urlopen") as fetch:
                with self.assertRaises(RuntimeError):
                    bounded.poll_usgs(state=state, instance_id=ARGS["instance_id"], host=ARGS["host"], clock=lambda: 1059)
                fetch.assert_not_called()
            with patch.object(bounded, "urlopen", side_effect=OSError("network")):
                with self.assertRaises(OSError):
                    bounded.poll_usgs(state=state, instance_id=ARGS["instance_id"], host=ARGS["host"], clock=lambda: 1060)
            with patch.object(bounded, "urlopen") as fetch:
                with self.assertRaises(RuntimeError):
                    bounded.poll_usgs(state=state, instance_id=ARGS["instance_id"], host=ARGS["host"], clock=lambda: 1061)
                fetch.assert_not_called()
            state.close()

    def test_invalid_snapshot_accounted_without_raw(self):
        class Headers:
            def get_content_type(self): return "application/json"
        class Response(io.BytesIO):
            headers = Headers()
        valid = copy.deepcopy(USGS_FEATURE)
        invalid = copy.deepcopy(valid)
        invalid["geometry"] = None
        document = json.dumps({"type": "FeatureCollection", "features": [valid, invalid]}).encode()
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "state.db")
            state = bounded.PollState(path)
            with patch.object(bounded, "urlopen", return_value=Response(document)):
                with self.assertRaisesRegex(ValueError, "snapshot rejected"):
                    bounded.poll_usgs(state=state, instance_id=ARGS["instance_id"], host=ARGS["host"], clock=lambda: 1000)
            state.close()
            with patch.dict(os.environ, {"LIVELENS_USGS_POLL_DB": path}):
                result = api.usgs_source()
            self.assertEqual(result["unknown_loss_batches"], 1)
            self.assertEqual(result["potential_unacknowledged_observations"], 2)
            self.assertEqual(result["invalid_features"], 1)
            self.assertEqual(result["last_stage"], "failed")
            self.assertIn("not lost events", result["counter_meaning"])
            self.assertNotIn(valid["id"], repr(result))

    def test_publish_failure_and_interruption_are_accounted(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "state.db")
            state = bounded.PollState(path)
            state.claim(bounded.USGS_URL, 1000)
            state.batch(bounded.USGS_URL, 3)
            with patch.object(pipeline, "send", side_effect=[None, RuntimeError("broker failed")]):
                with self.assertRaises(RuntimeError):
                    bounded.publish_usgs([{}, {}, {}], state=state, producer=object(), topic="test")
            with patch.dict(os.environ, {"LIVELENS_USGS_POLL_DB": path}):
                result = api.usgs_source()
            self.assertEqual(result["unknown_loss_batches"], 1)
            self.assertEqual(result["potential_unacknowledged_observations"], 2)
            self.assertEqual(result["last_batch_acknowledged"], 1)
            state.claim(bounded.USGS_URL, 1060)
            state.batch(bounded.USGS_URL, 3)
            state.acknowledged(bounded.USGS_URL)
            state.close()
            with patch.dict(os.environ, {"LIVELENS_USGS_POLL_DB": path}):
                self.assertTrue(api.usgs_source()["inflight_unresolved"])
            state = bounded.PollState(path)
            state.claim(bounded.USGS_URL, 1120)
            with patch.dict(os.environ, {"LIVELENS_USGS_POLL_DB": path}):
                result = api.usgs_source()
            self.assertEqual(result["unknown_loss_batches"], 2)
            self.assertEqual(result["potential_unacknowledged_observations"], 4)
            state.close()

    def test_failed_accounting_leaves_unresolved_batch(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "state.db")
            state = bounded.PollState(path)
            state.claim(bounded.USGS_URL, 1000)
            state.batch(bounded.USGS_URL, 1)
            with patch.object(pipeline, "send", side_effect=RuntimeError("broker failed")), \
                 patch.object(state, "failed", side_effect=OSError("disk failed")):
                with self.assertRaises(OSError):
                    bounded.publish_usgs([{}], state=state, producer=object(), topic="test")
            state.close()
            with patch.dict(os.environ, {"LIVELENS_USGS_POLL_DB": path}):
                self.assertTrue(api.usgs_source()["inflight_unresolved"])

    def test_unparseable_snapshot_records_unknown_loss_batch(self):
        class Headers:
            def get_content_type(self): return "application/json"
        class Response(io.BytesIO):
            headers = Headers()
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "state.db")
            state = bounded.PollState(path)
            with patch.object(bounded, "urlopen", return_value=Response(b"{invalid")):
                with self.assertRaises(ValueError):
                    bounded.poll_usgs(state=state, instance_id=ARGS["instance_id"], host=ARGS["host"], clock=lambda: 1000)
            state.close()
            with patch.dict(os.environ, {"LIVELENS_USGS_POLL_DB": path}):
                result = api.usgs_source()
            self.assertEqual(result["unknown_loss_batches"], 1)
            self.assertEqual(result["potential_unacknowledged_observations"], 0)
            self.assertEqual(result["historical_loss"], "unknown")

    def test_process_death_leaves_unresolved_then_counts_on_restart(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "state.db")
            process = multiprocessing.Process(target=die_after_first_usgs_ack, args=(path,))
            process.start()
            process.join(10)
            self.assertEqual(process.exitcode, 41)
            with patch.dict(os.environ, {"LIVELENS_USGS_POLL_DB": path}):
                before = api.usgs_source()
            self.assertTrue(before["inflight_unresolved"])
            self.assertEqual((before["last_batch_total"], before["last_batch_acknowledged"]), (3, 1))
            state = bounded.PollState(path)
            state.claim(bounded.USGS_URL, 1060)
            with patch.dict(os.environ, {"LIVELENS_USGS_POLL_DB": path}):
                after = api.usgs_source()
            self.assertEqual(after["unknown_loss_batches"], 1)
            self.assertEqual(after["potential_unacknowledged_observations"], 2)
            self.assertEqual(after["historical_loss"], "unknown")
            state.close()


class CsvTests(unittest.TestCase):
    def test_process_death_leaves_csv_batch_unresolved_then_records_retry(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "state.db")
            process = multiprocessing.Process(target=die_after_first_csv_ack, args=(path,))
            process.start()
            process.join(10)
            self.assertEqual(process.exitcode, 42)
            with patch.dict(os.environ, {"LIVELENS_CSV_STATE_DB": path}):
                before = api.csv_source()
            self.assertEqual(before["inflight_unresolved_batches"], 1)
            self.assertEqual(before["potential_unacknowledged_rows"], 1)
            self.assertNotIn("a" * 64, repr(before))
            self.assertNotIn(path, repr(before))
            state = csv_ingest.CsvState(path)
            pinned = state.begin("a" * 64, NOW.replace(second=7).isoformat(), 2)
            self.assertEqual(pinned, NOW.isoformat())
            self.assertEqual(state.db.execute("SELECT uncertain_runs FROM csv_batches").fetchone(), (1,))
            state.close()

    def test_publish_requires_confirmation_and_local_broker(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "input.csv")
            with open(path, "wb") as stream:
                stream.write(b"name\nsynthetic\n")
            env = dict(os.environ, PYTHONPATH=os.path.join(os.path.dirname(__file__), "..", "src"))
            result = subprocess.run([sys.executable, "-m", "livelens", "csv-ingest", "--file", path],
                                    env=env, capture_output=True, text=True, timeout=3)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("--confirm-local-csv", result.stderr)
        with self.assertRaises(ValueError):
            csv_ingest.require_local_broker("example.com:9092")
        with self.assertRaises(ValueError):
            csv_ingest.require_local_broker("localhost.example.com:9092")
        class Broker:
            host = "192.0.2.1"
        class Metadata:
            brokers = {1: Broker()}
        class Admin:
            def list_topics(self, timeout): return Metadata()
        with patch.object(csv_ingest, "AdminClient", return_value=Admin()):
            with self.assertRaises(ValueError):
                csv_ingest.require_local_broker("127.0.0.1:9092")
            Broker.host = "127.0.0.1.example.com"
            with self.assertRaises(ValueError):
                csv_ingest.require_local_broker("127.0.0.1:9092")

    def test_csv_partial_failure_and_retry_preserve_original_mtime(self):
        raw = b"name\nsynthetic-a\nsynthetic-b\n"
        with tempfile.TemporaryDirectory() as tmp:
            state = csv_ingest.CsvState(os.path.join(tmp, "state.db"))
            first_records = []
            def fail_second(_producer, _topic, record):
                first_records.append(record)
                if len(first_records) == 2:
                    raise RuntimeError("ack failed")
            with patch.object(pipeline, "send", side_effect=fail_second):
                with self.assertRaises(RuntimeError):
                    csv_ingest.publish_csv(raw, received_at=NOW, file_mtime=NOW, instance_id=ARGS["instance_id"],
                                           host=ARGS["host"], state=state, producer=object(), topic="test")
            self.assertEqual(state.db.execute("SELECT total, acknowledged, stage, uncertain_runs FROM csv_batches").fetchone(),
                             (2, 1, "failed", 1))
            sent = []
            with patch.object(pipeline, "send", side_effect=lambda _p, _t, record: sent.append(record)):
                count = csv_ingest.publish_csv(raw, received_at=NOW, file_mtime=NOW.replace(second=7),
                                               instance_id=ARGS["instance_id"], host=ARGS["host"], state=state,
                                               producer=object(), topic="test")
            self.assertEqual(count, 2)
            self.assertEqual(sent[0]["event_time"], first_records[0]["event_time"])
            self.assertEqual(sent[0]["event_id"], first_records[0]["event_id"])
            self.assertEqual(state.db.execute("SELECT total, acknowledged, stage, uncertain_runs FROM csv_batches").fetchone(),
                             (2, 2, "complete", 1))
            state.close()

    def test_bad_csv_never_publishes_or_creates_batch(self):
        with tempfile.TemporaryDirectory() as tmp:
            state = csv_ingest.CsvState(os.path.join(tmp, "state.db"))
            with patch.object(pipeline, "send") as send:
                with self.assertRaises(ValueError):
                    csv_ingest.publish_csv(b"a,b\nvalid,row\nbroken\n", received_at=NOW, file_mtime=NOW,
                                           instance_id=ARGS["instance_id"], host=ARGS["host"],
                                           state=state, producer=object(), topic="test")
                send.assert_not_called()
            self.assertEqual(state.db.execute("SELECT count(*) FROM csv_batches").fetchone(), (0,))
            state.close()

    def test_csv_cli_errors_do_not_log_path_or_row(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "PRIVATE_PATH.csv")
            with open(path, "wb") as stream:
                stream.write(b"time,name\nPRIVATE_ROW,synthetic\n")
            env = dict(os.environ, PYTHONPATH=os.path.join(os.path.dirname(__file__), "..", "src"))
            result = subprocess.run([sys.executable, "-m", "livelens", "csv-check", "--file", path],
                                    env=env, capture_output=True, text=True, timeout=3)
            self.assertNotEqual(result.returncode, 0)
            self.assertNotIn("PRIVATE_PATH", result.stderr + result.stdout)
            self.assertNotIn("PRIVATE_ROW", result.stderr + result.stdout)

    def test_cli_rejects_fifo_special_file_and_symlinks_without_hanging(self):
        with tempfile.TemporaryDirectory() as tmp:
            fifo = os.path.join(tmp, "pipe")
            os.mkfifo(fifo)
            target = os.path.join(tmp, "target.csv")
            with open(target, "wb") as stream:
                stream.write(b"name\nsynthetic\n")
            link = os.path.join(tmp, "link.csv")
            os.symlink(target, link)
            directory_link = os.path.join(tmp, "linked-dir")
            os.symlink(tmp, directory_link)
            env = dict(os.environ, PYTHONPATH=os.path.join(os.path.dirname(__file__), "..", "src"))
            for path in (fifo, "/dev/null", link, os.path.join(directory_link, "target.csv")):
                with self.subTest(path=path):
                    result = subprocess.run([sys.executable, "-m", "livelens", "csv-check", "--file", path],
                                            env=env, capture_output=True, text=True, timeout=3)
                    self.assertNotEqual(result.returncode, 0)
                    self.assertNotIn("csv_admitted", result.stdout)

    def test_cli_checks_synthetic_file_without_publishing(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "input.csv")
            with open(path, "wb") as stream:
                stream.write(b"name\nsynthetic\n")
            env = dict(os.environ, PYTHONPATH=os.path.join(os.path.dirname(__file__), "..", "src"))
            result = subprocess.run([sys.executable, "-m", "livelens", "csv-check", "--file", path],
                                    env=env, capture_output=True, text=True, check=True)
            self.assertEqual(result.stdout.strip(), "csv_admitted=1 published=0")

    def test_multiline_exact_row_and_stable_ids(self):
        raw = b'name,time,comment\r\n"a",2026-12-05T20:05:00Z,"line1\r\nline2"\r\n'
        records = bounded.csv_records(raw, file_mtime=NOW, **ARGS)
        self.assertEqual(len(records), 1)
        self.assertEqual(contract.decode_payload(records[0]["payload"]), b'"a",2026-12-05T20:05:00Z,"line1\r\nline2"\r\n')
        self.assertEqual(records[0]["event_time_basis"], "source_declared")
        self.assertEqual(records[0]["event_id"], bounded.csv_records(raw, file_mtime=NOW, **ARGS)[0]["event_id"])

    def test_missing_time_uses_mtime(self):
        record = bounded.csv_records(b"name\nexample\n", file_mtime=NOW, **ARGS)[0]
        self.assertEqual(record["event_time_basis"], "file_mtime")
        with tempfile.TemporaryDirectory() as tmp:
            db = silver.Silver(os.path.join(tmp, "db"))
            self.assertTrue(db.apply(record))
            self.assertFalse(db.apply(record))
            self.assertEqual(db.db.execute("SELECT count(*) FROM source_counts").fetchone()[0], 0)
            db.close()

    def test_bad_csv_rejected_before_return(self):
        for raw in (b"a,a\n1,2\n", b"a,b\n1\n", b"a\n\x00\n", b"a\n\x01\n",
                    b'a\n"unterminated\n', b"a\n" + b"x" * (bounded.MAX_FIELD + 1),
                    b"a\n" + b"x\n" * (bounded.MAX_ROWS + 1),
                    b"\xef\xbb\xbftime\n2026-12-05T20:05:00Z\n"):
            with self.subTest(size=len(raw)), self.assertRaises(ValueError):
                bounded.csv_records(raw, file_mtime=NOW, **ARGS)
        with self.assertRaises(ValueError):
            bounded.csv_records(b"a\nx\n", file_mtime=NOW, content_type="application/octet-stream", **ARGS)
