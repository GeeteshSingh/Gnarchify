"""Workload classification from ARRIVAL TIMING ONLY.

Input : monotone arrival (ingest) timestamps, plus an explicit end-of-input flag
        for bounded sources. No source identity. No transport. No event time.
Output: STREAMING | MICRO_BATCH | BATCH | UNKNOWN, a raw confidence in [0,1],
        a machine-readable reason, and the features that drove the decision.

Operational definitions (see docs/adr/ADR-002-workload-classes.md):
  STREAMING   arrivals are event-driven: no schedule-like burst structure and
              mean gap <= stream_max_mean_gap_s.
  MICRO_BATCH arrivals come in multi-event bursts with a regular period
              (robust CV <= periodic_cv_max) <= micro_max_period_s.
  BATCH       bounded input fully consumed (explicit EOF), or the same bursty
              regular structure with period > micro_max_period_s.
  UNKNOWN     insufficient evidence, idle, sparse/slow, irregular bursts, or a
              single/low-duty burst whose schedule is not yet confirmed.
  Duty cycle (fraction of observed time spent inside bursts) separates
  schedule-like bursts (low duty) from rate modulation of a stream (high duty).

The detector is a pure in-memory state machine: it performs no I/O and never
touches connections, offsets or data. It cannot lose or duplicate events.
"""
from __future__ import annotations

from collections import deque
from dataclasses import dataclass, asdict
from statistics import median
from typing import Deque, Dict, List, Optional

STREAMING = "STREAMING"
MICRO_BATCH = "MICRO_BATCH"
BATCH = "BATCH"
UNKNOWN = "UNKNOWN"
LABELS = (STREAMING, MICRO_BATCH, BATCH, UNKNOWN)


@dataclass(frozen=True)
class DetectorConfig:
    min_events: int = 40
    warmup_gaps: int = 20
    gap_history: int = 1000
    scale_refresh_every: int = 25
    burst_gap_factor: float = 20.0
    burst_history: int = 10
    min_bursts: int = 6
    periodic_cv_max: float = 0.35
    min_median_burst_size: float = 2.0
    separation_min: float = 30.0
    duty_max: float = 0.25
    micro_max_period_s: float = 900.0
    stream_max_mean_gap_s: float = 10.0
    idle_min_s: float = 120.0
    idle_period_multiple: float = 5.0
    scale_floor_s: float = 1e-3


@dataclass(frozen=True)
class Decision:
    label: str
    raw_confidence: float
    reason: str
    features: Dict[str, Optional[float]]


def _clamp01(x: float) -> float:
    return 0.0 if x < 0.0 else 1.0 if x > 1.0 else x


def _robust_cv(xs: List[float]) -> Optional[float]:
    if len(xs) < 2:
        return None
    m = median(xs)
    if m <= 0:
        return None
    mad = median(abs(x - m) for x in xs)
    return 1.4826 * mad / m


class WorkloadDetector:
    def __init__(self, cfg: DetectorConfig = DetectorConfig()):
        self.cfg = cfg
        self._n = 0
        self._last: Optional[float] = None
        self._gaps: Deque[float] = deque(maxlen=cfg.gap_history)
        self._tail: Deque[float] = deque(maxlen=cfg.gap_history)
        self._scale: Optional[float] = None
        self._bursts: Deque[List[float]] = deque(maxlen=cfg.burst_history)  # [start, end, count]
        self._eof = False
        self.clamped = 0  # out-of-order arrivals clamped (clock skew guard)

    # ---- input -----------------------------------------------------------
    @property
    def count(self) -> int:
        return self._n

    def mark_eof(self) -> None:
        """Bounded source fully consumed (file EOF, complete HTTP download)."""
        self._eof = True

    def observe(self, t: float) -> None:
        if self._last is not None and t < self._last:
            self.clamped += 1
            t = self._last
        self._n += 1
        self._tail.append(t)
        if self._last is None:
            self._bursts.append([t, t, 1])
        else:
            g = t - self._last
            self._gaps.append(g)
            c = self.cfg
            if len(self._gaps) >= c.warmup_gaps and (
                self._scale is None or self._n % c.scale_refresh_every == 0
            ):
                self._scale = max(median(self._gaps), c.scale_floor_s)
            if self._scale is not None and g > c.burst_gap_factor * self._scale:
                self._bursts.append([t, t, 1])
            else:
                b = self._bursts[-1]
                b[1] = t
                b[2] += 1
        self._last = t

    # ---- features --------------------------------------------------------
    def _features(self, now: float) -> Dict[str, Optional[float]]:
        f: Dict[str, Optional[float]] = {
            "n_events": float(self._n),
            "n_bursts": 0.0,
            "median_burst_size": None,
            "period_median_s": None,
            "period_robust_cv": None,
            "separation": None,
            "duty_cycle": None,
            "mean_gap_s": None,
            "idle_s": None,
            "scale_s": self._scale,
        }
        if self._last is None:
            return f
        f["idle_s"] = max(0.0, now - self._last)
        if len(self._tail) > 1:
            f["mean_gap_s"] = (self._tail[-1] - self._tail[0]) / (len(self._tail) - 1)
        bursts = list(self._bursts)
        f["n_bursts"] = float(len(bursts))
        sizes = [b[2] for b in bursts]
        closed = sizes[:-1] if len(sizes) > 3 else sizes
        f["median_burst_size"] = float(median(closed))
        starts = [b[0] for b in bursts]
        periods = [starts[i + 1] - starts[i] for i in range(len(starts) - 1)]
        if periods:
            f["period_median_s"] = float(median(periods))
            f["period_robust_cv"] = _robust_cv(periods)
        between = [bursts[i + 1][0] - bursts[i][1] for i in range(len(bursts) - 1)]
        if between and self._scale:
            f["separation"] = float(median(between)) / self._scale
        span = max(now, self._last) - bursts[0][0]
        if span > 0:
            f["duty_cycle"] = sum(b[1] - b[0] for b in bursts) / span
        return f

    # ---- decision --------------------------------------------------------
    def evaluate(self, now: float) -> Decision:
        c = self.cfg
        f = self._features(now)
        if self._eof and self._n > 0:
            return Decision(BATCH, 1.0, "bounded_complete", f)
        if self._n < c.min_events:
            return Decision(UNKNOWN, 0.5, "insufficient_events", f)

        n_b = f["n_bursts"] or 0.0
        cv = f["period_robust_cv"]
        periodic = n_b >= c.min_bursts and cv is not None and cv <= c.periodic_cv_max
        sep = f["separation"]
        mbs = f["median_burst_size"]
        duty = f["duty_cycle"]
        low_duty = duty is not None and duty <= c.duty_max
        batchy = (mbs is not None and mbs >= c.min_median_burst_size
                  and sep is not None and sep >= c.separation_min and low_duty)

        pm = f["period_median_s"]
        idle_after = c.idle_min_s
        if periodic and pm:
            idle_after = max(c.idle_min_s, c.idle_period_multiple * pm)
        if (f["idle_s"] or 0.0) > idle_after:
            return Decision(UNKNOWN, 0.5, "idle", f)

        if periodic and batchy:
            margins = [
                _clamp01(1.0 - cv / c.periodic_cv_max),
                _clamp01(n_b / (2.0 * c.min_bursts)),
                _clamp01((sep - c.separation_min) / (2.0 * c.separation_min)),
            ]
            if pm <= c.micro_max_period_s:
                margins.append(_clamp01(1.0 - pm / c.micro_max_period_s))
                return Decision(MICRO_BATCH, min(margins), "periodic_bursts", f)
            margins.append(_clamp01((pm - c.micro_max_period_s) / c.micro_max_period_s))
            return Decision(BATCH, min(margins), "scheduled_bursts", f)

        if batchy:
            return Decision(UNKNOWN, 0.5, "irregular_bursts", f)

        if low_duty:
            return Decision(UNKNOWN, 0.5, "burst_structure_unconfirmed", f)

        mg = f["mean_gap_s"]
        if mg is not None and mg <= c.stream_max_mean_gap_s:
            m_struct = 1.0 if sep is None else _clamp01((c.separation_min - sep) / c.separation_min)
            margins = [
                m_struct,
                _clamp01(self._n / (3.0 * c.min_events)),
                _clamp01(1.0 - mg / c.stream_max_mean_gap_s),
            ]
            return Decision(STREAMING, min(margins), "continuous_arrivals", f)
        return Decision(UNKNOWN, 0.5, "sparse_or_slow", f)


def config_dict(cfg: DetectorConfig) -> Dict[str, float]:
    return asdict(cfg)
