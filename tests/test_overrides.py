import json
import os
import sqlite3
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from fastapi.testclient import TestClient

from livelens import api, bounded_sources, overrides, silver
from support import reset_request_budget
from test_contract import USGS_FEATURE

SOURCE = "usgs.earthquake.summary"


def arrivals(count=85):
    """Steady then bursty arrivals that the detector classifies as MICRO_BATCH."""
    base = datetime.now(timezone.utc) - timedelta(seconds=45)
    offsets, moment = [], 0.0
    for _ in range(45):
        moment += 0.05
        offsets.append(moment)
    for _ in range(10):
        for step in range(4):
            moment += 3.0 if step == 0 else 0.01
            offsets.append(moment)
    return [base + timedelta(seconds=offset) for offset in offsets[:count]]


def projected(path, count=85):
    store = silver.Silver(path)
    for index, received in enumerate(arrivals(count)):
        feature = json.loads(json.dumps(USGS_FEATURE))
        feature["id"] = f"override-{index:03d}"
        feature["properties"] = dict(feature["properties"], time=1796501100000 + index,
                                     updated=1796501100000 + index)
        raw = json.dumps({"type": "FeatureCollection", "features": [feature]}, separators=(",", ":")).encode()
        record = bounded_sources.usgs_records(
            raw, received_at=received, endpoint="https://example.test/feed",
            instance_id="123e4567-e89b-12d3-a456-426614174000", host="test-host")[0]
        store.apply(record)
    store.close()


class OverrideTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.db = os.path.join(self.tmp.name, "projection.db")
        self.log = os.path.join(self.tmp.name, "overrides.db")
        projected(self.db)
        self.saved = {key: os.environ.pop(key) for key in [k for k in os.environ if k.startswith("LIVELENS_")]}
        self.addCleanup(self._restore_env)
        os.environ.update({"LIVELENS_DB": self.db, "LIVELENS_OVERRIDE_DB": self.log})
        reset_request_budget()
        self.client = TestClient(api.app)

    def _restore_env(self):
        for key in [k for k in os.environ if k.startswith("LIVELENS_")]:
            del os.environ[key]
        os.environ.update(self.saved)

    def post(self, **payload):
        body = {"source": SOURCE, "actor": "geetesh", "reason": "known upstream fault",
                "from_label": "MICRO_BATCH", "to_label": "STREAMING"}
        body.update(payload)
        return self.client.post("/classification/override", json=body)

    def test_override_takes_precedence_over_the_computed_label(self):
        computed = self.client.get(f"/classification?source={SOURCE}").json()
        self.assertEqual(computed["label"], "MICRO_BATCH")
        self.assertFalse(computed["override_applied"])
        self.assertEqual(computed["computed_label"], "MICRO_BATCH")
        created = self.post()
        self.assertEqual(created.status_code, 201)
        entry = created.json()["entry"]
        self.assertEqual(entry["actor"], "geetesh")
        self.assertEqual(entry["reason"], "known upstream fault")
        self.assertEqual((entry["from_label"], entry["to_label"]), ("MICRO_BATCH", "STREAMING"))
        self.assertEqual(len(entry["entry_sha256"]), 64)
        effective = self.client.get(f"/classification?source={SOURCE}").json()
        self.assertEqual(effective["label"], "STREAMING")
        self.assertEqual(effective["computed_label"], "MICRO_BATCH")
        self.assertTrue(effective["override_applied"])
        self.assertEqual(effective["override"]["actor"], "geetesh")
        self.assertIn("operator override", effective["reason"])

    def test_actor_and_reason_are_required_and_bounded(self):
        for payload, message in (({"actor": ""}, "actor"), ({"actor": None}, "actor"),
                                 ({"reason": "   "}, "reason"), ({"reason": None}, "reason"),
                                 ({"actor": "x" * 200}, "at most 64"),
                                 ({"reason": "y" * 600}, "at most 500"),
                                 ({"reason": "line\nbreak"}, "control"),
                                 ({"to_label": "NOT_A_LABEL"}, "to_label"),
                                 ({"to_label": "MICRO_BATCH"}, "identical")):
            with self.subTest(payload=payload):
                response = self.post(**payload)
                self.assertEqual(response.status_code, 422)
                self.assertIn(message, response.json()["detail"])
        self.assertEqual(self.client.get(f"/classification/override?source={SOURCE}").json()["history_entries"], 0)

    def test_clear_restores_the_computed_label_and_keeps_history(self):
        self.assertEqual(self.post().status_code, 201)
        cleared = self.post(reason="fault cleared", from_label="MICRO_BATCH", to_label=None)
        self.assertEqual(cleared.status_code, 201)
        self.assertIsNone(cleared.json()["current"])
        state = self.client.get(f"/classification/override?source={SOURCE}").json()
        self.assertIsNone(state["current"])
        self.assertEqual(state["history_entries"], 2)
        self.assertEqual([entry["to_label"] for entry in state["history"]], ["STREAMING", None])
        self.assertTrue(state["chain_valid"])
        self.assertIsNotNone(state["cleared_at"])
        restored = self.client.get(f"/classification?source={SOURCE}").json()
        self.assertEqual(restored["label"], "MICRO_BATCH")
        self.assertFalse(restored["override_applied"])

    def test_audit_history_is_immutable(self):
        self.post()
        self.post(reason="second entry", from_label="MICRO_BATCH", to_label="UNKNOWN")
        with self.assertRaises(sqlite3.DatabaseError) as update:
            with sqlite3.connect(self.log) as db:
                db.execute("UPDATE classification_overrides SET to_label='BATCH' WHERE id=1")
        self.assertIn("append-only", str(update.exception))
        with self.assertRaises(sqlite3.DatabaseError) as delete:
            with sqlite3.connect(self.log) as db:
                db.execute("DELETE FROM classification_overrides WHERE id=1")
        self.assertIn("append-only", str(delete.exception))
        state = self.client.get(f"/classification/override?source={SOURCE}").json()
        self.assertEqual([entry["to_label"] for entry in state["history"]], ["STREAMING", "UNKNOWN"])
        self.assertTrue(state["chain_valid"])
        self.assertEqual(state["history"][1]["prev_sha256"], state["history"][0]["entry_sha256"])

    def test_a_rewritten_entry_breaks_the_chain(self):
        self.post()
        self.post(reason="second entry", from_label="MICRO_BATCH", to_label="UNKNOWN")
        with sqlite3.connect(self.log) as db:
            db.execute("DROP TRIGGER overrides_append_only_update")
            db.execute("UPDATE classification_overrides SET reason='rewritten' WHERE id=1")
        state = self.client.get(f"/classification/override?source={SOURCE}").json()
        self.assertFalse(state["chain_valid"])

    def test_the_log_is_bounded(self):
        with patch.object(overrides, "MAX_ENTRIES_PER_SOURCE", 2):
            self.assertEqual(self.post().status_code, 201)
            self.assertEqual(self.post(reason="second", from_label="MICRO_BATCH", to_label="UNKNOWN").status_code, 201)
            full = self.post(reason="third", from_label="MICRO_BATCH", to_label="BATCH")
            state = self.client.get(f"/classification/override?source={SOURCE}").json()
        self.assertEqual(full.status_code, 409)
        self.assertIn("full", full.json()["detail"])
        self.assertEqual(state["history_entries"], 2)
        self.assertEqual(state["capacity_per_source"], 2)

    def test_overrides_never_touch_connections_or_offsets(self):
        with patch("livelens.pipeline.producer", side_effect=AssertionError("override touched a producer")), \
             patch("livelens.pipeline.consumer", side_effect=AssertionError("override touched a consumer")):
            self.assertEqual(self.post().status_code, 201)
            self.assertEqual(self.client.get(f"/classification?source={SOURCE}").status_code, 200)
            self.assertEqual(self.client.get(f"/classification/override?source={SOURCE}").status_code, 200)
        with sqlite3.connect(self.log) as db:
            tables = {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        self.assertEqual(tables, {"classification_overrides", "sqlite_sequence"})

    def test_override_requests_stay_inside_the_request_budget(self):
        before = self.client.get("/limits").json()["accepted"]
        self.post()
        self.client.get(f"/classification/override?source={SOURCE}")
        after = self.client.get("/limits").json()["accepted"]
        self.assertEqual(after - before, 3)

    def test_configured_but_unreadable_store_is_an_error_not_a_fallback(self):
        with open(self.log, "wb") as stream:
            stream.write(b"not a database")
        response = self.client.get(f"/classification?source={SOURCE}")
        self.assertEqual(response.status_code, 503)
        self.assertIn("override store unavailable", response.json()["detail"])
        self.assertEqual(self.client.get(f"/classification/override?source={SOURCE}").status_code, 503)
        self.assertEqual(self.post().status_code, 503)

    def test_a_tampered_store_is_refused_by_the_classification_route(self):
        self.post()
        with sqlite3.connect(self.log) as db:
            db.execute("DROP TRIGGER overrides_append_only_update")
            db.execute("UPDATE classification_overrides SET to_label='BATCH' WHERE id=1")
        response = self.client.get(f"/classification?source={SOURCE}")
        self.assertEqual(response.status_code, 503)
        self.assertIn("integrity", response.json()["detail"])
        state = self.client.get(f"/classification/override?source={SOURCE}").json()
        self.assertFalse(state["chain_valid"])

    def test_a_claimed_from_label_must_match_the_computed_label(self):
        # `from_label` is an audit fact. A client that names a label the detector never reported
        # must be refused, not recorded: the chain would otherwise carry an unverified claim.
        response = self.post(from_label="BATCH")
        self.assertEqual(response.status_code, 409)
        self.assertIn("from_label", response.json()["detail"])
        self.assertIn("MICRO_BATCH", response.json()["detail"])
        with sqlite3.connect(self.log) as db:
            self.assertEqual(db.execute("SELECT count(*) FROM classification_overrides").fetchone()[0], 0)

    def test_the_server_derives_the_from_label_when_the_body_omits_it(self):
        response = self.post(from_label=None)
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["entry"]["from_label"], "MICRO_BATCH")
        self.assertEqual(response.json()["entry"]["to_label"], "STREAMING")

    def test_a_broken_chain_refuses_new_writes(self):
        self.assertEqual(self.post().status_code, 201)
        with sqlite3.connect(self.log) as db:
            db.execute("DROP TRIGGER overrides_append_only_update")
            db.execute("UPDATE classification_overrides SET to_label='BATCH' WHERE id=1")
        refused = self.post(reason="appended onto a broken chain")
        self.assertEqual(refused.status_code, 503)
        self.assertIn("integrity", refused.json()["detail"])
        with sqlite3.connect(self.log) as db:
            self.assertEqual(db.execute("SELECT count(*) FROM classification_overrides").fetchone()[0], 1)

    def test_unknown_source_is_rejected_before_any_slot_is_used(self):
        response = self.post(source="usgs.earthquakes.summary")
        self.assertEqual(response.status_code, 422)
        self.assertIn("wikimedia.recentchange", response.json()["detail"])
        with sqlite3.connect(self.log) as db:
            self.assertEqual(db.execute("SELECT count(*) FROM classification_overrides").fetchone()[0], 0)
        self.assertFalse(self.client.get(f"/classification?source={SOURCE}").json()["override_applied"])

    def test_classification_document_always_carries_sample_size_and_override_fields(self):
        empty = os.path.join(self.tmp.name, "empty.db")
        silver.Silver(empty).close()
        os.environ["LIVELENS_DB"] = empty
        with_override_free = self.client.get(f"/classification?source={SOURCE}")
        self.assertEqual(with_override_free.status_code, 200)
        body = with_override_free.json()
        for field in ("sample_size", "sample_limit", "override_applied", "computed_label", "label"):
            self.assertIn(field, body)
        self.assertEqual(body["sample_size"], 0)
        self.assertFalse(body["override_applied"])

        os.environ["LIVELENS_DB"] = self.db
        self.post()
        overridden = self.client.get(f"/classification?source={SOURCE}").json()
        for field in ("sample_size", "sample_limit", "override_applied", "computed_label", "label", "override"):
            self.assertIn(field, overridden)
        self.assertTrue(overridden["override_applied"])
        self.assertEqual(overridden["sample_size"], 85)

        self.post(reason="cleared", from_label="MICRO_BATCH", to_label=None)
        cleared = self.client.get(f"/classification?source={SOURCE}").json()
        for field in ("sample_size", "sample_limit", "override_applied", "computed_label", "label"):
            self.assertIn(field, cleared)
        self.assertFalse(cleared["override_applied"])
        self.assertEqual(cleared["label"], cleared["computed_label"])

    def test_unconfigured_store_is_unavailable_not_silently_ignored(self):
        del os.environ["LIVELENS_OVERRIDE_DB"]
        self.assertEqual(self.post().status_code, 503)
        self.assertEqual(self.client.get(f"/classification/override?source={SOURCE}").status_code, 503)
        self.assertEqual(self.client.get(f"/classification?source={SOURCE}").json()["label"], "MICRO_BATCH")


if __name__ == "__main__":
    unittest.main()
