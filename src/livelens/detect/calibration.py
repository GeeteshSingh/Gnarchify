"""Confidence calibration via isotonic regression (pool-adjacent-violators).

fit(pairs): pairs of (raw_confidence, was_correct) from a DEV split only.
apply(raw): monotone step function mapping raw -> empirical accuracy.
ece(): expected calibration error with equal-width bins.
"""
from __future__ import annotations

from typing import Dict, List, Sequence, Tuple


class IsotonicCalibrator:
    def __init__(self, blocks: Sequence[Tuple[float, float]] = ()):
        # blocks: (upper_raw_bound, calibrated_value), ascending by bound
        self.blocks: List[Tuple[float, float]] = list(blocks)

    @classmethod
    def fit(cls, pairs: Sequence[Tuple[float, bool]]) -> "IsotonicCalibrator":
        if not pairs:
            return cls()
        pts = sorted((float(r), 1.0 if ok else 0.0) for r, ok in pairs)
        # each block: [sum_y, count, max_raw]
        stack: List[List[float]] = []
        for raw, y in pts:
            stack.append([y, 1.0, raw])
            while len(stack) > 1 and stack[-2][0] / stack[-2][1] > stack[-1][0] / stack[-1][1]:
                b = stack.pop()
                stack[-1][0] += b[0]
                stack[-1][1] += b[1]
                stack[-1][2] = b[2]
        return cls([(b[2], b[0] / b[1]) for b in stack])

    def apply(self, raw: float) -> float:
        if not self.blocks:
            return raw
        for bound, val in self.blocks:
            if raw <= bound:
                return val
        return self.blocks[-1][1]

    def to_dict(self) -> Dict[str, List[Tuple[float, float]]]:
        return {"blocks": [(round(b, 6), round(v, 6)) for b, v in self.blocks]}

    @classmethod
    def from_dict(cls, d: Dict[str, List[Tuple[float, float]]]) -> "IsotonicCalibrator":
        return cls([(float(b), float(v)) for b, v in d["blocks"]])


def reliability(pairs: Sequence[Tuple[float, bool]], bins: int = 10) -> List[Dict[str, float]]:
    out: List[Dict[str, float]] = []
    for i in range(bins):
        lo, hi = i / bins, (i + 1) / bins
        sel = [(c, ok) for c, ok in pairs if (lo <= c < hi) or (i == bins - 1 and c == 1.0)]
        if not sel:
            continue
        out.append({
            "bin_lo": lo, "bin_hi": hi, "n": float(len(sel)),
            "mean_confidence": sum(c for c, _ in sel) / len(sel),
            "accuracy": sum(1.0 for _, ok in sel if ok) / len(sel),
        })
    return out


def ece(pairs: Sequence[Tuple[float, bool]], bins: int = 10) -> float:
    n = len(pairs)
    if n == 0:
        return 0.0
    return sum(r["n"] / n * abs(r["accuracy"] - r["mean_confidence"]) for r in reliability(pairs, bins))
