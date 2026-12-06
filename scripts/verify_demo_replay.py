"""Verify aggregate replay files and optional local static HTTP delivery."""

import argparse
import os
import signal
import socket
import stat
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

from livelens import demo_replay

NAMES = ("pipeline_run.json", "demo.json", "manifest.json")


def read_files(directory):
    if set(os.listdir(directory)) != set(NAMES):
        raise ValueError("unexpected artifact directory contents")
    result = {}
    for name in NAMES:
        fd = os.open(os.path.join(directory, name), os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        try:
            if not stat.S_ISREG(os.fstat(fd).st_mode):
                raise ValueError("artifact is not a regular file")
            with os.fdopen(fd, "rb", closefd=False) as stream:
                result[name] = stream.read(demo_replay.MAX_BYTES + 1)
        finally:
            os.close(fd)
    return result


def check_static_server(directory, expected):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    process = subprocess.Popen(
        [sys.executable, str(Path(__file__).with_name("serve_demo_replay.py")),
         "--port", str(port), "--directory", str(directory)],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True,
    )
    try:
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            if process.poll() is not None:
                raise RuntimeError("static server exited")
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{port}/manifest.json", timeout=2) as response:
                    manifest = response.read(demo_replay.MAX_BYTES + 1)
                break
            except (OSError, urllib.error.URLError):
                time.sleep(.1)
        else:
            raise RuntimeError("static server did not start")
        served = {"manifest.json": manifest}
        for name in ("demo.json", "pipeline_run.json"):
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/{name}", timeout=2) as response:
                served[name] = response.read(demo_replay.MAX_BYTES + 1)
        if served != expected:
            raise RuntimeError("served bytes differ")
        demo_replay.verify(served)
    finally:
        if process.poll() is None:
            os.killpg(process.pid, signal.SIGTERM)
            process.wait(timeout=10)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--directory", required=True)
    parser.add_argument("--serve-check", action="store_true")
    args = parser.parse_args()
    directory = Path(args.directory)
    files = read_files(directory)
    result = demo_replay.verify(files)
    if args.serve_check:
        check_static_server(directory, files)
    print(f"mode={result['mode']} recorded_at={result['recorded_at']} integrity={result['integrity']} "
          f"source_authentication=not_provided static_http_checked={str(args.serve_check).lower()}")


if __name__ == "__main__":
    main()
