"""The contamination guard used by scripts/measure_4gb_start.sh.

The 4 GiB measurement is only meaningful when the projection it reads belongs to that run. One
attempt reported 366 events with LIVELENS_SOURCE=none, so the guard must fail loudly, and it must fail
loudly in a way this suite can check without Docker.
"""

import os
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parent.parent / "scripts" / "check_projection.py"
MEASURE = Path(__file__).resolve().parent.parent / "scripts" / "measure_4gb_start.sh"


def make_db(path, rows):
    db = sqlite3.connect(path)
    db.execute("CREATE TABLE events (event_id TEXT PRIMARY KEY, source_id TEXT)")
    db.executemany("INSERT INTO events (event_id, source_id) VALUES (?, ?)", rows)
    db.commit()
    db.close()


class CheckProjectionTests(unittest.TestCase):
    def run_guard(self, *args):
        return subprocess.run([sys.executable, str(SCRIPT), *args], capture_output=True, text=True)

    def test_empty_projection_with_no_source_passes(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "silver.sqlite3")
            make_db(path, [])
            result = self.run_guard("--db", path, "--source", "none")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("projection matches the configured source", result.stdout)

    def test_events_with_no_source_fails(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "silver.sqlite3")
            make_db(path, [("e1", "wikimedia"), ("e2", "wikimedia")])
            result = self.run_guard("--db", path, "--source", "none")
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn("REFUSING", result.stderr)
        self.assertIn("2 event(s)", result.stderr)

    def test_same_projection_is_accepted_when_a_source_was_started(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "silver.sqlite3")
            make_db(path, [("e1", "usgs")])
            result = self.run_guard("--db", path, "--source", "usgs")
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_the_measurement_script_aborts_on_a_contaminated_projection(self):
        # The guard as the 4 GiB script actually calls it: `measure_4gb_start.sh --check-only`.
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "silver.sqlite3")
            make_db(path, [("e1", "wikimedia")])
            result = subprocess.run(["bash", str(MEASURE), "--check-only", "--db", path, "--source", "none"],
                                    capture_output=True, text=True)
        self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("REFUSING", result.stderr)

    def test_missing_database_cannot_pass(self):
        with tempfile.TemporaryDirectory() as tmp:
            result = self.run_guard("--db", os.path.join(tmp, "absent.sqlite3"), "--source", "none")
        self.assertEqual(result.returncode, 2, result.stdout + result.stderr)


if __name__ == "__main__":
    unittest.main()
