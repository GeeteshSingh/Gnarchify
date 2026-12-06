import unittest

from livelens import evolution


def record(version="bronze.envelope/1", **extra):
    base = {
        "schema_version": version,
        "source_id": "wikimedia.recentchange",
        "event_id": "sha256:" + "a" * 64,
        "entity_id": "sha256:" + "b" * 64,
        "event_time": "2026-12-07T00:00:00Z",
        "event_time_basis": "source_declared",
        "ingest_time": "2026-12-07T00:00:01Z",
        "retention_class": "short_24h",
        "source_schema": None,
        "payload": {"encoding": "utf-8", "media_type": "application/json", "bytes": 2,
                    "sha256": "c" * 64, "data": "{}"},
        "hints": {"transport": "UNKNOWN", "workload": None},
        "producer": {"adapter_id": "a", "adapter_version": "1", "instance_id":
                     "00000000-0000-4000-8000-000000000000", "host": "h", "sequence": 0,
                     "endpoint": None, "cursor": None, "attempt": 1, "http_status": None,
                     "etag": None, "last_modified": None},
    }
    base.update(extra)
    return base


class EvolutionTest(unittest.TestCase):
    def test_v1_is_admitted_unchanged(self):
        admitted, reason = evolution.admit(record())
        self.assertIsNone(reason)
        self.assertEqual(admitted["schema_version"], "bronze.envelope/1")

    def test_additive_field_is_dropped_and_version_normalised(self):
        admitted, reason = evolution.admit(record("bronze.envelope/1.1", producer_region="eu"))
        self.assertIsNone(reason)
        self.assertNotIn("producer_region", admitted)
        self.assertEqual(admitted["schema_version"], "bronze.envelope/1")

    def test_unknown_version_is_rejected(self):
        admitted, reason = evolution.admit(record("bronze.envelope/9"))
        self.assertIsNone(admitted)
        self.assertEqual(reason, "Q_UNSUPPORTED_SCHEMA_VERSION")

    def test_missing_required_field_is_rejected(self):
        broken = record()
        del broken["event_id"]
        admitted, reason = evolution.admit(broken)
        self.assertIsNone(admitted)
        self.assertEqual(reason, "Q_MISSING_FIELD")

    def test_wrong_type_is_rejected(self):
        admitted, reason = evolution.admit(record(payload=None))
        self.assertIsNone(admitted)
        self.assertIn(reason, ("Q_FIELD_TYPE", "Q_SCHEMA_INVALID"))


if __name__ == "__main__":
    unittest.main()
