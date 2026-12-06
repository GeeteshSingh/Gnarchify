import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from livelens import sources


class RegistryTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = str(Path(self.tmp.name) / "sources.sqlite3")
        self.reg = sources.SourceRegistry(self.path)

    def tearDown(self):
        self.reg.close()
        self.tmp.cleanup()

    def test_add_list_update_delete_roundtrip(self):
        source_id, deduplicated = self.reg.add(
            sources.WIKIMEDIA, {"endpoint": sources.DEFAULT_WIKIMEDIA, "user_agent": "Bot/1 contact@x"})
        self.assertFalse(deduplicated)
        listed = self.reg.list()
        self.assertEqual(len(listed), 1)
        item = listed[0]
        self.assertEqual(item["state"], "inactive")
        self.assertTrue(item["config_summary"]["user_agent_set"])
        self.assertNotIn("user_agent", item["config_summary"])

        again, deduplicated = self.reg.add(
            sources.WIKIMEDIA, {"endpoint": sources.DEFAULT_WIKIMEDIA, "user_agent": "Bot/1 contact@x"})
        self.assertEqual(again, source_id)
        self.assertTrue(deduplicated)

        updated = self.reg.update(source_id, enabled=False)
        self.assertFalse(updated["enabled"])
        self.assertEqual(self.reg.get(source_id)["enabled"], False)

        removed = self.reg.delete(source_id)
        self.assertIsNotNone(removed)
        self.assertEqual(self.reg.list(), [])
        self.assertIsNone(self.reg.delete(source_id))

    def test_stats_accumulate_and_reconcile(self):
        source_id, _ = self.reg.add(sources.USGS, {"endpoint": sources.DEFAULT_USGS,
                                                   "poll_interval_seconds": 60})
        self.reg.set_state(source_id, "connecting", pid=1234, started_at_floor="2026-12-07T00:00:00.000Z")
        self.reg.add_records(source_id, 3, "2026-12-07T00:00:01.000Z")
        self.reg.add_records(source_id, 2, "2026-12-07T00:00:02.000Z")
        stats = self.reg.stats(source_id)
        self.assertEqual(stats["state"], "running")
        self.assertEqual(stats["records_ingested"], 5)
        self.assertEqual(stats["last_event_at"], "2026-12-07T00:00:02.000Z")
        self.reg.reconcile()
        self.assertEqual(self.reg.stats(source_id)["state"], "unknown")

    def test_updated_at_moves_on_each_lifecycle_transition(self):
        source_id, _ = self.reg.add(sources.USGS, {"endpoint": sources.DEFAULT_USGS,
                                                   "poll_interval_seconds": 60})
        created = self.reg.get(source_id)["created_at"]
        self.assertEqual(self.reg.get(source_id)["updated_at"], created)
        stamps = iter(["2026-12-07T00:00:01.000Z", "2026-12-07T00:00:02.000Z", "2026-12-07T00:00:03.000Z"])
        with mock.patch.object(sources, "now_iso", side_effect=lambda: next(stamps)):
            self.reg.set_state(source_id, "connecting", pid=4321)
            connecting = self.reg.get(source_id)["updated_at"]
            self.reg.set_state(source_id, "running")
            running = self.reg.get(source_id)["updated_at"]
            self.reg.set_state(source_id, "inactive")
            inactive = self.reg.get(source_id)["updated_at"]
        self.assertEqual([connecting, running, inactive],
                         ["2026-12-07T00:00:01.000Z", "2026-12-07T00:00:02.000Z", "2026-12-07T00:00:03.000Z"])
        self.assertNotEqual(inactive, created)

    def test_config_validation_rejects_unsafe_endpoints(self):
        cases = [
            (sources.WIKIMEDIA, {"endpoint": "http://stream.wikimedia.org/x", "user_agent": "b"}),
            (sources.WIKIMEDIA, {"endpoint": "https://127.0.0.1/x", "user_agent": "b"}),
            (sources.WIKIMEDIA, {"endpoint": "https://10.0.0.5/x", "user_agent": "b"}),
            (sources.WIKIMEDIA, {"endpoint": "https://169.254.1.1/x", "user_agent": "b"}),
            (sources.WIKIMEDIA, {"endpoint": "https://user:pw@example.com/x", "user_agent": "b"}),
            (sources.WIKIMEDIA, {"endpoint": sources.DEFAULT_WIKIMEDIA}),
            (sources.USGS, {"poll_interval_seconds": 5}),
            (sources.USGS, {"endpoint": "https://example.com/x", "poll_interval_seconds": 10_000_000}),
        ]
        for kind, config in cases:
            with self.subTest(kind=kind, config=config), self.assertRaises(sources.ConfigError):
                sources.normalize_config(kind, config)

    def test_unknown_kind_and_field_rejected(self):
        with self.assertRaises(sources.ConfigError):
            sources.normalize_config("ftp.feed", {})
        with self.assertRaises(sources.ConfigError):
            sources.normalize_config(sources.USGS, {"endpoint": sources.DEFAULT_USGS, "bogus": 1})


if __name__ == "__main__":
    unittest.main()
