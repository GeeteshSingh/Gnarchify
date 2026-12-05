from __future__ import annotations

from collections import defaultdict
from statistics import median
from typing import Dict, List, Optional, Sequence

from ..detect.workload import LABELS


def confusion(samples: Sequence[dict]) -> Dict[str, Dict[str, int]]:
    m = {e: {p: 0 for p in LABELS} for e in LABELS}
    for s in samples:
        m[s["expected"]][s["committed"]] += 1
    return m


def per_class(cm: Dict[str, Dict[str, int]]) -> Dict[str, Dict[str, Optional[float]]]:
    out: Dict[str, Dict[str, Optional[float]]] = {}
    for c in LABELS:
        tp = cm[c][c]
        fn = sum(cm[c][p] for p in LABELS if p != c)
        fp = sum(cm[e][c] for e in LABELS if e != c)
        prec = tp / (tp + fp) if (tp + fp) else None
        rec = tp / (tp + fn) if (tp + fn) else None
        f1 = (2 * prec * rec / (prec + rec)) if prec and rec else (0.0 if prec is not None and rec is not None else None)
        out[c] = {"precision": prec, "recall": rec, "f1": f1, "support": float(tp + fn)}
    return out


def accuracy(samples: Sequence[dict], key: str) -> float:
    return sum(1 for s in samples if s[key]) / len(samples) if samples else 0.0


def by_category(samples: Sequence[dict]) -> List[dict]:
    g: Dict[str, List[dict]] = defaultdict(list)
    for s in samples:
        g[s["category"]].append(s)
    rows = []
    for cat in sorted(g):
        xs = g[cat]
        wrong = sorted({s["committed"] for s in xs if not s["strict_ok"]})
        rows.append({"category": cat, "n": len(xs), "strict_ok": sum(s["strict_ok"] for s in xs),
                     "lenient_ok": sum(s["lenient_ok"] for s in xs), "wrong_outputs": wrong})
    return rows


def pct(xs: Sequence[float], q: float) -> Optional[float]:
    if not xs:
        return None
    s = sorted(xs)
    return s[min(len(s) - 1, int(q * (len(s) - 1) + 0.5))]


def summarize(xs: Sequence[float]) -> Dict[str, Optional[float]]:
    return {"n": float(len(xs)), "median": median(xs) if xs else None, "p90": pct(xs, 0.9), "max": max(xs) if xs else None}
