import os
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

import verify_no_llm_credentials as no_llm  # noqa: E402


class NoLlmCredentialTests(unittest.TestCase):
    def test_no_required_environment_variable_is_an_llm_key(self):
        required, offenders = no_llm.check_requirements()
        self.assertTrue(required)
        self.assertEqual(offenders, [], f"required LLM keys: {offenders}")

    def test_no_llm_sdk_is_imported(self):
        self.assertEqual(no_llm.llm_sdk_imports(), [])

    def test_api_and_mcp_import_and_run_without_credentials(self):
        saved = {name: os.environ.pop(name, None) for name in no_llm.KNOWN_LLM_KEYS}
        try:
            sys.path.insert(0, str(ROOT / "src"))
            from livelens import api  # noqa: F401
            from livelens.mcp import tools
            from livelens.investigator.harness import run_incidents

            self.assertEqual(len(tools.tool_definitions()), 8)
            self.assertTrue(run_incidents()["all_passed"])
        finally:
            for name, value in saved.items():
                if value is not None:
                    os.environ[name] = value


if __name__ == "__main__":
    unittest.main()
