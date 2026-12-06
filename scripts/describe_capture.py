#!/usr/bin/env python3
"""Describe a real capture in the rule's vocabulary, WITHOUT the detector.

The labelling rule forbids inventing a threshold and asks for ratios that are
visible in the data. This tool prints gap statistics and a burst summary at
three separation ratios (5x, 10x, 20x the median gap) so the human applying
docs/DETECTOR_LABELLING_RULE.md can see whether a schedule is actually visible
and where the answer stops being stable. It imports nothing from livelens.

  python3 scripts/describe_capture.py evidence/captures/<file>.jsonl --start 0 --end 130
"""
from __future__ import annotations

import argparse
import json
import statistics
from typing import List


def quantile(xs: List[float], q: float) -> float:
    s = sorted(xs)
    if not s:
        return 0.0
    i = min(len(s) - 1, int(q * (len(s) - 1) + 0.5))
    return s[i]


def summarize(arr: List[float]) -> dict:
    gaps = [b - a for a, b in zip(arr, arr[1:])]
    med = statistics.median(gaps) if gaps else 0.0
    out = {
        "arrivals": len(arr),
        "span_s": round(arr[-1] - arr[0], 6) if len(arr) > 1 else 0.0,
        "gap_mean_s": round(sum(gaps) / len(gaps), 6) if gaps else None,
        "gap_median_s": round(med, 8) if gaps else None,
        "gap_p95_s": round(quantile(gaps, 0.95), 6) if gaps else None,
        "gap_max_s": round(max(gaps), 6) if gaps else None,
        "gaps_over_1s": sum(1 for g in gaps if g > 1.0),
        "last_gap_s": round(gaps[-1], 6) if gaps else None,
    }
    if med > 0:
        for factor in (5, 10, 20):
            cuts = [i for i, g in enumerate(gaps) if g > factor * med]
            starts_idx = [0] + [c + 1 for c in cuts]
            ends_idx = cuts + [len(gaps)]
            starts = [arr[i] for i in starts_idx]
            sizes = [e - s + 1 for s, e in zip(starts_idx, ends_idx)]
            periods = [b - a for a, b in zip(starts, starts[1:])]
            span = arr[-1] - arr[0] if len(arr) > 1 else 0.0
            if periods and statistics.median(periods) > 0:
                m = statistics.median(periods)
                mad = statistics.median(abs(p - m) for p in periods)
                cv = 1.4826 * mad / m
            else:
                cv = None
            spans = [arr[e] - arr[s] for s, e in zip(starts_idx, ends_idx)]
            out[f"x{factor}"] = {
                "bursts": len(starts_idx),
                "sizes_median": statistics.median(sizes) if sizes else None,
                "sizes_min": min(sizes) if sizes else None,
                "sizes_max": max(sizes) if sizes else None,
                "period_median_s": statistics.median(periods) if periods else None,
                "period_robust_cv": round(cv, 4) if cv is not None else None,
                "duty": round(sum(spans) / span, 6) if span > 0 else None,
            }
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("capture")
    ap.add_argument("--start", type=float, default=None)
    ap.add_argument("--end", type=float, default=None)
    ap.add_argument("--keep-canary", action="store_true")
    a = ap.parse_args()
    arr = []
    with open(a.capture, "r", encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            e = json.loads(line)
            if e.get("can") and not a.keep_canary:
                continue
            t = float(e["a"])
            if (a.start is None or t >= a.start) and (a.end is None or t < a.end):
                arr.append(t)
    arr.sort()
    print(json.dumps(summarize(arr), indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
