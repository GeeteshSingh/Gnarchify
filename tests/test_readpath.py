"""The read path under write contention: bounded retry, then one honest retryable status."""

import sqlite3
import threading
import time
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from fastapi import HTTPException

from livelens import readpath


class ReadPathTest(unittest.TestCase):
    def setUp(self):
        self.dir = TemporaryDirectory()
        self.path = str(Path(self.dir.name) / "projection.sqlite3")
        with sqlite3.connect(self.path) as db:
            db.execute("CREATE TABLE events (id INTEGER PRIMARY KEY, event_id TEXT)")
            db.execute("INSERT INTO events (event_id) VALUES ('a'), ('b')")

    def tearDown(self):
        self.dir.cleanup()

    def _hold_write_lock(self, seconds, ready, release):
        db = sqlite3.connect(self.path)
        db.execute("BEGIN EXCLUSIVE")
        db.execute("INSERT INTO events (event_id) VALUES ('held')")
        ready.set()
        time.sleep(seconds)
        db.execute("ROLLBACK")
        db.close()
        release.set()

    def test_a_read_succeeds_once_a_short_write_releases(self):
        ready, release = threading.Event(), threading.Event()
        writer = threading.Thread(target=self._hold_write_lock, args=(0.15, ready, release))
        writer.start()
        ready.wait(2)
        started = time.monotonic()
        rows = readpath.execute_read(self.path, "SELECT count(*) FROM events")
        elapsed = time.monotonic() - started
        writer.join(2)
        self.assertEqual(rows[0][0], 2)
        self.assertGreater(elapsed, 0.10, "the read waited for the writer rather than failing at once")
        self.assertLess(elapsed, 1.2, "the read did not stall for seconds")

    def test_a_persistent_lock_returns_one_retryable_503_within_a_bounded_time(self):
        ready, release = threading.Event(), threading.Event()
        writer = threading.Thread(target=self._hold_write_lock, args=(3.0, ready, release))
        writer.start()
        ready.wait(2)
        started = time.monotonic()
        with self.assertRaises(HTTPException) as caught:
            readpath.execute_read(self.path, "SELECT count(*) FROM events")
        elapsed = time.monotonic() - started
        release.set()
        writer.join(3)
        self.assertEqual(caught.exception.status_code, 503)
        self.assertEqual(caught.exception.headers.get("Retry-After"), "1")
        self.assertEqual(caught.exception.detail, "projection busy")
        self.assertLess(elapsed, 1.5, f"bounded retry budget overshot: {elapsed:.2f}s")

    def test_a_missing_table_is_not_treated_as_a_busy_database(self):
        with self.assertRaises(sqlite3.OperationalError):
            readpath.execute_read(self.path, "SELECT count(*) FROM missing_table")

    def test_a_read_after_the_writer_finishes_is_clean(self):
        ready, release = threading.Event(), threading.Event()
        writer = threading.Thread(target=self._hold_write_lock, args=(0.05, ready, release))
        writer.start()
        ready.wait(2)
        writer.join(2)
        self.assertEqual(readpath.execute_read(self.path, "SELECT event_id FROM events ORDER BY id")[0][0], "a")


if __name__ == "__main__":
    unittest.main()
