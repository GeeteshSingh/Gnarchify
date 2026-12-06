"""Deterministic, aggregate-only replay artifacts; hashes verify integrity, not origin."""

import hashlib
import hmac
import json
import re
from collections import deque
from datetime import datetime
from statistics import median

MAX_BYTES = 1024 * 1024
HEX = re.compile(r"^[0-9a-f]{64}$")
TIME = re.compile(r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$")
MAX_WINDOWS = 1440


def _v1_anomalies(windows):
    prior = deque(maxlen=20)
    result = []
    for row in windows:
        count = row["count"]
        if len(prior) < 5:
            status, score, is_anomaly = "insufficient_baseline", None, None
        else:
            center = median(prior)
            mad = median(abs(value - center) for value in prior)
            if mad == 0:
                status, score, is_anomaly = "zero_mad", None, None
            else:
                score = (count - center) / (1.4826 * mad)
                status, is_anomaly = "scored", abs(score) >= 3.5
        result.append({"minute": row["minute"], "count": count, "status": status,
                       "score": score, "is_anomaly": is_anomaly})
        prior.append(count)
    return result


def _encoded(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8") + b"\n"


def _sha(raw):
    return hashlib.sha256(raw).hexdigest()


def artifacts(*, recorded_at, input_count, unique_count, input_sha256, projection_sha256, windows):
    """Create output using only allowlisted public USGS aggregate fields."""
    if not isinstance(recorded_at, str) or not TIME.fullmatch(recorded_at):
        raise ValueError("invalid recording time")
    datetime.fromisoformat(recorded_at.replace("Z", "+00:00"))
    if (isinstance(input_count, bool) or not isinstance(input_count, int) or not 1 <= input_count <= 1000
            or isinstance(unique_count, bool) or not isinstance(unique_count, int)
            or not 1 <= unique_count <= input_count):
        raise ValueError("invalid observation counts")
    if not HEX.fullmatch(input_sha256) or not HEX.fullmatch(projection_sha256):
        raise ValueError("invalid digest")
    if not isinstance(windows, list) or len(windows) > MAX_WINDOWS:
        raise ValueError("invalid windows")
    normalized = []
    for row in windows:
        if (not isinstance(row, dict) or set(row) != {"minute", "count"}
                or not isinstance(row["minute"], str) or not re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:00Z", row["minute"])
                or isinstance(row["count"], bool) or not isinstance(row["count"], int) or row["count"] < 1):
            raise ValueError("invalid window")
        datetime.fromisoformat(row["minute"].replace("Z", "+00:00"))
        normalized.append({"minute": row["minute"], "count": row["count"]})
    normalized.sort(key=lambda row: row["minute"])
    if len({row["minute"] for row in normalized}) != len(normalized) or sum(row["count"] for row in normalized) != unique_count:
        raise ValueError("inconsistent window counts")
    label = f"Replay of a real pipeline run recorded on {recorded_at[:10]} — NOT LIVE"
    limitations = ["public USGS observations only; no raw event content",
                   "source completeness and replay beyond Kafka retention are not established",
                   "hashes verify artifact integrity, not source authenticity",
                   "anomaly scores are uncalibrated; missing minutes are not zero"]
    analysis = {"method": "rolling_mad_observed_windows", "version": "1",
                "baseline_min": 5, "baseline_limit": 20,
                "mad_scale": 1.4826, "threshold": 3.5,
                "calibration": "uncalibrated heuristic; not a probability"}
    run = {
        "schema": "livelens.pipeline-run/1", "mode": "PIPELINE_REPLAY",
        "capture": "public_usgs_https_snapshot", "recorded_at": recorded_at,
        "input_observations": input_count, "unique_observations": unique_count,
        "input_sha256": input_sha256, "projection_sha256": projection_sha256,
        "independent_projections_match": True, "windows": normalized,
        "anomalies": _v1_anomalies(normalized), "analysis": analysis, "limitations": limitations,
    }
    run_raw = _encoded(run)
    run_hash = _sha(run_raw)
    demo = {"schema": "livelens.demo-replay/1", "mode": "DEMO_REPLAY", "banner": label,
            "recorded_at": recorded_at, "freshness_basis": "recording time; not current live freshness",
            "source": "usgs.earthquake.summary", "source_status": "historical_not_live",
            "attribution": "Credit: U.S. Geological Survey, Department of the Interior/USGS",
            "pipeline_run_sha256": run_hash, "windows": normalized, "anomalies": run["anomalies"], "analysis": analysis,
            "limitations": limitations}
    demo_raw = _encoded(demo)
    manifest = {"schema": "livelens.demo-manifest/1", "mode": "DEMO_REPLAY", "banner": label,
                "recorded_at": recorded_at, "pipeline_run_sha256": run_hash,
                "demo_sha256": _sha(demo_raw), "integrity": "hashes do not authenticate source origin"}
    return {"pipeline_run.json": run_raw, "demo.json": demo_raw, "manifest.json": _encoded(manifest)}


def verify(files):
    """Verify canonical bytes, hash links and all allowlisted fields."""
    if set(files) != {"pipeline_run.json", "demo.json", "manifest.json"}:
        raise ValueError("invalid artifact set")
    try:
        if any(not isinstance(raw, bytes) or len(raw) > MAX_BYTES for raw in files.values()):
            raise ValueError("invalid artifact size")
        parsed = {name: json.loads(raw) for name, raw in files.items()}
        run = parsed["pipeline_run.json"]
        if not isinstance(run, dict):
            raise ValueError("invalid run")
        expected = artifacts(recorded_at=run["recorded_at"], input_count=run["input_observations"],
                             unique_count=run["unique_observations"], input_sha256=run["input_sha256"],
                             projection_sha256=run["projection_sha256"], windows=run["windows"])
        if not all(hmac.compare_digest(files[name], expected[name]) for name in files):
            raise ValueError("artifact mismatch")
        return {"mode": "DEMO_REPLAY", "recorded_at": run["recorded_at"],
                "integrity": "valid", "source_authentication": "not provided"}
    except (ValueError, TypeError, KeyError, UnicodeDecodeError, OverflowError):
        raise ValueError("invalid replay artifacts") from None
