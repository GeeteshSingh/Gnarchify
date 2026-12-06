#!/usr/bin/env python3
"""Pre-registered held-out evaluation of anomaly candidate v3.

v3 was committed and frozen (`a098c344b3000014`) before this script ran. The
held-out data uses seed family 20261207 and means 50/500/1500, never used to
choose either version. v2, v3 and the original 20-window MAD are scored on the
same windows. No tuning after this run.

  python3 scripts/evaluate_anomaly_heldout_v3.py --date 2026-12-06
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
V2_HASH = "1c6a8834334bf7e0"
V3_HASH = "a098c344b3000014"
HELDOUT_MEANS = (50, 500, 1500)
SEED_BASE = 20261207
CLEAN_SERIES = 20
WINDOWS_PER_SERIES = 1200
SPIKE_TRIALS = 200
MAGNITUDES = (5, 6, 8, 10)
WARMUP = 300
WARMUP_WINDOW = 60


def poisson(rng, lam):
    if lam < 30:
        k, p = 0, 0.0
        while True:
            p += -math.log(1.0 - rng.random())
            if p > lam:
                return k
            k += 1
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


def rows(values):
    return [{"minute": f"2026-12-06T{(i // 60) % 24:02d}:{i % 60:02d}:00Z", "count": int(v)}
            for i, v in enumerate(values)]


def legacy_score(values):
    prior, out = [], []
    for i, value in enumerate(values):
        if len(prior) < 5:
            out.append({"status": "insufficient_baseline", "is_anomaly": None})
        else:
            sample = prior[-20:]
            center = statistics.median(sample)
            mad = statistics.median(abs(x - center) for x in sample)
            if mad == 0:
                out.append({"status": "zero_mad", "is_anomaly": None})
            else:
                out.append({"status": "scored",
                            "is_anomaly": abs((value - center) / (1.4826 * mad)) >= 3.5})
        prior.append(value)
    return out


SCORERS = {
    "v3": lambda values: anomaly.score_windows_v3(rows(values)),
    "v2": lambda values: anomaly.score_windows(rows(values)),
    "legacy": legacy_score,
}


def clean_all(mean):
    out = {name: {"flags": 0, "scored": 0, "warm_flags": 0, "warm_scored": 0,
                  "steady_flags": 0, "steady_scored": 0} for name in SCORERS}
    for s in range(CLEAN_SERIES):
        rng = random.Random(SEED_BASE + 100000 * mean + s)
        values = [poisson(rng, mean) for _ in range(WINDOWS_PER_SERIES)]
        for name, scorer in SCORERS.items():
            acc = out[name]
            for i, row in enumerate(scorer(values)):
                if row["status"] != "scored":
                    continue
                acc["scored"] += 1
                hit = 1 if row["is_anomaly"] else 0
                acc["flags"] += hit
                if 60 <= i < 60 + WARMUP_WINDOW:
                    acc["warm_scored"] += 1
                    acc["warm_flags"] += hit
                elif i >= 60 + WARMUP_WINDOW:
                    acc["steady_scored"] += 1
                    acc["steady_flags"] += hit
    result = {}
    for name, acc in out.items():
        lo, hi = wilson(acc["flags"], acc["scored"])
        result[name] = {
            "mean": mean, "scored": acc["scored"], "false_alarms": acc["flags"],
            "per_1000": 1000.0 * acc["flags"] / acc["scored"],
            "wilson95_per_1000": [1000.0 * lo, 1000.0 * hi],
            "warmup_per_1000": 1000.0 * acc["warm_flags"] / acc["warm_scored"] if acc["warm_scored"] else None,
            "steady_per_1000": 1000.0 * acc["steady_flags"] / acc["steady_scored"] if acc["steady_scored"] else None,
        }
    return result


def spike_all(mean, magnitude):
    sigma = math.sqrt(mean)
    spike_value = int(round(mean + magnitude * sigma))
    out = {name: {"tp": 0, "fn": 0, "fp": 0, "delay": {0: 0, 1: 0}} for name in SCORERS}
    for t in range(SPIKE_TRIALS):
        rng = random.Random(SEED_BASE + 500000 + 100000 * mean + 1000 * magnitude + t)
        values = [poisson(rng, mean) for _ in range(WARMUP + 2)]
        values[WARMUP] = spike_value
        for name, scorer in SCORERS.items():
            acc = out[name]
            result = scorer(values)
            hit = None
            for d in (0, 1):
                if result[WARMUP + d]["is_anomaly"]:
                    hit = d
                    break
            if hit is None:
                acc["fn"] += 1
            else:
                acc["tp"] += 1
                acc["delay"][hit] += 1
            for row in result[:WARMUP]:
                if row["status"] == "scored" and row["is_anomaly"]:
                    acc["fp"] += 1
    for name, acc in out.items():
        acc.update({"mean": mean, "magnitude_sigma": magnitude, "spike_value": spike_value,
                    "trials": SPIKE_TRIALS,
                    "recall": acc["tp"] / SPIKE_TRIALS,
                    "precision": acc["tp"] / (acc["tp"] + acc["fp"]) if (acc["tp"] + acc["fp"]) else None})
    return out


def warmup_detection(mean, name):
    spike_value = int(round(mean + 5 * math.sqrt(mean)))
    hit = 0
    for t in range(SPIKE_TRIALS):
        rng = random.Random(SEED_BASE + 900000 + 100000 * mean + t)
        values = [poisson(rng, mean) for _ in range(WARMUP_WINDOW + 2)]
        values[WARMUP_WINDOW] = spike_value
        if SCORERS[name](values)[WARMUP_WINDOW]["is_anomaly"]:
            hit += 1
    return hit / SPIKE_TRIALS


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--date", default=datetime.now(timezone.utc).strftime("%Y-%m-%d"))
    a = ap.parse_args()
    if anomaly.config_hash() != V2_HASH or anomaly.config_hash_v3() != V3_HASH:
        print("REFUSING: a frozen anomaly configuration moved.", file=sys.stderr)
        return 3

    clean = {m: clean_all(m) for m in HELDOUT_MEANS}
    spikes = {(m, mag): spike_all(m, mag) for m in HELDOUT_MEANS for mag in MAGNITUDES}
    warm = {name: {m: warmup_detection(m, name) for m in HELDOUT_MEANS} for name in ("v2", "v3")}

    v3_fa_ok = all(clean[m]["v3"]["wilson95_per_1000"][1] <= 1.0 for m in HELDOUT_MEANS)
    v3_recall_ok = all(spikes[(m, 5)]["v3"]["recall"] == 1.0 for m in HELDOUT_MEANS)
    v3_delay_ok = all(spikes[(m, mag)]["v3"]["delay"][1] == 0
                      for m in HELDOUT_MEANS for mag in MAGNITUDES)
    accepted = v3_fa_ok and v3_recall_ok and v3_delay_ok

    payload = {
        "generated_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "host": platform.platform(), "python": platform.python_version(),
        "v2_hash": anomaly.config_hash(), "v3_hash": anomaly.config_hash_v3(),
        "heldout": {"seed_family": SEED_BASE, "means": list(HELDOUT_MEANS),
                    "clean_windows_per_mean": CLEAN_SERIES * WINDOWS_PER_SERIES,
                    "spike_trials_per_cell": SPIKE_TRIALS},
        "clean": {str(m): clean[m] for m in HELDOUT_MEANS},
        "spikes": {f"{m}-{mag}": spikes[(m, mag)] for m in HELDOUT_MEANS for mag in MAGNITUDES},
        "warmup_detection": warm,
        "v3_accepted": accepted,
        "acceptance": {"far_upper_ci_le_1": v3_fa_ok, "recall_100": v3_recall_ok,
                       "delay_zero": v3_delay_ok},
        "note": "pre-registered; no tuning after this result",
    }
    os.makedirs(os.path.join(ROOT, "evidence"), exist_ok=True)
    json_path = os.path.join(ROOT, "evidence", f"anomaly_evaluation_heldout_v3_{a.date}.json")
    with open(json_path, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, indent=1)

    L = [f"# Pre-registered v3 held-out evaluation — {a.date}", "",
         f"v2 `{V2_HASH}` (shipped) vs v3 `{V3_HASH}` (candidate: 240-window max) vs legacy "
         "20-window MAD, scored on the same held-out windows.", "",
         f"Seed family **{SEED_BASE}**, means **50 / 500 / 1500** — never used to choose v2 or v3. "
         "No tuning after this run.", "",
         "## Clean false alarms and 5σ behaviour", "",
         "| mean | estimator | FA / 1,000 (95% CI) | warm-up / 1,000 | steady / 1,000 | 5σ recall | 5σ precision | delay 0/1 |",
         "|---|---|---|---|---|---|---|---|"]
    for m in HELDOUT_MEANS:
        for name in ("v3", "v2", "legacy"):
            row = clean[m][name]
            s5 = spikes[(m, 5)][name]
            ci = row["wilson95_per_1000"]
            d0 = s5["delay"].get(0, s5["delay"].get("0", 0))
            d1 = s5["delay"].get(1, s5["delay"].get("1", 0))
            L.append(f"| {m} | {name} | {row['per_1000']:.3f} ({ci[0]:.3f}–{ci[1]:.3f}) | "
                     f"{row['warmup_per_1000']:.3f} | {row['steady_per_1000']:.3f} | "
                     f"{s5['recall']:.3f} | {s5['precision']:.3f} | {d0}/{d1} |")
    L += ["", "## All spike magnitudes for v3", "",
          "| mean | spike | detected | recall | precision |", "|---|---|---|---|---|"]
    for m in HELDOUT_MEANS:
        for mag in MAGNITUDES:
            row = spikes[(m, mag)]["v3"]
            L.append(f"| {m} | {mag}σ | {row['tp']}/{row['trials']} | {row['recall']:.3f} | "
                     f"{row['precision']:.3f} |")
    L += ["", "## Warm-up", "",
          "First 60 windows after a start/restart are unscored for both versions. "
          "5σ detection immediately after warm-up: " +
          "; ".join(f"{name} " + ", ".join(f"{m}: {warm[name][m]:.3f}" for m in HELDOUT_MEANS)
                    for name in ("v2", "v3")) + ".", "",
          "## Verdict", ""]
    L.append(f"- v3 FAR upper bound <= 1.0 at every mean: **{'yes' if v3_fa_ok else 'no'}**.")
    L.append(f"- v3 +5σ recall 100% at every mean: **{'yes' if v3_recall_ok else 'no'}**.")
    L.append(f"- v3 detection delay 0: **{'yes' if v3_delay_ok else 'no'}**.")
    L.append(f"- **v3 {'accepted and AC-V1-10 becomes met' if accepted else 'rejected; v2 stays the shipped default and AC-V1-10 remains not met'}**.")
    L.append("- No further tuning after this result. Limits: stationary Poisson only; precision at a "
             "deliberately high spike density.")
    L.append("")
    md_path = os.path.join(ROOT, "evidence", f"anomaly_evaluation_heldout_v3_{a.date}.md")
    with open(md_path, "w", encoding="utf-8") as fh:
        fh.write("\n".join(L))
    print("\n".join(L))
    print(f"wrote {os.path.relpath(md_path, ROOT)} and {os.path.relpath(json_path, ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
