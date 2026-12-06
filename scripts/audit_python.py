#!/usr/bin/env python3
"""Fail the build when a Python dependency advisory is untriaged.

    .venv/bin/python scripts/audit_python.py
    .venv/bin/python scripts/audit_python.py --requirements requirements.txt \
        --triage .github/audit/pip-audit-triage.txt

Every advisory pip-audit reports must be named in the triage file with a reason, so a finding is
never silently ignored and a new one can never land unnoticed. A triage entry that pip-audit no
longer reports is a stale entry and also fails, so the accepted list shrinks when the pin moves.

Exit codes: 0 all reported advisories are triaged; 1 untriaged or stale entry; 2 no audit report
(pip-audit missing or PyPI unreachable — a broken audit is not a pass).

Triage file: one `<ID> <reason>` per line, `#` starts a comment line. Needs pip-audit on the venv
that runs this script (`pip install pip-audit==2.10.1`) and network access to PyPI.
"""

import argparse
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def die(message, code=2):
    print(message, file=sys.stderr)
    sys.exit(code)


def parse_triage(path):
    accepted = {}
    for number, line in enumerate(Path(path).read_text(encoding="utf-8").splitlines(), 1):
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        parts = stripped.split(None, 1)
        if len(parts) != 2:
            die(f"{path}:{number}: expected '<ID> <reason>'")
        accepted[parts[0]] = parts[1]
    return accepted


def run_audit(requirements):
    result = subprocess.run(
        [sys.executable, "-m", "pip_audit", "-r", str(requirements), "-f", "json"],
        capture_output=True, text=True,
    )
    try:
        return json.loads(result.stdout)
    except json.JSONDecodeError:
        detail = (result.stderr or result.stdout).strip()[:600]
        die(f"pip-audit produced no JSON report (exit {result.returncode}):\n{detail}")


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--requirements", default=str(ROOT / "requirements.txt"))
    parser.add_argument("--triage", default=str(ROOT / ".github" / "audit" / "pip-audit-triage.txt"))
    args = parser.parse_args()

    accepted = parse_triage(args.triage)
    report = run_audit(args.requirements)

    findings = {}
    for dependency in report.get("dependencies", []):
        for vuln in dependency.get("vulns", []):
            findings.setdefault(
                vuln["id"],
                (dependency["name"], dependency["version"], vuln.get("fix_versions") or []),
            )

    untriaged = sorted(set(findings) - set(accepted))
    stale = sorted(set(accepted) - set(findings))

    print(f"pip-audit: {len(findings)} advisory ID(s) in {len(report.get('dependencies', []))} packages")
    for vuln_id in sorted(findings):
        name, version, fixes = findings[vuln_id]
        state = "TRIAGED  " if vuln_id in accepted else "UNTRIAGED"
        print(f"  {state} {vuln_id}  {name} {version}  fix: {', '.join(fixes) or 'none'}")
    for vuln_id in sorted(set(findings) & set(accepted)):
        print(f"    {vuln_id}: {accepted[vuln_id]}")
    for vuln_id in stale:
        print(f"  STALE     {vuln_id} is triaged in {args.triage} but no longer reported; remove it")

    if untriaged or stale:
        print(f"FAIL: {len(untriaged)} untriaged, {len(stale)} stale; fix the pin or triage with a reason")
        return 1
    print("PASS: every reported advisory is triaged with a reason")
    return 0


if __name__ == "__main__":
    sys.exit(main())
