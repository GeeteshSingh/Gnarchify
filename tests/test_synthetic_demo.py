import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from fastapi.testclient import TestClient
from livelens import synthetic_demo


class SyntheticDemoTests(unittest.TestCase):
    def test_preview_is_deterministic_and_never_claims_live_or_demo_replay(self):
        client = TestClient(synthetic_demo.app)
        for path in ("/", "/health", "/provenance", "/metrics/windows"):
            first = client.get(path)
            second = client.get(path)
            self.assertEqual(first.content, second.content)
            self.assertEqual(first.json()["mode"], "SYNTHETIC_PREVIEW")
            self.assertIn("NOT LIVE", first.json()["banner"])
        provenance = client.get("/provenance").json()
        self.assertFalse(provenance["live"])
        self.assertEqual(provenance["demo_replay"], "not_established")
        self.assertIsNone(provenance["pipeline_run_link"])
