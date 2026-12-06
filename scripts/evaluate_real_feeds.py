#!/usr/bin/env python3
"""Score the FROZEN workload detector against real captured arrival timestamps.

The labels are human labels written from docs/DETECTOR_LABELLING_RULE.md and
committed before this script was run. Nothing here fits a calibrator, tunes a
threshold or changes the detector: it reads captures, slices the labelled
windows, replays each window through the same harness the synthetic suites use,
and reports the final committed label beside the uncalibrated heuristic score.

  python3 scripts/evaluate_real_feeds.py --date 2026-12-06

Exit codes: 0 wrote evidence, 3 frozen config hash moved, 4 label/capture
integrity failure.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import platform
import sys
from datetime import datetime, timezone
from typing import Any, Dict, List

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from livelens.detect.workload import LABELS, DetectorConfig                 # noqa: E402
from livelens.eval.fixtures import Trace                                   # noqa: E402
from livelens.eval.runner import config_hash                               # noqa: E402

FROZEN_HASH = "b8fb072880a5cc1c"
TICK_S, K = 5.0, 3
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
DEFAULT_LABELS = os.path.join(ROOT, "tests", "fixtures", "real", "real_feed_labels_2026-12-06.json")
RULE_PATH = os.path.join(ROOT, "docs", "DETECTOR_LABELLING_RULE.md")


def sha256_file(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def fail(msg: str) -> None:
    print(f"REFUSING: {msg}", file=sys.stderr)
    raise SystemExit(4)


def load_events(path: str) -> List[dict]:
    out = []
    with open(path, "r", encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if line:
                out.append(json.loads(line))
    return out


def load_labels(path: str) -> Dict[str, Any]:
    with open(path, "r", encoding="utf-8") as fh:
        doc = json.load(fh)
    rule_sha = sha256_file(RULE_PATH)
    if doc.get("rule_sha256") != rule_sha:
        fail(f"labels cite rule sha256 {doc.get('rule_sha256')} but {RULE_PATH} is {rule_sha}. "
             "The rule changed after labelling; re-label, do not rescore.")
    return doc


def build_traces(doc: Dict[str, Any]) -> tuple[List[Trace], List[dict], List[dict]]:
    traces, provenance, integrity = [], [], []
    for cap in doc["captures"]:
        cap_path = os.path.join(ROOT, cap["capture"])
        man_path = os.path.join(ROOT, cap["manifest"])
        for p in (cap_path, man_path):
            if not os.path.exists(p):
                fail(f"missing capture artefact {p}")
        with open(man_path, "r", encoding="utf-8") as fh:
            man = json.load(fh)
        real_sha = sha256_file(cap_path)
        ok = real_sha == cap["sha256"] == man.get("sha256")
        integrity.append({"capture": cap["capture"], "sha256": real_sha,
                          "labelled_sha256": cap["sha256"],
                          "manifest_sha256": man.get("sha256"), "ok": ok})
        if not ok:
            fail(f"capture digest mismatch for {cap['capture']}")
        events = load_events(cap_path)
        provenance.append({
            "capture": cap["capture"], "manifest": cap["manifest"],
            "source_id": man.get("source_id"), "transport": man.get("transport"),
            "endpoint": man.get("endpoint"),
            "captured_utc_start": man.get("captured_utc_start"),
            "captured_utc_end": man.get("captured_utc_end"),
            "duration_s": man.get("duration_s"), "size_bytes": man.get("size_bytes"),
            "sha256": real_sha, "counts": man.get("counts"),
            "cached_canary_dropped": cap.get("canary_dropped", True),
        })
        for w in cap["windows"]:
            start, end = float(w["start_s"]), float(w["end_s"])
            rows = [e for e in events
                    if start <= float(e["a"]) < end and not e.get("can", 0)]
            arrivals = sorted(round(float(e["a"]) - start, 6) for e in rows)
            if not arrivals:
                fail(f"window {w['id']} selected no arrivals")
            if w["label"] not in LABELS:
                fail(f"window {w['id']} has unknown label {w['label']!r}")
            traces.append(Trace(
                name=w["id"], category=cap["source_type"], expected=w["label"],
                acceptable=tuple(w.get("lenient") or [w["label"]]),
                arrivals=arrivals, eval_time=end - start,
                bounded_complete=bool(w.get("eof", False)),
            ))
    return traces, provenance, integrity


def fmt(x, d=3) -> str:
    if x is None:
        return "n/a"
    if isinstance(x, float):
        return f"{x:.{d}f}"
    return str(x)


FEATURE_COLS = [
    ("n_events", "events"), ("n_bursts", "bursts"), ("median_burst_size", "burst sz"),
    ("period_median_s", "period s"), ("period_robust_cv", "CV"), ("separation", "sep x"),
    ("duty_cycle", "duty"), ("mean_gap_s", "mean gap s"), ("idle_s", "idle s"),
    ("scale_s", "scale s"),
]


def window_rows(traces, cfg) -> List[dict]:
    from livelens.detect.audit import AuditLog
    from livelens.detect.tracker import ModeTracker

    rows = []
    for tr in traces:
        trk = ModeTracker(tr.name, cfg, None, AuditLog(), K)
        i = 0
        ticks = sorted({TICK_S * j for j in range(1, int(tr.eval_time // TICK_S) + 1)} | {tr.eval_time})
        snap = None
        for tick in ticks:
            while i < len(tr.arrivals) and tr.arrivals[i] <= tick:
                trk.observe(tr.arrivals[i])
                i += 1
            if tr.bounded_complete and i == len(tr.arrivals):
                trk.observe_eof()
            snap = trk.tick(tick)
        d = trk._last
        rows.append({
            "id": tr.name, "category": tr.category, "expected": tr.expected,
            "acceptable": list(tr.acceptable), "committed": snap.auto_label,
            "decision": d.label, "raw_conf": d.raw_confidence, "reason": d.reason,
            "arrivals": len(tr.arrivals), "window_s": tr.eval_time,
            "bounded_complete": tr.bounded_complete, "features": d.features,
            "strict_ok": snap.auto_label == tr.expected,
            "lenient_ok": snap.auto_label in tr.acceptable,
        })
    return rows


def markdown(doc, rows, prov, integrity, res, h) -> str:
    L: List[str] = []
    L += ["# Real-feed classification — 2026-12-06", "",
          "Frozen detector `" + h + "` (tick 5 s, confirm 3), uncalibrated score, no calibrator fitted. "
          "Labels are in `" + os.path.relpath(doc["_path"], ROOT) + "` and were committed before this run.",
          "",
          "> A real capture is evidence that the pipeline saw these arrival timestamps. It is not a source of "
          "independent ground truth: the labels below are human judgements from the same written rule, and the "
          "rule shares its cut-offs with the detector. See `docs/REAL_FEED_VALIDATION.md` §4.", "",
          "## Captures", "",
          "| capture | source | transport | start (UTC) | duration s | events | size B | sha256 |",
          "|---|---|---|---|---|---|---|---|"]
    for p in prov:
        L.append(f"| `{p['capture']}` | {p['source_id']} | {p['transport']} | {p['captured_utc_start']} | "
                 f"{fmt(p['duration_s'], 1)} | {(p['counts'] or {}).get('events', 'n/a')} | "
                 f"{p['size_bytes']} | `{p['sha256'][:16]}…` |")
    L += ["", "Digest check against both the label file and the capture manifest: "
          + ("all match." if all(i["ok"] for i in integrity) else "MISMATCH."), ""]
    notes = [c for c in doc["captures"] if c.get("notes")]
    if notes:
        L += ["Capture notes:", ""]
        for c in notes:
            L.append(f"- `{c['capture']}`: {c['notes']}")
        L.append("")
    L += ["## Per-window result", "",
          "| window | source | window s | arrivals | human label | detector (committed) | decision | raw score | reason | agree |",
          "|---|---|---|---|---|---|---|---|---|---|"]
    for r in rows:
        L.append(f"| {r['id']} | {r['category']} | {fmt(r['window_s'], 0)} | {r['arrivals']} | "
                 f"**{r['expected']}** | {r['committed']} | {r['decision']} | {fmt(r['raw_conf'], 3)} | "
                 f"{r['reason']} | {'yes' if r['strict_ok'] else ('lenient' if r['lenient_ok'] else 'NO')} |")
    L += ["", "## Features the detector saw", "",
          "| window | " + " | ".join(label for _, label in FEATURE_COLS) + " |",
          "|---|" + "---|" * len(FEATURE_COLS)]
    for r in rows:
        f = r["features"]
        L.append(f"| {r['id']} | " + " | ".join(fmt(f.get(k)) for k, _ in FEATURE_COLS) + " |")
    L += ["", "## Confusion", "", "| expected \\ got | " + " | ".join(LABELS) + " | total |",
          "|---|" + "---|" * (len(LABELS) + 1)]
    cm = res["confusion"]
    for a in LABELS:
        cells = [str(cm.get(a, {}).get(b, 0)) for b in LABELS]
        L.append(f"| {a} | " + " | ".join(cells) + f" | {sum(cm.get(a, {}).values())} |")
    L += ["", f"Strict agreement: **{res['accuracy_strict']:.3f}** ({sum(1 for r in rows if r['strict_ok'])}/"
          f"{len(rows)}); lenient: {res['accuracy_lenient']:.3f}. These count agreement with *my* labels, not accuracy "
          "against independent ground truth.", ""]
    L += ["## Disagreements", ""]
    bad = [r for r in rows if not r["strict_ok"]]
    if not bad:
        L.append("None.")
    else:
        L += ["| window | human label | detector | raw score | reason | reading |", "|---|---|---|---|---|---|"]
        for r in bad:
            L.append(f"| {r['id']} | {r['expected']} | {r['committed']} | {fmt(r['raw_conf'], 3)} | "
                     f"{r['reason']} | see `docs/REAL_FEED_VALIDATION.md` |")
    L.append("")
    L += ["## What this run supports", "",
          "- The frozen detector, unchanged and with the frozen config hash, produced a label and an uncalibrated "
          "score for every labelled window of real Wikimedia and USGS traffic.",
          "- Where labels and detector agree, the written rule and the implementation agree on real timing data; "
          "that is a consistency result, not an accuracy claim.",
          "- Where they disagree, the disagreement is recorded with the features that caused it rather than "
          "smoothed away.",
          "",
          "## What it does not support", "",
          "- No independent ground truth: the labels are human judgements under the same rule and the same cut-offs.",
          "- No calibration: the raw score remains an uncalibrated heuristic margin, not a probability.",
          "- No claim about a source's producer from a polled capture: the observed cadence is a joint product of "
          "the provider's update cadence and our poll interval.",
          "- No claim about other days, geographies, load levels or feed versions; these are bounded windows on "
          "one day.", "",
          "## Reproduce", "",
          "```",
          "python3 scripts/evaluate_real_feeds.py --date 2026-12-06",
          "python3 -m unittest tests.test_real_feed_validation -v",
          "```", ""]
    return "\n".join(L)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--labels", default=DEFAULT_LABELS)
    ap.add_argument("--date", default=datetime.now(timezone.utc).strftime("%Y-%m-%d"))
    a = ap.parse_args()

    cfg = DetectorConfig()
    h = config_hash(cfg, TICK_S, K)
    if h != FROZEN_HASH:
        print(f"REFUSING: config hash {h} is not the frozen {FROZEN_HASH}.", file=sys.stderr)
        return 3

    doc = load_labels(a.labels)
    doc["_path"] = a.labels
    traces, prov, integrity = build_traces(doc)
    rows = window_rows(traces, cfg)

    from livelens.eval import metrics as _m
    samples = [{"strict_ok": r["strict_ok"], "lenient_ok": r["lenient_ok"],
                "expected": r["expected"], "committed": r["committed"],
                "raw_conf": r["raw_conf"], "decision_ok": r["decision"] == r["expected"]}
               for r in rows]
    res = {"confusion": _m.confusion(samples),
           "accuracy_strict": _m.accuracy(samples, "strict_ok"),
           "accuracy_lenient": _m.accuracy(samples, "lenient_ok"),
           "per_class": _m.per_class(_m.confusion(samples))}

    md = markdown(doc, rows, prov, integrity, res, h)
    os.makedirs(os.path.join(ROOT, "evidence"), exist_ok=True)
    md_path = os.path.join(ROOT, "evidence", f"real_feed_classification_{a.date}.md")
    json_path = os.path.join(ROOT, "evidence", f"real_feed_classification_{a.date}.json")
    with open(md_path, "w", encoding="utf-8") as fh:
        fh.write(md)
    payload = {
        "generated_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "config_hash": h, "tick_s": TICK_S, "confirm_ticks": K,
        "labels": os.path.relpath(a.labels, ROOT),
        "rule_sha256": sha256_file(RULE_PATH),
        "host": platform.platform(), "python": platform.python_version(),
        "captures": prov, "integrity": integrity, "windows": rows,
        "confusion": res["confusion"], "per_class": res["per_class"],
        "accuracy_strict": res["accuracy_strict"], "accuracy_lenient": res["accuracy_lenient"],
        "calibrator": "none fitted, none applied",
    }
    with open(json_path, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, indent=1, default=str)
    print(md)
    print(f"wrote {os.path.relpath(md_path, ROOT)} and {os.path.relpath(json_path, ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
