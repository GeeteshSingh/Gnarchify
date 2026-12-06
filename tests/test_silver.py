import json
import os
import sqlite3
import tempfile
import unittest
from datetime import datetime, timezone

from test_contract import WIKI_EVENT
from livelens import silver, wikimedia


class SilverTests(unittest.TestCase):
    def test_legacy_projection_migrates_index_without_losing_rows(self):
        with tempfile.TemporaryDirectory() as temp:
            path = os.path.join(temp, "silver.db")
            db = sqlite3.connect(path)
            db.execute("""CREATE TABLE events(event_id TEXT PRIMARY KEY, entity_id TEXT NOT NULL,
                event_time TEXT NOT NULL, ingest_time TEXT NOT NULL, payload_sha256 TEXT NOT NULL)""")
            db.execute("INSERT INTO events VALUES (?, ?, ?, ?, ?)",
                       ("event", "entity", "2026-12-05T20:00:00Z", "2026-12-05T20:00:01Z", "0" * 64))
            db.commit()
            db.close()
            store = silver.Silver(path)
            self.assertEqual(store.db.execute("SELECT event_id, source_id FROM events").fetchone(),
                             ("event", "wikimedia.recentchange"))
            plan = store.db.execute("""EXPLAIN QUERY PLAN SELECT ingest_time FROM events WHERE source_id=?
                ORDER BY julianday(ingest_time) DESC, event_id DESC LIMIT 1000""", ("wikimedia.recentchange",)).fetchall()
            self.assertIn("events_source_ingest", repr(plan))
            store.close()

    def test_capacity_stops_new_records_without_removing_dedup_state(self):
        event = dict(WIKI_EVENT)
        options = dict(instance_id="123e4567-e89b-12d3-a456-426614174000",
                       host="test-host", sequence=0, cursor=None,
                       received_at=datetime(2026, 12, 5, 20, 5, 6, tzinfo=timezone.utc))
        first = wikimedia.envelope(json.dumps(event).encode(), **options)
        event["id"] += 1
        second = wikimedia.envelope(json.dumps(event).encode(), **options)
        with tempfile.TemporaryDirectory() as temp:
            db = silver.Silver(os.path.join(temp, "silver.db"), max_events=1)
            self.assertTrue(db.apply(first))
            with self.assertRaisesRegex(RuntimeError, "capacity"):
                db.apply(second)
            self.assertFalse(db.apply(first))
            self.assertEqual(sum(count for _, count in db.counts()), 1)
            db.close()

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
