"""AC-V2-03 schema evolution evidence against the Python and Spark runtimes.

Builds a Bronze fixture with three classes of records:

* 300 valid `bronze.envelope/1` records,
* 300 valid `bronze.envelope/1.1` records that carry the additive optional `producer_region`,
* 20 breaking records: an unknown envelope version, a missing required `entity_id`, a wrong-typed
  `payload.bytes`, and a v1.1 record missing a required field.

The Python path runs the evolved admission (`livelens.evolution.admit`) and the real
`livelens.silver.Silver` projection across a simulated restart, then checks that no record is lost.
The Spark path publishes the same bytes and reads its Silver and quarantine sinks.

Usage:
    python scripts/verify_schema_evolution.py
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import json
import os
import sys
import tempfile
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(HERE, "src"))
sys.path.insert(0, os.path.join(HERE, "scripts"))

import spark_verify as harness  # noqa: E402


def _digest(*parts):
    return "sha256:" + hashlib.sha256("|".join(str(p) for p in parts).encode()).hexdigest()


FILE_SHA = hashlib.sha256(b"gnar21-schema-fixture").hexdigest()


def envelope(index, version="bronze.envelope/1", *, drop=None, region=None):
    from livelens import contract

    minute = datetime(2026, 2, 1, tzinfo=timezone.utc) + timedelta(minutes=index)
    stamp = minute.isoformat().replace("+00:00", "Z")
    row = index + 1
    raw = f"time,name\n{stamp},row{row}\n".encode()
    cursor = f"file_sha256={FILE_SHA};row={row}"
    record = {
        "schema_version": version,
        "source_id": "upload.csv",
        "event_id": contract.csv_event_id(FILE_SHA, row),
        "entity_id": contract.csv_entity_id(FILE_SHA, row),
        "event_time": stamp,
        "event_time_basis": "source_declared",
        "ingest_time": stamp,
        "retention_class": "short_24h",
        "source_schema": None,
        "payload": {"encoding": "utf-8", "media_type": "text/csv",
                    "bytes": len(raw), "sha256": hashlib.sha256(raw).hexdigest(),
                    "data": raw.decode()},
        "hints": {"transport": "FILE_STATIC", "workload": None},
        "producer": {"adapter_id": "csv", "adapter_version": "2.0.0",
                     "instance_id": "00000000-0000-4000-8000-000000000021",
                     "host": "gnar21", "sequence": index, "endpoint": None, "cursor": cursor,
                     "attempt": 1, "http_status": None, "etag": None, "last_modified": None},
    }
    if version == "bronze.envelope/1.1":
        record["producer_region"] = region or "local-1"
    if drop:
        record.pop(drop, None)
    return record


def build_fixture():
    valid = [envelope(i) for i in range(300)]
    additive = [envelope(300 + i, "bronze.envelope/1.1", region=f"local-{i % 4}") for i in range(300)]
    breaking = [
        envelope(700, "bronze.envelope/9"),
        envelope(701, drop="entity_id"),
        envelope(702),
        envelope(703, "bronze.envelope/1.1", drop="entity_id"),
    ]
    for index in (702,):
        breaking[-2]["payload"]["bytes"] = "not-an-integer"
    return valid, additive, breaking


def python_path(valid, additive, breaking):
    from livelens import evolution
    from livelens.silver import Silver

    workdir = tempfile.mkdtemp(prefix="schema-python-")
    db_path = os.path.join(workdir, "silver.sqlite3")
    records = valid + additive + breaking
    accepted = 0
    quarantined = {}
    # Restart in the middle: close and reopen the same projection between the two halves.
    for phase, batch in enumerate((records[:300 + 150], records[300 + 150:])):
        silver = Silver(db_path)
        try:
            for record in batch:
                normalized, reason = evolution.admit(record)
                if reason:
                    quarantined[reason] = quarantined.get(reason, 0) + 1
                    continue
                if silver.apply(normalized):
                    accepted += 1
                else:
                    quarantined["Q_DUPLICATE_EVENT_ID"] = quarantined.get("Q_DUPLICATE_EVENT_ID", 0) + 1
        finally:
            silver.close()
    silver = Silver(db_path)
    try:
        gold_total = silver.db.execute(
            "SELECT COALESCE(sum(count),0) FROM source_counts WHERE source='upload.csv'").fetchone()[0]
        event_rows = silver.db.execute("SELECT count(*) FROM events").fetchone()[0]
    finally:
        silver.close()
    return {
        "runtime": "python", "input": len(records), "accepted": accepted,
        "gold_total": gold_total, "silver_rows": event_rows,
        "quarantined": dict(sorted(quarantined.items())),
        "quarantined_total": sum(quarantined.values()),
        "reconciles": accepted + sum(quarantined.values()) == len(records),
        "no_restart_loss": gold_total == accepted == event_rows,
    }


def spark_path(valid, additive, breaking, bootstrap, topic):
    records = valid + additive + breaking
    payload = [{"key": base64.b64encode(b"k").decode(),
                "value": base64.b64encode(json.dumps(r).encode()).decode()} for r in records]
    harness.produce(bootstrap, topic, payload)
    out = tempfile.mkdtemp(prefix="schema-spark-out-")
    checkpoint = tempfile.mkdtemp(prefix="schema-spark-ckpt-")
    code, duration, _ = harness.run_instrumented(
        harness.run_spark(checkpoint, out, topic, bootstrap, once=True, watermark=604800),
        "/tmp/schema_spark.log")
    if code != 0:
        with open("/tmp/schema_spark.log", encoding="utf-8", errors="replace") as fh:
            return {"runtime": "spark", "error": "job failed", "log_tail": fh.read()[-3000:]}
    silver = harness.read_parquet_rows(os.path.join(out, "silver"))
    quarantine = harness.read_parquet_rows(os.path.join(out, "quarantine"))
    reasons = {}
    for row in quarantine:
        reasons[row["reason_code"]] = reasons.get(row["reason_code"], 0) + 1
    return {
        "runtime": "spark", "input": len(records),
        "silver_rows": len(silver),
        "silver_distinct": len({r["event_id"] for r in silver}),
        "quarantined_total": len(quarantine),
        "quarantined": dict(sorted(reasons.items())),
        "reconciles": len(silver) + len(quarantine) == len(records),
        "duration_seconds": duration, "out": out,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--bootstrap", default="localhost:9092")
    parser.add_argument("--topic", default="livelens.bronze.schema.gnar21.v1")
    parser.add_argument("--skip-spark", action="store_true")
    args = parser.parse_args()
    valid, additive, breaking = build_fixture()
    result = {"gate": "AC-V2-03", "valid_v1": len(valid), "valid_v1_1": len(additive),
              "breaking": len(breaking), "python": python_path(valid, additive, breaking)}
    if not args.skip_spark:
        result["spark"] = spark_path(valid, additive, breaking, args.bootstrap, args.topic)
    print(json.dumps(result, indent=2, sort_keys=True))
    python_ok = result["python"]["reconciles"] and result["python"]["no_restart_loss"]
    spark_ok = result.get("spark", {}).get("reconciles") and \
        result.get("spark", {}).get("silver_distinct") == len(valid) + len(additive)
    return 0 if python_ok and spark_ok else 2


if __name__ == "__main__":
    sys.exit(main())
