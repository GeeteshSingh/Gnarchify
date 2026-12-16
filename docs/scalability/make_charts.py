#!/usr/bin/env python3
"""Render the scalability charts from the raw evidence under evidence/scalability/.

Standard library only: reads the committed CSV/JSON evidence and writes self-contained
SVG files into docs/scalability/. No dependency is added to the product.

  python3 docs/scalability/make_charts.py
"""

from __future__ import annotations

import csv
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
TRACK_A = ROOT / "evidence" / "scalability" / "track-a"
TRACK_BC = ROOT / "evidence" / "scalability" / "track-bc"

W, H = 720, 400
ML, MR, MT, MB = 70, 20, 40, 55


def _scale(lo, hi, a, b):
    if hi <= lo:
        hi = lo + 1
    return lambda v: a + (v - lo) / (hi - lo) * (b - a)


def line_chart(title, series, xlabel, ylabel, out, xlog=False, ymax=None):
    """series: list of (label, [(x, y), ...], color)."""
    xs = [x for _, pts, _ in series for x, _ in pts]
    ys = [y for _, pts, _ in series for _, y in pts]
    xmin, xmax = min(xs), max(xs)
    ymin, ymaxv = 0.0, ymax if ymax else max(ys) * 1.1
    if xlog:
        import math
        xmin, xmax = math.log10(max(1, xmin)), math.log10(xmax)
    sx = _scale(xmin, xmax, ML, W - MR)
    sy = _scale(ymin, ymaxv, H - MB, MT)

    def px(x):
        return sx(__import__("math").log10(max(1, x)) if xlog else x)

    parts = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" '
             f'viewBox="0 0 {W} {H}" font-family="ui-sans-serif,system-ui,sans-serif">']
    parts.append(f'<rect width="{W}" height="{H}" fill="#ffffff"/>')
    parts.append(f'<text x="{ML}" y="24" font-size="16" font-weight="600" fill="#111">{title}</text>')
    # axes
    parts.append(f'<line x1="{ML}" y1="{H-MB}" x2="{W-MR}" y2="{H-MB}" stroke="#888"/>')
    parts.append(f'<line x1="{ML}" y1="{MT}" x2="{ML}" y2="{H-MB}" stroke="#888"/>')
    # y ticks
    for i in range(6):
        v = ymin + (ymaxv - ymin) * i / 5
        y = sy(v)
        parts.append(f'<line x1="{ML}" y1="{y:.1f}" x2="{W-MR}" y2="{y:.1f}" stroke="#eee"/>')
        parts.append(f'<text x="{ML-8}" y="{y+4:.1f}" font-size="11" fill="#555" text-anchor="end">{v:,.0f}</text>')
    # x ticks (log only): powers
    if xlog:
        import math
        for p in range(int(xmin), int(xmax) + 1):
            v = 10 ** p
            x = px(v)
            parts.append(f'<text x="{x:.1f}" y="{H-MB+18}" font-size="11" fill="#555" text-anchor="middle">{v:,}</text>')
    else:
        for i in range(6):
            v = xmin + (xmax - xmin) * i / 5
            x = px(v)
            parts.append(f'<text x="{x:.1f}" y="{H-MB+18}" font-size="11" fill="#555" text-anchor="middle">{v:,.0f}</text>')
    parts.append(f'<text x="{(ML+W-MR)/2:.0f}" y="{H-12}" font-size="12" fill="#333" text-anchor="middle">{xlabel}</text>')
    parts.append(f'<text x="16" y="{(MT+H-MB)/2:.0f}" font-size="12" fill="#333" text-anchor="middle" '
                 f'transform="rotate(-90 16 {(MT+H-MB)/2:.0f})">{ylabel}</text>')
    # series
    colors = {"warm": "#2563eb", "cold": "#dc2626", "gen-bound": "#16a34a",
              "p1": "#7c3aed"}
    for label, pts, color in series:
        c = colors.get(color, color)
        pts = sorted(pts)
        path = " ".join(f"{'M' if i==0 else 'L'}{px(x):.1f},{sy(y):.1f}" for i, (x, y) in enumerate(pts))
        parts.append(f'<path d="{path}" fill="none" stroke="{c}" stroke-width="2"/>')
        for x, y in pts:
            parts.append(f'<circle cx="{px(x):.1f}" cy="{sy(y):.1f}" r="3" fill="{c}"/>')
    # legend
    lx = W - MR - 150
    for i, (label, _, color) in enumerate(series):
        c = colors.get(color, color)
        ly = MT + 6 + i * 18
        parts.append(f'<line x1="{lx}" y1="{ly}" x2="{lx+22}" y2="{ly}" stroke="{c}" stroke-width="2"/>')
        parts.append(f'<text x="{lx+28}" y="{ly+4}" font-size="11" fill="#333">{label}</text>')
    parts.append("</svg>")
    (HERE / out).write_text("\n".join(parts))
    print("wrote", out)


def read_csv(path):
    with open(path, newline="") as f:
        return list(csv.DictReader(f))


def main():
    warm4 = read_csv(TRACK_A / "http" / "http-warm-p4.csv")
    cold4 = read_csv(TRACK_A / "http" / "http-cold-p4.csv")
    warm1 = read_csv(TRACK_A / "http" / "http-warm-p1.csv")

    line_chart(
        "Frontend HTTP throughput vs concurrent users (local static bundle)",
        [("warm 4-proc", [(int(r["vu"]), float(r["rps"])) for r in warm4], "warm"),
         ("cold 4-proc", [(int(r["vu"]), float(r["rps"])) for r in cold4], "cold"),
         ("warm 1-proc (generator-bound)", [(int(r["vu"]), float(r["rps"])) for r in warm1], "p1")],
        "concurrent virtual users (log)", "requests / second", "http-throughput-vu.svg", xlog=True)

    line_chart(
        "Frontend HTTP p95 latency vs concurrent users",
        [("warm 4-proc", [(int(r["vu"]), float(r["p95_ms"])) for r in warm4], "warm"),
         ("cold 4-proc", [(int(r["vu"]), float(r["p95_ms"])) for r in cold4], "cold")],
        "concurrent virtual users (log)", "p95 latency (ms)", "http-p95-vu.svg", xlog=True)

    # pipeline sustained: offered rate vs achieved sustained (drain-completed runs)
    track_c = []
    for f in sorted(TRACK_BC.glob("track-c_*eps.json")):
        d = json.loads(f.read_text())
        if d.get("offered_rate") and d.get("achieved_events_per_sec") is not None:
            track_c.append((d["offered_rate"], d["achieved_events_per_sec"]))
    # drain benchmarks give the sustained truth
    sustained = []
    for f in sorted(TRACK_BC.glob("track-c_drain_*.json")):
        d = json.loads(f.read_text())
        if d.get("sustained_inserts_per_sec"):
            sustained.append((d.get("count") or d.get("stored"), d["sustained_inserts_per_sec"]))
    line_chart(
        "Bronze->Silver: offered rate vs windowed 'achieved' inserts/s (snapshot, not sustained)",
        [("achieved = stored / offer-window", track_c if track_c else [(1, 1)], "cold")],
        "offered rate (events/s, log)", "windowed inserts / second",
        "pipeline-throughput.svg", xlog=True)

    # drain trajectories: stored count vs elapsed time; slope is the sustained ceiling
    drains = []
    for f, label in [("track-c_drain_8k.json", "8,000 backlog (38.5/s)"),
                     ("track-c_drain_20k.json", "20,000 backlog (39.0/s)")]:
        p = TRACK_BC / f
        if p.exists():
            d = json.loads(p.read_text())
            drains.append((label, [(q["t"], q["stored"]) for q in d.get("trajectory", [])], "warm" if "8" in label else "cold"))
    if drains:
        line_chart(
            "Bronze->Silver sustained drain of a preloaded backlog (stored vs elapsed)",
            drains, "elapsed seconds", "events stored", "pipeline-drain.svg")

    # browser FCP vs contexts
    bmain = read_csv(TRACK_A / "browser" / "browser-main.csv")
    bmax = read_csv(TRACK_A / "browser" / "browser-max.csv")
    blimit = read_csv(TRACK_A / "browser" / "browser-limit.csv")
    bceil = read_csv(TRACK_A / "browser" / "browser-ceiling.csv")
    desktop = []
    for row in bmain + bmax + blimit + bceil:
        if row["viewport"] == "1440x900":
            desktop.append((int(row["contexts"]), float(row["fcp_ms"])))
    line_chart(
        "Browser concurrency: first-contentful-paint vs concurrent contexts (1440x900)",
        [("FCP", desktop, "warm")],
        "concurrent browser contexts (log)", "FCP (ms)", "browser-fcp-contexts.svg", xlog=True)


if __name__ == "__main__":
    main()
