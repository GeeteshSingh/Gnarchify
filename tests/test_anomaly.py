import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))
from livelens import anomaly


class AnomalyTests(unittest.TestCase):
    def test_unscored_until_baseline_and_zero_mad(self):
        rows = [{"minute": f"2026-12-05T20:{i:02d}:00Z", "count": 2} for i in range(7)]
        result = anomaly.score_windows(rows)
        self.assertTrue(all(row["status"] == "insufficient_baseline" for row in result[:5]))
        self.assertTrue(all(row["status"] == "zero_mad" and row["is_anomaly"] is None for row in result[5:]))

    def test_outlier_and_input_order_determinism(self):
        values = [1, 2, 3, 2, 3, 100]
        rows = [{"minute": f"2026-12-05T20:{i:02d}:00Z", "count": value} for i, value in enumerate(values)]
        result = anomaly.score_windows(rows)
        self.assertTrue(result[-1]["is_anomaly"])
        self.assertEqual(result[-1]["status"], "scored")
        self.assertEqual(result, anomaly.score_windows(list(reversed(rows))))

    def test_scorable_non_outlier(self):
        values = [1, 2, 3, 2, 3, 2]
        rows = [{"minute": f"2026-12-05T20:{i:02d}:00Z", "count": value} for i, value in enumerate(values)]
        self.assertFalse(anomaly.score_windows(rows)[-1]["is_anomaly"])

    def test_window_cap(self):
        with self.assertRaises(ValueError):
            anomaly.score_windows([{"minute": "2026-12-05T20:00:00Z", "count": 1}] * (anomaly.MAX_WINDOWS + 1))
