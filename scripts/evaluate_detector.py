#!/usr/bin/env python3
"""Evaluate the workload detector.

  dev      : tune thresholds here; also fits the isotonic calibrator (saved).
  heldout  : frozen config + saved calibrator only. Every run is logged to
             evidence/heldout_runs.log so repeated peeking is visible.
"""
from __future__ import annotations

import argparse, json, os, platform, sys, time
from datetime import datetime, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from livelens.detect.calibration import IsotonicCalibrator           # noqa: E402
from livelens.detect.workload import DetectorConfig, LABELS          # noqa: E402
from livelens.eval.fixtures import build_suite                       # noqa: E402
from livelens.eval.runner import config_hash, evaluate, failures     # noqa: E402

EVID = os.path.join(os.path.dirname(__file__), "..", "evidence")
TICK_S, K = 5.0, 3


def fmt(x, d=3):
    return "n/a" if x is None else f"{x:.{d}f}"


def markdown(split, res, cfg_hash, calibrated) -> str:
    L = [f"# Detector evaluation: {split}", "",
         f"- Generated (UTC): {datetime.now(timezone.utc).isoformat(timespec='seconds')}",
         f"- Config hash: `{cfg_hash}` (tick {TICK_S}s, confirm_ticks {K})",
         f"- Calibrator applied: {calibrated}",
         f"- Host: {platform.platform()} | Python {platform.python_version()} | CPUs {os.cpu_count()}",
         f"- Traces: {res['n_traces']} | scored samples: {res['n_samples']} | events replayed: {res['events_total']}",
         f"- Ground truth: synthetic, by construction (see fixtures.py). Not a claim about real feeds.", "",
         f"**Strict accuracy {res['accuracy_strict']:.3f}** (committed label == expected) | "
         f"**lenient accuracy {res['accuracy_lenient']:.3f}** (committed label in acceptable set)", "",
         "## Confusion matrix (rows expected, columns predicted)", "",
         "| expected \\ predicted | " + " | ".join(LABELS) + " |", "|---|" + "---|" * len(LABELS)]
    for e in LABELS:
        L.append(f"| **{e}** | " + " | ".join(str(res["confusion"][e][p]) for p in LABELS) + " |")
    L += ["", "## Per-class precision / recall", "", "| class | precision | recall | F1 | support |", "|---|---|---|---|---|"]
    for c in LABELS:
        m = res["per_class"][c]
        L.append(f"| {c} | {fmt(m['precision'])} | {fmt(m['recall'])} | {fmt(m['f1'])} | {int(m['support'])} |")
    L += ["", "## By category", "", "| category | n | strict ok | lenient ok | wrong outputs |", "|---|---|---|---|---|"]
    for r in res["by_category"]:
        L.append(f"| {r['category']} | {r['n']} | {r['strict_ok']} | {r['lenient_ok']} | {', '.join(r['wrong_outputs']) or '-'} |")
    L += ["", "## Classification latency (data time until the correct label is committed and stays)", "",
          "| class | n | median s | p90 s | max s | median events | p90 events |", "|---|---|---|---|---|---|---|"]
    for c, v in res["latency_s"].items():
        e = res["latency_events"][c]
        L.append(f"| {c} | {int(v['n'])} | {fmt(v['median'],1)} | {fmt(v['p90'],1)} | {fmt(v['max'],1)} | {fmt(e['median'],0)} | {fmt(e['p90'],0)} |")
    L += ["", f"Excess label flaps per trace: mean {res['excess_flaps']['mean']:.3f}, max {res['excess_flaps']['max']}", "",
          "## Runtime behaviour change", "", "| trace | from | to | delay s | events after change |", "|---|---|---|---|---|"]
    for c in res["change_delays"]:
        L.append(f"| {c['name']} | {c['from']} | {c['to']} | {fmt(c['delay_s'],1)} | {c['events_after_change']} |")
    L += ["", "## Confidence calibration (ECE, 10 equal-width bins)", "", f"- ECE raw confidence: {res['ece_raw']:.3f}"]
    if "ece_calibrated" in res:
        L.append(f"- ECE after isotonic calibration (fitted on dev): {res['ece_calibrated']:.3f}")
    L += ["", "| bin | n | mean conf (raw) | accuracy |", "|---|---|---|---|"]
    for r in res["reliability_raw"]:
        L.append(f"| {r['bin_lo']:.1f}-{r['bin_hi']:.1f} | {int(r['n'])} | {r['mean_confidence']:.3f} | {r['accuracy']:.3f} |")
    bad = failures(res)
    L += ["", f"## Strict failures ({len(bad)})", ""]
    if bad:
        L += ["| trace | stage | expected | committed | reason |", "|---|---|---|---|---|"]
        L += [f"| {s['name']} | {s['stage']} | {s['expected']} | {s['committed']} | {s['reason']} |" for s in bad]
    else:
        L.append("None.")
    return "\n".join(L) + "\n"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--split", choices=["dev", "heldout"], required=True)
    ap.add_argument("--quiet", action="store_true")
    a = ap.parse_args()
    cfg = DetectorConfig()
    h = config_hash(cfg, TICK_S, K)
    os.makedirs(EVID, exist_ok=True)
    cal_path = os.path.join(EVID, "calibrator.json")
    calibrator = None
    if a.split == "heldout":
        if not os.path.exists(cal_path):
            print("Run --split dev first (calibrator missing)."); return 2
        calibrator = IsotonicCalibrator.from_dict(json.load(open(cal_path)))
        with open(os.path.join(EVID, "heldout_runs.log"), "a") as fh:
            fh.write(f"{datetime.now(timezone.utc).isoformat(timespec='seconds')} config={h}\n")
    traces = build_suite(a.split)
    res = evaluate(traces, cfg, calibrator, TICK_S, K)
    if a.split == "dev":
        with open(os.path.join(EVID, "dev_runs.log"), "a") as fh:
            fh.write(f"{datetime.now(timezone.utc).isoformat(timespec='seconds')} config={h} "
                     f"strict={res['accuracy_strict']:.3f} lenient={res['accuracy_lenient']:.3f}\n")
        cal = IsotonicCalibrator.fit(res["pairs_raw"])
        json.dump({**cal.to_dict(), "config_hash": h, "fitted_on": "dev"}, open(cal_path, "w"), indent=1)
        res = evaluate(traces, cfg, cal, TICK_S, K)  # re-score ECE with calibrator (dev, in-sample)
        calibrated = "isotonic (in-sample on dev)"
    else:
        calibrated = "isotonic fitted on dev"
    md = markdown(a.split, res, h, calibrated)
    open(os.path.join(EVID, f"detector_eval_{a.split}.md"), "w").write(md)
    slim = {k: v for k, v in res.items() if k not in ("pairs_raw",)}
    json.dump(slim, open(os.path.join(EVID, f"detector_eval_{a.split}.json"), "w"), indent=1, default=str)
    if not a.quiet:
        print(md)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
