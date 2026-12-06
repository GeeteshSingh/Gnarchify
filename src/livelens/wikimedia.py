"""Construct Wikimedia Bronze envelopes without retaining or logging raw events."""

import hashlib
import json
from datetime import datetime, timezone

from livelens import contract


def envelope(raw: bytes, *, instance_id: str, host: str, sequence: int, cursor: str | None,
             received_at: datetime, endpoint: str = "https://stream.wikimedia.org/v2/stream/recentchange") -> dict:
    """Build and validate an envelope from one SSE data payload.

    Callers must route failures to quarantine; this function does not persist anything.
    """
    if len(raw) > contract.MAX_PAYLOAD_BYTES:
        raise ValueError("Q_PAYLOAD_TOO_LARGE")
    if received_at.tzinfo is None:
        raise ValueError("received_at must be timezone-aware")
    try:
        text = raw.decode("utf-8")
        event = json.loads(text)
        if not isinstance(event, dict):
            raise ValueError("event must be an object")
        result = {
            "schema_version": contract.SCHEMA_VERSION,
            "source_id": contract.WIKIMEDIA,
            "event_id": contract.wikimedia_event_id(event),
            "entity_id": contract.wikimedia_entity_id(event),
            "event_time": event["meta"]["dt"],
            "event_time_basis": "source_declared",
            "ingest_time": received_at.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
            "retention_class": contract.RETENTION_CLASS,
            "source_schema": event.get("$schema"),
            "payload": {
                "encoding": "utf-8",
                "media_type": "application/json",
                "bytes": len(raw),
                "sha256": hashlib.sha256(raw).hexdigest(),
                "data": text,
            },
            "hints": {"transport": "SSE", "workload": None},
            "producer": {
                "adapter_id": "wikimedia.recentchange.sse",
                "adapter_version": "0.1.0",
                "instance_id": instance_id,
                "host": host,
                "sequence": sequence,
                "endpoint": endpoint,
                "cursor": cursor,
                "attempt": 1,
                "http_status": 200,
                "etag": None,
                "last_modified": None,
            },
        }
    except (UnicodeDecodeError, json.JSONDecodeError, KeyError, TypeError) as exc:
        raise ValueError("Q_SOURCE_SCHEMA_UNKNOWN") from exc
    findings = contract.validate_record(result, now=received_at)
    if findings:
        raise ValueError(findings[0]["code"])
    return result
