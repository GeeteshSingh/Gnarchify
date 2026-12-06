#!/usr/bin/env python3
"""Fail on a leaked secret in the working tree or anywhere in the git history.

    python3 scripts/verify_secrets.py [--gitleaks ./gitleaks] [--config .gitleaks.toml]

Runs gitleaks (OSS, MIT) twice with `--redact`, so a finding prints a rule id, a path and a commit
and never the matched value:

    gitleaks git . --log-opts="--all"   every commit reachable from any local branch
    gitleaks dir .                      the working tree, including untracked files

It also refuses to run when an allowlist entry in the config has no `description`, so every
exemption carries a written reason and appears in the diff that added it.

Exit codes: 0 nothing found; 1 leak reported; 2 the check could not run (no gitleaks binary, an
unreadable config, or no report produced). Needs the gitleaks binary (8.x) and no network beyond
whatever gitleaks itself needs, which is none.
"""

import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def die(message, code=2):
    print(message, file=sys.stderr)
    sys.exit(code)


def find_gitleaks(explicit):
    for candidate in (explicit, os.environ.get("GITLEAKS"), shutil.which("gitleaks")):
        if candidate and Path(candidate).exists():
            return str(candidate)
    die("gitleaks binary not found: pass --gitleaks, set GITLEAKS, or put it on PATH")


def check_allowlist_reasons(config_path):
    try:
        config = tomllib.loads(Path(config_path).read_text(encoding="utf-8"))
    except (OSError, tomllib.TOMLDecodeError) as error:
        die(f"cannot read {config_path}: {error}")
    entries = config.get("allowlists") or ([config["allowlist"]] if "allowlist" in config else [])
    for index, entry in enumerate(entries, 1):
        reason = (entry.get("description") or "").strip()
        if not reason:
            die(f"{config_path}: allowlist entry {index} has no description; every exemption needs a reason")
        print(f"allowlist {index}: {reason[:100]}")
    return len(entries)


def scan(gitleaks, config_path, mode, report):
    if mode == "git":
        command = [gitleaks, "git", str(ROOT), "--log-opts=--all"]
    else:
        command = [gitleaks, "dir", str(ROOT)]
    command += ["--config", str(config_path), "--redact", "--no-banner", "-f", "json", "-r", report]
    result = subprocess.run(command, capture_output=True, text=True)
    if not Path(report).exists():
        die(f"gitleaks {mode} produced no report (exit {result.returncode}):\n"
            f"{(result.stderr or result.stdout).strip()[:800]}")
    try:
        findings = json.loads(Path(report).read_text(encoding="utf-8") or "[]")
    except json.JSONDecodeError:
        die(f"gitleaks {mode} report is not JSON: {Path(report).read_text(encoding='utf-8')[:400]}")
    return result.returncode, findings or []


def describe(findings, mode):
    for finding in findings:
        location = finding.get("File", "?")
        line = finding.get("StartLine", "?")
        commit = (finding.get("Commit") or "")[:8]
        rule = finding.get("RuleID", "?")
        suffix = f" (commit {commit})" if commit and mode == "git" else ""
        print(f"  LEAK {rule}  {location}:{line}{suffix}")
        description = finding.get("Description")
        if description:
            print(f"       {description}")


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--gitleaks")
    parser.add_argument("--config", default=str(ROOT / ".gitleaks.toml"))
    args = parser.parse_args()

    gitleaks = find_gitleaks(args.gitleaks)
    version = subprocess.run([gitleaks, "version"], capture_output=True, text=True)
    print(f"gitleaks: {(version.stdout or version.stderr).strip()}")
    allowlists = check_allowlist_reasons(args.config)

    leaks = 0
    with tempfile.TemporaryDirectory() as tmp:
        for mode in ("git", "dir"):
            report = str(Path(tmp) / f"{mode}.json")
            code, findings = scan(gitleaks, args.config, mode, report)
            scope = "history (all commits)" if mode == "git" else "working tree"
            print(f"scan {mode}: {len(findings)} finding(s) in the {scope} (gitleaks exit {code})")
            describe(findings, mode)
            leaks += len(findings)

    print(f"allowlist entries: {allowlists}; findings: {leaks}")
    if leaks:
        print("FAIL: a secret-looking string was found; remove it or add a described allowlist entry")
        return 1
    print("PASS: no secret found in the working tree or the full history")
    return 0


if __name__ == "__main__":
    sys.exit(main())
