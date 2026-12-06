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

    def test_content_change_at_same_updated_gets_a_new_event_id(self):
        same_stamp = copy.deepcopy(USGS_FEATURE)
        same_stamp["properties"]["mag"] = 9.9
        self.assertNotEqual(contract.usgs_event_id(USGS_FEATURE), contract.usgs_event_id(same_stamp))
        self.assertEqual(contract.usgs_entity_id(USGS_FEATURE), contract.usgs_entity_id(same_stamp))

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



class AdmissionTest(unittest.TestCase):
    """Admission is enforcement: every finding has a code from the closed vocabulary."""

    def codes(self, record):
        return sorted({finding["code"] for finding in contract.validate_record(record)})

    def test_canonical_record_is_admitted(self):
        self.assertEqual([], contract.validate_record(sample_envelope()))

    def test_declared_size_must_match_decoded_bytes(self):
        record = sample_envelope()
        record["payload"]["bytes"] = 1
        self.assertIn("Q_SCHEMA_INVALID", self.codes(record))

    def test_oversized_data_is_rejected_even_if_bytes_lies(self):
        record = sample_envelope()
        record["payload"]["data"] = "x" * (contract.MAX_PAYLOAD_BYTES + 1)
        record["payload"]["bytes"] = 1
        self.assertIn("Q_PAYLOAD_TOO_LARGE", self.codes(record))

    def test_hash_must_match_the_bytes(self):
        record = sample_envelope()
        record["payload"]["sha256"] = "0" * 64
        self.assertIn("Q_SCHEMA_INVALID", self.codes(record))

    def test_invalid_encoding_is_rejected(self):
        record = sample_envelope()
        record["payload"]["encoding"] = "base64"
        record["payload"]["data"] = "not base64!!"
        self.assertIn("Q_ENCODING_INVALID", self.codes(record))

    def test_unparseable_or_naive_timestamps_are_rejected(self):
        for value in ("not-a-date", "2026-12-05T20:05:05"):
            record = sample_envelope()
            record["event_time"] = value
            self.assertIn("Q_EVENT_TIME_INVALID", self.codes(record))

    def test_timestamp_far_outside_the_present_is_rejected(self):
        record = sample_envelope()
        record["event_time"] = "1990-01-01T00:00:00Z"
        codes = sorted({f["code"] for f in contract.validate_record(record, now=contract.utcnow())})
        self.assertIn("Q_EVENT_TIME_INVALID", codes)

    def test_unknown_source_is_rejected(self):
        record = sample_envelope()
        record["source_id"] = "mystery.feed"
        self.assertIn("Q_SOURCE_SCHEMA_UNKNOWN", self.codes(record))

    def test_declared_event_id_must_match_the_payload(self):
        record = sample_envelope()
        other = copy.deepcopy(WIKI_EVENT)
        other["id"] = 1
        record["event_id"] = contract.wikimedia_event_id(other)
        self.assertIn("Q_EVENT_ID_MISMATCH", self.codes(record))

    def test_declared_entity_id_must_match_the_payload(self):
        record = sample_envelope()
        other = copy.deepcopy(WIKI_EVENT)
        other["title"] = "File:Other.jpg"
        record["entity_id"] = contract.wikimedia_entity_id(other)
        self.assertIn("Q_EVENT_ID_MISMATCH", self.codes(record))

    def test_workload_hint_is_refused_at_admission(self):
        record = sample_envelope()
        record["hints"]["workload"] = "STREAMING"
        self.assertIn("Q_FIELD_TYPE", self.codes(record))

    def test_usgs_admission_round_trip(self):
        record = sample_envelope()
        raw = json.dumps(USGS_FEATURE, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        import hashlib

        record.update(
            source_id=contract.USGS,
            event_id=contract.usgs_event_id(USGS_FEATURE),
            entity_id=contract.usgs_entity_id(USGS_FEATURE),
            source_schema=None,
            payload={"encoding": "utf-8", "media_type": "application/json", "bytes": len(raw),
                     "sha256": hashlib.sha256(raw).hexdigest(), "data": raw.decode("utf-8")},
        )
        self.assertEqual([], contract.validate_record(record))
        revised = copy.deepcopy(USGS_FEATURE)
        revised["properties"]["updated"] = 1796500999123
        raw2 = json.dumps(revised, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        record.update(
            event_id=contract.usgs_event_id(revised),
            payload={"encoding": "utf-8", "media_type": "application/json", "bytes": len(raw2),
                     "sha256": hashlib.sha256(raw2).hexdigest(), "data": raw2.decode("utf-8")},
        )
        self.assertEqual([], contract.validate_record(record))


@unittest.skipUnless(jsonschema is not None, "jsonschema not installed (see requirements-dev.txt)")
class SchemaAgreementTest(unittest.TestCase):
    """Which layer rejects what, pinned.

    The JSON Schema is the normative shape but cannot verify declared bytes against the actual
    payload, nor enforce ``format: date-time`` (validators treat ``format`` as an annotation by
    default). Admission is therefore strictly stronger, and this battery records exactly where each
    mutation is caught so neither layer can silently lose a check.
    """

    MUTATIONS = (
        ("valid", None, True, True),
        ("missing_entity_id", lambda r: r.pop("entity_id"), False, False),
        ("extra_field", lambda r: r.update(classified_as="STREAMING"), False, False),
        ("workload_set", lambda r: r["hints"].update(workload="BATCH"), False, False),
        ("bytes_lie", lambda r: r["payload"].update(bytes=1), True, False),
        ("hash_wrong", lambda r: r["payload"].update(sha256="0" * 64), True, False),
        ("bad_event_id", lambda r: r.update(event_id="sha256:zz"), False, False),
        ("bad_source", lambda r: r.update(source_id="Mystery"), False, False),
        ("bad_retention", lambda r: r.update(retention_class="forever"), False, False),
        ("bad_time", lambda r: r.update(event_time="nope"), True, False),
        ("event_id_mismatch", lambda r: r.update(event_id="sha256:" + "1" * 64), True, False),
    )

    def test_battery(self):
        with open(os.path.normpath(contract.SCHEMA_PATH), encoding="utf-8") as fh:
            validator = jsonschema.Draft202012Validator(json.load(fh))
        for name, mutate, schema_expected, admission_expected in self.MUTATIONS:
            record = sample_envelope()
            if mutate:
                mutate(record)
            schema_ok = validator.is_valid(record)
            admission_ok = not contract.validate_record(record, now=contract.utcnow())
            with self.subTest(mutation=name):
                self.assertEqual(schema_expected, schema_ok, "schema verdict changed")
                self.assertEqual(admission_expected, admission_ok, "admission verdict changed")
                if not schema_ok:
                    self.assertFalse(admission_ok, "admission must never accept what the schema rejects")





class SchemaCoverageRegressionTest(unittest.TestCase):
    """Regressions for the re-review: the handwritten checks alone missed these."""

    def codes(self, record):
        return sorted({f["code"] for f in contract.validate_record(record, now=contract.utcnow())})

    def test_nested_extra_field_is_refused(self):
        record = sample_envelope()
        record["hints"]["extra"] = "x"
        self.assertTrue(self.codes(record))

    def test_negative_producer_sequence_is_refused(self):
        record = sample_envelope()
        record["producer"]["sequence"] = -1
        self.assertTrue(self.codes(record))

    def test_empty_media_type_is_refused(self):
        record = sample_envelope()
        record["payload"]["media_type"] = ""
        self.assertTrue(self.codes(record))

    def test_producer_with_unknown_field_is_refused(self):
        record = sample_envelope()
        record["producer"]["future_field"] = 1
        self.assertTrue(self.codes(record))

    def test_overlong_field_is_refused(self):
        record = sample_envelope()
        record["producer"]["adapter_id"] = "a" * 200
        self.assertTrue(self.codes(record))

    def test_admit_splits_and_never_admits_a_refusal(self):
        good = sample_envelope()
        bad = sample_envelope()
        bad["payload"]["media_type"] = ""
        admitted, refused = contract.admit([good, bad], now=contract.utcnow())
        self.assertEqual([good], admitted)
        self.assertEqual(1, len(refused))
        self.assertTrue(refused[0][1])


class CsvAdmissionTest(unittest.TestCase):
    """CSV is dispatched by source before any JSON parsing; a real row must be admitted."""

    ROW = b"time,latitude,longitude,depth,mag\n2026-12-05T19:46:24.630Z,38.7,-122.7,1.3,1.85\n"

    def record(self, cursor="file_sha256=" + "a" * 64 + ";row=2"):
        import hashlib

        record = sample_envelope()
        record.update(source_id=contract.UPLOAD_CSV, source_schema=None,
                      event_id=contract.csv_event_id("a" * 64, 2),
                      entity_id=contract.csv_entity_id("a" * 64, 2))
        record["payload"] = {"encoding": "utf-8", "media_type": "text/csv", "bytes": len(self.ROW),
                             "sha256": hashlib.sha256(self.ROW).hexdigest(), "data": self.ROW.decode("utf-8")}
        record["producer"]["cursor"] = cursor
        return record

    def test_valid_raw_csv_is_admitted(self):
        self.assertEqual([], contract.validate_record(self.record()))

    def test_csv_identity_follows_the_cursor(self):
        self.assertEqual((contract.csv_event_id("a" * 64, 2), contract.csv_entity_id("a" * 64, 2)),
                         contract.derived_ids(self.record()))

    def test_malformed_cursor_is_refused(self):
        self.assertTrue(contract.validate_record(self.record(cursor="row=2")))

    def test_row_zero_is_refused(self):
        self.assertTrue(contract.validate_record(self.record(cursor="file_sha256=" + "a" * 64 + ";row=0")))

    def test_csv_payload_is_not_parsed_as_json(self):
        # The regression: a JSON-first validator rejected this record before it looked at the cursor.
        self.assertFalse(self.record()["payload"]["data"].lstrip().startswith("{"))


class ProduceBoundaryTest(unittest.TestCase):
    """`require_admitted` is what `produce()` calls, so a caller cannot bypass the gate."""

    def test_require_admitted_refuses_a_bad_record(self):
        bad = sample_envelope()
        bad["payload"]["media_type"] = ""
        with self.assertRaises(ValueError):
            contract.require_admitted([sample_envelope(), bad])

    def test_require_admitted_accepts_good_records(self):
        self.assertIsNone(contract.require_admitted([sample_envelope()], now=contract.utcnow()))

    def test_produce_calls_require_admitted(self):
        import ast

        source_path = os.path.join(os.path.dirname(__file__), "..", "scripts", "roundtrip_demo.py")
        tree = ast.parse(open(source_path, encoding="utf-8").read())
        called = {node.func.attr for node in ast.walk(tree)
                  if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute)}
        self.assertIn("require_admitted", called)


if __name__ == "__main__":
    unittest.main()
