import os
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from livelens import csv_ingest, ingest_worker, sources

CSV = b"id,name\n1,alpha\n2,beta\n3,gamma\n"


class FakeProducer:
    def __init__(self):
        self.sent = []

    def produce(self, topic, key=None, value=None, headers=None, on_delivery=None):
        self.sent.append((topic, key, value))
        if on_delivery is not None:
            on_delivery(None, object())

    def flush(self, timeout=None):
        return 0


class WorkerTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.spool = root / "spool"
        self.state = root / "csv-state.sqlite3"
        self.registry_path = str(root / "sources.sqlite3")
        self.reg = sources.SourceRegistry(self.registry_path)
        state = csv_ingest.CsvState(str(self.state))
        mtime = datetime.now(timezone.utc)
        try:
            digest, rows = csv_ingest.spool_csv(
                CSV, state=state, spool_dir=self.spool, received_at=mtime,
                file_mtime=mtime, instance_id="11111111-1111-1111-1111-111111111111",
                host="test", content_type="text/csv")
        finally:
            state.close()
        self.assertEqual(rows, 3)
        self.source_id, _ = self.reg.add(sources.CSV, {
            "digest": digest, "filename": "events.csv", "rows": rows,
            "spool_dir": str(self.spool), "file_mtime": mtime.isoformat()})
        self.env = {"LIVELENS_CSV_STATE_DB": str(self.state),
                    "LIVELENS_KAFKA_BOOTSTRAP": "127.0.0.1:1",
                    "LIVELENS_TOPIC": "livelens.bronze.raw.v1"}

    def tearDown(self):
        self.reg.close()
        self.tmp.cleanup()

    def test_csv_worker_publishes_and_records_stats(self):
        producer = FakeProducer()
        stats = ingest_worker.Stats(self.reg, self.source_id)
        source = self.reg.get(self.source_id)
        with mock.patch.object(ingest_worker.pipeline, "producer", return_value=producer):
            ingest_worker._run_csv(source["config"], self.env, stats)
        self.assertEqual(len(producer.sent), 3)
        recorded = self.reg.stats(self.source_id)
        self.assertEqual(recorded["records_ingested"], 3)
        self.assertEqual(recorded["state"], "running")
        self.assertIsNotNone(recorded["last_event_at"])


if __name__ == "__main__":
    unittest.main()
