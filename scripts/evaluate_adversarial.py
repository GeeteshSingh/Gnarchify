#!/usr/bin/env python3
"""Evaluate the FROZEN workload detector against the adversarial fixture suite.

No threshold is touched here and no calibrator is fitted: the fixtures are scored
once, with the frozen config, and the raw confidence is reported as the
uncalibrated heuristic score it is.

  python3 scripts/evaluate_adversarial.py
  python3 scripts/evaluate_adversarial.py --fixtures tests/fixtures/adversarial/adversarial_fixtures.json
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import platform
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone
from typing import Dict, List, Optional

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from livelens.detect.calibration import ece, reliability                    # noqa: E402
from livelens.detect.workload import LABELS, UNKNOWN, DetectorConfig        # noqa: E402
from livelens.eval import metrics                                          # noqa: E402
from livelens.eval.adversarial import DEFAULT_PATH, load                   # noqa: E402
from livelens.eval.runner import config_hash, evaluate, failures, run_trace  # noqa: E402

FROZEN_HASH = "b8fb072880a5cc1c"
TICK_S, K = 5.0, 3
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))


def fmt(x, d=3):
    return "n/a" if x is None else f"{x:.{d}f}"


def sha256_file(path: str) -> str:
    with open(path, "rb") as fh:
        return hashlib.sha256(fh.read()).hexdigest()


def _final(trace, cfg, tick_s=TICK_S, k=K) -> str:
    return run_trace(trace, cfg, None, tick_s, k)["series"][-1][2]


def perturbations(trace) -> Dict[str, List[float]]:
    """Small perturbations that do not change what the source is doing."""
    arr = list(trace.arrivals)
    n = len(arr)
    out: Dict[str, List[float]] = {}
    if n >= 10:
        i = n // 2
        out["drop_one_interior"] = arr[:i] + arr[i + 1:]
        gaps = sorted(b - a for a, b in zip(arr, arr[1:]) if b > a)
        mg = gaps[len(gaps) // 2] if gaps else 0.0
        shifted = list(arr)
        j = n // 3
        shifted[j] = max(arr[j - 1] if j else arr[j], shifted[j] - 0.2 * mg)
        if shifted[j] < arr[j]:
            out["shift_one_earlier"] = shifted
        dup = arr[:i] + [arr[i] + 1e-3] + arr[i:]
        if all(b >= a for a, b in zip(dup, dup[1:])) and dup[-1] <= trace.eval_time:
            out["duplicate_one"] = dup
        keep = [x for idx, x in enumerate(arr) if idx % 100 != 50]
        if len(keep) < n:
            out["drop_one_percent"] = keep
    return out


def stability(suite, cfg) -> dict:
    rows, changed, tested = [], 0, 0
    for t in suite.traces:
        base = _final(t, cfg)
        flips = {}
        for name, arr in perturbations(t).items():
            variant = type(t)(**{**t.__dict__, "arrivals": arr})
            got = _final(variant, cfg)
            tested += 1
            if got != base:
                flips[name] = got
                changed += 1
        if flips:
            rows.append({"name": t.name, "base": base, "flips": flips})
    return {"tested": tested, "changed": changed, "rate": changed / tested if tested else None,
            "rows": rows,
            "note": ("Each perturbation removes, duplicates or nudges a small number of arrivals; it does "
                     "not change which kind of process produced the stream, so a label change here is "
                     "label instability, not a relabelling.")}


MARGIN_FIELDS = {
    "periodic_cv_max": "max", "duty_max": "max", "separation_min": "min",
    "min_bursts": "min", "min_median_burst_size": "min", "micro_max_period_s": "max",
    "stream_max_mean_gap_s": "max", "idle_min_s": "min", "min_events": "min",
    "burst_gap_factor": "min",
}
MARGIN_STEPS = [0.6, 0.7, 0.8, 0.9, 0.95, 1.05, 1.1, 1.25, 1.4, 1.6]


def margin_audit(suite, cfg) -> dict:
    """Smallest relative threshold change that flips each fixture's final label.

    This measures how close the fixtures sit to the detector's decision boundaries.
    No threshold is changed and none is proposed; the frozen config is what scores.
    """
    rows = []
    for t in suite.traces:
        base = _final(t, cfg)
        worst = None
        for field, _ in MARGIN_FIELDS.items():
            cur = getattr(cfg, field)
            for m in MARGIN_STEPS:
                if m == 1.0:
                    continue
                val = cur * m
                if field in ("min_bursts", "min_events"):
                    val = max(2, int(round(val)))
                if val <= 0:
                    continue
                got = _final(t, DetectorConfig(**{**cfg.__dict__, field: val}))
                if got != base:
                    dist = abs(m - 1.0)
                    if worst is None or dist < worst["distance"]:
                        worst = {"distance": dist, "field": field, "multiplier": m, "to": got}
                    break
        rows.append({"name": t.name, "base": base, "closest": worst})
    dists = sorted(r["closest"]["distance"] for r in rows if r["closest"])
    within = lambda q: sum(1 for d in dists if d <= q)
    return {
        "grid_multipliers": MARGIN_STEPS,
        "fields": list(MARGIN_FIELDS),
        "n_flipped_within_10pct": within(0.10),
        "n_flipped_within_25pct": within(0.25),
        "n_never_flipped": sum(1 for r in rows if not r["closest"]),
        "median_closest_distance": dists[len(dists) // 2] if dists else None,
        "rows": rows,
        "note": ("A larger closest-distance means the fixture sits further inside its region, so it says "
                 "little about the boundary. Nothing here changes or proposes a threshold."),
    }


def category_rows(samples: List[dict]) -> List[dict]:
    g: Dict[str, List[dict]] = defaultdict(list)
    for s in samples:
        g[s["category"]].append(s)
    rows = []
    for cat in sorted(g):
        xs = g[cat]
        n = len(xs)
        definite = [s for s in xs if s["expected"] != UNKNOWN]
        rows.append({
            "category": cat,
            "n": n,
            "strict_ok": sum(s["strict_ok"] for s in xs),
            "lenient_ok": sum(s["lenient_ok"] for s in xs),
            "unknown_rate": sum(s["committed"] == UNKNOWN for s in xs) / n,
            "abstain_on_definite": (sum(s["committed"] == UNKNOWN for s in definite) / len(definite)
                                    if definite else None),
            "expected_mix": dict(sorted(Counter(s["expected"] for s in xs).items())),
            "committed_mix": dict(sorted(Counter(s["committed"] for s in xs).items())),
            "wrong": [{"name": s["name"], "expected": s["expected"], "committed": s["committed"],
                       "reason": s["reason"]} for s in xs if not s["strict_ok"]],
        })
    return rows


def confusion_pairs(samples: List[dict]) -> Dict[str, List[str]]:
    out: Dict[str, List[str]] = {}
    for s in samples:
        if not s["strict_ok"]:
            out.setdefault(f"{s['expected']} -> {s['committed']}", []).append(s["name"])
    return {k: sorted(v) for k, v in sorted(out.items())}


def confidence_rows(samples: List[dict]) -> dict:
    def stats(xs):
        if not xs:
            return {"n": 0, "mean": None, "min": None, "max": None}
        c = [s["raw_conf"] for s in xs]
        return {"n": len(c), "mean": sum(c) / len(c), "min": min(c), "max": max(c)}
    by_label = {lab: stats([s for s in samples if s["committed"] == lab]) for lab in LABELS}
    return {
        "note": ("raw_confidence is an uncalibrated heuristic margin in [0,1], not a probability. "
                 "No calibrator was fitted on these results; fitting one here would be in-sample "
                 "and would demonstrate nothing."),
        "correct": stats([s for s in samples if s["decision_ok"]]),
        "incorrect": stats([s for s in samples if not s["decision_ok"]]),
        "by_committed_label": by_label,
    }


def flap_detail(suite, cfg) -> List[list]:
    out = []
    for t in suite.traces:
        ser = run_trace(t, cfg, None, TICK_S, K)["series"]
        seq = [(int(a[0]), a[2], b[2]) for a, b in zip(ser, ser[1:]) if a[2] != b[2]]
        extra = max(0, len(seq) - (2 if t.change_at is not None else 0 if t.expected == UNKNOWN else 1))
        if extra:
            out.append([t.name, extra, [f"{a}s {b}->{c}" for a, b, c in seq]])
    return out


def markdown(suite, res, cfg_hash, out: dict) -> str:
    L: List[str] = []
    L += ["# Detector adversarial round", "",
          f"- Generated (UTC): {out['generated_utc']}",
          f"- Frozen detector config hash: `{cfg_hash}` (tick {TICK_S}s, confirm_ticks {K}); "
          f"hash unchanged, no threshold edited",
          f"- Fixture suite: `{os.path.relpath(suite.path, ROOT)}` sha256 `{suite.sha256}`",
          f"- Fixture author: {suite.author} (not the detector author)",
          f"- Generator: `{suite.producer.get('script')}` sha256 `{suite.producer.get('sha256')}`",
          f"- Labelling rule: version {suite.rule_version} (`docs/DETECTOR_LABELLING_RULE.md`), "
          f"sha256 `{out['rule_sha256']}`",
          f"- Calibrator: **none applied, none fitted here**",
          f"- Host: {out['host']} | Python {out['python']} | CPUs {out['cpus']}",
          f"- Fixtures {res['n_traces']} | scored samples {res['n_samples']} | "
          f"events {res['events_total']} | wall {res['wall_s']:.1f}s", "",
          "## Headline", "",
          f"- Strict accuracy {res['accuracy_strict']:.3f} ({sum(s['strict_ok'] for s in res['samples'])}/"
          f"{res['n_samples']} samples); lenient {res['accuracy_lenient']:.3f}.",
          f"- UNKNOWN committed on {sum(s['committed'] == UNKNOWN for s in res['samples'])}/"
          f"{res['n_samples']} samples "
          f"({sum(s['committed'] == UNKNOWN for s in res['samples']) / res['n_samples']:.3f}), of which "
          f"{sum(s['committed'] == UNKNOWN and s['expected'] == UNKNOWN for s in res['samples'])} were the "
          f"honest answer and "
          f"{sum(s['committed'] == UNKNOWN and s['expected'] != UNKNOWN for s in res['samples'])} were abstentions.",
          f"- Confidence is an uncalibrated heuristic score; no reliability claim is made.", ""]

    L += ["## Per category", "",
          "| category | n | strict | lenient | UNKNOWN rate | abstain on definite | expected mix | committed mix |",
          "|---|---|---|---|---|---|---|---|"]
    for r in out["by_category"]:
        mix = ", ".join(f"{k}:{v}" for k, v in r["expected_mix"].items())
        cmix = ", ".join(f"{k}:{v}" for k, v in r["committed_mix"].items())
        abst = "n/a" if r["abstain_on_definite"] is None else f"{r['abstain_on_definite']:.2f}"
        L.append(f"| {r['category']} | {r['n']} | {r['strict_ok']} | {r['lenient_ok']} | "
                 f"{r['unknown_rate']:.2f} | {abst} | {mix} | {cmix} |")
    L.append("")

    L += ["## Confusion matrix (expected rows, committed columns, final sample of each fixture)", "",
          "| expected \\ committed | " + " | ".join(LABELS) + " |",
          "|---|" + "---|" * len(LABELS)]
    for e in LABELS:
        L.append(f"| {e} | " + " | ".join(str(res["confusion"][e][p]) for p in LABELS) + " |")
    L += ["", "## Per class", "",
          "| class | precision | recall | support |", "|---|---|---|---|"]
    for c in LABELS:
        v = res["per_class"][c]
        L.append(f"| {c} | {fmt(v['precision'])} | {fmt(v['recall'])} | {int(v['support'])} |")

    L += ["", "## Confusions (expected -> committed)", ""]
    if out["confusions"]:
        L += ["| confusion | fixtures |", "|---|---|"]
        L += [f"| {k} | {', '.join(v)} |" for k, v in out["confusions"].items()]
    else:
        L.append("None.")

    L += ["", "## Raw confidence (uncalibrated heuristic score, not a probability)", "",
          f"{out['confidence']['note']}", "",
          "| group | n | mean | min | max |", "|---|---|---|---|---|"]
    for name, key in (("all correct", "correct"), ("all incorrect", "incorrect")):
        v = out["confidence"][key]
        L.append(f"| {name} | {v['n']} | {fmt(v['mean'])} | {fmt(v['min'])} | {fmt(v['max'])} |")
    for lab in LABELS:
        v = out["confidence"]["by_committed_label"][lab]
        L.append(f"| committed {lab} | {v['n']} | {fmt(v['mean'])} | {fmt(v['min'])} | {fmt(v['max'])} |")

    L += ["", "### Reliability table — shown to expose disagreement, NOT used to fit anything", "",
          "| bin | n | mean score | accuracy |", "|---|---|---|---|"]
    for r in res["reliability_raw"]:
        L.append(f"| {r['bin_lo']:.1f}-{r['bin_hi']:.1f} | {int(r['n'])} | "
                 f"{r['mean_confidence']:.3f} | {r['accuracy']:.3f} |")
    L += ["", f"Raw score vs outcome gap (ECE-style) {res['ece_raw']:.3f}. This is a measurement of "
          f"miscalibration, not a calibration, and no calibrator is fitted on it.", ""]

    st = out["stability"]
    L += ["## Label stability under small perturbations", "",
          f"{st['note']}", "",
          f"{st['changed']}/{st['tested']} single perturbations changed the final label "
          f"(rate {fmt(st['rate'])}).", ""]
    if st["rows"]:
        L += ["| fixture | base label | perturbation -> label |", "|---|---|---|"]
        for r in st["rows"]:
            flips = ", ".join(f"{k} -> {v}" for k, v in r["flips"].items())
            L.append(f"| {r['name']} | {r['base']} | {flips} |")
    else:
        L.append("No perturbation changed a final label.")

    cfg_for_margins = DetectorConfig()
    ma = out["margin_audit"]
    if ma.get("skipped"):
        L += ["", "## Decision-boundary margin audit", "", "Skipped (--no-margin).", ""]
        ma = {"note": "", "n_flipped_within_10pct": 0, "n_flipped_within_25pct": 0,
              "n_never_flipped": 0, "median_closest_distance": None, "rows": []}
    L += ["", "## Decision-boundary margin audit", "",
          f"{ma['note']}", "",
          f"- Fixtures whose label flips within a 10% threshold change: {ma['n_flipped_within_10pct']}/{len(suite.traces)}",
          f"- Within 25%: {ma['n_flipped_within_25pct']}/{len(suite.traces)}; "
          f"never flipped on the grid: {ma['n_never_flipped']}/{len(suite.traces)}",
          f"- Median closest flip distance: {fmt(ma['median_closest_distance'])}", "",
          "| fixture | label | nearest threshold | threshold change that flips it | flips to |",
          "|---|---|---|---|---|"]
    for r in ma["rows"]:
        c = r["closest"]
        if c:
            L.append(f"| {r['name']} | {r['base']} | {c['field']} | "
                     f"{getattr(cfg_for_margins, c['field']):g} -> {getattr(cfg_for_margins, c['field']) * c['multiplier']:g} | {c['to']} |")
        else:
            L.append(f"| {r['name']} | {r['base']} | none on the grid | unchanged (+-40%) | - |")

    L += ["", "## Runtime behaviour change", "",
          "| fixture | from | to | label committed after change | delay s | events after change |",
          "|---|---|---|---|---|---|"]
    for c in res["change_delays"]:
        after = next((s["committed"] for s in res["samples"]
                      if s["name"] == c["name"] and s["stage"] == "after_change"), "n/a")
        L.append(f"| {c['name']} | {c['from']} | {c['to']} | {after} | {fmt(c['delay_s'], 1)} | "
                 f"{fmt(c['events_after_change'], 0)} |")
    L += ["", f"Excess label flaps per fixture: mean {res['excess_flaps']['mean']:.3f}, "
          f"max {res['excess_flaps']['max']}.", ""]
    if out["flaps"]:
        L += ["| fixture | excess label changes | label changes (time s: from -> to) |", "|---|---|---|"]
        for name, n, seq in out["flaps"]:
            L.append(f"| {name} | {n} | {'; '.join(seq)} |")
        L.append("")

    bad = failures(res)
    L += [f"## Every strict failure ({len(bad)})", ""]
    if bad:
        L += ["| fixture | category | stage | expected | committed | decision | reason |",
              "|---|---|---|---|---|---|---|"]
        L += [f"| {s['name']} | {s['category']} | {s['stage']} | {s['expected']} | {s['committed']} | "
              f"{s['decision']} | {s['reason']} |" for s in bad]
    else:
        L.append("None.")
    L.append("")
    return "\n".join(L)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--fixtures", default=str(DEFAULT_PATH))
    ap.add_argument("--date", default=datetime.now(timezone.utc).strftime("%Y-%m-%d"))
    ap.add_argument("--no-margin", action="store_true", help="skip the boundary margin audit (slow)")
    a = ap.parse_args()

    cfg = DetectorConfig()
    h = config_hash(cfg, TICK_S, K)
    if h != FROZEN_HASH:
        print(f"REFUSING: config hash {h} is not the frozen {FROZEN_HASH}. "
              f"The freeze requires a new dev-run log entry, a regenerated held-out suite and its own "
              f"evidence file before any threshold change is evaluated.")
        return 3

    suite = load(a.fixtures)

    res = evaluate(suite.traces, cfg, None, TICK_S, K)
    out = {
        "generated_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "config_hash": h, "tick_s": TICK_S, "confirm_ticks": K,
        "fixture_path": os.path.relpath(suite.path, ROOT), "fixture_sha256": suite.sha256,
        "fixture_author": suite.author, "producer": suite.producer,
        "rule_version": suite.rule_version,
        "rule_sha256": sha256_file(os.path.join(ROOT, "docs", "DETECTOR_LABELLING_RULE.md")),
        "host": platform.platform(), "python": platform.python_version(), "cpus": os.cpu_count(),
        "by_category": category_rows(res["samples"]),
        "confusions": confusion_pairs(res["samples"]),
        "confidence": confidence_rows(res["samples"]),
        "calibrator": "none fitted, none applied",
        "fixture_digests": {t.name: t.digest() for t in suite.traces},
        "samples": res["samples"],
        "change_delays": res["change_delays"],
        "stability": stability(suite, cfg),
        "flaps": flap_detail(suite, cfg),
        "margin_audit": ({"skipped": True} if a.no_margin else margin_audit(suite, cfg)),
    }
    md = markdown(suite, res, h, out)
    ev = os.path.join(ROOT, "evidence")
    os.makedirs(ev, exist_ok=True)
    md_path = os.path.join(ev, f"detector_adversarial_{a.date}.md")
    json_path = os.path.join(ev, f"detector_adversarial_{a.date}.json")
    with open(md_path, "w") as fh:
        fh.write(md)
    payload = {k: v for k, v in res.items() if k != "pairs_raw"}
    payload.update({k: v for k, v in out.items() if k != "samples"})
    with open(json_path, "w") as fh:
        json.dump(payload, fh, indent=1, default=str)
    print(md)
    print(f"wrote {os.path.relpath(md_path, ROOT)} and {os.path.relpath(json_path, ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
