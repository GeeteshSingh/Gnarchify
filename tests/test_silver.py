import json
import os
import tempfile
import unittest
from datetime import datetime, timezone

from test_contract import WIKI_EVENT
from livelens import silver, wikimedia


class SilverTests(unittest.TestCase):
    def test_restart_and_duplicate_do_not_inflate_window(self):
        raw = json.dumps(WIKI_EVENT).encode()
        record = wikimedia.envelope(
            raw, instance_id="123e4567-e89b-12d3-a456-426614174000",
            host="test-host", sequence=0, cursor=None,
            received_at=datetime(2026, 12, 5, 20, 5, 6, tzinfo=timezone.utc),
        )
        with tempfile.TemporaryDirectory() as temp:
            path = os.path.join(temp, "silver.db")
            db = silver.Silver(path)
            self.assertTrue(db.apply(record))
            db.close()
            db = silver.Silver(path)
            self.assertFalse(db.apply(record))
            redelivered = dict(WIKI_EVENT)
            redelivered["meta"] = dict(WIKI_EVENT["meta"], offset=1)
            other = wikimedia.envelope(
                json.dumps(redelivered).encode(),
                instance_id="123e4567-e89b-12d3-a456-426614174000",
                host="test-host", sequence=1, cursor=None,
                received_at=datetime(2026, 12, 5, 20, 5, 7, tzinfo=timezone.utc),
            )
            self.assertFalse(db.apply(other))
            self.assertEqual(db.counts(), [("2026-12-05T20:05:00Z", 1)])
            with self.assertRaises(ValueError):
                db.apply(dict(record, event_id="bad"))
            self.assertEqual(db.counts(), [("2026-12-05T20:05:00Z", 1)])
            db.close()
