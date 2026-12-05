"""Bronze envelope contract: deterministic identities, admission validation, schema path.

Pure functions, no I/O and no third-party imports. Adapters call :func:`validate_record` before producing;
Silver recomputes identities to detect an adapter bug. The rules are documented in
``docs/contracts/bronze_envelope.md`` and pinned by ``tests/test_contract.py``.
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import json
import os
from datetime import datetime, timedelta, timezone

SCHEMA_VERSION = "bronze.envelope/1"
RETENTION_CLASS = "short_24h"
MAX_PAYLOAD_BYTES = 1024 * 1024
SCHEMA_PATH = os.path.join(os.path.dirname(__file__), "..", "..", "docs", "contracts", "bronze_envelope.schema.json")

WIKIMEDIA = "wikimedia.recentchange"
USGS = "usgs.earthquake.summary"
UPLOAD_CSV = "upload.csv"

SUPPORTED_SOURCES = (WIKIMEDIA, USGS, UPLOAD_CSV)
TRANSPORTS = ("SSE", "WEBSOCKET", "HTTP_POLL", "FILE_TAIL", "FILE_STATIC", "UNKNOWN")
TIME_BASES = ("source_declared", "source_modified", "file_mtime", "unknown")
RETENTION_CLASSES = ("short_24h",)
MAX_EVENT_SKEW = timedelta(days=3650)


def _digest(*parts: object) -> str:
    return "sha256:" + hashlib.sha256("|".join(str(p) for p in parts).encode("utf-8")).hexdigest()


def canonical_json(value: object) -> bytes:
    """Stable serialisation for hashing (sorted keys, no whitespace, UTF-8)."""
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")


# ---------------------------------------------------------------- identities

def wikimedia_event_id(event: dict) -> str:
    """Identity of one recent-change event (``rc_id``, scoped by wiki domain)."""
    meta = event["meta"]
    if event.get("id") is not None:
        return _digest(WIKIMEDIA, meta["domain"], event["id"])
    return _digest(WIKIMEDIA, event["wiki"], meta["id"])


def wikimedia_entity_id(event: dict) -> str:
    """Identity of the page the change is about, as observed (a move yields a new id)."""
    return _digest("wikimedia.page", event["wiki"], event["namespace"], event["title"])


def usgs_entity_id(feature: dict) -> str:
    """Identity of the earthquake, stable across revisions."""
    return _digest("usgs.earthquake", feature["id"])


def observation_digest(feature: dict) -> str:
    """SHA-256 of the observation's canonical content (properties + geometry).

    Two different observations of the same earthquake therefore never share an event id, even if
    USGS publishes them with the same ``updated`` stamp.
    """
    body = {"properties": feature.get("properties"), "geometry": feature.get("geometry")}
    return hashlib.sha256(canonical_json(body)).hexdigest()


def usgs_event_id(feature: dict) -> str:
    """Identity of one observation of an earthquake: entity, revision stamp, content digest.

    Redelivery of the same bytes yields the same id. A revision with a new ``updated`` yields a new
    id. A content change at an unchanged ``updated`` also yields a new id, because the content
    digest is part of the key — so corrections are never silently merged into the previous record.
    """
    updated = feature.get("properties", {}).get("updated")
    if updated is None:
        raise ValueError("usgs feature without properties.updated cannot be given a revision identity")
    return _digest(USGS, feature["id"], updated, observation_digest(feature))


def csv_entity_id(file_sha256: str, row_number: int) -> str:
    """Identity of one data row of an immutable file."""
    if row_number < 1:
        raise ValueError("row_number is 1-based")
    return _digest("upload.row", file_sha256, row_number)


def csv_event_id(file_sha256: str, row_number: int) -> str:
    """A CSV row is not revised in place, so observation identity equals entity identity."""
    return csv_entity_id(file_sha256, row_number)


def derived_ids(record: dict) -> tuple[str, str] | None:
    """Recompute ``(event_id, entity_id)`` from the record's own payload, or None if impossible.

    Used at admission and by Silver. Only the sources whose payload can be parsed without knowing
    which adapter produced it are covered; CSV needs the original file hash, which the CSV adapter
    records in ``producer.cursor`` as ``file_sha256=<hex>;row=<n>``.
    """
    payload = record.get("payload") or {}
    try:
        raw = decode_payload(payload)
        body = json.loads(raw)
    except (ValueError, binascii.Error, UnicodeDecodeError):
        return None
    source = record.get("source_id")
    try:
        if source == WIKIMEDIA:
            return wikimedia_event_id(body), wikimedia_entity_id(body)
        if source == USGS:
            return usgs_event_id(body), usgs_entity_id(body)
        if source == UPLOAD_CSV:
            cursor = (record.get("producer") or {}).get("cursor") or ""
            parts = dict(p.split("=", 1) for p in cursor.split(";") if "=" in p)
            return csv_event_id(parts["file_sha256"], int(parts["row"])), csv_entity_id(
                parts["file_sha256"], int(parts["row"]))
    except (KeyError, ValueError, TypeError):
        return None
    return None


# ---------------------------------------------------------------- payload bytes

def decode_payload(payload: dict) -> bytes:
    """Decode ``payload.data`` back to the original bytes, raising on malformed input."""
    encoding = payload.get("encoding")
    data = payload.get("data")
    if not isinstance(data, str):
        raise ValueError("payload.data must be a string")
    if encoding == "utf-8":
        return data.encode("utf-8")
    if encoding == "base64":
        return base64.b64decode(data, validate=True)
    raise ValueError(f"unknown payload.encoding {encoding!r}")


# ---------------------------------------------------------------- admission

class QuarantineFinding(dict):
    """A quarantine finding: ``code`` from the closed vocabulary plus a detail string."""

    def __init__(self, code: str, detail: str):
        super().__init__(code=code, detail=detail)
        self.code = code
        self.detail = detail

    def __repr__(self) -> str:  # pragma: no cover - debugging aid
        return f"{self.code}: {self.detail}"


def _parse_time(value: object, field: str, now: datetime | None, errors: list) -> None:
    if not isinstance(value, str):
        errors.append(QuarantineFinding("Q_MISSING_FIELD", f"{field} must be an RFC 3339 string"))
        return
    text = value[:-1] + "+00:00" if value.endswith("Z") else value
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError:
        errors.append(QuarantineFinding("Q_EVENT_TIME_INVALID", f"{field} is not parseable: {value!r}"))
        return
    if parsed.tzinfo is None:
        errors.append(QuarantineFinding("Q_EVENT_TIME_INVALID", f"{field} has no timezone: {value!r}"))
        return
    if now is not None and abs(parsed - now) > MAX_EVENT_SKEW:
        errors.append(QuarantineFinding("Q_EVENT_TIME_INVALID", f"{field} is more than 10 years from now"))


def validate_record(record: dict, now: datetime | None = None, check_identity: bool = True) -> list:
    """Admission check. Returns a list of findings; an empty list means admitted.

    This is enforcement, not documentation: it checks structure, enum values, actual decoded payload
    size, the payload hash, timestamp parseability and (when the payload is parseable) that the
    declared identities match the ones derived from the payload. A caller must not produce a record
    for which this returns anything, and must count each rejection by code.
    """
    errors: list = []
    if not isinstance(record, dict):
        return [QuarantineFinding("Q_SCHEMA_INVALID", "record is not an object")]

    required = ("schema_version", "source_id", "event_id", "entity_id", "event_time", "event_time_basis",
                "ingest_time", "retention_class", "source_schema", "payload", "hints", "producer")
    for field in required:
        if field not in record:
            errors.append(QuarantineFinding("Q_MISSING_FIELD", f"missing {field}"))
    allowed = set(required)
    for field in sorted(set(record) - allowed):
        errors.append(QuarantineFinding("Q_FIELD_TYPE", f"unexpected field {field}"))
    if errors:
        return errors

    if record["schema_version"] != SCHEMA_VERSION:
        errors.append(QuarantineFinding("Q_UNSUPPORTED_SCHEMA_VERSION", f"schema_version {record['schema_version']!r}"))
    if record["source_id"] not in SUPPORTED_SOURCES:
        errors.append(QuarantineFinding("Q_SOURCE_SCHEMA_UNKNOWN", f"unknown source_id {record['source_id']!r}"))
    if record["retention_class"] not in RETENTION_CLASSES:
        errors.append(QuarantineFinding("Q_FIELD_TYPE", f"unknown retention_class {record['retention_class']!r}"))
    if record["event_time_basis"] not in TIME_BASES:
        errors.append(QuarantineFinding("Q_FIELD_TYPE", f"unknown event_time_basis {record['event_time_basis']!r}"))

    for field in ("event_id", "entity_id"):
        value = record[field]
        if not (isinstance(value, str) and value.startswith("sha256:") and len(value) == 71
                and all(c in "0123456789abcdef" for c in value[7:])):
            errors.append(QuarantineFinding("Q_EVENT_ID_MISMATCH", f"{field} is not sha256:<64 hex>"))

    _parse_time(record["event_time"], "event_time", now, errors)
    _parse_time(record["ingest_time"], "ingest_time", None, errors)
    if record["source_schema"] is not None and not isinstance(record["source_schema"], str):
        errors.append(QuarantineFinding("Q_FIELD_TYPE", "source_schema must be a string or null"))

    hints = record["hints"] if isinstance(record["hints"], dict) else {}
    if hints.get("transport") not in TRANSPORTS:
        errors.append(QuarantineFinding("Q_FIELD_TYPE", f"unknown transport hint {hints.get('transport')!r}"))
    if hints.get("workload") is not None:
        errors.append(QuarantineFinding("Q_FIELD_TYPE", "hints.workload must be null in Bronze"))

    payload = record["payload"] if isinstance(record["payload"], dict) else {}
    payload_complete = True
    for field in ("encoding", "media_type", "bytes", "sha256", "data"):
        if field not in payload:
            errors.append(QuarantineFinding("Q_MISSING_FIELD", f"missing payload.{field}"))
            payload_complete = False
    if payload_complete:
        try:
            raw = decode_payload(payload)
        except (ValueError, binascii.Error, UnicodeDecodeError) as exc:
            errors.append(QuarantineFinding("Q_ENCODING_INVALID", f"payload.data does not decode: {exc}"))
            raw = b""
        declared = payload.get("bytes")
        if not isinstance(declared, int) or isinstance(declared, bool):
            errors.append(QuarantineFinding("Q_FIELD_TYPE", "payload.bytes must be an integer"))
        else:
            if len(raw) != declared:
                errors.append(QuarantineFinding("Q_SCHEMA_INVALID",
                                               f"payload.bytes {declared} != decoded {len(raw)}"))
            if declared > MAX_PAYLOAD_BYTES or len(raw) > MAX_PAYLOAD_BYTES:
                errors.append(QuarantineFinding("Q_PAYLOAD_TOO_LARGE",
                                                f"payload {max(declared, len(raw))} bytes"))
        digest = payload.get("sha256")
        actual = hashlib.sha256(raw).hexdigest()
        if not isinstance(digest, str) or digest != actual:
            errors.append(QuarantineFinding("Q_SCHEMA_INVALID", "payload.sha256 does not match the bytes"))

    producer = record["producer"] if isinstance(record["producer"], dict) else {}
    for field in ("adapter_id", "adapter_version", "instance_id", "host", "sequence", "attempt"):
        if field not in producer:
            errors.append(QuarantineFinding("Q_MISSING_FIELD", f"missing producer.{field}"))
    if errors:
        return errors

    if check_identity:
        ids = derived_ids(record)
        if ids is None:
            errors.append(QuarantineFinding("Q_SCHEMA_INVALID", "payload is not parseable for identity re-derivation"))
        else:
            if ids[0] != record["event_id"]:
                errors.append(QuarantineFinding("Q_EVENT_ID_MISMATCH",
                                               f"declared event_id does not match payload ({ids[0]})"))
            if ids[1] != record["entity_id"]:
                errors.append(QuarantineFinding("Q_EVENT_ID_MISMATCH",
                                               f"declared entity_id does not match payload ({ids[1]})"))
    return errors


def utcnow() -> datetime:
    return datetime.now(timezone.utc)
