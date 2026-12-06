"""Prove a default CSV run writes nothing into the checkout.

Runs the real CLI with no path arguments in the repository working directory, against the local
broker, twice: once with a private LIVELENS_LOCAL_ROOT and once with the repository itself as the
root (which must be refused). Prints aggregate results only.
"""

import json
import os
import stat
import subprocess
import sys
import tempfile
import uuid
from datetime import datetime, timezone
from pathlib import Path

from confluent_kafka.admin import AdminClient, NewTopic

BASE = Path(__file__).resolve().parents[1]
SKIP = {".git", "__pycache__", "node_modules", ".venv"}


def snapshot(root):
    files = []
    for current, dirs, names in os.walk(root):
        dirs[:] = sorted(d for d in dirs if d not in SKIP)
        for name in sorted(names):
            files.append(os.path.relpath(os.path.join(current, name), root))
    return files


def baseline():
    env = {k: v for k, v in os.environ.items() if not k.startswith("LIVELENS_")}
    env["PYTHONPATH"] = str(BASE / "src")
    return env


def main():
    topic = "livelens.test.csvpaths." + uuid.uuid4().hex
    admin = AdminClient({"bootstrap.servers": "localhost:9092"})
    admin.create_topics([NewTopic(topic, 1, 1, config={"retention.ms": "3600000"})])[topic].result(30)
    now = datetime.now(timezone.utc).isoformat()
    before = snapshot(BASE)
    with tempfile.TemporaryDirectory() as tmp:
        source = Path(tmp) / "public.csv"
        source.write_bytes(f"time,name\n{now},alpha\n{now},beta\n".encode())
        root = Path(tmp) / "local-root"
        command = [sys.executable, "-m", "livelens", "csv-ingest", "--file", str(source),
                   "--confirm-publish", "--topic", topic, "--bootstrap", "localhost:9092"]

        env = baseline()
        env["LIVELENS_LOCAL_ROOT"] = str(root)
        run = subprocess.run(command, cwd=BASE, env=env, capture_output=True, text=True, timeout=60)
        state = root / "csv-state.sqlite3"
        spool = root / "csv-spool"
        spooled = sorted(p.name for p in spool.iterdir()) if spool.is_dir() else []
        after = snapshot(BASE)
        created = sorted(set(after) - set(before))
        modes = {"state": oct(stat.S_IMODE(state.stat().st_mode)) if state.exists() else None,
                 "spool_dir": oct(stat.S_IMODE(spool.stat().st_mode)) if spool.is_dir() else None,
                 "spool_file": oct(stat.S_IMODE((spool / spooled[0]).stat().st_mode)) if spooled else None}

        default_ok = (run.returncode == 0 and run.stdout.strip() == "csv_acknowledged=2 published=1"
                      and state.is_file() and len(spooled) == 1 and len(spooled[0]) == 68
                      and modes["state"] == "0o600"
                      and modes["spool_file"] == "0o600" and modes["spool_dir"] == "0o700")

        refusing = baseline()
        refusing["LIVELENS_LOCAL_ROOT"] = str(BASE)
        refused = subprocess.run(command, cwd=BASE, env=refusing, capture_output=True, text=True, timeout=60)
        after_refusal = snapshot(BASE)

    refusal_ok = (refused.returncode != 0 and "working directory" in refused.stderr
                  and after_refusal == before)
    if created:
        raise RuntimeError(f"default CSV run wrote inside the checkout: {created}")
    if not (default_ok and refusal_ok):
        print(json.dumps({"default_ok": default_ok, "refusal_ok": refusal_ok, "exit": run.returncode,
                          "stdout": run.stdout[-400:], "stderr": run.stderr[-400:], "modes": modes,
                          "spooled": spooled, "refusal_exit": refused.returncode,
                          "refusal_stderr": refused.stderr[-400:]}, indent=2))
        raise RuntimeError("CSV default path verification mismatch")
    print(json.dumps({
        "default_run_exit": run.returncode,
        "default_run_stdout": run.stdout.strip(),
        "resolved_state": "LIVELENS_LOCAL_ROOT/csv-state.sqlite3",
        "resolved_spool": "LIVELENS_LOCAL_ROOT/csv-spool",
        "modes": modes,
        "spool_files": len(spooled),
        "checkout_files_created": created,
        "refusal_exit": refused.returncode,
        "refusal_reason_present": "working directory" in refused.stderr,
        "checkout_unchanged_after_refusal": after_refusal == before,
        "scope": "local broker, synthetic public-shape CSV; default paths proven outside the checkout",
    }, indent=2))


if __name__ == "__main__":
    main()
