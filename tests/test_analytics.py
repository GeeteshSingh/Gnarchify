import os
import sys
import tempfile
import unittest

from fastapi.testclient import TestClient

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))
from livelens import analytics, api, silver
from support import clean_env, reset_request_budget


def rows(start_minute, counts):
    return [{"minute": f"2026-12-05T20:{start_minute + i:02d}:00Z", "count": count}
            for i, count in enumerate(counts)]


class AggregateTests(unittest.TestCase):
    def test_one_minute_is_a_passthrough(self):
        result = analytics.aggregate(rows(0, [2, 3, 5]), 1)
        self.assertEqual([w["count"] for w in result["windows"]], [2, 3, 5])
        self.assertEqual(result["observed_minutes"], 3)
        self.assertEqual(result["observed_windows"], 3)
        self.assertEqual(result["total_events"], 10)
        self.assertAlmostEqual(result["measured_event_rate_per_minute"], 10 / 3)

    def test_five_minute_window_sums_counts(self):
        result = analytics.aggregate(rows(0, [2, 3, 5, 7, 11]), 5)
        self.assertEqual(len(result["windows"]), 1)
        self.assertEqual(result["windows"][0]["count"], 28)
        self.assertEqual(result["windows"][0]["observed_minutes"], 5)
        self.assertEqual(result["windows"][0]["start"], "2026-12-05T20:00:00Z")
        self.assertEqual(result["windows"][0]["end"], "2026-12-05T20:05:00Z")

    def test_missing_minutes_are_not_zero_filled(self):
        data = rows(0, [2, 3]) + rows(10, [5])
        result = analytics.aggregate(data, 5)
        self.assertEqual([w["count"] for w in result["windows"]], [5, 5])
        self.assertEqual(result["observed_minutes"], 3)
        self.assertEqual(result["observed_windows"], 2)
        self.assertAlmostEqual(result["measured_event_rate_per_minute"], 10 / 3)

    def test_hour_window_groups_across_minutes(self):
        data = [{"minute": "2026-12-05T20:59:00Z", "count": 4},
                {"minute": "2026-12-05T21:00:00Z", "count": 6}]
        result = analytics.aggregate(data, 60)
        self.assertEqual([w["count"] for w in result["windows"]], [4, 6])
        self.assertEqual(result["windows"][0]["start"], "2026-12-05T20:00:00Z")

    def test_rejects_unsupported_window(self):
        with self.assertRaises(ValueError):
            analytics.aggregate(rows(0, [1]), 7)

    def test_empty_projection_has_no_rate(self):
        result = analytics.aggregate([], 5)
        self.assertIsNone(result["measured_event_rate_per_minute"])
        self.assertEqual(result["windows"], [])


class AnalyticsRouteTests(unittest.TestCase):
    def test_route_reports_stored_counts_and_rate(self):
        reset_request_budget()
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "db")
            store = silver.Silver(path)
            with store.db:
                store.db.executemany("INSERT INTO minute_counts VALUES (?, ?)",
                                     [("2026-12-05T20:00:00Z", 2), ("2026-12-05T20:01:00Z", 4),
                                      ("2026-12-05T20:02:00Z", 9)])
            try:
                with clean_env({"LIVELENS_DB": path}):
                    response = TestClient(api.app).get(
                        "/metrics/analytics?source=wikimedia.recentchange&window_minutes=5")
                self.assertEqual(response.status_code, 200)
                body = response.json()
                self.assertEqual(body["schema"], "livelens.analytics/1")
                self.assertEqual(body["window_minutes"], 5)
                self.assertEqual(body["total_events"], 15)
                self.assertEqual(body["observed_minutes"], 3)
                self.assertEqual(body["windows"][0]["count"], 15)
                self.assertAlmostEqual(body["measured_event_rate_per_minute"], 5.0)
                self.assertEqual(body["supported_window_minutes"], [1, 5, 15, 60])
            finally:
                store.close()

    def test_route_rejects_an_unsupported_window(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "db")
            silver.Silver(path).close()
            with clean_env({"LIVELENS_DB": path}):
                response = TestClient(api.app).get(
                    "/metrics/analytics?source=wikimedia.recentchange&window_minutes=7")
            self.assertEqual(response.status_code, 422)


if __name__ == "__main__":
    unittest.main()
