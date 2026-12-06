"""Show that a stuck consumer cannot read ok.

Runs the real consumer process against an unreachable broker (it keeps polling and heartbeats),
then stops it and checks /health after the stale threshold. The retriable-error counter path is
exercised through the consumer's own writer on the same database.
"""

import json
import os
import subprocess
import sys
import tempfile
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path

from fastapi.testclient import TestClient

from livelens import api, pipeline, silver

BASE = Path(__file__).resolve().parents[1]
DEAD_BOOTSTRAP = "127.0.0.1:19099"


def health():
    return TestClient(api.app).get("/health").json()


def main():
    with tempfile.TemporaryDirectory() as tmp:
        projection = os.path.join(tmp, "projection.db")
        os.environ["LIVELENS_DB"] = projection
        os.environ.pop("LIVELENS_KAFKA_BOOTSTRAP", None)
        os.environ.pop("LIVELENS_SOURCE_DB", None)
        env = {k: v for k, v in os.environ.items() if not k.startswith("LIVELENS_")}
        env["PYTHONPATH"] = str(BASE / "src")
        consumer = subprocess.Popen(
            [sys.executable, "-m", "livelens", "consumer", "--bootstrap", DEAD_BOOTSTRAP,
             "--db", projection, "--group", "health-" + uuid.uuid4().hex],
            env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            time.sleep(8)
            alive = health()["components"]["consumer"]
            self_check = alive["status"] in ("quiet", "progressing") and alive["heartbeat_age_seconds"] <= pipeline.CONSUMER_STALE_SECONDS
        finally:
            consumer.terminate()
            consumer.wait(timeout=20)

        time.sleep(pipeline.CONSUMER_STALE_SECONDS + 2)
        stopped = health()

        store = silver.Silver(projection)
        try:
            stamp = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
            with store.db:
                store.db.execute("UPDATE consumer_health SET last_heartbeat_at=?", (stamp,))
            for _ in range(pipeline.RETRIABLE_DEGRADE_THRESHOLD):
                store.consumer_retriable_error(3)
            counted_health = health()
            counted = counted_health["components"]["consumer"]
        finally:
            store.close()
        os.environ.pop("LIVELENS_DB", None)

    if not (self_check and alive["status"] == "quiet" and alive["consecutive_retriable_errors"] == 0):
        raise RuntimeError("running consumer did not report a fresh heartbeat")
    if not (stopped["components"]["consumer"]["status"] == "degraded"
            and "not polled recently" in stopped["components"]["consumer"]["reason"]
            and stopped["overall_status"] == "degraded"):
        raise RuntimeError("stopped consumer did not degrade health")
    if not (counted["status"] == "degraded"
            and counted["consecutive_retriable_errors"] == pipeline.RETRIABLE_DEGRADE_THRESHOLD):
        raise RuntimeError("retriable counter did not degrade health")
    print(json.dumps({
        "consumer_running": {"status": alive["status"], "heartbeat_age_seconds": alive["heartbeat_age_seconds"],
                             "consecutive_retriable_errors": alive["consecutive_retriable_errors"]},
        "consumer_stopped": {"status": stopped["components"]["consumer"]["status"],
                             "reason": stopped["components"]["consumer"]["reason"],
                             "heartbeat_age_seconds": stopped["components"]["consumer"]["heartbeat_age_seconds"],
                             "overall_status": stopped["overall_status"]},
        "retriable_threshold": {"status": counted["status"],
                                "consecutive_retriable_errors": counted["consecutive_retriable_errors"],
                                "degrade_threshold": counted["degrade_threshold"],
                                "overall_status": counted_health["overall_status"]},
        "scope": "local broker unreachable on purpose; consumer process and API handler are real; "
                 "transport failures are reported by the API broker probe, not by message errors",
    }, indent=2))


if __name__ == "__main__":
    main()
