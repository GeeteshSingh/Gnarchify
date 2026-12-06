"""Pure rolling robust scores over observed event-time count windows."""

from collections import deque
from statistics import median

MIN_BASELINE = 5
BASELINE_LIMIT = 20
MAD_SCALE = 1.4826
THRESHOLD = 3.5
MAX_WINDOWS = 1440


def score_windows(windows):
    """Score against earlier observed windows; missing minutes are not assumed to be zero."""
    if len(windows) > MAX_WINDOWS:
        raise ValueError("too many windows")
    result = []
    prior = deque(maxlen=BASELINE_LIMIT)
    for row in sorted(windows, key=lambda item: item["minute"]):
        value = row["count"]
        sample = tuple(prior)
        if len(sample) < MIN_BASELINE:
            item = {"minute": row["minute"], "count": value, "status": "insufficient_baseline",
                    "score": None, "is_anomaly": None}
        else:
            center = median(sample)
            mad = median(abs(count - center) for count in sample)
            if mad == 0:
                item = {"minute": row["minute"], "count": value, "status": "zero_mad",
                        "score": None, "is_anomaly": None}
            else:
                score = (value - center) / (MAD_SCALE * mad)
                item = {"minute": row["minute"], "count": value, "status": "scored",
                        "score": score, "is_anomaly": abs(score) >= THRESHOLD}
        result.append(item)
        prior.append(value)
    return result
