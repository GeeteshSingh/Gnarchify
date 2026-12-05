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


def main():
    with tempfile.TemporaryDirectory() as tmp:
        db = os.path.join(tmp, "projection.db")
        store = Silver(db)
        store.close()
        source = os.path.join(tmp, "source.db")
        state = SourceState(source)
        state.acknowledge("http://localhost/mock", "test", "synthetic-cursor")
        state.close()
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        env = dict(os.environ, LIVELENS_DB=db, LIVELENS_SOURCE_DB=source,
                   LIVELENS_KAFKA_BOOTSTRAP="localhost:9092", LIVELENS_DATA_MODE="synthetic")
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
            if not (health["overall_status"] == "ok"
                    and health["components"]["broker"]["status"] == "reachable"
                    and health["components"]["source"]["status"] == "recent_ack"
                    and metrics["windows"] == [] and provenance["mode"] == "synthetic"
                    and provenance["replay"]["status"] == "unknown"):
                raise RuntimeError("API response mismatch")
            print("uvicorn_http=200 health=ok broker=reachable source=recent_ack windows=0 mode=synthetic replay=unknown")
        finally:
            process.terminate()
            process.wait(timeout=10)


if __name__ == "__main__":
    main()
