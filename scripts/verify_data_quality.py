"""AC-V2-06 data-quality expectations as code, with a reconciled stored run.

Every declared expectation is a small pure function over one Bronze envelope. A record is admitted
only when all expectations pass; each failure is one of the closed reason codes from the frozen
contract. Duplicates are counted separately because they are not a quality failure.

The run uses a controlled fixture so the expected failure count per expectation is known, and checks
the reconciliation `input = accepted + quarantined + duplicates`.

Usage:
    python scripts/verify_data_quality.py
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from typing import Callable

import os

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(HERE, "src"))
sys.path.insert(0, os.path.join(HERE, "scripts"))

from livelens import contract, evolution  # noqa: E402
from verify_schema_evolution import envelope  # noqa: E402

SUPPORTED_BASES = {"source_declared", "source_modified", "file_mtime"}
ID_PATTERN = "sha256:"


def dq_schema_version(record):
    if record.get("schema_version") not in evolution.SUPPORTED:
        return "Q_UNSUPPORTED_SCHEMA_VERSION"
    return None


def dq_required_fields(record):
    required = ("schema_version", "source_id", "event_id", "entity_id", "event_time",
                "event_time_basis", "payload", "producer")
    if any(record.get(k) is None for k in required):
        return "Q_MISSING_FIELD"
    return None


def dq_identity_format(record):
    for key in ("event_id", "entity_id"):
        value = record.get(key)
        if not isinstance(value, str) or not value.startswith(ID_PATTERN) or len(value) != 71:
            return "Q_SCHEMA_INVALID"
    return None


def dq_event_time(record):
    try:
        moment = datetime.fromisoformat(record["event_time"].replace("Z", "+00:00"))
    except (KeyError, TypeError, ValueError):
        return "Q_EVENT_TIME_INVALID"
    if abs((datetime.now(timezone.utc) - moment.astimezone(timezone.utc)).days) > 3650:
        return "Q_EVENT_TIME_INVALID"
    return None


def dq_time_basis(record):
    if record.get("event_time_basis") not in SUPPORTED_BASES:
        return "Q_SCHEMA_INVALID"
    if record.get("source_id") != contract.UPLOAD_CSV and record["event_time_basis"] != "source_declared":
        return "Q_SCHEMA_INVALID"
    return None


def dq_payload(record):
    payload = record.get("payload") or {}
    raw = payload.get("data")
    if raw is None:
        return "Q_MISSING_FIELD"
    try:
        body = raw.encode("utf-8") if payload.get("encoding") == "utf-8" else None
        if body is None:
            import base64
            body = base64.b64decode(raw, validate=True)
    except (ValueError, TypeError):
        return "Q_ENCODING_INVALID"
    if len(body) > contract.MAX_PAYLOAD_BYTES:
        return "Q_PAYLOAD_TOO_LARGE"
    if len(body) != payload.get("bytes"):
        return "Q_SCHEMA_INVALID"
    import hashlib
    if hashlib.sha256(body).hexdigest() != payload.get("sha256"):
        return "Q_SCHEMA_INVALID"
    return None


def dq_identity_matches(record):
    try:
        derived = contract.derived_ids(record)
    except (KeyError, ValueError, TypeError):
        return "Q_SCHEMA_INVALID"
    if derived is None:
        return "Q_SCHEMA_INVALID"
    if derived[0] != record.get("event_id") or derived[1] != record.get("entity_id"):
        return "Q_EVENT_ID_MISMATCH"
    return None


EXPECTATIONS: list[tuple[str, Callable]] = [
    ("DQ_SCHEMA_VERSION", dq_schema_version),
    ("DQ_REQUIRED_FIELDS", dq_required_fields),
    ("DQ_IDENTITY_FORMAT", dq_identity_format),
    ("DQ_EVENT_TIME", dq_event_time),
    ("DQ_TIME_BASIS", dq_time_basis),
    ("DQ_PAYLOAD", dq_payload),
    ("DQ_IDENTITY_MATCHES", dq_identity_matches),
]


def evaluate(record):
    for name, check in EXPECTATIONS:
        reason = check(record)
        if reason:
            return name, reason
    return None, None


def build_fixture():
    valid = [envelope(i) for i in range(200)]
    violations = {}

    bad_version = [envelope(200 + i, "bronze.envelope/9") for i in range(20)]
    bad_missing = [envelope(240 + i, drop="entity_id") for i in range(20)]
    bad_time = []
    for i in range(20):
        record = envelope(280 + i)
        record["event_time"] = "not-a-timestamp"
        bad_time.append(record)
    bad_identity = []
    for i in range(20):
        record = envelope(320 + i)
        record["event_id"] = "sha256:" + "0" * 64
        bad_identity.append(record)
    big = [envelope(360 + i) for i in range(5)]
    for record in big:
        record["payload"]["data"] = "x" * (contract.MAX_PAYLOAD_BYTES + 1)
        record["payload"]["bytes"] = contract.MAX_PAYLOAD_BYTES + 1
        import hashlib
        record["payload"]["sha256"] = hashlib.sha256(record["payload"]["data"].encode()).hexdigest()
    duplicates = [valid[0] for _ in range(20)]

    violations.update({
        "DQ_SCHEMA_VERSION": bad_version,
        "DQ_REQUIRED_FIELDS": bad_missing,
        "DQ_EVENT_TIME": bad_time,
        "DQ_IDENTITY_MATCHES": bad_identity,
        "DQ_PAYLOAD": big,
    })
    stream = valid + bad_version + bad_missing + bad_time + bad_identity + big + duplicates
    return stream, violations, len(valid), len(duplicates)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()
    from livelens.silver import Silver
    import tempfile

    stream, injected, valid_count, duplicate_count = build_fixture()
    silver = Silver(os.path.join(tempfile.mkdtemp(prefix="dq-"), "silver.sqlite3"))
    accepted = 0
    duplicates = 0
    per_expectation = {}
    per_reason = {}
    try:
        for record in stream:
            failed, reason = evaluate(record)
            if failed:
                per_expectation[failed] = per_expectation.get(failed, 0) + 1
                per_reason[reason] = per_reason.get(reason, 0) + 1
                continue
            normalized, reason = evolution.admit(record)
            if reason:
                per_reason[reason] = per_reason.get(reason, 0) + 1
                continue
            if silver.apply(normalized):
                accepted += 1
            else:
                duplicates += 1
    finally:
        silver.close()
    total = len(stream)
    result = {
        "gate": "AC-V2-06",
        "expectations": [name for name, _ in EXPECTATIONS],
        "input": total,
        "accepted": accepted,
        "quarantined": sum(per_expectation.values()),
        "duplicates": duplicates,
        "reconciles": accepted + sum(per_expectation.values()) + duplicates == total,
        "injected_counts": {k: len(v) for k, v in injected.items()},
        "per_expectation": dict(sorted(per_expectation.items())),
        "per_reason": dict(sorted(per_reason.items())),
        "expected_valid": valid_count,
        "expected_duplicates": duplicate_count,
        "valid_preserved": accepted == valid_count,
    }
    print(json.dumps(result, indent=2, sort_keys=True))
    return 0 if result["reconciles"] and result["valid_preserved"] else 2


if __name__ == "__main__":
    sys.exit(main())
