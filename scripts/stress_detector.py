#!/usr/bin/env python3
"""Boundary stress sweep. EXPLORATION ONLY: results here must not be used to tune
the frozen config without declaring a new config hash and regenerating held-out.

For each sweep we vary ONE parameter across the decision boundary and report the
distribution of committed labels over several seeds. Where the 'right' answer is
definitional (e.g. 900s micro/batch cutoff) we say so instead of scoring it.
"""
from __future__ import annotations

import os, random, sys
from collections import Counter

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from livelens.detect.workload import DetectorConfig                     # noqa: E402
from livelens.eval import fixtures as fx                                # noqa: E402
from livelens.eval.fixtures import Trace                                # noqa: E402
from livelens.eval.runner import config_hash, run_trace                 # noqa: E402

SEEDS = [7_000_001 + i for i in range(8)]
CFG = DetectorConfig()


def dist(make) -> str:
    c = Counter()
    for s in SEEDS:
        arr = make(random.Random(s))
        tr = Trace("x", "stress", "UNKNOWN", ("UNKNOWN",), arr, arr[-1] + 5)
        c[run_trace(tr, CFG, None)["series"][-1][2]] += 1
    return ", ".join(f"{k}:{v}" for k, v in sorted(c.items(), key=lambda kv: -kv[1]))


def drop_batches(rng, period, size, frac, n=40):
    out, t = [], 0.0
    for _ in range(n):
        t += period * (1 + rng.uniform(-0.05, 0.05))
        if rng.random() < frac:
            continue
        out.extend(t + x for x in sorted(rng.uniform(0, 0.2) for _ in range(max(2, int(rng.gauss(size, 0.2 * size))))))
    return out


SWEEPS = [
    ("period jitter (period 10s, 50 ev/batch)", "jitter",
     [0.0, 0.1, 0.2, 0.3, 0.4, 0.6, 0.9],
     lambda v: (lambda r: fx.batches(r, 10, 50, 0.2, v, 40))),
    ("events per batch (period 10s)", "size",
     [2, 3, 5, 10, 50],
     lambda v: (lambda r: fx.batches(r, 10, v, 0.2, 0.05, 40, size_cv=0.0))),
    ("batch spread as fraction of period (duty ~ spread/period)", "spread/period",
     [0.01, 0.05, 0.1, 0.25, 0.5, 0.8],
     lambda v: (lambda r: fx.batches(r, 10, 200, 10 * v, 0.05, 40))),
    ("rate-modulated stream: high/low rate ratio", "ratio",
     [4, 8, 16, 32, 64, 128],
     lambda v: (lambda r: fx.mmpp(r, 1.0, v, 8, 900))),
    ("sparse Poisson stream: rate (events/s); mean gap = 1/rate", "rate",
     [0.02, 0.05, 0.1, 0.2, 0.5],
     lambda v: (lambda r: fx.poisson(r, v, max(3000.0, 120 / v)))),
    ("batch period vs 900s micro/batch cutoff (definitional boundary)", "period s",
     [300, 600, 900, 1200, 1800],
     lambda v: (lambda r: fx.batches(r, v, 100, 0.5, 0.05, 20))),
    ("missed batches (period 10s, 50 ev/batch)", "fraction missed",
     [0.0, 0.1, 0.25, 0.4, 0.6],
     lambda v: (lambda r: drop_batches(r, 10, 50, v))),
]


def main() -> None:
    print(f"# Stress sweep (exploration only) | config `{config_hash(CFG, 5.0, 3)}` | {len(SEEDS)} seeds per cell\n")
    for title, pname, values, mk in SWEEPS:
        print(f"## {title}\n\n| {pname} | committed labels at end |\n|---|---|")
        for v in values:
            print(f"| {v} | {dist(mk(v))} |")
        print()


if __name__ == "__main__":
    main()
