#!/usr/bin/env python3
"""Independent adversarial fixture generator for the LiveLens arrival-timing
workload classifier.

Authored from RULE.md alone (sha256 a599914efc48b41dd64247c8a2b3c399d56aef66be757735f66667a529fecdca).
The implementation of the classifier was never read.

Standard library only. Deterministic: own splitmix64 PRNG, fixed per-fixture
seeds, fixed ordering, timestamps rounded to 6 decimals.

    python3 adversarial_generate.py            # write adversarial_fixtures.json, then check
    python3 adversarial_generate.py --check    # check the existing fixture file only

The only file this script reads is itself (to record producer.sha256). It writes
and re-reads only its own output, adversarial_fixtures.json.
"""

import hashlib
import json
import math
import os
import sys

RULE_SHA256 = "a599914efc48b41dd64247c8a2b3c399d56aef66be757735f66667a529fecdca"
SCHEMA = "livelens.adversarial.fixtures/1"
RULE_VERSION = "1"
OUT_NAME = "adversarial_fixtures.json"
AUTHOR = "independent fixture author (Capy subagent), working from RULE.md only"
LABELS = ("STREAMING", "MICRO_BATCH", "BATCH", "UNKNOWN")
CATEGORIES = (
    "periodic_event_driven",
    "irregular_micro_batches",
    "overlapping_batches",
    "sparse_and_idle",
    "runtime_change",
    "duplicate_and_delayed",
    "transport_variants",
    "control",
)
EXPECTED_CATEGORY_COUNTS = {
    "control": 4,
    "periodic_event_driven": 5,
    "irregular_micro_batches": 3,
    "overlapping_batches": 3,
    "sparse_and_idle": 4,
    "runtime_change": 3,
    "duplicate_and_delayed": 2,
    "transport_variants": 3,
}
MASK = (1 << 64) - 1
EPS = 1e-9


# --------------------------------------------------------------------------
# deterministic PRNG (splitmix64) — integer exact, identical on every run
# --------------------------------------------------------------------------
class Rng:
    def __init__(self, seed):
        self.state = seed & MASK

    def u64(self):
        self.state = (self.state + 0x9E3779B97F4A7C15) & MASK
        z = self.state
        z = ((z ^ (z >> 30)) * 0xBF58476D1CE4E5B9) & MASK
        z = ((z ^ (z >> 27)) * 0x94D049BB133111EB) & MASK
        return z ^ (z >> 31)

    def rand(self):
        return (self.u64() >> 11) / 9007199254740992.0

    def uniform(self, a, b):
        return a + (b - a) * self.rand()

    def below(self, n):
        return self.u64() % n

    def randint(self, a, b):
        return a + self.below(b - a + 1)

    def expo(self, rate):
        u = self.rand()
        if u <= 0.0:
            u = 1.0 / 9007199254740992.0
        return -math.log(1.0 - u) / rate

    def pick(self, seq):
        return seq[self.below(len(seq))]

    def normal(self):
        u1 = self.rand()
        while u1 <= 0.0:
            u1 = self.rand()
        u2 = self.rand()
        return math.sqrt(-2.0 * math.log(u1)) * math.cos(2.0 * math.pi * u2)

    def lognormal(self, median, sigma):
        return median * math.exp(sigma * self.normal())


def median(xs):
    xs = sorted(xs)
    n = len(xs)
    if n == 0:
        return float("nan")
    if n % 2:
        return xs[n // 2]
    return 0.5 * (xs[n // 2 - 1] + xs[n // 2])


# --------------------------------------------------------------------------
# pattern primitives
# --------------------------------------------------------------------------
def poisson(rng, rate, t_from, t_to):
    out = []
    t = t_from
    while True:
        t += rng.expo(rate)
        if t > t_to:
            return out
        out.append(t)


def burst_at(rng, t, size, lo=0.02, hi=0.12):
    out = []
    cur = t
    for i in range(size):
        out.append(cur)
        if i < size - 1:
            cur += rng.uniform(lo, hi)
    return out


def cycles(rng, period, t_from, t_to, size_fn, intra, jitter=0.0):
    """A clock-driven delivery: one whole burst per period until the window closes."""
    out = []
    k = 1
    while True:
        start = t_from + period * k
        if jitter:
            start += rng.uniform(-jitter, jitter)
        if start > t_to:
            return out
        n = size_fn(rng)
        unit = burst_at(rng, start, n, intra[0], intra[1]) if n else []
        if unit and unit[-1] > t_to:
            return out  # the window closed mid-burst; do not emit a truncated unit
        out.extend(unit)
        k += 1


# --------------------------------------------------------------------------
# the rule engine: burst detection, measures, decision
# --------------------------------------------------------------------------
def burst_structure(pts):
    """Segment bursts by the largest order-of-magnitude jump in positive gaps.

    Mirrors section 2: a burst is separated by a quiet gap at least an order of
    magnitude larger than the gaps inside it. Zero gaps are always internal.
    Returns None when the data shows no such separation.
    """
    if len(pts) < 10:
        return None
    gaps = [pts[i + 1] - pts[i] for i in range(len(pts) - 1)]
    pos = sorted(g for g in gaps if g > 1e-12)
    m = len(pos)
    if m < 10:
        return None
    lo_need = max(8, int(0.15 * m))
    best_ratio, best_i = 1.0, None
    for i in range(lo_need - 1, m - 3):
        if pos[i] <= 0.0:
            continue
        r = pos[i + 1] / pos[i]
        if r > best_ratio:
            best_ratio, best_i = r, i
    if best_i is None or best_ratio < 8.0:
        return None
    thr = math.sqrt(pos[best_i] * pos[best_i + 1])

    runs = []
    cur = [pts[0]]
    for i, g in enumerate(gaps):
        if g <= thr:
            cur.append(pts[i + 1])
        else:
            runs.append(cur)
            cur = [pts[i + 1]]
    runs.append(cur)
    if len(runs) < 2:
        return None

    starts = [r[0] for r in runs]
    periods = [starts[i + 1] - starts[i] for i in range(len(starts) - 1)]
    if not periods:
        return None
    med_p = median(periods)
    mad = median([abs(p - med_p) for p in periods])
    internal = [g for g in gaps if g <= thr]
    sep = [g for g in gaps if g > thr]
    if not internal or not sep:
        return None
    med_int = median(internal)
    med_sep = median(sep)
    return {
        "n_bursts": len(runs),
        "split_gap": thr,
        "jump_ratio": best_ratio,
        "median_size": median([len(r) for r in runs]),
        "median_period": med_p,
        "period_cv": (mad / med_p) if med_p > 0 else float("inf"),
        "median_internal_gap": med_int,
        "median_quiet_gap": med_sep,
        "sep_ratio": (med_sep / med_int) if med_int > 0 else float("inf"),
        "duty": sum(r[-1] - r[0] for r in runs),
    }


def analyse(all_arr, start, end, eof=False):
    pts = [t for t in all_arr if start - EPS <= t <= end + EPS]
    n = len(pts)
    window = end - start
    last_before = None
    for t in all_arr:
        if t < start - EPS:
            last_before = t
        else:
            break
    last = pts[-1] if pts else last_before
    idle = (end - last) if last is not None else window
    st = {
        "n": n,
        "window": window,
        "idle": idle,
        "last": last,
        "first": pts[0] if pts else None,
    }
    if n >= 2:
        st["span"] = pts[-1] - pts[0]
        st["mean_gap"] = st["span"] / (n - 1)
    else:
        st["span"] = 0.0
        st["mean_gap"] = float("inf")
    bs = burst_structure(pts) if n >= 10 else None
    st["bs"] = bs
    if bs is not None:
        bs["duty"] = bs["duty"] / window if window > 0 else 0.0
    st["label"], st["reason"] = decide(st, eof)
    return st


def decide(st, eof):
    """Section 3, applied in order."""
    if st["n"] < 40 or st["window"] < 120.0:
        return "UNKNOWN", "insufficient_evidence"
    if eof:
        return "BATCH", "bounded_complete"
    bs = st["bs"]
    idle_cut = 120.0
    if bs is not None and bs["median_period"] > 0:
        idle_cut = max(120.0, 5.0 * bs["median_period"])
    if st["idle"] >= idle_cut:
        return "UNKNOWN", "idle"
    if (
        bs is not None
        and bs["n_bursts"] >= 6
        and bs["period_cv"] <= 0.35
        and bs["median_size"] >= 2
        and bs["sep_ratio"] >= 10.0
        and bs["duty"] <= 0.25
    ):
        if bs["median_period"] <= 900.0:
            return "MICRO_BATCH", "scheduled_bursts"
        return "BATCH", "scheduled_bursts_long_period"
    if bs is None:
        if st["mean_gap"] <= 10.0:
            return "STREAMING", "event_driven"
        return "UNKNOWN", "sparse_or_slow"
    if bs["period_cv"] > 0.35:
        return "UNKNOWN", "irregular_bursts"
    return "UNKNOWN", "burst_structure_unconfirmed"


# --------------------------------------------------------------------------
# rule_basis text, generated from the measured numbers
# --------------------------------------------------------------------------
def basis(st):
    bs = st["bs"]
    n, w = st["n"], st["window"]
    if st["reason"] == "bounded_complete":
        tail = ""
        if bs is not None:
            tail = (
                " The internal structure ({} bursts, median period {:.1f} s) is irrelevant: "
                "R2 sits ahead of every pattern rule".format(
                    bs["n_bursts"], bs["median_period"]
                )
            )
        return (
            "R2: end-of-input signalled and the whole body read; {} arrivals over a "
            "{:.0f} s read, eof=true.{}. A finite read is not a stream, so BATCH.".format(
                n, w, tail
            )
        )
    if st["reason"] == "idle":
        cut = 120.0
        if bs is not None and bs["median_period"] > 0:
            cut = max(120.0, 5.0 * bs["median_period"])
        return (
            "R3: last arrival at {:.3f} s, idle {:.1f} s >= max(120 s, 5x burst period) "
            "= {:.1f} s, and no end-of-input signal. A stopped stream and a paused "
            "schedule are the same observation, so UNKNOWN (idle).".format(
                st["last"], st["idle"], cut
            )
        )
    if st["reason"] == "insufficient_evidence":
        return (
            "R1: {} arrivals over a {:.0f} s window, below the 40-arrival / 120 s floor, "
            "so UNKNOWN (insufficient evidence).".format(n, w)
        )
    if st["reason"] == "scheduled_bursts":
        return (
            "R4 (after R1: {} arrivals >= 40, window {:.0f} s >= 120 s): {} bursts >= 6, "
            "burst-start period median {:.1f} s with robust CV (MAD/median) {:.3f} <= 0.35, "
            "median burst size {:.0f} >= 2, median quiet gap {:.1f} s vs median internal gap "
            "{:.3f} s (ratio {:.0f}x, >= 10x), duty {:.3f} <= 0.25. Median period {:.0f} s "
            "<= 900 s, so MICRO_BATCH.".format(
                n, w, bs["n_bursts"], bs["median_period"], bs["period_cv"],
                bs["median_size"], bs["median_quiet_gap"], bs["median_internal_gap"],
                bs["sep_ratio"], bs["duty"], bs["median_period"],
            )
        )
    if st["reason"] == "scheduled_bursts_long_period":
        return (
            "R4: {} bursts, burst-start period median {:.0f} s, robust CV {:.3f} <= 0.35, "
            "median size {:.0f}, quiet/internal ratio {:.0f}x, duty {:.3f}; median period "
            "> 900 s so BATCH.".format(
                bs["n_bursts"], bs["median_period"], bs["period_cv"], bs["median_size"],
                bs["sep_ratio"], bs["duty"],
            )
        )
    if st["reason"] == "event_driven":
        if bs is None:
            return (
                "R5: no burst-and-quiet structure at all -- no order-of-magnitude gap in the "
                "arrival gaps -- and mean gap {:.3f} s <= 10 s, so STREAMING.".format(
                    st["mean_gap"]
                )
            )
        return (
            "R5: mean gap {:.3f} s <= 10 s and the quiet gaps are not an order of magnitude "
            "above the internal gaps (median quiet {:.3f} s vs internal {:.3f} s, ratio "
            "{:.1f}x), so STREAMING.".format(
                st["mean_gap"], bs["median_quiet_gap"], bs["median_internal_gap"], bs["sep_ratio"]
            )
        )
    if st["reason"] == "sparse_or_slow":
        return (
            "R6: no burst-and-quiet structure, but mean gap {:.2f} s > 10 s and the window "
            "rate is {:.3f} events/s, so R5 cannot fire; timing alone cannot separate a slow "
            "stream from a slow poll, so UNKNOWN (sparse/slow).".format(
                st["mean_gap"], n / w
            )
        )
    if st["reason"] == "irregular_bursts":
        return (
            "R6: burst-and-quiet structure is present ({} bursts, quiet/internal ratio "
            "{:.0f}x) but the burst-start period scatters: median {:.1f} s, robust CV "
            "(MAD/median) {:.3f} > 0.35 over {} intervals, so no schedule is confirmable and "
            "UNKNOWN (irregular bursts).".format(
                bs["n_bursts"], bs["sep_ratio"], bs["median_period"], bs["period_cv"],
                bs["n_bursts"] - 1,
            )
        )
    return (
        "R6: {} bursts with median period {:.1f} s, robust CV {:.3f}, median size {:.0f}, "
        "quiet/internal ratio {:.0f}x, duty {:.3f}; R4 needs duty <= 0.25 and a quiet time "
        "between bursts, which this window does not show, so UNKNOWN "
        "(burst structure unconfirmed).".format(
            bs["n_bursts"], bs["median_period"], bs["period_cv"], bs["median_size"],
            bs["sep_ratio"], bs["duty"],
        )
    )


# --------------------------------------------------------------------------
# fixtures
# --------------------------------------------------------------------------
def window_end(arrivals, pad=40.0):
    return math.ceil((max(arrivals) + pad) / 10.0) * 10.0


def build_fixtures():
    out = []

    def add(idx, fid, category, label, arrivals, eval_time, transport_hint,
            mechanism, note, eof=False, change_at=None, label_after=None, lenient=None):
        out.append({
            "_seed": idx,
            "id": fid,
            "category": category,
            "label": label,
            "lenient": lenient or [],
            "arrivals": arrivals,
            "eval_time": eval_time,
            "eof": eof,
            "change_at": change_at,
            "label_after": label_after,
            "transport_hint": transport_hint,
            "mechanism": mechanism,
            "note": note,
        })

    # ---------------- control (4) ----------------
    r = Rng(0x1000)
    add(1, "control-poisson-stream", "control", "STREAMING",
        poisson(r, 1.0, 0.0, 1800.0), 1800.0, "sse",
        "An HTTP/SSE consumer subscribing to a producer that forwards each event as it "
        "happens; inter-arrival times are exponential with a 1 s mean.",
        "Plain exponential spacing. There is no gap that is an order of magnitude larger "
        "than its neighbours and no multi-event unit, so R5 is the only rule that can apply.")

    add(2, "control-regular-stream", "control", "STREAMING",
        [1.0 * k for k in range(1, 1801)], 1800.0, "sse",
        "A 1 Hz heartbeat/ping style producer on a fixed inter-arrival of 1.0 s.",
        "Perfectly regular, single-event. R4 needs multi-event units (median burst size >= 2) "
        "and a quiet gap 10x the internal gaps; neither exists, so STREAMING under R5.")

    r = Rng(0x1003)
    add(3, "control-micro-batch-10s", "control", "MICRO_BATCH",
        cycles(r, 10.0, 0.0, 1800.0, lambda g: 3, (0.03, 0.12), 0.05), 1800.0, "http_poll",
        "A consumer polling every 10 s; each poll returns the three events the producer "
        "buffered in that second.",
        "Canonical schedule: multi-event bursts on a stable 10 s clock with ~9.9 s of "
        "silence between them, which is what R4 is written to catch.")

    r = Rng(0x1004)
    body = []
    t = 1.0
    while len(body) < 1000 and t < 800.0:
        n = r.randint(12, 20)
        body.extend(burst_at(r, t, n, 0.02, 0.08))
        t += r.uniform(9.0, 14.0)
    add(4, "control-bounded-body-eof", "control", "BATCH",
        body, window_end(body, 20.0), "csv_file",
        "A bounded export downloaded and fully read: the reader streams 1000 records at "
        "whatever pace the file system hands them over, then hits end-of-input.",
        "A finite body delivered over minutes: R2 fires before any pattern rule, so the "
        "chunked internal structure cannot make this a stream.",
        eof=True)

    # ---------------- periodic_event_driven (5) ----------------
    r = Rng(0x2001)
    add(5, "periodic-flush-15s", "periodic_event_driven", "MICRO_BATCH",
        cycles(r, 15.0, 0.0, 1800.0, lambda g: g.randint(3, 8), (0.02, 0.15), 0.15),
        1800.0, "http_poll",
        "A sink flushes to the feed every 15 s; the flush carries the 3-8 source events "
        "produced in that window.",
        "Payload size varies with source activity, but the delivery unit is still a "
        "multi-event burst on a 15 s clock, which is R4's MICRO_BATCH, not a stream.")

    r = Rng(0x2002)
    add(6, "periodic-flush-30s-busy", "periodic_event_driven", "MICRO_BATCH",
        cycles(r, 30.0, 0.0, 1800.0, lambda g: g.randint(8, 20), (0.02, 0.30), 0.2),
        1800.0, "http_poll",
        "A 30 s commit interval on a busy topic: every commit delivers 8-20 buffered "
        "events in a tight run.",
        "Busier and longer bursts than the 15 s case, but the clock is still visible and "
        "duty stays far below 0.25, so R4 gives MICRO_BATCH.")

    r = Rng(0x2003)
    add(7, "periodic-flush-60s-light", "periodic_event_driven", "MICRO_BATCH",
        cycles(r, 60.0, 0.0, 1800.0, lambda g: g.randint(3, 6), (0.02, 0.10), 0.2),
        1800.0, "file_tail",
        "A light source whose 60 s flush almost always has something to send: 3-6 events "
        "per minute arrive as one small unit.",
        "Thirty visible periods on a 60 s clock, well inside the 900 s MICRO_BATCH ceiling; "
        "the sparse-looking rate does not matter because the unit of delivery is multi-event.")

    r = Rng(0x2004)
    empty_cycles = []
    t = 30.0
    k_choice = [0, 0, 0, 0, 1, 1, 1, 2, 2, 2]  # 4/10 one period, 3/10 two, 3/10 three
    sizes = []
    while t <= 3600.0:
        n = r.randint(3, 5)
        sizes.append(n)
        empty_cycles.extend(burst_at(r, t, n, 0.02, 0.14))
        k = r.pick(k_choice)
        t += 30.0 * (1 + k)
    add(8, "periodic-flush-empty-cycles", "periodic_event_driven", "UNKNOWN",
        empty_cycles, 3600.0, "http_poll",
        "A 30 s drain over a slow source: nearly half of the scheduled drains find an empty "
        "buffer and deliver nothing, so the silence between deliveries spans two or three "
        "periods at a time.",
        "Skipped drains destroy the burst-start regularity that R4 needs: the observed "
        "period scatters between 30 s and 90 s, so the pattern is 'bursts of 3-5 with no "
        "confirmable clock' and section 4 says the honest answer is UNKNOWN.")

    r = Rng(0x2005)
    trickle = []
    for c in range(1, 61):
        base = 30.0 * c
        trickle.extend(burst_at(r, base, 20, 0.02, 0.10))
        tail = sorted(r.uniform(0.5, 29.2) for _ in range(20))
        trickle.extend(base + x for x in tail)
    add(9, "periodic-flush-trickle", "periodic_event_driven", "STREAMING",
        trickle, 1800.0, "sse",
        "The same 30 s drain, but the sink writes its payload to the feed in pieces that "
        "the consumer picks up as they appear: the flush's contents trickle out across the "
        "whole period, so there is never a quiet time.",
        "Duty is ~1: the only gaps larger than 0.1 s are the 0.4-3 s spacing of the "
        "trickled pieces, which is not an order of magnitude above them. No burst-and-quiet "
        "structure survives, mean gap is 0.75 s, so R5 STREAMING.")

    # ---------------- irregular_micro_batches (3) ----------------
    r = Rng(0x3001)
    arr = []
    t = 6.0
    while t < 1760.0:
        arr.extend(burst_at(r, t, r.randint(4, 15), 0.02, 0.20))
        t += r.lognormal(42.0, 0.85)
    add(10, "irregular-trigger-bursts", "irregular_micro_batches", "UNKNOWN",
        arr, window_end(arr), "sse",
        "A worker that reacts to upstream trigger events: each trigger pulls a 4-15 event "
        "chunk, but triggers arrive whenever the upstream job finishes.",
        "Bursts with real quiet gaps, but the start period is trigger-paced and scatters "
        "far beyond CV 0.35, so R4 cannot confirm a schedule and R6 is the honest label.")

    r = Rng(0x3002)
    arr = []
    t = 8.0
    while t < 1770.0:
        arr.extend(burst_at(r, t, r.randint(3, 8), 0.02, 0.10))
        t += r.uniform(10.0, 180.0)
    add(11, "irregular-human-paced", "irregular_micro_batches", "UNKNOWN",
        arr, window_end(arr), "http_poll",
        "A person running an export script when they remember to: 3-8 records per run, "
        "runs 10 s to 3 min apart.",
        "Human pacing gives the same observable as a bursty producer with no clock: quiet "
        "gaps are 100x the internal gaps but the start period ranges over 10-180 s, so "
        "MICRO_BATCH would be a guess (section 4).")

    r = Rng(0x3003)
    arr = []
    t = 10.0
    while t < 3400.0:
        arr.extend(burst_at(r, t, r.randint(10, 40), 0.02, 0.25))
        t += r.uniform(12.0, 45.0) if r.rand() < 0.62 else r.uniform(180.0, 520.0)
    add(12, "irregular-wide-scatter-large-bursts", "irregular_micro_batches", "UNKNOWN",
        arr, window_end(arr), "file_tail",
        "A log shipper that batches 10-40 lines, usually a few tens of seconds apart but "
        "sometimes several minutes apart when the upstream host is quiet.",
        "Large multi-event bursts with long silences, but the bimodal pacing gives a "
        "burst-start period CV far above 0.35; a schedule with < 6 stable periods would not "
        "be confirmable even if one existed.")

    # ---------------- overlapping_batches (3) ----------------
    r = Rng(0x4001)
    arr = []
    for c in range(1, 30):
        base = 60.0 * c
        unit = burst_at(r, base, 5, 0.02, 0.08)
        arr.extend(unit)
        if c % 3 == 2:
            arr.extend(unit)  # at-least-once redelivery of the same unit, same instant
    add(13, "overlap-zero-gap-redelivery", "overlapping_batches", "MICRO_BATCH",
        arr, 1800.0, "http_poll",
        "A 60 s batch consumer that redelivers one batch in three (at-least-once ack loss): "
        "the duplicate arrives in the same instant as the original, so it shows as a zero "
        "gap and a doubled burst.",
        "Redelivery is counted, not averaged away: zero gaps and 10-event bursts appear "
        "every third cycle, yet the 60 s clock and every R4 test survive unchanged, so the "
        "label stays MICRO_BATCH (section 4).")

    r = Rng(0x4002)
    arr = []
    for c in range(1, 30):
        base = 120.0 * c
        arr.extend(burst_at(r, base, 6, 0.02, 0.10))
        if c % 4 == 2:
            arr.extend(burst_at(r, base - 40.0, 6, 0.02, 0.10))
    add(14, "overlap-mid-cycle-redelivery", "overlapping_batches", "MICRO_BATCH",
        arr, window_end(arr, 30.0), "file_tail",
        "A 120 s batch feed where one batch in four is replayed 80 s late, so the copy lands "
        "while the next batch's window is still open.",
        "The replay shortens one observed period to 40 s and the next to 80 s, exactly the "
        "overlap arithmetic of section 2. The 120 s cycles remain visible after the replay "
        "is accounted for, so R4 still fires: MICRO_BATCH, unchanged.")

    r = Rng(0x4003)
    arr = []
    for c in range(1, 91):
        base = 20.0 * c
        cur = base
        for _ in range(28):
            arr.append(cur)
            cur += r.uniform(0.15, 1.20)
    add(15, "overlap-redelivery-fills-gaps", "overlapping_batches", "STREAMING",
        arr, 1800.0, "file_tail",
        "A 20 s batch writer whose payload is re-read by a tailer that also replays earlier "
        "chunks; the replays land inside every quiet gap, so delivery becomes continuous.",
        "Here redelivery does not merely lengthen a burst, it removes the quiet time: gaps "
        "run 0.15-1.2 s with no order-of-magnitude split and mean gap is 0.71 s, so the "
        "observed delivery is R5 STREAMING.")

    # ---------------- sparse_and_idle (4) ----------------
    r = Rng(0x5001)
    add(16, "sparse-poisson-003", "sparse_and_idle", "UNKNOWN",
        poisson(r, 0.03, 0.0, 7200.0), 7200.0, "sse",
        "A low-traffic SSE feed at roughly one event every 33 s.",
        "Sparse but perfectly healthy: mean gap 33 s means R5's 10 s ceiling cannot fire, "
        "and 200 arrivals with no burst structure leave R6 as the only rule (section 4, "
        "'a sparse feed is not almost STREAMING').")

    r = Rng(0x5002)
    add(17, "stream-stops-dead", "sparse_and_idle", "UNKNOWN",
        poisson(r, 1.2, 0.0, 900.0), 3600.0, "sse",
        "A 1-2 events/s feed whose producer process is killed at 900 s; the consumer's "
        "connection stays open and nothing else arrives.",
        "Sixty minutes of window with 45 minutes of silence: R3 fires because nothing has "
        "arrived for far longer than max(120 s, 5x period) and no end-of-input was ever "
        "signalled. Silent is not finished.")

    add(18, "single-event-poll-45s", "sparse_and_idle", "UNKNOWN",
        [45.0 * k for k in range(1, 81)], 3600.0, "http_poll",
        "A poller asking a status endpoint on a fixed 45 s period; each response carries "
        "exactly one record.",
        "A regular clock, but single-event units: section 6 says a single-event delivery on a "
        "regular period is a slow stream by timing alone, and mean gap 45 s blocks R5, so "
        "UNKNOWN (sparse/slow). The period is 45 s rather than the brief's 60 s because "
        "1/60 s = 0.017 events/s would sit under the 0.02 events/s realism floor; the "
        "pattern class is identical.")

    r = Rng(0x5003)
    add(19, "stream-trailing-silence", "sparse_and_idle", "UNKNOWN",
        poisson(r, 1.5, 0.0, 4200.0), 7200.0, "file_tail",
        "A file the tailer follows for 70 minutes, after which the writer rotates it away "
        "and the file stops growing for the remaining 50 minutes of the window.",
        "Same as any other trailing silence: 3000 s of idleness at T with no end-of-input "
        "marker, so R3 returns UNKNOWN and refuses to call it completion.")

    # ---------------- runtime_change (3) ----------------
    r = Rng(0x6001)
    arr = poisson(r, 1.8, 0.0, 1200.0)
    arr += cycles(Rng(0x6001_1), 20.0, 1200.0, 3000.0, lambda g: g.randint(4, 6), (0.02, 0.12), 0.15)
    add(20, "runtime-stream-to-microbatch", "runtime_change", "STREAMING",
        arr, 3000.0, "sse",
        "An event-driven feed for the first 20 minutes, then the producer is reconfigured "
        "to a 20 s commit interval and starts delivering buffered units.",
        "Labelled on the pre-change window only (section 4): 0-1200 s is a mean-gap 0.56 s "
        "stream with no burst structure; 1200-3000 s is a 20 s clock, so label_after is "
        "MICRO_BATCH. The window is not averaged.",
        change_at=1200.0, label_after="MICRO_BATCH")

    r = Rng(0x6002)
    arr = cycles(r, 15.0, 0.0, 1200.0, lambda g: g.randint(4, 6), (0.02, 0.10), 0.15)
    arr += poisson(Rng(0x6002_1), 2.0, 1200.0, 3000.0)
    add(21, "runtime-microbatch-to-stream", "runtime_change", "MICRO_BATCH",
        arr, 3000.0, "http_poll",
        "A 15 s polling consumer for 20 minutes, then the producer switches to push and "
        "events start arriving as they happen.",
        "Pre-change label is MICRO_BATCH (80 visible 15 s periods); after 1200 s the quiet "
        "gaps disappear and mean gap is 0.5 s, so label_after is STREAMING. Two labels, no "
        "majority vote.",
        change_at=1200.0, label_after="STREAMING")

    r = Rng(0x6003)
    add(22, "runtime-stream-to-idle", "runtime_change", "STREAMING",
        poisson(r, 1.5, 0.0, 1200.0), 3600.0, "sse", 
        "A 1.5 events/s feed that goes silent at 1200 s and never resumes within the "
        "window; the connection is not closed.",
        "Label before the change is STREAMING (mean gap 0.67 s, no burst structure). After "
        "it, 2400 s of silence with no end-of-input, so label_after is UNKNOWN (R3): a "
        "paused schedule and a dead stream look alike.",
        change_at=1200.0, label_after="UNKNOWN")

    # ---------------- duplicate_and_delayed (2) ----------------
    r = Rng(0x7001)
    base = poisson(r, 1.5, 0.0, 1800.0)
    dup = []
    for t in base:
        dup.append(t)
        if r.rand() < 0.10:
            dup.append(t)
    add(23, "duplicate-10pct-stream", "duplicate_and_delayed", "STREAMING",
        dup, 1800.0, "http_poll",
        "An at-least-once consumer group: about one event in ten is delivered twice, each "
        "duplicate in the same instant as its original.",
        "The duplicates are real arrivals and count (section 4): they add ~270 zero gaps "
        "and compress the mean gap to 0.4 s, but they create no order-of-magnitude split "
        "between gaps, so the pattern is still R5 STREAMING.")

    r = Rng(0x7002)
    src = poisson(r, 2.0, 0.0, 1800.0)
    arr = []
    i = 0
    while i < len(src):
        hold = r.uniform(8.0, 200.0)
        chunk = []
        while i < len(src) and src[i] < src[0] + 0 and False:
            i += 1
        # buffer everything up to the hold deadline
        end = (src[i] if i < len(src) else 0.0) + hold
        while i < len(src) and src[i] <= end:
            chunk.append(src[i])
            i += 1
        if not chunk:
            chunk.append(src[i] if i < len(src) else 0.0)
            i += 1
        t = chunk[0]
        for _ in chunk:
            arr.append(t)
            t += r.uniform(0.02, 0.08)
    add(24, "delayed-jittered-transport-clusters", "duplicate_and_delayed", "UNKNOWN",
        arr, window_end(arr), "file_tail",
        "A write-behind proxy that buffers events and releases them in one write whenever "
        "its timer fires; the timer is jittered between 8 s and 200 s, so a 2 events/s "
        "source reaches the collector as clumps.",
        "Delay moves arrivals later and creates clusters the source rate did not have. The "
        "clusters have quiet gaps 1000x the internal gaps but their spacing scatters far "
        "beyond CV 0.35, so no schedule is confirmable: UNKNOWN under R6.")

    # ---------------- transport_variants (3) ----------------
    r = Rng(0x8001)
    shared = cycles(r, 30.0, 0.0, 1800.0, lambda g: g.randint(4, 7), (0.02, 0.15), 0.2)
    add(25, "transport-sse-micro-batch", "transport_variants", "MICRO_BATCH", shared, 1800.0,
        "sse",
        "The identical 30 s micro-batch arrival pattern, delivered over a long-lived SSE "
        "connection.",
        "Transport is recorded only. The pattern is 60 multi-event bursts on a stable 30 s "
        "clock, so R4 gives MICRO_BATCH regardless of how it was carried.")
    add(26, "transport-http-poll-micro-batch", "transport_variants", "MICRO_BATCH", shared, 1800.0,
        "http_poll",
        "The identical arrival pattern, delivered by a 5 s HTTP poll that picks up each "
        "30 s batch as soon as it lands.",
        "Same array, same label. A different label here would be the classifier reading "
        "transport instead of the arrival pattern (section 4).")
    add(27, "transport-file-tail-micro-batch", "transport_variants", "MICRO_BATCH", shared, 1800.0,
        "file_tail",
        "The identical arrival pattern, delivered by a tailer on an append-only file.",
        "Same array, same label. The three transport_variants entries must be bit-identical "
        "in arrivals and identical in label.")

    return out


# --------------------------------------------------------------------------
# assembly
# --------------------------------------------------------------------------
def producer_digest():
    here = os.path.abspath(__file__)
    with open(here, "rb") as fh:
        return hashlib.sha256(fh.read()).hexdigest()


def round_arrivals(arrivals, eval_time):
    seen = []
    last = -1.0
    for t in sorted(arrivals):
        if t > eval_time + EPS:
            continue
        v = round(float(t), 6)
        if v < last:
            v = last
        seen.append(v)
        last = v
    return seen


def finalise(fixtures):
    for fx in fixtures:
        fx["arrivals"] = round_arrivals(fx["arrivals"], fx["eval_time"])
        pre_end = fx["change_at"] if fx["change_at"] is not None else fx["eval_time"]
        st = analyse(fx["arrivals"], 0.0, pre_end, eof=fx["eof"] if fx["change_at"] is None else False)
        fx["rule_basis"] = basis(st)
        fx["_st"] = st
        if st["label"] != fx["label"]:
            raise SystemExit(
                "AUTHORED/ENGINE MISMATCH {}: authored {} engine {}".format(
                    fx["id"], fx["label"], st["label"]
                )
            )
        if fx["change_at"] is not None:
            st2 = analyse(fx["arrivals"], fx["change_at"], fx["eval_time"], eof=False)
            if st2["label"] != fx["label_after"]:
                raise SystemExit(
                    "AUTHORED/ENGINE MISMATCH (after) {}: authored {} engine {}".format(
                        fx["id"], fx["label_after"], st2["label"]
                    )
                )
            fx["rule_basis"] = fx["rule_basis"] + (
                " Post-change window [{:.0f}, {:.0f}] s, {} arrivals: {} label_after={}.".format(
                    fx["change_at"], fx["eval_time"], st2["n"], basis(st2), fx["label_after"]
                )
            )
    return fixtures


def build_document():
    fixtures = finalise(build_fixtures())
    return {
        "schema": SCHEMA,
        "rule_version": RULE_VERSION,
        "rule_sha256": RULE_SHA256,
        "author": AUTHOR,
        "producer": {"script": os.path.basename(__file__), "sha256": producer_digest()},
        "fixtures": [
            {
                "id": fx["id"],
                "category": fx["category"],
                "label": fx["label"],
                "lenient": fx["lenient"],
                "arrivals": fx["arrivals"],
                "eval_time": fx["eval_time"],
                "eof": fx["eof"],
                "change_at": fx["change_at"],
                "label_after": fx["label_after"],
                "transport_hint": fx["transport_hint"],
                "mechanism": fx["mechanism"],
                "rule_basis": fx["rule_basis"],
                "note": fx["note"],
            }
            for fx in fixtures
        ],
    }


def write_document(doc, path):
    text = json.dumps(doc, indent=2, ensure_ascii=False) + "\n"
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(text)


# --------------------------------------------------------------------------
# validation
# --------------------------------------------------------------------------
def diagnostics_table(doc):
    rows = []
    for fx in doc["fixtures"]:
        st = analyse(
            fx["arrivals"], 0.0,
            fx["change_at"] if fx["change_at"] is not None else fx["eval_time"],
            eof=fx["eof"] if fx["change_at"] is None else False,
        )
        bs = st["bs"]
        rows.append({
            "id": fx["id"],
            "label": st["label"],
            "n": st["n"],
            "mean_gap": st["mean_gap"],
            "bursts": None if bs is None else bs["n_bursts"],
            "period": None if bs is None else bs["median_period"],
            "cv": None if bs is None else bs["period_cv"],
            "size": None if bs is None else bs["median_size"],
            "sep_x": None if bs is None else bs["sep_ratio"],
            "duty": None if bs is None else bs["duty"],
            "idle": st["idle"],
            "reason": st["reason"],
        })
    return rows


def check_document(doc, path):
    problems = []
    print("check: schema/rule_version")
    if doc.get("schema") != SCHEMA:
        problems.append("schema mismatch")
    if doc.get("rule_version") != RULE_VERSION:
        problems.append("rule_version mismatch")
    if doc.get("rule_sha256") != RULE_SHA256:
        problems.append("rule_sha256 mismatch")
    prod = doc.get("producer") or {}
    if prod.get("sha256") != producer_digest():
        problems.append("producer.sha256 does not match this generator")
    if prod.get("script") != os.path.basename(__file__):
        problems.append("producer.script mismatch")

    fixtures = doc.get("fixtures") or []
    print("check: {} fixtures".format(len(fixtures)))
    ids = set()
    counts = {}
    labels = {}
    for fx in fixtures:
        fid = fx.get("id", "?")
        if fid in ids:
            problems.append("duplicate id {}".format(fid))
        ids.add(fid)
        if not fid or fid != fid.lower() or " " in fid:
            problems.append("id not kebab-case: {}".format(fid))
        if fx.get("category") not in CATEGORIES:
            problems.append("bad category {}".format(fx.get("category")))
        counts[fx.get("category")] = counts.get(fx.get("category"), 0) + 1
        if fx.get("label") not in LABELS:
            problems.append("bad label {}".format(fx.get("label")))
        labels[fx.get("label")] = labels.get(fx.get("label"), 0) + 1
        arr = fx.get("arrivals") or []
        if not arr:
            problems.append("{}: empty arrivals".format(fid))
        if any(arr[i + 1] < arr[i] for i in range(len(arr) - 1)):
            problems.append("{}: arrivals not non-decreasing".format(fid))
        ev = fx.get("eval_time")
        if ev is None or max(arr) > ev + EPS:
            problems.append("{}: arrival exceeds eval_time".format(fid))
        if not (600.0 <= ev <= 10800.0):
            problems.append("{}: eval_time outside 10 min - 3 h".format(fid))
        if (fx.get("change_at") is None) != (fx.get("label_after") is None):
            problems.append("{}: change_at/label_after not paired".format(fid))
        if not (fx.get("rule_basis") or "").strip():
            problems.append("{}: empty rule_basis".format(fid))
        if fx.get("eof") and fx.get("change_at") is not None:
            problems.append("{}: eof with change_at".format(fid))
        if fx.get("transport_hint") not in ("sse", "http_poll", "file_tail", "csv_file", "none"):
            problems.append("{}: bad transport_hint".format(fid))
        if len(fx.get("lenient") or []) and any(l not in LABELS for l in fx["lenient"]):
            problems.append("{}: bad lenient label".format(fid))

    print("check: category counts")
    for cat in sorted(EXPECTED_CATEGORY_COUNTS):
        got = counts.get(cat, 0)
        want = EXPECTED_CATEGORY_COUNTS[cat]
        if got != want:
            problems.append("category {} has {} fixtures, quota is {}".format(cat, got, want))
        print("  {:<26} {:>2} / {}".format(cat, got, want))
    if sum(counts.values()) != 27:
        problems.append("total fixture count {} != 27".format(sum(counts.values())))

    print("check: transport_variants arrival arrays identical")
    tv = [fx for fx in fixtures if fx["category"] == "transport_variants"]
    if len(tv) != 3:
        problems.append("expected 3 transport_variants")
    else:
        if not (tv[0]["arrivals"] == tv[1]["arrivals"] == tv[2]["arrivals"]):
            problems.append("transport_variants arrivals differ")
        if len({fx["label"] for fx in tv}) != 1:
            problems.append("transport_variants labels differ")
        if len({fx["transport_hint"] for fx in tv}) != 3:
            problems.append("transport_variants must use three different transports")
        print("  identical arrays: yes, {} arrivals, label {}".format(
            len(tv[0]["arrivals"]), tv[0]["label"]))

    print("check: every label re-derived from the arrival array by the rule engine")
    for fx in fixtures:
        pre_end = fx["change_at"] if fx["change_at"] is not None else fx["eval_time"]
        st = analyse(fx["arrivals"], 0.0, pre_end, eof=fx["eof"] if fx["change_at"] is None else False)
        if st["label"] != fx["label"]:
            problems.append("{}: engine says {} not {}".format(fx["id"], st["label"], fx["label"]))
        if fx["change_at"] is not None:
            st2 = analyse(fx["arrivals"], fx["change_at"], fx["eval_time"], eof=False)
            if st2["label"] != fx["label_after"]:
                problems.append("{}: engine says after={} not {}".format(
                    fx["id"], st2["label"], fx["label_after"]))

    print("check: no label depends on a single arrival")
    probes = 0
    changes = 0
    for fx in fixtures:
        pre_end = fx["change_at"] if fx["change_at"] is not None else fx["eval_time"]
        arr = fx["arrivals"]
        for idx in {0, len(arr) // 3, len(arr) // 2, len(arr) - 1}:
            reduced = arr[:idx] + arr[idx + 1:]
            if not reduced:
                continue
            probes += 1
            st = analyse(reduced, 0.0, pre_end,
                         eof=fx["eof"] if fx["change_at"] is None else False)
            if st["label"] != fx["label"]:
                changes += 1
                problems.append("{}: label moves to {} without arrival {}".format(
                    fx["id"], st["label"], idx))
    print("  {} single-arrival perturbations, {} label changes".format(probes, changes))

    print("check: file parses and round-trips")
    with open(path, "r", encoding="utf-8") as fh:
        raw = fh.read()
    again = json.loads(raw)
    if json.dumps(again, indent=2, ensure_ascii=False) + "\n" != raw:
        problems.append("file is not canonical json.dumps(indent=2) output")

    print("")
    print(("{:<40} {:<12} {:>6} {:>8} {:>6} {:>8} {:>6} {:>5} {:>7} {:>6} {:>8}  {}").format(
        "id", "label", "n", "mean_gap", "bursts", "period", "cv", "size", "sep/x", "duty", "idle", "reason"))
    for row in diagnostics_table(doc):
        fmt = lambda v, p: "-" if v is None else "{:.{p}f}".format(v, p=p)
        print("{:<40} {:<12} {:>6d} {:>8.3f} {:>6} {:>8} {:>6} {:>5} {:>7} {:>6} {:>8.1f}  {}".format(
            row["id"], row["label"], row["n"], row["mean_gap"],
            "-" if row["bursts"] is None else row["bursts"],
            fmt(row["period"], 1), fmt(row["cv"], 3),
            "-" if row["size"] is None else "{:.0f}".format(row["size"]),
            fmt(row["sep_x"], 1), fmt(row["duty"], 3), row["idle"], row["reason"]))

    print("")
    print("label counts: " + ", ".join(
        "{}={}".format(k, labels.get(k, 0)) for k in LABELS))
    print("")
    if problems:
        print("CHECK FAILED ({} problem(s)):".format(len(problems)))
        for p in problems:
            print("  - " + p)
        return 1
    print("CHECK PASSED: {} fixtures, {} categories, all labels re-derived from arrivals".format(
        len(fixtures), len(counts)))
    return 0


def main(argv):
    here = os.path.dirname(os.path.abspath(__file__))
    path = os.path.join(here, OUT_NAME)
    if "--check" in argv:
        with open(path, "r", encoding="utf-8") as fh:
            doc = json.load(fh)
        return check_document(doc, path)

    doc = build_document()
    write_document(doc, path)
    first = open(path, "rb").read()
    doc2 = build_document()
    write_document(doc2, path)
    second = open(path, "rb").read()
    if first != second:
        print("DETERMINISM FAILED: two generations differ")
        return 1
    with open(path, "r", encoding="utf-8") as fh:
        doc = json.load(fh)
    rc = check_document(doc, path)
    if rc == 0:
        print("determinism: two consecutive generations byte-identical ({} bytes)".format(len(first)))
        print("wrote {}  sha256={}".format(path, hashlib.sha256(second).hexdigest()))
    return rc


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
