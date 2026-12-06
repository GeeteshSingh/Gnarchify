"""Pure rolling robust scores over observed event-time count windows.

The scale is a 3-sigma-clipped standard deviation over up to 120 prior windows,
with the usual c4 small-sample correction, so the score is in approximate
standard-deviation units. At least 30 prior windows are required before a window
is scored; before that the status is ``insufficient_baseline`` and no anomaly is
claimed. The threshold stays 3.5 and is still a heuristic operating point, not a
probability. A sparse count process whose two-sided 3.5-sigma tail is itself
above 1/1,000 cannot meet that rate without changing the tail semantics; the
evaluation records where that floor is.
"""

import hashlib
import json
import math
from collections import deque
from statistics import median, pstdev

MIN_BASELINE = 60
BASELINE_LIMIT = 120
CLIP_SIGMA = 3.0
THRESHOLD = 3.5
MAX_WINDOWS = 1440

FROZEN_PARAMETERS = {
    "estimator": "sigma_clipped_std",
    "baseline_limit": BASELINE_LIMIT,
    "min_baseline": MIN_BASELINE,
    "clip_sigma": CLIP_SIGMA,
    "threshold": THRESHOLD,
    "tails": "two_sided",
    "small_sample": "c4",
}

V3_PARAMETERS = {
    "estimator": "sigma_clipped_std",
    "baseline_limit": 240,
    "min_baseline": 60,
    "clip_sigma": 3.0,
    "threshold": 3.5,
    "tails": "two_sided",
    "small_sample": "c4",
}


def _params_hash(parameters):
    payload = json.dumps(parameters, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(payload.encode()).hexdigest()[:16]


def config_hash():
    return _params_hash(FROZEN_PARAMETERS)


def config_hash_v3():
    return _params_hash(V3_PARAMETERS)


def _robust_sigma(sample, clip_sigma=CLIP_SIGMA):
    """Center and sigma-clipped standard deviation in approximate sigma units."""
    n = len(sample)
    center = median(sample)
    sd = pstdev(sample)
    if sd == 0:
        return center, 0.0
    kept = [x for x in sample if abs(x - center) <= clip_sigma * sd]
    if len(kept) < max(10, n // 2):
        kept = list(sample)
    m = len(kept)
    sd2 = pstdev(kept)
    c4 = (math.sqrt(2.0 / (m - 1)) * math.exp(math.lgamma(m / 2) - math.lgamma((m - 1) / 2))
          if m > 1 else 1.0)
    return center, sd2 / c4


def score_windows(windows):
    """Score with the shipped v2 estimator; missing minutes are not assumed to be zero."""
    return _score_windows(windows, BASELINE_LIMIT, MIN_BASELINE, CLIP_SIGMA, THRESHOLD)


def score_windows_v3(windows):
    """Pre-registered v3 candidate (240-window max); not the shipped default unless accepted."""
    return _score_windows(windows, V3_PARAMETERS["baseline_limit"], V3_PARAMETERS["min_baseline"],
                          V3_PARAMETERS["clip_sigma"], V3_PARAMETERS["threshold"])


def _score_windows(windows, baseline_limit, min_baseline, clip_sigma, threshold):
    if len(windows) > MAX_WINDOWS:
        raise ValueError("too many windows")
    result = []
    prior = deque(maxlen=baseline_limit)
    for row in sorted(windows, key=lambda item: item["minute"]):
        value = row["count"]
        sample = tuple(prior)
        if len(sample) < min_baseline:
            item = {"minute": row["minute"], "count": value, "status": "insufficient_baseline",
                    "score": None, "is_anomaly": None}
        else:
            center, sigma = _robust_sigma(sample, clip_sigma)
            if sigma == 0:
                item = {"minute": row["minute"], "count": value, "status": "zero_mad",
                        "score": None, "is_anomaly": None}
            else:
                score = (value - center) / sigma
                item = {"minute": row["minute"], "count": value, "status": "scored",
                        "score": score, "is_anomaly": abs(score) >= threshold}
        result.append(item)
        prior.append(value)
    return result
