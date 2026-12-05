#!/usr/bin/env python3
"""Detector-only micro-benchmark (NOT a pipeline benchmark).
Measures WorkloadDetector.observe() and evaluate() cost in isolation, in-process,
single thread. No Kafka, no network, no I/O. Reports hardware and workload."""
import os, platform, random, resource, sys, time
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))
from livelens.detect.workload import WorkloadDetector
from livelens.eval import fixtures as fx

N = 1_000_000
def bench(name, arr):
    d = WorkloadDetector()
    t0 = time.perf_counter()
    for t in arr:
        d.observe(t)
    dt = time.perf_counter() - t0
    k = 20000
    t1 = time.perf_counter()
    for _ in range(k):
        d.evaluate(arr[-1] + 1.0)
    de = time.perf_counter() - t1
    print(f"| {name} | {len(arr):,} | {dt:.2f} | {len(arr)/dt:,.0f} | {de/k*1e6:.1f} | {d.count == len(arr)} | {d.clamped} |")

print(f"Host: {platform.platform()} | Python {platform.python_version()} | CPUs {os.cpu_count()} | single thread, in-process")
print("\n| workload | events | observe wall s | observe events/s | evaluate us/call | all events counted | clamped |")
print("|---|---|---|---|---|---|---|")
r = random.Random(42)
bench("poisson 1000 ev/s", fx.poisson(r, 1000, N / 1000))
bench("micro-batch period 1s, 500/batch", fx.batches(r, 1.0, 500, 0.05, 0.05, N // 500))
print(f"\nPeak RSS (whole process, incl. generated arrays): {resource.getrusage(resource.RUSAGE_SELF).ru_maxrss/1024:.0f} MiB")
