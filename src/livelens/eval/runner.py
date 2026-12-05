from __future__ import annotations

import hashlib
import json
import time
from typing import Dict, List, Optional, Sequence, Tuple

from ..detect.audit import AuditLog
from ..detect.calibration import IsotonicCalibrator, ece, reliability
from ..detect.tracker import ModeTracker
from ..detect.workload import DetectorConfig, UNKNOWN, config_dict
from . import metrics
from .fixtures import Trace, build_suite


def config_hash(cfg: DetectorConfig, tick_s: float, k: int) -> str:
    payload = json.dumps({"cfg": config_dict(cfg), "tick_s": tick_s, "k": k}, sort_keys=True)
    return hashlib.sha256(payload.encode()).hexdigest()[:16]


def _ticks(trace: Trace, tick_s: float) -> List[float]:
    ts = {tick_s * j for j in range(1, int(trace.eval_time // tick_s) + 1)}
    ts.add(trace.eval_time)
    if trace.change_at is not None:
        ts.add(trace.change_at)
    return sorted(ts)


def run_trace(trace: Trace, cfg: DetectorConfig, calibrator: Optional[IsotonicCalibrator],
              tick_s: float = 5.0, k: int = 3) -> dict:
    tr = ModeTracker(trace.name, cfg, calibrator, AuditLog(), k)
    arr, i, n = trace.arrivals, 0, len(trace.arrivals)
    eof_sent = False
    series: List[Tuple[float, int, str, str, float, str]] = []  # T, fed, committed, decision, raw, reason
    for T in _ticks(trace, tick_s):
        while i < n and arr[i] <= T:
            tr.observe(arr[i]); i += 1
        if trace.bounded_complete and i == n and not eof_sent:
            tr.observe_eof(); eof_sent = True
        snap = tr.tick(T)
        d = tr._last
        series.append((T, i, snap.auto_label, d.label, d.raw_confidence, d.reason))
    return {"trace": trace, "series": series, "audit": tr.audit.records}


def _sample(trace: Trace, row, stage: str, expected: str, acceptable: Tuple[str, ...]) -> dict:
    T, fed, committed, dlabel, raw, reason = row
    return {"name": trace.name, "category": trace.category, "stage": stage, "expected": expected,
            "acceptable": list(acceptable), "committed": committed, "decision": dlabel,
            "raw_conf": raw, "reason": reason, "strict_ok": committed == expected,
            "lenient_ok": committed in acceptable, "decision_ok": dlabel == expected}


def _stable_index(series, want: str, start_T: float = 0.0) -> Optional[int]:
    idx = None
    for j in range(len(series) - 1, -1, -1):
        if series[j][0] < start_T:
            break
        if series[j][2] == want:
            idx = j
        else:
            break
    return idx


def evaluate(traces: Sequence[Trace], cfg: DetectorConfig, calibrator: Optional[IsotonicCalibrator],
             tick_s: float = 5.0, k: int = 3) -> dict:
    samples, lat_s, lat_ev, flaps, change_delays = [], {}, {}, [], []
    t0 = time.perf_counter(); events_total = 0
    for tr in traces:
        res = run_trace(tr, cfg, calibrator, tick_s, k)
        series = res["series"]; events_total += len(tr.arrivals)
        if tr.change_at is None:
            samples.append(_sample(tr, series[-1], "final", tr.expected, tr.acceptable))
            if tr.expected != UNKNOWN:
                j = _stable_index(series, tr.expected)
                if j is not None and tr.arrivals:
                    lat_s.setdefault(tr.expected, []).append(series[j][0] - tr.arrivals[0])
                    lat_ev.setdefault(tr.expected, []).append(float(series[j][1]))
            min_tr = 0 if tr.expected == UNKNOWN else 1
        else:
            before = next(r for r in series if r[0] == tr.change_at)
            samples.append(_sample(tr, before, "before_change", tr.expected, (tr.expected,)))
            samples.append(_sample(tr, series[-1], "after_change", tr.expected_after, (tr.expected_after,)))
            j = _stable_index(series, tr.expected_after, tr.change_at)
            fed_before = sum(1 for a in tr.arrivals if a <= tr.change_at)
            change_delays.append({"name": tr.name, "from": tr.expected, "to": tr.expected_after,
                                  "delay_s": (series[j][0] - tr.change_at) if j is not None else None,
                                  "events_after_change": (series[j][1] - fed_before) if j is not None else None})
            min_tr = 2
        trans = sum(1 for a, b in zip(series, series[1:]) if a[2] != b[2])
        flaps.append(max(0, trans - min_tr))
    wall = time.perf_counter() - t0
    cm = metrics.confusion(samples)
    pairs_raw = [(s["raw_conf"], s["decision_ok"]) for s in samples]
    out = {
        "n_traces": len(traces), "n_samples": len(samples), "events_total": events_total,
        "wall_s": wall, "samples": samples, "confusion": cm, "per_class": metrics.per_class(cm),
        "accuracy_strict": metrics.accuracy(samples, "strict_ok"),
        "accuracy_lenient": metrics.accuracy(samples, "lenient_ok"),
        "by_category": metrics.by_category(samples),
        "latency_s": {c: metrics.summarize(v) for c, v in lat_s.items()},
        "latency_events": {c: metrics.summarize(v) for c, v in lat_ev.items()},
        "excess_flaps": {"mean": sum(flaps) / len(flaps) if flaps else 0.0, "max": max(flaps) if flaps else 0},
        "change_delays": change_delays,
        "pairs_raw": pairs_raw,
    }
    if calibrator is not None:
        pairs_cal = [(calibrator.apply(r), ok) for r, ok in pairs_raw]
        out["ece_raw"] = ece(pairs_raw); out["ece_calibrated"] = ece(pairs_cal)
        out["reliability_raw"] = reliability(pairs_raw); out["reliability_calibrated"] = reliability(pairs_cal)
    else:
        out["ece_raw"] = ece(pairs_raw); out["reliability_raw"] = reliability(pairs_raw)
    return out


def failures(result: dict) -> List[dict]:
    return [s for s in result["samples"] if not s["strict_ok"]]
