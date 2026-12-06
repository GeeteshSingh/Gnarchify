import unittest

from livelens.investigator.harness import run_incidents

EXPECTED_TYPES = {"lag_buildup", "poison_messages", "upstream_outage",
                  "classification_flip", "quality_drift"}


class InvestigatorHarnessTests(unittest.TestCase):
    def test_resolves_five_incidents_with_matching_evidence(self):
        outcome = run_incidents()
        self.assertTrue(outcome["all_passed"], outcome)
        self.assertEqual(outcome["incident_count"], 5)
        self.assertEqual({r["actual_type"] for r in outcome["results"]}, EXPECTED_TYPES)
        for result in outcome["results"]:
            self.assertTrue(result["type_match"], result)
            self.assertEqual(result["missing_evidence"], [], result)
            self.assertFalse(result["report"]["uses_llm"])

    def test_no_incident_signal_is_unresolved_not_guessed(self):
        from livelens.investigator import incidents
        from livelens.investigator.deterministic import DeterministicInvestigator, ToolClient
        from livelens.mcp.backends import FixtureBackend

        report = DeterministicInvestigator(ToolClient(FixtureBackend(incidents._neutral()))).investigate()
        self.assertFalse(report["resolved"])
        self.assertEqual(report["incident_type"], "unresolved")


if __name__ == "__main__":
    unittest.main()
