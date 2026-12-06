"""Start the documented one-command synthetic preview and inspect its HTTP labels."""

import json
import os
import signal
import socket
import subprocess
import time
import urllib.error
import urllib.request
from pathlib import Path


def read_json(port, path):
    with urllib.request.urlopen(f"http://127.0.0.1:{port}{path}", timeout=2) as response:
        return json.load(response)


def main():
    root = Path(__file__).resolve().parent.parent
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    env = dict(os.environ, LIVELENS_DEMO_PORT=str(port))
    command = ["bash", str(root / "scripts" / "run_synthetic_demo.sh")]
    process = subprocess.Popen(command, cwd=root, env=env, stdout=subprocess.DEVNULL,
                               stderr=subprocess.DEVNULL, start_new_session=True)
    try:
        deadline = time.monotonic() + 120
        while time.monotonic() < deadline:
            if process.poll() is not None:
                raise RuntimeError("synthetic preview exited before startup")
            try:
                provenance = read_json(port, "/provenance")
                break
            except (OSError, urllib.error.URLError):
                time.sleep(0.2)
        else:
            raise RuntimeError("synthetic preview did not start")
        windows = read_json(port, "/metrics/windows")
        repeated = read_json(port, "/metrics/windows")
        health = read_json(port, "/health")
        if not (provenance["mode"] == "SYNTHETIC_PREVIEW" and provenance["live"] is False
                and provenance["demo_replay"] == "not_established" and windows == repeated
                and "NOT LIVE" in windows["banner"] and health["broker"] == "not_connected"):
            raise RuntimeError("synthetic preview label or determinism mismatch")
        print("one_command=passed mode=SYNTHETIC_PREVIEW live=false demo_replay=not_established windows_match=true broker=not_connected")
    finally:
        if process.poll() is None:
            os.killpg(process.pid, signal.SIGTERM)
            try:
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                os.killpg(process.pid, signal.SIGKILL)
                process.wait(timeout=10)


if __name__ == "__main__":
    main()
