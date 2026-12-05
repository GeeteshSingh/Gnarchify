import copy
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from unittest.mock import patch

from test_contract import USGS_FEATURE
from livelens import bounded_sources as bounded, contract, silver


NOW = datetime(2026, 12, 5, 20, 5, 6, tzinfo=timezone.utc)
ARGS = {"received_at": NOW, "instance_id": "123e4567-e89b-12d3-a456-426614174000", "host": "test-host"}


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


class CsvTests(unittest.TestCase):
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
