"""End-to-end CSV spool check against the local broker; synthetic rows, aggregate output only."""

import json
import os
import subprocess
import sys
import tempfile
import uuid
from datetime import datetime, timezone
from pathlib import Path

from confluent_kafka.admin import AdminClient, NewTopic

from livelens import api, csv_ingest, pipeline, silver

BASE = Path(__file__).resolve().parents[1]


def consume(topic, path, expected):
    store = silver.Silver(path)
    client = pipeline.consumer("localhost:9092", "csv-verify-" + uuid.uuid4().hex, topic)
    results = []
    try:
        for _ in range(60):
            result = pipeline.consume_one(client, store, timeout=1)
            if result is not None:
                results.append(result)
            if len(results) == expected:
                break
        windows = store.db.execute(
            "SELECT sum(count) FROM source_counts WHERE source='upload.csv'").fetchone()[0]
        return results, windows
    finally:
        client.close()
        store.close()


def main():
    topic = "livelens.test.csvspool." + uuid.uuid4().hex
    admin = AdminClient({"bootstrap.servers": "localhost:9092"})
    admin.create_topics([NewTopic(topic, 1, 1, config={"retention.ms": "3600000"})])[topic].result(30)
    now = datetime.now(timezone.utc)
    with tempfile.TemporaryDirectory() as tmp:
        source = Path(tmp) / "public.csv"
        source.write_bytes(("time,name\n" + now.isoformat() + ",alpha\n" + now.isoformat() + ",beta\n").encode())
        state = os.path.join(tmp, "csv-state.db")
        spool = os.path.join(tmp, "spool")
        command = [sys.executable, "-m", "livelens", "csv-ingest", "--file", str(source),
                   "--confirm-publish", "--csv-state", state, "--spool-dir", spool,
                   "--topic", topic, "--bootstrap", "localhost:9092"]
        env = {k: v for k, v in os.environ.items() if not k.startswith("LIVELENS_")}
        env["PYTHONPATH"] = str(BASE / "src")
        first = subprocess.run(command, env=env, capture_output=True, text=True, timeout=60, check=True)
        os.utime(source, (source.stat().st_atime, source.stat().st_mtime + 3))
        second = subprocess.run(command, env=env, capture_output=True, text=True, timeout=60, check=True)
        spooled = os.listdir(spool)
        results, windows = consume(topic, os.path.join(tmp, "first.db"), 4)
        os.environ["LIVELENS_CSV_STATE_DB"] = state
        status = api.csv_source()
        os.environ.pop("LIVELENS_CSV_STATE_DB", None)
        if not (first.stdout.strip() == "csv_acknowledged=2 published=1"
                and second.stdout.strip() == "csv_acknowledged=2 published=1"
                and results.count(True) == 2 and results.count(False) == 2
                and windows == 2 and status["completed_batches"] == 1
                and len(spooled) == 1 and spooled[0] == os.path.basename(spooled[0])
                and len(spooled[0]) == 68):
            raise RuntimeError("CSV spool verification mismatch")
        print(f"runs=2 rows_acknowledged=2 inserted=2 duplicates=2 gold_count=2 batches_complete=1 spool_files=1 source_rows_exported=0")
        print("scope=local broker, synthetic public-shape CSV; spool path only; no egress guarantee")


if __name__ == "__main__":
    main()
