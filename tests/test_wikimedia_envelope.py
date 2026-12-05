import copy
import json
import unittest
from datetime import datetime, timezone

from test_contract import WIKI_EVENT
from livelens import contract, wikimedia


class WikimediaEnvelopeTests(unittest.TestCase):
    def setUp(self):
        self.raw = json.dumps(WIKI_EVENT, ensure_ascii=False, indent=1).encode()
        self.options = dict(instance_id="123e4567-e89b-12d3-a456-426614174000", host="test-host",
                            sequence=0, cursor=None,
                            received_at=datetime(2026, 12, 5, 20, 5, 6, tzinfo=timezone.utc))

    def test_raw_payload_is_unchanged_and_valid(self):
        record = wikimedia.envelope(self.raw, **self.options)
        self.assertEqual(contract.decode_payload(record["payload"]), self.raw)
        self.assertEqual(contract.validate_record(record), [])
        self.assertIsNone(record["hints"]["workload"])

    def test_redelivery_keeps_identity(self):
        first = wikimedia.envelope(self.raw, **self.options)
        options = copy.copy(self.options)
        options["sequence"] = 1
        options["received_at"] = options["received_at"].replace(second=7)
        second = wikimedia.envelope(self.raw, **options)
        self.assertEqual(first["event_id"], second["event_id"])
        self.assertEqual(first["entity_id"], second["entity_id"])
        self.assertNotEqual(first["ingest_time"], second["ingest_time"])

    def test_bad_input_fails_closed(self):
        for raw in (b"{}", b"\xff", b"not json"):
            with self.subTest(raw=raw), self.assertRaises(ValueError):
                wikimedia.envelope(raw, **self.options)
        with self.assertRaisesRegex(ValueError, "Q_PAYLOAD_TOO_LARGE"):
            wikimedia.envelope(b"x" * (contract.MAX_PAYLOAD_BYTES + 1), **self.options)


if __name__ == "__main__":
    unittest.main()
