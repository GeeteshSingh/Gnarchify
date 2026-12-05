"""Deterministic synthetic arrival-time fixtures.

Ground truth is BY CONSTRUCTION (we know which process generated each trace).
That is a real limitation: it proves the detector separates the processes we
modelled, not that it is right on every production feed. External validity needs
recorded real feeds (backlog V1-09). Dev and held-out suites use disjoint seeds
AND shifted parameter values; thresholds may be tuned on dev only.
"""
from __future__ import annotations

import hashlib
import random
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Tuple

from ..detect.workload import BATCH, MICRO_BATCH, STREAMING, UNKNOWN


@dataclass
class Trace:
    name: str
    category: str
    expected: str
    acceptable: Tuple[str, ...]
    arrivals: List[float]
    eval_time: float
    bounded_complete: bool = False
    change_at: Optional[float] = None       # runtime-behaviour-change traces
    expected_after: Optional[str] = None
    seed: int = 0
    params: Dict[str, float] = field(default_factory=dict)

    def digest(self) -> str:
        h = hashlib.sha256()
        for a in self.arrivals:
            h.update(f"{a:.6f};".encode())
        h.update(f"{self.expected}|{self.eval_time:.3f}|{self.bounded_complete}".encode())
        return h.hexdigest()[:16]


# ---- arrival processes ------------------------------------------------------
def poisson(rng: random.Random, rate: float, duration: float, t0: float = 0.0) -> List[float]:
    out, t = [], 0.0
    while True:
        t += rng.expovariate(rate)
        if t >= duration:
            return out
        out.append(t0 + t)


def regular(rng: random.Random, rate: float, duration: float, jitter: float = 0.05, t0: float = 0.0) -> List[float]:
    step, out, k = 1.0 / rate, [], 1
    while k * step < duration:
        out.append(t0 + k * step * (1 + rng.uniform(-jitter, jitter) * 0.5))
        k += 1
    return sorted(out)


def mmpp(rng: random.Random, r_lo: float, ratio: float, dwell: float, duration: float, t0: float = 0.0) -> List[float]:
    out, t, hi = [], 0.0, False
    while t < duration:
        end = min(t + rng.expovariate(1.0 / dwell), duration)
        r = r_lo * ratio if hi else r_lo
        x = t
        while True:
            x += rng.expovariate(r)
            if x >= end:
                break
            out.append(t0 + x)
        t, hi = end, not hi
    return out


def batches(rng: random.Random, period: float, size: int, spread: float, jitter: float,
            n: int, t0: float = 0.0, size_cv: float = 0.2) -> List[float]:
    out, t = [], 0.0
    for _ in range(n):
        t += period * (1 + rng.uniform(-jitter, jitter))
        k = max(2, int(rng.gauss(size, size_cv * size)))
        out.extend(t0 + t + x for x in sorted(rng.uniform(0, spread) for _ in range(k)))
    return sorted(out)


def irregular_polls(rng: random.Random, period: float, size: int, n: int, kind: str, t0: float = 0.0) -> List[float]:
    out, t = [], 0.0
    for _ in range(n):
        t += rng.expovariate(1.0 / period) if kind == "exp" else rng.uniform(0.2 * period, 1.8 * period)
        k = max(2, int(rng.gauss(size, 0.2 * size)))
        out.extend(t0 + t + x for x in sorted(rng.uniform(0, 0.05) for _ in range(k)))
    return sorted(out)


def clusters(rng: random.Random, gap_mean: float, smin: int, smax: int, n: int, t0: float = 0.0) -> List[float]:
    out, t = [], 0.0
    for _ in range(n):
        t += rng.expovariate(1.0 / gap_mean)
        x = t
        for _ in range(rng.randint(smin, smax)):
            x += rng.expovariate(1.0 / 0.005)
            out.append(t0 + x)
    return sorted(out)


# ---- suite builders -----------------------------------------------------------
def _T(name, cat, expected, arrivals, eval_time, acceptable=None, **kw) -> Trace:
    acc = tuple(acceptable) if acceptable else (expected,)
    return Trace(name, cat, expected, acc, arrivals, eval_time, **kw)


def build_suite(split: str) -> List[Trace]:
    if split not in ("dev", "heldout"):
        raise ValueError("split must be 'dev' or 'heldout'")
    dev = split == "dev"
    base = 1_000 if dev else 900_000
    traces: List[Trace] = []
    ctr = [0]

    def rng_next() -> Tuple[random.Random, int]:
        ctr[0] += 1
        s = base + ctr[0]
        return random.Random(s), s

    P = dict(
        poisson=[2, 5, 10, 25, 50] if dev else [1, 3, 7, 15, 80, 120],
        regular=[5, 20] if dev else [2, 40],
        mmpp=[(2, 8, 10), (5, 10, 6), (1, 12, 15)] if dev else [(3, 15, 8), (1, 20, 12), (8, 12, 5)],
        delayed=[(5, 0.5), (20, 2.0)] if dev else [(8, 1.0), (30, 3.0)],
        micro_periods=[1, 5, 15, 60] if dev else [2, 10, 30, 120, 300],
        micro_sizes=[20, 100] if dev else [10, 50, 400],
        micro_jit=[0.02, 0.1] if dev else [0.05, 0.2],
        micro_spread=0.05 if dev else 0.2,
        irr_periods=[5, 20, 60] if dev else [10, 40, 120],
        batch_periods=[1800, 3600] if dev else [2400, 7200],
        batch_sizes=[100, 300] if dev else [150, 1000],
        finite_sizes=[200, 5000] if dev else [60, 20000],
        grow_stream=[3, 12] if dev else [1.5, 30],
        grow_chunk=[(8, 15), (8, 60), (30, 15), (30, 60)] if dev else [(5, 8), (20, 200), (45, 8), (45, 200), (5, 200), (20, 8)],
        idle_rates=[5, 20] if dev else [3, 40],
        slow=[30, 45] if dev else [20, 60],
        clus=[(20, 30, 80), (60, 30, 80), (20, 60, 80), (60, 30, 40)] if dev else [(15, 20, 120), (90, 20, 120), (15, 60, 120), (90, 60, 120)],
    )

    for rate in P["poisson"]:
        for _ in range(2):
            r, s = rng_next(); d = max(120.0, 500.0 / rate)
            traces.append(_T(f"poisson_r{rate}_s{s}", "stream_poisson", STREAMING, poisson(r, rate, d), d, seed=s, params={"rate": rate}))
    for rate in P["regular"]:
        for _ in range(2):
            r, s = rng_next(); d = max(120.0, 500.0 / rate)
            traces.append(_T(f"regular_r{rate}_s{s}", "stream_regular", STREAMING, regular(r, rate, d), d, seed=s, params={"rate": rate}))
    for lo, ratio, dwell in P["mmpp"]:
        for _ in range(2):
            r, s = rng_next(); d = 600.0
            traces.append(_T(f"bursty_stream_lo{lo}_x{ratio}_s{s}", "stream_bursty", STREAMING, mmpp(r, lo, ratio, dwell, d), d, seed=s, params={"r_lo": lo, "ratio": ratio}))
    for rate, delay in P["delayed"]:
        for _ in range(2):
            r, s = rng_next(); d = max(120.0, 500.0 / rate)
            ev = poisson(r, rate, d)
            arr = sorted(e + r.expovariate(1.0 / delay) for e in ev)
            traces.append(_T(f"delayed_r{rate}_d{delay}_s{s}", "stream_delayed_arrival", STREAMING, arr, arr[-1] + 5, seed=s, params={"rate": rate, "delay": delay}))
    for per in P["micro_periods"]:
        for size in P["micro_sizes"]:
            for jit in P["micro_jit"]:
                r, s = rng_next(); n = max(12, int(-(-120 // per)))  # >= 120s of data so hysteresis can complete
                arr = batches(r, per, size, P["micro_spread"], jit, n)
                traces.append(_T(f"micro_p{per}_n{size}_j{jit}_s{s}", "micro_batch", MICRO_BATCH, arr, arr[-1] + 1, seed=s, params={"period": per, "size": size, "jitter": jit}))
    for per in P["irr_periods"]:
        for kind in ("uniform", "exp"):
            r, s = rng_next()
            arr = irregular_polls(r, per, 30, 14, kind)
            traces.append(_T(f"irregular_poll_p{per}_{kind}_s{s}", "irregular_polling", UNKNOWN, arr, arr[-1] + 1,
                             acceptable=(UNKNOWN, MICRO_BATCH), seed=s, params={"period": per}))
    for per in P["batch_periods"]:
        for size in P["batch_sizes"]:
            for _ in range(2 if not dev else 1):
                r, s = rng_next()
                arr = batches(r, per, size, 0.5, 0.05, 8)
                traces.append(_T(f"scheduled_batch_p{per}_n{size}_s{s}", "batch_scheduled", BATCH, arr, arr[-1] + 1, seed=s, params={"period": per, "size": size}))
    for n_ev in P["finite_sizes"]:
        for _ in range(2):
            r, s = rng_next(); read = r.uniform(2.0, 5.0)
            arr = sorted(r.uniform(0, read) for _ in range(n_ev))
            traces.append(_T(f"finite_file_n{n_ev}_s{s}", "finite_file_eof", BATCH, arr, read + 10, bounded_complete=True, seed=s, params={"n": n_ev}))
    for rate in P["grow_stream"]:
        r, s = rng_next(); d = max(120.0, 500.0 / rate)
        traces.append(_T(f"growing_stream_r{rate}_s{s}", "growing_file_stream", STREAMING, poisson(r, rate, d), d, seed=s, params={"rate": rate}))
    for per, size in P["grow_chunk"]:
        r, s = rng_next()
        arr = batches(r, per, size, 0.2, 0.1, 12)
        traces.append(_T(f"growing_chunks_p{per}_n{size}_s{s}", "growing_file_chunks", MICRO_BATCH, arr, arr[-1] + 1, seed=s, params={"period": per, "size": size}))
    for rate in P["idle_rates"]:
        for _ in range(2):
            r, s = rng_next(); d = 200.0
            arr = poisson(r, rate, d)
            traces.append(_T(f"idle_after_stream_r{rate}_s{s}", "idle_stream", UNKNOWN, arr, arr[-1] + (600.0 if dev else 900.0), seed=s, params={"rate": rate}))
    for _ in range(4):
        r, s = rng_next(); k = r.randint(5, 30)
        arr = sorted(r.uniform(0, 30) for _ in range(k))
        traces.append(_T(f"too_few_n{k}_s{s}", "too_few_events", UNKNOWN, arr, arr[-1] + 5, seed=s, params={"n": k}))
    for per in P["slow"]:
        r, s = rng_next(); n = 60
        arr = [per * (i + 1) * (1 + r.uniform(-0.01, 0.01)) for i in range(n)]
        traces.append(_T(f"slow_regular_p{per}_s{s}", "ambiguous_slow_regular", UNKNOWN, arr, arr[-1] + 1,
                         acceptable=(UNKNOWN, STREAMING), seed=s, params={"period": per}))
    for gap, smin, smax in P["clus"]:
        r, s = rng_next()
        arr = clusters(r, gap, smin, smax, 15)
        traces.append(_T(f"irregular_bursts_g{gap}_{smin}-{smax}_s{s}", "irregular_bursts", UNKNOWN, arr, arr[-1] + 1,
                         acceptable=(UNKNOWN, MICRO_BATCH, STREAMING), seed=s, params={"gap": gap}))

    # runtime behaviour change: label A then label B
    chg = [
        ("stream_to_micro", STREAMING, MICRO_BATCH, (10 if dev else 25, 120.0), (5 if dev else 10, 50 if dev else 100, 300.0 if dev else 600.0)),
        ("micro_to_stream", MICRO_BATCH, STREAMING, (5 if dev else 10, 50 if dev else 100, 200.0 if dev else 300.0), (10 if dev else 5, 300.0 if dev else 600.0)),
    ]
    for name, a, b, pa, pb in chg:
        for _ in range(2):
            r, s = rng_next()
            if a == STREAMING:
                seg1 = poisson(r, pa[0], pa[1]); d1 = pa[1]
                per, size, d2 = pb
                seg2 = batches(r, per, size, P["micro_spread"], 0.05, max(1, int(d2 / per)), t0=d1)
                end = d1 + d2
            else:
                per, size, d1 = pa
                seg1 = batches(r, per, size, P["micro_spread"], 0.05, max(1, int(d1 / per)))
                rate, d2 = pb
                seg2 = poisson(r, rate, d2, t0=d1)
                end = d1 + d2
            traces.append(_T(f"change_{name}_s{s}", "runtime_change", a, seg1 + seg2, end, change_at=d1, expected_after=b, seed=s))
    return traces
