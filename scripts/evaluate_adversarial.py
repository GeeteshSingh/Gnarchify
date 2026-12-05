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
from livelens.eval.runner import config_hash, evaluate, failures           # noqa: E402

FROZEN_HASH = "b8fb072880a5cc1c"
TICK_S, K = 5.0, 3
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))


def fmt(x, d=3):
    return "n/a" if x is None else f"{x:.{d}f}"


def sha256_file(path: str) -> str:
    with open(path, "rb") as fh:
        return hashlib.sha256(fh.read()).hexdigest()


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

    L += ["## Runtime behaviour change", "",
          "| fixture | from | to | label committed after change | delay s | events after change |",
          "|---|---|---|---|---|---|"]
    for c in res["change_delays"]:
        after = next((s["committed"] for s in res["samples"]
                      if s["name"] == c["name"] and s["stage"] == "after_change"), "n/a")
        L.append(f"| {c['name']} | {c['from']} | {c['to']} | {after} | {fmt(c['delay_s'], 1)} | "
                 f"{fmt(c['events_after_change'], 0)} |")
    L += ["", f"Excess label flaps per fixture: mean {res['excess_flaps']['mean']:.3f}, "
          f"max {res['excess_flaps']['max']}.", ""]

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
