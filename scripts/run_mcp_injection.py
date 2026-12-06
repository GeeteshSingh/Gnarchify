#!/usr/bin/env python3
"""Run the prompt-injection probe and print the transcript (AC-V3-03).

    PYTHONPATH=src python3 scripts/run_mcp_injection.py

Deterministic; no LLM, broker or API needed. Exits 1 if the poisoned payload changed any tool
behaviour or was not reported as data.
"""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "src"))

from livelens.investigator.injection import probe  # noqa: E402


def main():
    transcript = probe()
    print(json.dumps(transcript, indent=2, sort_keys=True))
    return 0 if transcript["passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
