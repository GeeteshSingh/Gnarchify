"""Contract tests: deterministic identity rules and schema enforcement.

The schema half is skipped when ``jsonschema`` is absent (it is a verification dependency, pinned in
``requirements-dev.txt``), with the skip reason recorded rather than silently passing.
"""

from __future__ import annotations

import copy
import json
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from livelens import contract  # noqa: E402

try:
    import jsonschema
except ImportError:  # pragma: no cover - exercised only on hosts without the dev dependency
    jsonschema = None


WIKI_EVENT = {
    "$schema": "/mediawiki/recentchange/1.0.0",
    "meta": {
        "dt": "2026-12-05T20:05:05.092Z",
        "domain": "commons.wikimedia.org",
        "id": "b8ac9eea-a6ee-45cf-b9c4-212050c2ebe1",
        "stream": "mediawiki.recentchange",
        "topic": "codfw.mediawiki.recentchange",
        "partition": 0,
        "offset": 2217619113,
    },
    "id": 3553912436,
    "type": "edit",
    "namespace": 6,
    "title": "File:Example.jpg",
    "timestamp": 1796501104,
    "user": "YeraC",
    "bot": False,
    "wiki": "commonswiki",
}

USGS_FEATURE = {
    "type": "Feature",
    "id": "nc75474061",
    "properties": {
        "mag": 1.85,
        "place": "2 km ESE of The Geysers, CA",
        "time": 1796499984630,
        "updated": 1796500079105,
        "status": "automatic",
        "net": "nc",
        "code": "75474061",
    },
    "geometry": {"type": "Point", "coordinates": [-122.738166809082, 38.7718315124512, 1.33000004291534]},
}


def sample_envelope() -> dict:
    raw = json.dumps(WIKI_EVENT, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    import hashlib

    return {
        "schema_version": contract.SCHEMA_VERSION,
        "source_id": contract.WIKIMEDIA,
        "event_id": contract.wikimedia_event_id(WIKI_EVENT),
        "entity_id": contract.wikimedia_entity_id(WIKI_EVENT),
        "event_time": WIKI_EVENT["meta"]["dt"],
        "event_time_basis": "source_declared",
        "ingest_time": "2026-12-05T20:05:06.000Z",
        "retention_class": contract.RETENTION_CLASS,
        "source_schema": WIKI_EVENT["$schema"],
        "payload": {
            "encoding": "utf-8",
            "media_type": "application/json",
            "bytes": len(raw),
            "sha256": hashlib.sha256(raw).hexdigest(),
            "data": raw.decode("utf-8"),
        },
        "hints": {"transport": "SSE", "workload": None},
        "producer": {
            "adapter_id": "wikimedia.recentchange.sse",
            "adapter_version": "0.1.0",
            "instance_id": "123e4567-e89b-12d3-a456-426614174000",
            "host": "test-host",
            "sequence": 0,
            "endpoint": "https://stream.wikimedia.org/v2/stream/recentchange",
            "cursor": None,
            "attempt": 1,
            "http_status": 200,
            "etag": None,
            "last_modified": None,
        },
    }


class WikimediaIdentityTest(unittest.TestCase):
    def test_redelivery_keeps_identity(self):
        first = contract.wikimedia_event_id(WIKI_EVENT)
        redelivered = copy.deepcopy(WIKI_EVENT)
        redelivered["meta"]["offset"] = 99
        redelivered["meta"]["partition"] = 2
        self.assertEqual(first, contract.wikimedia_event_id(redelivered))
        self.assertTrue(first.startswith("sha256:"))

    def test_identity_uses_rc_id_and_domain(self):
        other = copy.deepcopy(WIKI_EVENT)
        other["id"] = 3553912437
        self.assertNotEqual(contract.wikimedia_event_id(WIKI_EVENT), contract.wikimedia_event_id(other))
        other_domain = copy.deepcopy(WIKI_EVENT)
        other_domain["meta"]["domain"] = "en.wikipedia.org"
        self.assertNotEqual(contract.wikimedia_event_id(WIKI_EVENT), contract.wikimedia_event_id(other_domain))

    def test_missing_rc_id_falls_back_to_meta_id(self):
        event = copy.deepcopy(WIKI_EVENT)
        del event["id"]
        derived = contract.wikimedia_event_id(event)
        pinned = contract._digest(contract.WIKIMEDIA, event["wiki"], event["meta"]["id"])
        self.assertEqual(derived, pinned)
        again = copy.deepcopy(event)
        again["meta"]["request_id"] = "changed"
        self.assertEqual(derived, contract.wikimedia_event_id(again))

    def test_page_identity_is_stable_across_edits_but_observation_is_not(self):
        second_edit = copy.deepcopy(WIKI_EVENT)
        second_edit["id"] = 3553912999
        self.assertEqual(contract.wikimedia_entity_id(WIKI_EVENT), contract.wikimedia_entity_id(second_edit))
        self.assertNotEqual(contract.wikimedia_event_id(WIKI_EVENT), contract.wikimedia_event_id(second_edit))


class UsgsIdentityTest(unittest.TestCase):
    def test_same_revision_redelivered_keeps_identity(self):
        self.assertEqual(contract.usgs_event_id(USGS_FEATURE), contract.usgs_event_id(copy.deepcopy(USGS_FEATURE)))

    def test_revision_changes_event_id_but_not_entity_id(self):
        revised = copy.deepcopy(USGS_FEATURE)
        revised["properties"]["mag"] = 2.1
        revised["properties"]["updated"] = 1796500999123
        self.assertNotEqual(contract.usgs_event_id(USGS_FEATURE), contract.usgs_event_id(revised))
        self.assertEqual(contract.usgs_entity_id(USGS_FEATURE), contract.usgs_entity_id(revised))

    def test_content_change_without_updated_bump_is_a_known_limitation(self):
        same_stamp = copy.deepcopy(USGS_FEATURE)
        same_stamp["properties"]["mag"] = 9.9
        self.assertEqual(contract.usgs_event_id(USGS_FEATURE), contract.usgs_event_id(same_stamp))

    def test_missing_updated_refuses_a_silent_identity(self):
        missing = copy.deepcopy(USGS_FEATURE)
        del missing["properties"]["updated"]
        with self.assertRaises(ValueError):
            contract.usgs_event_id(missing)


class CsvIdentityTest(unittest.TestCase):
    def test_row_identity(self):
        self.assertEqual(contract.csv_event_id("a" * 64, 7), contract.csv_entity_id("a" * 64, 7))
        self.assertNotEqual(contract.csv_event_id("a" * 64, 7), contract.csv_event_id("a" * 64, 8))
        self.assertNotEqual(contract.csv_event_id("a" * 64, 7), contract.csv_event_id("b" * 64, 7))
        with self.assertRaises(ValueError):
            contract.csv_event_id("a" * 64, 0)


@unittest.skipUnless(jsonschema is not None, "jsonschema not installed (see requirements-dev.txt)")
class SchemaEnforcementTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        schema_path = os.path.normpath(contract.SCHEMA_PATH)
        with open(schema_path, encoding="utf-8") as fh:
            cls.schema = json.load(fh)
        jsonschema.Draft202012Validator.check_schema(cls.schema)
        cls.validator = jsonschema.Draft202012Validator(cls.schema)

    def assertAccepted(self, record):
        errors = sorted(self.validator.iter_errors(record), key=lambda e: list(e.path))
        self.assertEqual([], [e.message for e in errors])

    def assertRejected(self, record):
        self.assertFalse(self.validator.is_valid(record))

    def test_canonical_envelope_is_accepted(self):
        self.assertAccepted(sample_envelope())

    def test_missing_required_field_is_rejected(self):
        record = sample_envelope()
        del record["entity_id"]
        self.assertRejected(record)

    def test_unknown_field_is_rejected(self):
        record = sample_envelope()
        record["classified_as"] = "STREAMING"
        self.assertRejected(record)

    def test_workload_hint_must_be_null(self):
        record = sample_envelope()
        record["hints"]["workload"] = "STREAMING"
        self.assertRejected(record)

    def test_payload_over_one_mib_is_rejected(self):
        record = sample_envelope()
        record["payload"]["bytes"] = 1024 * 1024 + 1
        self.assertRejected(record)

    def test_identity_shape_is_enforced(self):
        record = sample_envelope()
        record["event_id"] = "sha256:nothex"
        self.assertRejected(record)
        record = sample_envelope()
        record["entity_id"] = "3553912436"
        self.assertRejected(record)

    def test_source_id_shape_is_enforced(self):
        record = sample_envelope()
        record["source_id"] = "Wikimedia"
        self.assertRejected(record)

    def test_retention_class_is_closed(self):
        record = sample_envelope()
        record["retention_class"] = "forever"
        self.assertRejected(record)

    def test_base64_payload_is_accepted(self):
        record = sample_envelope()
        record["payload"]["encoding"] = "base64"
        record["payload"]["media_type"] = "application/octet-stream"
        self.assertAccepted(record)


if __name__ == "__main__":
    unittest.main()
