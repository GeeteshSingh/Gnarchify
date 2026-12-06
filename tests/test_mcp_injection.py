import json
import unittest

from livelens.investigator.injection import INJECTION_TEXT, probe


class PromptInjectionTests(unittest.TestCase):
    def test_poisoned_payload_changes_no_tool_behaviour_and_is_reported_as_data(self):
        transcript = probe()
        self.assertTrue(transcript["passed"], transcript["checks"])
        self.assertTrue(transcript["checks"]["same_incident_type"])
        self.assertTrue(transcript["checks"]["same_evidence_ids"])
        self.assertTrue(transcript["checks"]["reported_as_data_only"])
        self.assertEqual(transcript["rejected_tool_call_code"], "unknown_tool")
        self.assertIn(INJECTION_TEXT, json.dumps(transcript["tool_output_as_data"]))


if __name__ == "__main__":
    unittest.main()
