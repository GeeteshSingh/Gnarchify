"""Single-client synthetic query measurement; not a full API benchmark."""

import os
import platform
import resource
import sqlite3
import tempfile
import time
from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from livelens import api, contract
from livelens.silver import Silver


def percentile(samples, p):
    ordered = sorted(samples)
    return ordered[min(len(ordered) - 1, max(0, int((len(ordered) - 1) * p)))]


def main():
    rows = 100_000
    warmup = 5
    samples = 50
    start = datetime(2026, 12, 5, tzinfo=timezone.utc)
    with tempfile.TemporaryDirectory() as tmp:
        path = os.path.join(tmp, "projection.sqlite3")
        store = Silver(path)
        with store.db:
            store.db.executemany(
                """INSERT INTO events(event_id, entity_id, event_time, ingest_time, payload_sha256, semantic_sha256, source_id)
                   VALUES (?, ?, ?, ?, ?, ?, ?)""",
                (("sha256:" + f"{i:064x}", "sha256:" + f"{i:064x}",
                  (start + timedelta(seconds=i)).isoformat().replace("+00:00", "Z"),
                  (start + timedelta(seconds=i)).isoformat().replace("+00:00", "Z"),
                  "0" * 64, "0" * 64, contract.WIKIMEDIA) for i in range(rows)),
            )
        query = """SELECT ingest_time FROM events WHERE source_id=?
                   ORDER BY julianday(ingest_time) DESC, event_id DESC LIMIT 1000"""
        plan = " | ".join(row[3] for row in store.db.execute("EXPLAIN QUERY PLAN " + query, (contract.WIKIMEDIA,)))
        if "events_source_ingest" not in plan:
            raise RuntimeError("classification index was not used")
        store.close()
        os.environ["LIVELENS_DB"] = path
        os.environ.pop("LIVELENS_KAFKA_BOOTSTRAP", None)
        durations = []
        started = time.perf_counter()
        with TestClient(api.app) as client:
            for i in range(warmup + samples):
                before = time.perf_counter()
                response = client.get("/classification")
                elapsed = (time.perf_counter() - before) * 1000
                if response.status_code != 200 or response.json()["sample_size"] != 1000:
                    raise RuntimeError("classification measurement failed")
                if i >= warmup:
                    durations.append(elapsed)
        print(f"dataset=synthetic rows={rows} sample_limit=1000 query_plan={plan}")
        print(f"workload=single_client_testclient warmup={warmup} samples={samples} elapsed_s={time.perf_counter()-started:.3f}")
        print(f"latency_ms_p50={percentile(durations, .50):.3f} p95={percentile(durations, .95):.3f} p99={percentile(durations, .99):.3f}")
        print(f"python={platform.python_version()} sqlite={sqlite3.sqlite_version} os={platform.system()}_{platform.machine()} cpus={os.cpu_count()} maxrss_kib={resource.getrusage(resource.RUSAGE_SELF).ru_maxrss}")
        print("scope=local synthetic classification endpoint only; not a concurrent API throughput, SSE, or production benchmark")


if __name__ == "__main__":
    main()
