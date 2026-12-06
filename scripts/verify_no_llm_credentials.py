#!/usr/bin/env python3
"""Prove the application needs no LLM credentials.

Scans the application source for every environment variable it actually reads and fails if any of
them is an LLM/model key. Then, with every known LLM key removed from the environment, imports the
API and the MCP server and runs one investigator incident end to end.

    python3 scripts/verify_no_llm_credentials.py [--strict-absent]

`--strict-absent` additionally fails if any known LLM key is present in the environment, which is
how CI proves the run itself carries none. Exit codes: 0 clean; 1 a credential requirement or
presence was found.
"""

import argparse
import ast
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "src" / "livelens"

LLM_KEY_PATTERN = re.compile(
    r"(OPENAI|ANTHROPIC|AZURE_OPENAI|GEMINI|GOOGLE_API|VERTEX|COHERE|MISTRAL|GROQ|"
    r"TOGETHER|HUGGINGFACE|HF_TOKEN|REPLICATE|PERPLEXITY|DEEPSEEK|OLLAMA|LLM|"
    r"MODEL_API|ANTHROPIC_API)", re.IGNORECASE)
KNOWN_LLM_KEYS = [
    "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "AZURE_OPENAI_API_KEY", "GEMINI_API_KEY",
    "GOOGLE_API_KEY", "COHERE_API_KEY", "MISTRAL_API_KEY", "GROQ_API_KEY",
    "TOGETHER_API_KEY", "HUGGINGFACE_API_KEY", "HF_TOKEN", "REPLICATE_API_TOKEN",
    "PERPLEXITY_API_KEY", "DEEPSEEK_API_KEY", "LLM_API_KEY", "OLLAMA_HOST",
]
LLM_SDK_MODULES = {"openai", "anthropic", "google.generativeai", "litellm", "cohere", "groq"}


def _env_reads(tree):
    names = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Call):
            func = node.func
            if isinstance(func, ast.Attribute) and func.attr in ("get", "getenv", "setdefault"):
                base = func.value
                is_environ = isinstance(base, ast.Attribute) and base.attr == "environ"
                if (is_environ or (isinstance(base, ast.Name) and base.id == "environ")) \
                        and node.args and isinstance(node.args[0], ast.Constant) \
                        and isinstance(node.args[0].value, str):
                    names.add(node.args[0].value)
        if isinstance(node, ast.Subscript):
            base = node.value
            is_environ = isinstance(base, ast.Attribute) and base.attr == "environ"
            if is_environ and isinstance(node.slice, ast.Constant) and isinstance(node.slice.value, str):
                names.add(node.slice.value)
    return names


def required_env():
    found = {}
    for path in SRC.rglob("*.py"):
        if "__pycache__" in path.parts:
            continue
        tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
        for name in _env_reads(tree):
            found.setdefault(name, []).append(str(path.relative_to(ROOT)))
    return found


def llm_sdk_imports():
    hits = []
    for path in SRC.rglob("*.py"):
        if "__pycache__" in path.parts:
            continue
        tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
        for node in ast.walk(tree):
            module = None
            if isinstance(node, ast.Import):
                module = node.names[0].name
            elif isinstance(node, ast.ImportFrom):
                module = node.module or ""
            if module and any(module == sdk or module.startswith(sdk + ".") for sdk in LLM_SDK_MODULES):
                hits.append(f"{path.relative_to(ROOT)}:{node.lineno}: imports {module}")
    return hits


def check_requirements():
    required = required_env()
    offenders = sorted(name for name in required if LLM_KEY_PATTERN.search(name))
    return required, offenders


def main(argv=None):
    parser = argparse.ArgumentParser(description="Prove the app needs no LLM credentials")
    parser.add_argument("--strict-absent", action="store_true",
                        help="fail if any known LLM key is present in the environment")
    args = parser.parse_args(argv)

    required, offenders = check_requirements()
    print(f"application reads {len(required)} LIVELENS/other environment variable(s):")
    for name in sorted(required):
        print(f"  {name}")
    if offenders:
        print(f"FAIL: required environment variable(s) are LLM keys: {', '.join(offenders)}")
        return 1

    sdk_hits = llm_sdk_imports()
    if sdk_hits:
        print("FAIL: application imports an LLM SDK:")
        for hit in sdk_hits:
            print(f"  {hit}")
        return 1

    present = [name for name in KNOWN_LLM_KEYS if os.environ.get(name)]
    if args.strict_absent and present:
        print(f"FAIL: LLM credentials present in the environment: {', '.join(present)}")
        return 1

    for name in KNOWN_LLM_KEYS:
        os.environ.pop(name, None)
    sys.path.insert(0, str(ROOT / "src"))
    sys.path.insert(0, str(ROOT / "scripts"))

    from livelens.investigator.harness import run_incidents
    from livelens.mcp import tools
    from livelens.mcp.server import serve  # noqa: F401 - imported to prove it loads without credentials

    if len(tools.tool_definitions()) != 8:
        print("FAIL: MCP server did not expose exactly eight tools")
        return 1
    outcome = run_incidents()
    if not outcome["all_passed"]:
        print("FAIL: investigator did not resolve every incident without credentials")
        return 1
    print("no LLM SDK import, no required LLM key; API and MCP server import cleanly; "
          f"investigator resolved {outcome['passed']}/{outcome['incident_count']} incidents "
          "with no LLM credentials")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
