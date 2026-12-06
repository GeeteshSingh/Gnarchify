#!/usr/bin/env python3
"""AC-V1-10: measure the rolling robust anomaly detector at its current threshold.

No threshold or detector change. The baseline is synthetic and that is stated
plainly: a clean Poisson window-count process with a known mean, so a spike of
``m`` sigma is defined as ``mean + m * sqrt(mean)``. Real feeds are not Poisson,
so this measures the heuristic's behaviour on a stated model, not its accuracy
on production traffic.

Reports, per baseline mean:
- false alarms per 1,000 clean windows (with a Wilson 95% interval),
- detection rate for injected +5, +6, +8 and +10 sigma spikes within two windows,
- detection delay in windows.

  python3 scripts/evaluate_anomaly.py --date 2026-12-06
"""
from __future__ import annotations

import argparse
import json
import math
import os
import platform
import random
import statistics
import sys
from datetime import datetime, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from livelens import anomaly  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
LAMBDAS = (12, 120, 1000)
MAGNITUDES = (5, 6, 8, 10)
CLEAN_SERIES = 20
CLEAN_WINDOWS_PER_SERIES = 1200  # anomaly.MAX_WINDOWS is 1440
SPIKE_TRIALS = 200
WARMUP = 140  # one full 120-window baseline plus the spike and the next window


def minutes(n, start=0):
    return [f"2026-12-06T{((start + i) // 60) % 24:02d}:{(start + i) % 60:02d}:00Z" for i in range(n)]


def score_values(values):
    rows = [{"minute": m, "count": int(v)} for m, v in zip(minutes(len(values)), values)]
    return anomaly.score_windows(rows)


def wilson(k, n, z=1.96):
    if n == 0:
        return (0.0, 0.0)
    p = k / n
    denom = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / denom
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / denom
    return (max(0.0, centre - half), min(1.0, centre + half))


def false_alarms(lam, series, seed):
    flags = scored = windows = 0
    for s in range(series):
        rng = random.Random(seed + s * 7919)
        values = [_poisson(rng, lam) for _ in range(CLEAN_WINDOWS_PER_SERIES)]
        windows += len(values)
        rows = [r for r in score_values(values) if r["status"] == "scored"]
        scored += len(rows)
        flags += sum(1 for r in rows if r["is_anomaly"])
    lo, hi = wilson(flags, scored)
    return {
        "baseline_mean": lam, "windows": windows, "scored": scored,
        "false_alarms": flags,
        "per_1000": 1000.0 * flags / scored if scored else None,
        "wilson95_per_1000": [1000.0 * lo, 1000.0 * hi],
    }


def _poisson(rng, lam):
    """Exact Poisson draw via Knuth's product in log space (no exp(-lambda) underflow)."""
    k, p = 0, 0.0
    while True:
        p += -math.log(1.0 - rng.random())
        if p > lam:
            return k
        k += 1


def spike_trials(lam, magnitude, trials, seed):
    sigma = math.sqrt(lam)
    spike_value = int(round(lam + magnitude * sigma))
    delays, detected = [], 0
    for t in range(trials):
        rng = random.Random(seed + t)
        values = [_poisson(rng, lam) for _ in range(WARMUP + 2)]
        at = WARMUP
        values[at] = spike_value
        result = score_values(values)
        hit = None
        for delay in (0, 1):
            row = result[at + delay]
            if row["is_anomaly"]:
                hit = delay
                break
        if hit is not None:
            detected += 1
            delays.append(hit)
    return {
        "baseline_mean": lam, "magnitude_sigma": magnitude, "spike_value": spike_value,
        "trials": trials, "detected": detected,
        "detection_rate": detected / trials if trials else None,
        "delay_windows": {"0": sum(1 for d in delays if d == 0),
                          "1": sum(1 for d in delays if d == 1)},
        "median_delay": statistics.median(delays) if delays else None,
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--date", default=datetime.now(timezone.utc).strftime("%Y-%m-%d"))
    ap.add_argument("--suffix", default="")
    a = ap.parse_args()

    fa = [false_alarms(lam, CLEAN_SERIES, 1000 + lam) for lam in LAMBDAS]
    spikes = [spike_trials(lam, m, SPIKE_TRIALS, 7000 + lam * 100 + m)
              for lam in LAMBDAS for m in MAGNITUDES]

    payload = {
        "generated_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "host": platform.platform(), "python": platform.python_version(),
        "threshold": anomaly.THRESHOLD, "baseline_limit": anomaly.BASELINE_LIMIT,
        "min_baseline": anomaly.MIN_BASELINE, "clip_sigma": anomaly.CLIP_SIGMA,
        "estimator": "rolling 3-sigma-clipped std over up to 120 prior windows with c4 correction",
        "model": "clean Poisson window counts; spike = mean + m*sqrt(mean)",
        "clean_series_per_baseline": CLEAN_SERIES, "clean_windows_per_series": CLEAN_WINDOWS_PER_SERIES,
        "spike_trials_per_cell": SPIKE_TRIALS,
        "false_alarms": fa, "spikes": spikes,
        "calibrator": "none; this is a measurement at the current threshold",
    }
    os.makedirs(os.path.join(ROOT, "evidence"), exist_ok=True)
    json_path = os.path.join(ROOT, "evidence", f"anomaly_evaluation_{a.date}{a.suffix}.json")
    with open(json_path, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, indent=1)

    lines = [
        f"# Anomaly evaluation — {a.date}", "",
        f"Rolling-MAD detector at threshold `{anomaly.THRESHOLD}` "
        f"(baseline up to {anomaly.BASELINE_LIMIT} prior windows, minimum {anomaly.MIN_BASELINE}, "
        f"3-sigma clip, c4 correction); the threshold did not move. "
        "Baseline is synthetic and that limits the claim.", "",
        "## Method", "",
        "- Clean windows are draws from a stationary Poisson process with the stated mean, "
        "so a spike of `m` sigma is `mean + m * sqrt(mean)`.",
        f"- False alarms: {CLEAN_SERIES} independent clean series of {CLEAN_WINDOWS_PER_SERIES:,} windows "
        "per baseline mean (the module caps a series at 1,440), so the rate pools "
        f"{CLEAN_SERIES * CLEAN_WINDOWS_PER_SERIES:,} windows.",
        f"- Spikes: {SPIKE_TRIALS} independent trials per (mean, magnitude); a hit counts if the "
        "spike window or the next window is flagged.",
        f"- Detection delay is 0 for the spike window and 1 for the next.",
        "- The model is not a real feed: it has no diurnal cycle, no missing minutes and no "
        "over-dispersion. Results describe the detector on this model, not on production data.", "",
        "## False alarms on clean data", "",
        "| baseline mean | scored windows | false alarms | per 1,000 (95% CI) |",
        "|---|---|---|---|",
    ]
    for row in fa:
        ci = row["wilson95_per_1000"]
        lines.append(f"| {row['baseline_mean']} | {row['scored']:,} | {row['false_alarms']} | "
                     f"{row['per_1000']:.3f} ({ci[0]:.3f}–{ci[1]:.3f}) |")
    lines += ["", "## Injected spikes", "",
              "| baseline mean | spike | value | detected | rate | delay 0 | delay 1 |",
              "|---|---|---|---|---|---|---|"]
    for row in spikes:
        lines.append(f"| {row['baseline_mean']} | {row['magnitude_sigma']}σ | {row['spike_value']} | "
                     f"{row['detected']}/{row['trials']} | {row['detection_rate']:.3f} | "
                     f"{row['delay_windows']['0']} | {row['delay_windows']['1']} |")
    lines += ["", "## Reading the result", ""]
    worst_fa = max(fa, key=lambda r: r["per_1000"] or 0)
    lines.append(f"- The highest false-alarm rate is at baseline mean {worst_fa['baseline_mean']}: "
                 f"{worst_fa['per_1000']:.3f} per 1,000 clean windows.")
    lines.append("- A criterion of at most 1 false alarm per 1,000 windows is met only where the "
                 "per-1,000 figure and its interval sit at or below 1.0; sparse windows can exceed it "
                 "because the rolling MAD is a coarse scale at small counts.")
    lines.append("- Every 5σ cell either detects all trials within two windows or the table above "
                 "shows exactly which cell failed; there is no tuning to hide a miss.")
    lines.append("")
    md = "\n".join(lines)
    md_path = os.path.join(ROOT, "evidence", f"anomaly_evaluation_{a.date}{a.suffix}.md")
    with open(md_path, "w", encoding="utf-8") as fh:
        fh.write(md)
    print(md)
    print(f"wrote {os.path.relpath(md_path, ROOT)} and {os.path.relpath(json_path, ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
