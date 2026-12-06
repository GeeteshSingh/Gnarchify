"""Exercise the API through a real local Uvicorn process with synthetic state."""

import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request

from livelens.pipeline import SourceState
from livelens.silver import Silver
from livelens.bounded_sources import PollState, USGS_URL
from livelens.csv_ingest import CsvState


def main():
    with tempfile.TemporaryDirectory() as tmp:
        db = os.path.join(tmp, "projection.db")
        store = Silver(db)
        store.close()
        source = os.path.join(tmp, "source.db")
        state = SourceState(source)
        state.acknowledge("http://localhost/mock", "test", "synthetic-cursor")
        state.close()
        poll_path = os.path.join(tmp, "poll.db")
        poll = PollState(poll_path)
        poll.claim(USGS_URL, 1000)
        poll.batch(USGS_URL, 2)
        poll.acknowledged(USGS_URL)
        poll.failed(USGS_URL, "publish_or_checkpoint")
        poll.close()
        csv_path = os.path.join(tmp, "csv-state.db")
        csv_state = CsvState(csv_path)
        csv_state.begin("a" * 64, "2026-12-05T20:00:00+00:00", 2)
        csv_state.acknowledged("a" * 64)
        csv_state.failed("a" * 64)
        csv_state.close()
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        env = dict(os.environ, LIVELENS_DB=db, LIVELENS_SOURCE_DB=source,
                   LIVELENS_KAFKA_BOOTSTRAP="localhost:9092", LIVELENS_DATA_MODE="synthetic",
                   LIVELENS_USGS_POLL_DB=poll_path, LIVELENS_CSV_STATE_DB=csv_path)
        process = subprocess.Popen(
            [sys.executable, "-m", "uvicorn", "livelens.api:app", "--host", "127.0.0.1", "--port", str(port)],
            env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        try:
            for _ in range(40):
                try:
                    with urllib.request.urlopen(f"http://127.0.0.1:{port}/health", timeout=2) as response:
                        health = json.load(response)
                    break
                except OSError:
                    time.sleep(.1)
            else:
                raise RuntimeError("server did not start")
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/metrics/windows", timeout=2) as response:
                metrics = json.load(response)
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/provenance", timeout=2) as response:
                provenance = json.load(response)
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/sources/usgs", timeout=2) as response:
                usgs = json.load(response)
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/sources/csv", timeout=2) as response:
                csv_status = json.load(response)
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/classification", timeout=2) as response:
                classification = json.load(response)
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/metrics/anomalies", timeout=2) as response:
                anomalies = json.load(response)
            if not (health["overall_status"] == "ok"
                    and health["components"]["broker"]["status"] == "reachable"
                    and health["components"]["source"]["status"] == "recent_ack"
                    and metrics["windows"] == [] and provenance["mode"] == "synthetic"
                    and provenance["replay"]["status"] == "unknown"
                    and usgs["unknown_loss_batches"] == 1
                    and usgs["potential_unacknowledged_observations"] == 1
                    and csv_status["failed_batches"] == 1
                    and csv_status["potential_unacknowledged_rows"] == 1
                    and classification["label"] == "UNKNOWN"
                    and anomalies["windows"] == []):
                raise RuntimeError("API response mismatch")
            print("uvicorn_http=200 health=ok broker=reachable source=recent_ack windows=0 mode=synthetic replay=unknown usgs_uncertain_batches=1 csv_failed_batches=1 csv_potential_unacknowledged=1 classification=UNKNOWN anomalies=0")
        finally:
            process.terminate()
            process.wait(timeout=10)


if __name__ == "__main__":
    main()
