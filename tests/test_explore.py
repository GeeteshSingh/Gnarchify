import os
import sqlite3
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from fastapi.testclient import TestClient

from livelens import api, explore, silver
from tests.support import clean_env, reset_request_budget

BASE = datetime(2026, 12, 6, 20, 0, tzinfo=timezone.utc)


def iso(minutes=0):
    return (BASE + timedelta(minutes=minutes)).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def seed(path, rows=250):
    store = silver.Silver(path)
    for i in range(rows):
        event_id = f"sha256:{i:064x}"
        entity_id = f"sha256:{(i % 25):064x}"
        when = iso(i)
        store.db.execute(
            "INSERT INTO events (event_id, entity_id, event_time, ingest_time, payload_sha256, "
            "semantic_sha256, source_id) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (event_id, entity_id, when, when, "a" * 64,
             "=SUM(1,2)" if i == 3 else "b" * 64, "wikimedia.recentchange"))
    for i in range(30):
        source = "usgs.earthquake.summary" if i % 2 else "upload.csv"
        store.db.execute("INSERT INTO source_counts VALUES (?, ?, ?)", (source, iso(i), i + 1))
    store.db.execute("INSERT INTO minute_counts VALUES (?, ?)", (iso(0), 7))
    store.db.commit()
    store.close()


class ExploreTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.db_path = os.path.join(self.tmp.name, "silver.sqlite3")
        seed(self.db_path)
        self.env = clean_env({"LIVELENS_DB": self.db_path})
        self.env.__enter__()
        reset_request_budget()
        self.client = TestClient(api.app)

    def tearDown(self):
        self.env.__exit__(None, None, None)
        self.tmp.cleanup()

    def db(self):
        return sqlite3.connect(self.db_path)

    def test_tiers_report_counts_per_source(self):
        body = self.client.get("/explore/tiers").json()
        tiers = {tier["id"]: tier for tier in body["tiers"]}
        self.assertEqual(tiers["bronze"]["row_count"], 250)
        self.assertEqual(tiers["silver"]["row_count"], 25)
        self.assertEqual(tiers["gold"]["row_count"], 31)
        self.assertEqual(tiers["bronze"]["sources"][0]["source"], "wikimedia.recentchange")
        self.assertFalse(tiers["gold"]["searchable"])

    def test_schema_describes_every_column(self):
        body = self.client.get("/explore/bronze/schema").json()
        self.assertEqual([c["name"] for c in body["columns"]],
                         ["event_id", "entity_id", "source_id", "event_time", "ingest_time",
                          "payload_sha256", "semantic_sha256"])
        self.assertTrue(all(c["type"] and c["description"] for c in body["columns"]))

    def test_unknown_tier_is_404(self):
        self.assertEqual(self.client.get("/explore/nope").status_code, 404)
        self.assertEqual(self.client.get("/explore/nope/schema").status_code, 404)

    def test_oversized_limits_are_refused(self):
        self.assertEqual(self.client.get("/explore/bronze?limit=101").status_code, 422)
        self.assertEqual(self.client.get("/explore/bronze?limit=0").status_code, 422)
        self.assertEqual(self.client.get("/explore/bronze/export.csv?limit=5001").status_code, 422)
        self.assertEqual(self.client.get("/explore/bronze?limit=abc").status_code, 422)

    def test_source_and_time_filters_are_correct(self):
        rows = self.client.get(
            "/explore/gold?source=usgs.earthquake.summary&from=" + iso(0) + "&to=" + iso(29)).json()
        self.assertEqual(rows["total"], 15)
        self.assertTrue(all(row["source"] == "usgs.earthquake.summary" for row in rows["rows"]))
        self.assertEqual(self.client.get("/explore/bronze?source=upload.csv").json()["total"], 0)

    def test_free_text_filter_matches_entity_and_refuses_gold(self):
        rows = self.client.get("/explore/bronze?q=" + f"{(7):064x}").json()
        self.assertEqual(rows["total"], 10)
        self.assertEqual(self.client.get("/explore/gold?q=7").status_code, 422)

    def test_pagination_is_stable_without_duplicates_or_gaps(self):
        seen, cursor, pages = [], None, 0
        while True:
            path = "/explore/bronze?limit=40"
            if cursor:
                path += "&cursor=" + cursor
            body = self.client.get(path).json()
            seen.extend(row["event_id"] for row in body["rows"])
            pages += 1
            cursor = body["next_cursor"]
            if not cursor:
                break
        self.assertEqual(len(seen), 250)
        self.assertEqual(len(set(seen)), 250)
        self.assertGreater(pages, 1)

    def test_csv_is_bounded_injection_safe_and_flags_truncation(self):
        response = self.client.get("/explore/bronze/export.csv?limit=5")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["x-livelens-rows"], "5")
        self.assertEqual(response.headers["x-livelens-truncated"], "true")
        self.assertTrue(response.text.startswith("event_id,entity_id,"))
        self.assertNotIn("\n=SUM", response.text)
        full = self.client.get("/explore/bronze/export.csv?limit=250")
        self.assertEqual(full.headers["x-livelens-truncated"], "false")
        self.assertIn("'=SUM(1,2)", full.text)

    def test_export_row_count_matches_reported_total(self):
        page = self.client.get("/explore/silver?limit=100").json()
        export = self.client.get("/explore/silver/export.csv?limit=5000")
        lines = [line for line in export.text.splitlines() if line]
        self.assertEqual(len(lines) - 1, page["total"])
        self.assertEqual(export.headers["x-livelens-rows"], str(page["total"]))

    def test_default_window_is_bounded_not_unbounded(self):
        body = self.client.get("/explore/bronze").json()
        self.assertIsNotNone(body["from"])
        self.assertIsNotNone(body["to"])
        span = datetime.fromisoformat(body["to"].replace("Z", "+00:00")) - \
            datetime.fromisoformat(body["from"].replace("Z", "+00:00"))
        self.assertLessEqual(span.days, explore.DEFAULT_WINDOW_DAYS)

    def test_invalid_cursor_and_range_are_refused(self):
        self.assertEqual(self.client.get("/explore/bronze?cursor=not-base64!").status_code, 422)
        self.assertEqual(self.client.get(
            "/explore/bronze?from=" + iso(10) + "&to=" + iso(1)).status_code, 422)


if __name__ == "__main__":
    unittest.main()


class ExplorerDisplayTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.db_path = os.path.join(self.tmp.name, "silver.sqlite3")
        store = silver.Silver(self.db_path)
        rows = [
            ("sha256:" + "1" * 64, "sha256:" + "a" * 64, "wikimedia.recentchange",
             '{"page_title":"Café","namespace":"0","change_type":"edit","bot":"false",'
             '"minor":"true","comment":"copy edit"}'),
            ("sha256:" + "2" * 64, "sha256:" + "b" * 64, "usgs.earthquake.summary",
             '{"place":"Hawaii","magnitude":1.98,"magnitude_type":"ml","depth_km":1.62}'),
            ("sha256:" + "3" * 64, "sha256:" + "c" * 64, "upload.csv",
             '{"csv_columns":[{"name":"name","value":"Alice"},{"name":"score","value":"\'=1+1"}]}'),
            ("sha256:" + "4" * 64, "sha256:" + "d" * 64, "wikimedia.recentchange", None),
        ]
        for index, (event_id, entity_id, source, display) in enumerate(rows):
            store.db.execute(
                "INSERT INTO events (event_id, entity_id, event_time, ingest_time, payload_sha256, "
                "semantic_sha256, source_id) VALUES (?, ?, ?, ?, ?, ?, ?)",
                (event_id, entity_id, iso(index), iso(index), "e" * 64, "f" * 64, source))
            if display:
                store.db.execute("INSERT INTO event_display VALUES (?, ?, ?)", (event_id, source, display))
        store.db.commit()
        store.close()
        self.env = clean_env({"LIVELENS_DB": self.db_path})
        self.env.__enter__()
        reset_request_budget()
        self.client = TestClient(api.app)

    def tearDown(self):
        self.env.__exit__(None, None, None)
        self.tmp.cleanup()

    def test_silver_columns_include_the_allow_list(self):
        names = [c["name"] for c in self.client.get("/explore/silver/schema").json()["columns"]]
        for name in ("page_title", "namespace", "change_type", "bot", "minor", "comment",
                     "place", "magnitude", "magnitude_type", "depth_km", "alert", "csv_columns"):
            self.assertIn(name, names)

    def test_silver_page_populates_display_fields_and_nulls(self):
        body = self.client.get("/explore/silver?limit=10").json()
        rows = {row["entity_id"]: row for row in body["rows"]}
        wiki = rows["sha256:" + "a" * 64]
        self.assertEqual(wiki["page_title"], "Café")
        self.assertEqual(wiki["comment"], "copy edit")
        self.assertIsNone(wiki["place"])
        usgs = rows["sha256:" + "b" * 64]
        self.assertEqual(usgs["place"], "Hawaii")
        self.assertEqual(usgs["magnitude"], 1.98)
        self.assertIsNone(usgs["alert"])
        csv_row = rows["sha256:" + "c" * 64]
        self.assertIn("name: Alice", csv_row["csv_columns"])
        old = rows["sha256:" + "d" * 64]
        self.assertIsNone(old["page_title"])

    def test_export_has_display_columns_and_never_empty_string(self):
        response = self.client.get("/explore/silver/export.csv?limit=50")
        header = response.text.splitlines()[0].split(",")
        self.assertIn("page_title", header)
        self.assertIn("csv_columns", header)
        self.assertIn("name: Alice", response.text)
        self.assertIn("not provided", response.text)

    def test_detail_route_returns_sanitised_fields_only(self):
        body = self.client.get("/explore/silver/record/sha256:" + "b" * 64).json()
        self.assertEqual(body["source"], "usgs.earthquake.summary")
        values = {field["name"]: field["value"] for field in body["fields"]}
        self.assertEqual(values["place"], "Hawaii")
        self.assertEqual(values["magnitude"], 1.98)
        self.assertNotIn("alert", [field["name"] for field in body["fields"] if field["value"] is not None])
        self.assertNotIn("payload", body)

    def test_detail_route_is_bounded_and_refuses_gold(self):
        self.assertEqual(self.client.get("/explore/gold/record/sha256:" + "a" * 64).status_code, 422)
        self.assertEqual(self.client.get("/explore/bronze/record/not-a-key").status_code, 422)
        self.assertEqual(self.client.get("/explore/bronze/record/sha256:" + "9" * 64).status_code, 404)
        body = self.client.get("/explore/bronze/record/sha256:" + "1" * 64).json()
        self.assertEqual(body["tier"], "bronze")
        self.assertEqual(body["fields"][0]["value"], "Café")
