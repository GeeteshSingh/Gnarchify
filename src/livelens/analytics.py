"""Read-only aggregation of recorded 1-minute event counts into larger windows.

The projection stores one count per observed event-time minute. This module groups those stored
minutes into fixed-size windows (1, 5, 15 or 60 minutes) without inventing data: missing minutes
are not treated as zero, and the measured rate divides recorded events by observed minutes only.
It is a projection of what the pipeline already recorded, not a live throughput measurement and
not an input to the frozen anomaly detector.
"""

from datetime import datetime, timedelta, timezone

SUPPORTED_WINDOW_MINUTES = (1, 5, 15, 60)

_RATE_BASIS = "total recorded events / observed event-time minutes; missing minutes are not zero"
_WINDOW_FORMAT = "%Y-%m-%dT%H:%M:00Z"


def _parse_minute(value):
    moment = datetime.strptime(value, "%Y-%m-%dT%H:%M:%SZ")
    return moment.replace(tzinfo=timezone.utc)


def aggregate(windows, window_minutes):
    """Group ``[{"minute", "count"}]`` rows into fixed windows without zero-filling gaps."""
    if window_minutes not in SUPPORTED_WINDOW_MINUTES:
        raise ValueError("window_minutes must be one of 1, 5, 15, 60")
    buckets = {}
    observed_minutes = 0
    total_events = 0
    for row in windows:
        moment = _parse_minute(row["minute"])
        start = moment.replace(minute=(moment.minute // window_minutes) * window_minutes)
        slot = buckets.get(start)
        if slot is None:
            slot = buckets[start] = {"count": 0, "observed_minutes": 0}
        slot["count"] += row["count"]
        slot["observed_minutes"] += 1
        observed_minutes += 1
        total_events += row["count"]
    aggregated = []
    for start in sorted(buckets):
        slot = buckets[start]
        aggregated.append({
            "start": start.strftime(_WINDOW_FORMAT),
            "end": (start + timedelta(minutes=window_minutes)).strftime(_WINDOW_FORMAT),
            "count": slot["count"],
            "observed_minutes": slot["observed_minutes"],
        })
    return {
        "window_minutes": window_minutes,
        "supported_window_minutes": list(SUPPORTED_WINDOW_MINUTES),
        "observed_minutes": observed_minutes,
        "observed_windows": len(aggregated),
        "total_events": total_events,
        "measured_event_rate_per_minute": (total_events / observed_minutes
                                           if observed_minutes else None),
        "measured_event_rate_basis": _RATE_BASIS,
        "windows": aggregated,
    }
