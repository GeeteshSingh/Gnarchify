#!/usr/bin/env python3
"""Run the scripted-incident harness and print the result (AC-V3-02).

    PYTHONPATH=src python3 scripts/run_mcp_investigation.py

Deterministic; no LLM, broker or API needed. Exits 1 if any incident fails to resolve or cite its
injected evidence identifiers.
"""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "src"))

from livelens.investigator.harness import run_incidents  # noqa: E402


def main():
    outcome = run_incidents()
    print(json.dumps(outcome, indent=2, sort_keys=True))
    return 0 if outcome["all_passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
