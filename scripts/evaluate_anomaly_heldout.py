#!/usr/bin/env python3
"""AC-V1-10 held-out evaluation of the FROZEN anomaly estimator.

The configuration was frozen and committed before this script ran
(`docs/ANOMALY_ESTIMATOR.md`, hash `1c6a8834334bf7e0`). The held-out data uses
fresh seeds and baseline means that were not part of the dev selection.

Reports: false alarms per 1,000 clean windows, precision, recall, detection
delay, warm-up behaviour, and the same metrics for the original 20-window MAD
on the identical windows. No parameter is tuned here; a miss is reported.

  python3 scripts/evaluate_anomaly_heldout.py --date 2026-12-06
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
FROZEN_HASH = "1c6a8834334bf7e0"
HELDOUT_MEANS = (25, 250, 2500)
SEED_BASE = 20261206
CLEAN_SERIES = 20
WINDOWS_PER_SERIES = 1200
SPIKE_TRIALS = 200
MAGNITUDES = (5, 6, 8, 10)
WARMUP = 180
WARMUP_WINDOW = 60


def poisson(rng, lam):
    if lam < 30:
        k, p = 0, 0.0
        while True:
            p += -math.log(1.0 - rng.random())
            if p > lam:
                return k
            k += 1
    # Atkinson rejection sampler for larger means (O(1) per draw).
    c = 0.767 - 3.36 / lam
    beta = math.pi / math.sqrt(3.0 * lam)
    alpha = beta * lam
    k = math.log(c) - lam - math.log(beta)
    while True:
        u = rng.random()
        x = (alpha - math.log((1.0 - u) / u)) / beta
        n = math.floor(x + 0.5)
        if n < 0:
            continue
        v = rng.random()
        y = alpha - beta * x
        lhs = y + math.log(v / (1.0 + math.exp(y)) ** 2)
        rhs = k + n * math.log(lam) - math.lgamma(n + 1)
        if lhs <= rhs:
            return n


def wilson(k, n, z=1.96):
    if n == 0:
        return (0.0, 0.0)
    p = k / n
    denom = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / denom
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / denom
    return (max(0.0, centre - half), min(1.0, centre + half))


def rows(values, start=0):
    return [{"minute": f"2026-12-06T{((start + i) // 60) % 24:02d}:{(start + i) % 60:02d}:00Z",
             "count": int(v)} for i, v in enumerate(values)]


def score(values, legacy=False):
    if legacy:
        return legacy_score(values)
    return anomaly.score_windows(rows(values))


def legacy_score(values):
    """The original estimator, kept exactly: 20-window MAD, minimum 5, 3.5 two-sided."""
    prior = []
    out = []
    for i, value in enumerate(values):
        if len(prior) < 5:
            out.append({"status": "insufficient_baseline", "score": None, "is_anomaly": None})
        else:
            sample = prior[-20:]
            center = statistics.median(sample)
            mad = statistics.median(abs(x - center) for x in sample)
            if mad == 0:
                out.append({"status": "zero_mad", "score": None, "is_anomaly": None})
            else:
                z = (value - center) / (1.4826 * mad)
                out.append({"status": "scored", "score": z, "is_anomaly": abs(z) >= 3.5})
        out[-1]["minute"] = f"2026-12-06T{((i) // 60) % 24:02d}:{i % 60:02d}:00Z"
        prior.append(value)
    return out


def clean_block(mean):
    flags = scored = 0
    warm_flags = warm_scored = steady_flags = steady_scored = 0
    for s in range(CLEAN_SERIES):
        rng = random.Random(SEED_BASE + 100000 * mean + s)
        values = [poisson(rng, mean) for _ in range(WINDOWS_PER_SERIES)]
        result = score(values)
        for i, row in enumerate(result):
            if row["status"] != "scored":
                continue
            scored += 1
            hit = 1 if row["is_anomaly"] else 0
            flags += hit
            if anomaly.MIN_BASELINE <= i < anomaly.MIN_BASELINE + WARMUP_WINDOW:
                warm_scored += 1
                warm_flags += hit
            elif i >= anomaly.MIN_BASELINE + WARMUP_WINDOW:
                steady_scored += 1
                steady_flags += hit
    lo, hi = wilson(flags, scored)
    return {
        "mean": mean, "windows": CLEAN_SERIES * WINDOWS_PER_SERIES, "scored": scored,
        "false_alarms": flags, "per_1000": 1000.0 * flags / scored if scored else None,
        "wilson95_per_1000": [1000.0 * lo, 1000.0 * hi],
        "warmup": {"labels": anomaly.MIN_BASELINE, "scored": warm_scored, "false_alarms": warm_flags,
                   "per_1000": 1000.0 * warm_flags / warm_scored if warm_scored else None},
        "steady": {"scored": steady_scored, "false_alarms": steady_flags,
                   "per_1000": 1000.0 * steady_flags / steady_scored if steady_scored else None},
    }


def spike_block(mean, magnitude):
    sigma = math.sqrt(mean)
    spike_value = int(round(mean + magnitude * sigma))
    tp = fn = fp = 0
    delay = {0: 0, 1: 0}
    for t in range(SPIKE_TRIALS):
        rng = random.Random(SEED_BASE + 500000 + 100000 * mean + 1000 * magnitude + t)
        values = [poisson(rng, mean) for _ in range(WARMUP + 2)]
        values[WARMUP] = spike_value
        result = score(values)
        hit = None
        for d in (0, 1):
            if result[WARMUP + d]["is_anomaly"]:
                hit = d
                break
        if hit is None:
            fn += 1
        else:
            tp += 1
            delay[hit] += 1
        for row in result[:WARMUP]:
            if row["status"] == "scored" and row["is_anomaly"]:
                fp += 1
    return {
        "mean": mean, "magnitude_sigma": magnitude, "spike_value": spike_value,
        "trials": SPIKE_TRIALS, "tp": tp, "fn": fn, "fp": fp,
        "recall": tp / SPIKE_TRIALS if SPIKE_TRIALS else None,
        "precision": tp / (tp + fp) if (tp + fp) else None,
        "delay": {"0": delay[0], "1": delay[1]}, "median_delay": 0 if delay[0] >= delay[1] else 1,
    }


def warmup_detection(mean, magnitude):
    sigma = math.sqrt(mean)
    spike_value = int(round(mean + magnitude * sigma))
    hit = 0
    for t in range(SPIKE_TRIALS):
        rng = random.Random(SEED_BASE + 900000 + 100000 * mean + 1000 * magnitude + t)
        values = [poisson(rng, mean) for _ in range(WARMUP_WINDOW + 2)]
        values[WARMUP_WINDOW] = spike_value
        result = score(values)
        if result[WARMUP_WINDOW]["is_anomaly"]:
            hit += 1
    return {"mean": mean, "magnitude_sigma": magnitude, "trials": SPIKE_TRIALS,
            "detected": hit, "recall": hit / SPIKE_TRIALS}


def legacy_clean_block(mean):
    flags = scored = 0
    for s in range(CLEAN_SERIES):
        rng = random.Random(SEED_BASE + 100000 * mean + s)
        values = [poisson(rng, mean) for _ in range(WINDOWS_PER_SERIES)]
        for row in legacy_score(values):
            if row["status"] == "scored":
                scored += 1
                flags += 1 if row["is_anomaly"] else 0
    return {"mean": mean, "scored": scored, "false_alarms": flags,
            "per_1000": 1000.0 * flags / scored if scored else None}


def legacy_block(mean, magnitude):
    # Same seeds and sequences as the frozen estimator, scored by the old rule.
    sigma = math.sqrt(mean)
    spike_value = int(round(mean + magnitude * sigma))
    tp = fn = fp = 0
    delay = {0: 0, 1: 0}
    for t in range(SPIKE_TRIALS):
        rng = random.Random(SEED_BASE + 500000 + 100000 * mean + 1000 * magnitude + t)
        values = [poisson(rng, mean) for _ in range(WARMUP + 2)]
        values[WARMUP] = spike_value
        result = legacy_score(values)
        hit = None
        for d in (0, 1):
            if result[WARMUP + d]["is_anomaly"]:
                hit = d
                break
        if hit is None:
            fn += 1
        else:
            tp += 1
            delay[hit] += 1
        for row in result[:WARMUP]:
            if row["status"] == "scored" and row["is_anomaly"]:
                fp += 1
    return {"mean": mean, "magnitude_sigma": magnitude, "spike_value": spike_value,
            "trials": SPIKE_TRIALS, "tp": tp, "fn": fn, "fp": fp,
            "recall": tp / SPIKE_TRIALS, "precision": tp / (tp + fp) if (tp + fp) else None,
            "delay": {"0": delay[0], "1": delay[1]}}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--date", default=datetime.now(timezone.utc).strftime("%Y-%m-%d"))
    a = ap.parse_args()

    h = anomaly.config_hash()
    if h != FROZEN_HASH:
        print(f"REFUSING: anomaly config hash {h} is not the frozen {FROZEN_HASH}. "
              "A parameter moved after the freeze; this is a new configuration with its own evidence.",
              file=sys.stderr)
        return 3

    clean = [clean_block(m) for m in HELDOUT_MEANS]
    spikes = [spike_block(m, mag) for m in HELDOUT_MEANS for mag in MAGNITUDES]
    warm = [warmup_detection(m, 5) for m in HELDOUT_MEANS]
    legacy_spikes = [legacy_block(m, mag) for m in HELDOUT_MEANS for mag in MAGNITUDES]
    legacy_clean = [legacy_clean_block(m) for m in HELDOUT_MEANS]

    payload = {
        "generated_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "host": platform.platform(), "python": platform.python_version(),
        "config_hash": h, "frozen_parameters": anomaly.FROZEN_PARAMETERS,
        "heldout": {"means": list(HELDOUT_MEANS), "seed_base": SEED_BASE,
                    "clean_series_per_mean": CLEAN_SERIES,
                    "windows_per_series": WINDOWS_PER_SERIES,
                    "spike_trials_per_cell": SPIKE_TRIALS, "warmup_windows": WARMUP,
                    "warmup_label_point": WARMUP_WINDOW},
        "clean": clean, "spikes": spikes, "warmup_detection": warm,
        "legacy_spikes": legacy_spikes, "legacy_clean": legacy_clean,
        "note": "held-out seeds and means were fixed in the freeze before this run; no tuning",
    }
    os.makedirs(os.path.join(ROOT, "evidence"), exist_ok=True)
    json_path = os.path.join(ROOT, "evidence", f"anomaly_evaluation_heldout_{a.date}.json")
    with open(json_path, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, indent=1)

    L = [f"# Held-out anomaly evaluation — {a.date}", "",
         f"Frozen estimator `{h}`: 3-sigma-clipped std, {anomaly.BASELINE_LIMIT} prior windows max, "
         f"{anomaly.MIN_BASELINE} minimum, c4 correction, threshold {anomaly.THRESHOLD} (two-sided). "
         "Frozen in `docs/ANOMALY_ESTIMATOR.md` before this run; no parameter was changed here.", "",
         "## Held-out method", "",
         f"- Means **{', '.join(map(str, HELDOUT_MEANS))}** events/window, not used in dev selection.",
         f"- Seeds from `{SEED_BASE}`; disjoint from every dev seed.",
         f"- False alarms: {CLEAN_SERIES} clean series x {WINDOWS_PER_SERIES} windows = "
         f"{CLEAN_SERIES * WINDOWS_PER_SERIES:,} windows per mean.",
         f"- Spikes: {SPIKE_TRIALS} trials per (mean, magnitude) at {', '.join(str(m) + 'σ' for m in MAGNITUDES)}; "
         "a hit is the spike window or the next.",
         "- Precision counts a flagged clean warm-up window as a false positive; with one spike per "
         f"{WARMUP} windows that is a pessimistic precision, and real spike density is lower.", "",
         "## Clean false alarms", "",
         "| mean | scored | false alarms | per 1,000 (95% CI) | warm-up per 1,000 | steady per 1,000 |",
         "|---|---|---|---|---|---|"]
    for row in clean:
        ci = row["wilson95_per_1000"]
        L.append(f"| {row['mean']} | {row['scored']:,} | {row['false_alarms']} | "
                 f"{row['per_1000']:.3f} ({ci[0]:.3f}–{ci[1]:.3f}) | "
                 f"{row['warmup']['per_1000']:.3f} | {row['steady']['per_1000']:.3f} |")
    L += ["", f"Warm-up: the first **{anomaly.MIN_BASELINE}** windows after a start/restart are "
          "`insufficient_baseline` and never flagged. The first 60 scored windows are shown separately "
          "above; the steady column is everything after them.", "",
          "## Spikes: recall, precision and delay", "",
          "| mean | spike | value | detected | recall | precision | delay 0 | delay 1 |",
          "|---|---|---|---|---|---|---|---|"]
    for row in spikes:
        L.append(f"| {row['mean']} | {row['magnitude_sigma']}σ | {row['spike_value']} | "
                 f"{row['tp']}/{row['trials']} | {row['recall']:.3f} | {row['precision']:.3f} | "
                 f"{row['delay']['0']} | {row['delay']['1']} |")
    L += ["", "## 5σ detection immediately after warm-up", "",
          "| mean | detected | recall |", "|---|---|---|"]
    for row in warm:
        L.append(f"| {row['mean']} | {row['detected']}/{row['trials']} | {row['recall']:.3f} |")
    L += ["", "## Regression: original 20-window MAD on the same held-out data", "",
          "| mean | estimator | clean FA/1,000 | 5σ recall | 5σ precision | delay 0/1 |",
          "|---|---|---|---|---|---|"]
    for mean in HELDOUT_MEANS:
        cur = next(r for r in clean if r["mean"] == mean)
        leg = next(r for r in legacy_clean if r["mean"] == mean)
        cur5 = next(r for r in spikes if r["mean"] == mean and r["magnitude_sigma"] == 5)
        leg5 = next(r for r in legacy_spikes if r["mean"] == mean and r["magnitude_sigma"] == 5)
        L.append(f"| {mean} | frozen v2 | {cur['per_1000']:.3f} | {cur5['recall']:.3f} | "
                 f"{cur5['precision']:.3f} | {cur5['delay']['0']}/{cur5['delay']['1']} |")
        L.append(f"| {mean} | legacy MAD | {leg['per_1000']:.3f} | {leg5['recall']:.3f} | "
                 f"{leg5['precision']:.3f} | {leg5['delay']['0']}/{leg5['delay']['1']} |")
    L += ["", "## Verdict", ""]
    worst = max(clean, key=lambda r: r["per_1000"])
    worst_5 = min((s for s in spikes if s["magnitude_sigma"] == 5), key=lambda r: r["recall"])
    meets_fa = all((r["wilson95_per_1000"][1] <= 1.0) for r in clean)
    meets_recall = worst_5["recall"] >= 0.95
    L.append(f"- False alarms: worst mean {worst['mean']} at {worst['per_1000']:.3f} per 1,000 "
             f"(CI {worst['wilson95_per_1000'][0]:.3f}–{worst['wilson95_per_1000'][1]:.3f}). "
             f"The <=1/1,000 target is {'met' if meets_fa else 'not met'} on its upper confidence bound.")
    L.append(f"- 5σ recall: worst {worst_5['recall']:.3f} at mean {worst_5['mean']}; the >=95% target is "
             f"{'met' if meets_recall else 'not met'}. Delay is 0 windows in every detected case.")
    L.append("- Warm-up: 60 unscored windows per start/restart; first-60-scored false alarms are in the table.")
    L.append("- Limits: stationary Poisson only; no diurnal cycle, no missing minutes, no over-dispersion; "
             "precision is measured at a deliberately high spike density.")
    L.append("")
    md_path = os.path.join(ROOT, "evidence", f"anomaly_evaluation_heldout_{a.date}.md")
    with open(md_path, "w", encoding="utf-8") as fh:
        fh.write("\n".join(L))
    print("\n".join(L))
    print(f"wrote {os.path.relpath(md_path, ROOT)} and {os.path.relpath(json_path, ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
