import os
import sqlite3
import sys
import tempfile
import unittest
from datetime import datetime, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from livelens import bounded_sources, contract, fields, silver

NOW = datetime(2026, 12, 7, tzinfo=timezone.utc)


class ExtractTests(unittest.TestCase):
    def test_wikimedia_fields_are_bounded_and_sanitised(self):
        event = {
            "title": "  Café\x00 page  ", "namespace": 0, "type": "edit",
            "bot": False, "minor": True,
            "comment": "line one\nline two\x07 " + "x" * 500,
        }
        result = fields.extract(contract.WIKIMEDIA, event=event)
        self.assertEqual(result["page_title"], "Café page")
        self.assertEqual(result["namespace"], "0")
        self.assertEqual(result["change_type"], "edit")
        self.assertEqual(result["bot"], "false")
        self.assertEqual(result["minor"], "true")
        self.assertEqual(len(result["comment"]), fields.MAX_TEXT)
        self.assertNotIn("\n", result["comment"])
        self.assertNotIn("\x07", result["comment"])

    def test_wikimedia_missing_and_wrong_types_become_absent(self):
        result = fields.extract(contract.WIKIMEDIA, event={"title": None, "namespace": "x", "bot": "yes"})
        self.assertNotIn("page_title", result)
        self.assertNotIn("namespace", result)
        self.assertNotIn("bot", result)

    def test_usgs_fields_include_depth_and_skip_missing_alert(self):
        feature = {
            "properties": {"place": "19 km NNW of P\u0101hala, Hawaii", "mag": 1.98,
                           "magType": "ml", "alert": None},
            "geometry": {"coordinates": [-155.5, 19.3, 1.62]},
        }
        result = fields.extract(contract.USGS, event=feature)
        self.assertEqual(result["place"], "19 km NNW of P\u0101hala, Hawaii")
        self.assertEqual(result["magnitude"], 1.98)
        self.assertEqual(result["magnitude_type"], "ml")
        self.assertEqual(result["depth_km"], 1.62)
        self.assertNotIn("alert", result)

    def test_usgs_hostile_numbers_and_strings(self):
        feature = {"properties": {"place": "x" * 900, "mag": float("nan"), "magType": 5},
                   "geometry": {"coordinates": [1, 2]}}
        result = fields.extract(contract.USGS, event=feature)
        self.assertEqual(len(result["place"]), fields.MAX_TEXT)
        self.assertNotIn("magnitude", result)
        self.assertNotIn("magnitude_type", result)
        self.assertNotIn("depth_km", result)

    def test_csv_uses_header_and_neutralises_formulas(self):
        header = ["time", "name", "score", "note"]
        record = bounded_sources.csv_records(
            b'time,name,score,note\n2026-12-07T00:00:00Z,Alice,"=SUM(1,2)",long note\n', file_mtime=None,
            received_at=NOW,
            instance_id="11111111-1111-4111-8111-111111111111", host="test", content_type="text/csv")[0]
        result = fields.extract(contract.UPLOAD_CSV, raw=contract.decode_payload(record["payload"]),
                                cursor=record["producer"]["cursor"])
        columns = result["csv_columns"]
        self.assertEqual([column["name"] for column in columns], header)
        self.assertEqual(columns[1]["value"], "Alice")
        self.assertEqual(columns[2]["value"], "'=SUM(1,2)")
        self.assertEqual(len(columns), 4)

    def test_csv_caps_columns_and_cell_length(self):
        header = [f"column{i}" for i in range(20)]
        raw = ("time," + ",".join(header) + "\n2026-12-07T00:00:00Z," + ",".join(["y" * 900] * 20) + "\n").encode()
        record = bounded_sources.csv_records(
            raw, file_mtime=None,
            received_at=NOW,
            instance_id="11111111-1111-4111-8111-111111111111", host="test", content_type="text/csv")[0]
        result = fields.extract(contract.UPLOAD_CSV, raw=contract.decode_payload(record["payload"]),
                                cursor=record["producer"]["cursor"])
        self.assertEqual(len(result["csv_columns"]), fields.MAX_CSV_COLUMNS)
        self.assertTrue(all(len(column["value"]) <= fields.MAX_CSV_FIELD for column in result["csv_columns"]))

    def test_csv_without_header_metadata_still_extracts(self):
        result = fields.extract(contract.UPLOAD_CSV, raw=b"a,b\n", cursor=None)
        self.assertEqual([column["name"] for column in result["csv_columns"]], ["column 1", "column 2"])


class SilverPersistenceTests(unittest.TestCase):
    def test_display_json_is_stored_and_old_rows_stay_listable(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "silver.db")
            store = silver.Silver(path)
            store.db.execute(
                "INSERT INTO events (event_id, entity_id, event_time, ingest_time, payload_sha256, "
                "semantic_sha256, source_id) VALUES (?, ?, ?, ?, ?, ?, ?)",
                ("sha256:" + "a" * 64, "sha256:" + "b" * 64, "2026-12-07T00:00:00.000Z",
                 "2026-12-07T00:00:00.000Z", "c" * 64, "d" * 64, contract.WIKIMEDIA))
            store.db.commit()
            self.assertEqual(store.db.execute("SELECT count(*) FROM event_display").fetchone()[0], 0)
            store.close()

            from livelens import explore
            db = sqlite3.connect(path)
            columns = [name for name, _, _ in explore.TIERS["silver"]["columns"]]
            row = explore.page(db, "silver", limit=10)["rows"][0]
            self.assertEqual(row["page_title"], None)
            self.assertEqual(len(columns), 6 + len(explore._DISPLAY_KEYS))
            db.close()


if __name__ == "__main__":
    unittest.main()
