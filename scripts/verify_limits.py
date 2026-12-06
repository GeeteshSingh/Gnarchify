"""AC-V2-09 limits: container CPU/memory, bounded queues, retention and rate limits.

Each block runs the real component and reports measured values. Where a capability needs root
(a tmpfs mount) it is not faked; the method actually used is stated.

Usage:
    python scripts/verify_limits.py [--skip-retention]
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import threading
import time

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(HERE, "src"))

from livelens.bounded_queue import BoundedQueue  # noqa: E402


def container_limits():
    inspected = []
    for name in ("livelens-kafka", "livelens-apicurio"):
        run = subprocess.run(
            ["docker", "inspect", name, "--format",
             "{{.Name}} cpus={{.HostConfig.NanoCpus}} mem={{.HostConfig.Memory}}"],
            capture_output=True, text=True)
        inspected.append(run.stdout.strip() if run.returncode == 0 else f"{name}: not running")

    # CPU enforcement: a 2 s wall spin under --cpus=0.5 should do ~1 s of CPU.
    cpu_probe = ("import time; t=time.time(); c=time.process_time();\n"
                 "while time.time()-t < 2: pass\n"
                 "print(round(time.process_time()-c, 2))")
    cpu = subprocess.run(["docker", "run", "--rm", "--cpus=0.5", "python:3.12-slim",
                          "python", "-c", cpu_probe], capture_output=True, text=True, timeout=120)
    # Memory enforcement: allocating 400 MiB under --memory=256m is OOM-killed.
    memory = subprocess.run(
        ["docker", "run", "--rm", "--memory=256m", "--memory-swap=256m", "python:3.12-slim",
         "python", "-c",
         "x=bytearray(400*1024*1024)\n"
         "for i in range(0, len(x), 4096): x[i]=1\n"
         "print(len(x))"],
        capture_output=True, text=True, timeout=120)
    return {
        "inspected": inspected,
        "cpu_probe": {"exit": cpu.returncode, "wall_seconds_target": 2.0,
                      "cpu_seconds": cpu.stdout.strip() or None,
                      "capped_near_half": cpu.returncode == 0 and
                      (float(cpu.stdout.strip() or 0) < 1.4)},
        "memory_probe": {"exit": memory.returncode,
                         "oom_killed": memory.returncode == 137,
                         "stdout": memory.stdout.strip()[:80]},
    }


def bounded_queues():
    drop = BoundedQueue(100, "drop")
    for i in range(1000):
        drop.put(i)
    block = BoundedQueue(100, "block")
    drained = {"n": 0}

    def drain():
        while drained["n"] < 1000:
            block.get()
            drained["n"] += 1

    thread = threading.Thread(target=drain, daemon=True)
    thread.start()
    for i in range(1000):
        block.put(i)
    thread.join(timeout=10)
    return {"drop": drop.stats(), "block": block.stats(),
            "drop_reconciles": drop.accepted + drop.dropped == 1000,
            "block_no_loss": block.accepted == 1000 and block.dropped == 0}


def retention():
    python = os.environ.get("PY", sys.executable)
    env = dict(os.environ, PY=python)
    run = subprocess.run(["bash", os.path.join(HERE, "scripts", "retention_probe.sh")],
                         capture_output=True, text=True, env=env, timeout=400)
    lines = [line for line in run.stdout.splitlines()
             if line.strip().startswith("t+") or line.startswith("phase")]
    return {"exit": run.returncode, "phases": lines[:20]}


def rate_limits():
    from livelens.api_limits import RequestBudget

    budget = RequestBudget(capacity=120, refill_per_second=2.0, max_inflight=8)
    codes = {"ok": 0, "429": 0, "503": 0}
    for _ in range(125):
        code = budget.acquire()
        if code is None:
            codes["ok"] += 1
            budget.release()
        elif code == 429:
            codes["429"] += 1
        else:
            codes["503"] += 1
    # Concurrency cap on a fresh budget: hold every in-flight slot, then one more.
    concurrent = RequestBudget(capacity=120, refill_per_second=2.0, max_inflight=8)
    held = [concurrent.acquire() for _ in range(8)]
    ninth = concurrent.acquire()
    codes["503"] += 1 if ninth == 503 else 0
    for _ in held:
        concurrent.release()
    return {
        "request_budget": {"capacity": budget.capacity, "refill_per_second": budget.refill_per_second,
                           "max_inflight": budget.max_inflight, "codes": codes,
                           "rate_rejected_counted": budget.rate_rejected >= 5,
                           "concurrency_rejected_counted": concurrent.concurrency_rejected >= 1},
        "upstream": {"policy": "pipeline.source retries 5xx/connection errors with exponential backoff",
                     "evidence": "evidence/chaos_v2_2026-12-07.json upstream-outage recovery"},
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--skip-retention", action="store_true")
    args = parser.parse_args()
    result = {"gate": "AC-V2-09", "container": container_limits(),
              "bounded_queues": bounded_queues(), "rate_limits": rate_limits()}
    if not args.skip_retention:
        result["retention"] = retention()
    print(json.dumps(result, indent=2, sort_keys=True))
    ok = (result["container"]["cpu_probe"]["capped_near_half"]
          and result["container"]["memory_probe"]["oom_killed"]
          and result["bounded_queues"]["drop_reconciles"]
          and result["bounded_queues"]["block_no_loss"]
          and result["rate_limits"]["request_budget"]["rate_rejected_counted"]
          and result["rate_limits"]["request_budget"]["concurrency_rejected_counted"])
    return 0 if ok else 2


if __name__ == "__main__":
    sys.exit(main())
