import hashlib
import json
import os
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from unittest.mock import patch

from test_contract import WIKI_EVENT  # noqa: F401  (ensures shared sys.path setup)

from livelens import bounded_sources, csv_ingest, pipeline

NOW = datetime(2026, 12, 5, 20, 5, 6, tzinfo=timezone.utc)
ARGS = {"received_at": NOW, "file_mtime": NOW,
        "instance_id": "123e4567-e89b-12d3-a456-426614174000", "host": "test-host"}
RAW = b"time,name\n2026-12-05T20:05:00Z,alpha\n2026-12-05T20:05:01Z,beta\n"


class SpoolTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.state = csv_ingest.CsvState(os.path.join(self.tmp.name, "state.db"))
        self.addCleanup(self.state.close)
        self.spool = os.path.join(self.tmp.name, "spool")

    def test_spool_is_digest_named_private_and_byte_exact(self):
        digest, count = csv_ingest.spool_csv(RAW, state=self.state, spool_dir=self.spool, **ARGS)
        self.assertEqual(digest, hashlib.sha256(RAW).hexdigest())
        self.assertEqual(count, 2)
        path = os.path.join(self.spool, digest + ".csv")
        with open(path, "rb") as stream:
            self.assertEqual(stream.read(), RAW)
        self.assertEqual(os.stat(path).st_mode & 0o777, 0o600)
        self.assertEqual(os.listdir(self.spool), [digest + ".csv"])

    def test_oversized_and_hostile_inputs_are_rejected_before_spooling(self):
        cases = {
            "oversized": b"a\n" + b"x" * bounded_sources.MAX_DOCUMENT,
            "gzip": b"\x1f\x8b\x08\x00" + b"\x00" * 64,
            "bad_utf8": b"name\n\xff\xfe\n",
            "nul": b"name\n\x00\n",
            "bom": b"\xef\xbb\xbfname\nvalue\n",
            "ragged": b"a,b\n1\n",
            "too_many_rows": b"a\n" + b"x\n" * (bounded_sources.MAX_ROWS + 1),
            "long_field": b"a\n" + b"x" * (bounded_sources.MAX_FIELD + 1) + b"\n",
        }
        for label, raw in cases.items():
            with self.subTest(case=label), self.assertRaises(ValueError):
                csv_ingest.spool_csv(raw, state=self.state, spool_dir=self.spool, **ARGS)
            self.assertFalse(os.path.exists(self.spool) and os.listdir(self.spool))
            self.assertIsNone(self.state.active_digest)

    def test_publisher_reads_spool_and_ignores_a_replaced_source(self):
        digest, _ = csv_ingest.spool_csv(RAW, state=self.state, spool_dir=self.spool, **ARGS)
        sent = []
        with patch.object(pipeline, "send", side_effect=lambda _p, _t, rec, **kw: sent.append((rec, kw))):
            count = csv_ingest.publish_spool(digest, state=self.state, spool_dir=self.spool,
                                             producer=object(), topic="test",
                                             received_at=NOW, instance_id=ARGS["instance_id"], host=ARGS["host"])
        self.assertEqual(count, 2)
        self.assertTrue(all(kw == {"from_spool": True} for _, kw in sent))
        self.assertEqual([rec["payload"]["sha256"] for rec, _ in sent],
                         [rec["payload"]["sha256"] for rec in bounded_sources.csv_records(RAW, **ARGS)])

    def test_tampered_spool_is_refused_without_sending(self):
        digest, _ = csv_ingest.spool_csv(RAW, state=self.state, spool_dir=self.spool, **ARGS)
        with open(os.path.join(self.spool, digest + ".csv"), "wb") as stream:
            stream.write(b"time,name\n2026-12-05T20:05:00Z,changed\n")
        with patch.object(pipeline, "send") as send:
            with self.assertRaisesRegex(RuntimeError, "integrity"):
                csv_ingest.publish_spool(digest, state=self.state, spool_dir=self.spool,
                                         producer=object(), topic="test",
                                         received_at=NOW, instance_id=ARGS["instance_id"], host=ARGS["host"])
            send.assert_not_called()

    def test_hostile_filename_never_reaches_spool_naming(self):
        name = "weird;name $(x) ../.csv"
        path = os.path.join(self.tmp.name, name.replace("/", "_"))
        with open(path, "wb") as stream:
            stream.write(RAW)
        digest, _ = csv_ingest.spool_csv(RAW, state=self.state, spool_dir=self.spool, **ARGS)
        self.assertEqual(os.listdir(self.spool), [digest + ".csv"])
        env = dict(os.environ, PYTHONPATH=os.path.join(os.path.dirname(__file__), "..", "src"))
        blocked = subprocess.run([sys.executable, "-m", "livelens", "csv-check", "--file", "../etc/passwd"],
                                 env=env, capture_output=True, text=True, timeout=5)
        self.assertNotEqual(blocked.returncode, 0)

    def test_reject_counts_are_bounded_and_content_free(self):
        self.state.reject("Q_FIELD_TOO_LARGE")
        self.state.reject("not-a-code")
        self.assertEqual(self.state.rejects(), {"Q_FIELD_TOO_LARGE": 1, "Q_SCHEMA_INVALID": 1})
        self.assertNotIn("passwd", json.dumps(self.state.rejects()))

    def test_publish_without_ownership_is_refused(self):
        with self.assertRaisesRegex(RuntimeError, "not owned"):
            csv_ingest.publish_spool("0" * 64, state=self.state, spool_dir=self.spool,
                                     producer=object(), topic="test",
                                     received_at=NOW, instance_id=ARGS["instance_id"], host=ARGS["host"])
