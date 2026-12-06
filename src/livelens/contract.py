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

import jsonschema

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


def _load_schema() -> dict:
    with open(os.path.normpath(SCHEMA_PATH), encoding="utf-8") as fh:
        return json.load(fh)


SCHEMA = _load_schema()
jsonschema.Draft202012Validator.check_schema(SCHEMA)
SCHEMA_VALIDATOR = jsonschema.Draft202012Validator(
    SCHEMA, format_checker=jsonschema.Draft202012Validator.FORMAT_CHECKER)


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
    source = record.get("source_id")
    try:
        raw = decode_payload(payload)
    except (ValueError, binascii.Error, UnicodeDecodeError):
        return None
    try:
        if source == UPLOAD_CSV:
            # A CSV row is not JSON: dispatch by source before any JSON parsing.
            cursor = (record.get("producer") or {}).get("cursor") or ""
            parts = dict(p.split("=", 1) for p in cursor.split(";") if "=" in p)
            file_sha, row = parts["file_sha256"], int(parts["row"])
            return csv_event_id(file_sha, row), csv_entity_id(file_sha, row)
        body = json.loads(raw)
    except (ValueError, KeyError, TypeError, binascii.Error, UnicodeDecodeError):
        return None
    try:
        if source == WIKIMEDIA:
            return wikimedia_event_id(body), wikimedia_entity_id(body)
        if source == USGS:
            return usgs_event_id(body), usgs_entity_id(body)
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


def _map_schema_error(error) -> "QuarantineFinding":
    """Map a JSON Schema violation onto the closed quarantine vocabulary."""
    path = list(error.path)
    validator = error.validator
    if validator == "required":
        return QuarantineFinding("Q_MISSING_FIELD", error.message)
    if validator == "additionalProperties":
        return QuarantineFinding("Q_FIELD_TYPE", f"unexpected field ({error.message})")
    if validator == "format":
        return QuarantineFinding("Q_EVENT_TIME_INVALID", f"{'.'.join(map(str, path))}: {error.message}")
    if validator == "maxLength":
        return QuarantineFinding("Q_FIELD_TOO_LARGE", f"{'.'.join(map(str, path))}: {error.message}")
    if validator in ("maximum", "minimum", "exclusiveMaximum", "exclusiveMinimum"):
        if path[:1] == ["payload"] and path[1:2] == ["bytes"]:
            return QuarantineFinding("Q_PAYLOAD_TOO_LARGE", error.message)
        return QuarantineFinding("Q_FIELD_TYPE", f"{'.'.join(map(str, path))}: {error.message}")
    if validator == "pattern" and path and path[0] in ("event_id", "entity_id"):
        return QuarantineFinding("Q_EVENT_ID_MISMATCH", error.message)
    if validator in ("enum", "type", "pattern", "const", "minLength", "minItems", "maxItems"):
        return QuarantineFinding("Q_FIELD_TYPE", f"{'.'.join(map(str, path))}: {error.message}")
    return QuarantineFinding("Q_SCHEMA_INVALID", f"{'.'.join(map(str, path))}: {error.message}")


def validate_record(record: dict, now: datetime | None = None, check_identity: bool = True) -> list:
    """Admission check: the frozen JSON Schema **plus** semantics the schema cannot express.

    Two layers, both mandatory:

    1. the frozen schema in ``docs/contracts/bronze_envelope.schema.json`` — required fields, nested
       object shapes, types, enums, lengths, patterns, numeric bounds, ``additionalProperties: false``
       everywhere and ``format: date-time`` with a format checker;
    2. semantics JSON Schema cannot see — that ``payload.bytes`` and ``payload.sha256`` describe the
       actual decoded bytes, that ``event_time`` is within ten years of now, and that the declared
       ``event_id``/``entity_id`` are exactly the ones derived from the payload.

    Returns a list of findings; an empty list means admitted. A caller must never produce a record for
    which this returns anything, and must count each rejection by code.
    """
    findings: list = []
    if not isinstance(record, dict):
        return [QuarantineFinding("Q_SCHEMA_INVALID", "record is not an object")]

    for error in sorted(SCHEMA_VALIDATOR.iter_errors(record), key=lambda e: list(e.path)):
        findings.append(_map_schema_error(error))
    if findings:
        return findings

    if record["source_id"] not in SUPPORTED_SOURCES:
        findings.append(QuarantineFinding("Q_SOURCE_SCHEMA_UNKNOWN", f"unknown source_id {record['source_id']!r}"))
    if record["retention_class"] not in RETENTION_CLASSES:
        findings.append(QuarantineFinding("Q_FIELD_TYPE", f"unknown retention_class {record['retention_class']!r}"))

    _parse_time(record["event_time"], "event_time", now, findings)
    _parse_time(record["ingest_time"], "ingest_time", None, findings)

    payload = record["payload"]
    try:
        raw = decode_payload(payload)
    except (ValueError, binascii.Error, UnicodeDecodeError) as exc:
        findings.append(QuarantineFinding("Q_ENCODING_INVALID", f"payload.data does not decode: {exc}"))
        raw = b""
    if len(raw) != payload["bytes"]:
        findings.append(QuarantineFinding("Q_SCHEMA_INVALID",
                                          f"payload.bytes {payload['bytes']} != decoded {len(raw)}"))
    actual = hashlib.sha256(raw).hexdigest()
    if payload["sha256"] != actual:
        findings.append(QuarantineFinding("Q_SCHEMA_INVALID", "payload.sha256 does not match the bytes"))
    if len(raw) > MAX_PAYLOAD_BYTES:
        findings.append(QuarantineFinding("Q_PAYLOAD_TOO_LARGE", f"payload {len(raw)} bytes"))

    if record["source_id"] == UPLOAD_CSV:
        if not payload["media_type"].startswith("text/"):
            findings.append(QuarantineFinding("Q_FIELD_TYPE", "csv payload media_type must be text/*"))
        if payload["encoding"] != "utf-8":
            findings.append(QuarantineFinding("Q_ENCODING_INVALID", "csv payload must be utf-8"))
        if b"\x00" in raw:
            findings.append(QuarantineFinding("Q_ENCODING_INVALID", "csv payload contains NUL bytes"))

    if check_identity:
        ids = derived_ids(record)
        if ids is None:
            findings.append(QuarantineFinding("Q_SCHEMA_INVALID",
                                              "payload or cursor does not allow identity re-derivation"))
        else:
            if ids[0] != record["event_id"]:
                findings.append(QuarantineFinding("Q_EVENT_ID_MISMATCH",
                                                  f"declared event_id does not match payload ({ids[0]})"))
            if ids[1] != record["entity_id"]:
                findings.append(QuarantineFinding("Q_EVENT_ID_MISMATCH",
                                                  f"declared entity_id does not match payload ({ids[1]})"))
    return findings


def admit(records: list, now: datetime | None = None) -> tuple[list, list]:
    """Split records into (admitted, refused) where refused is ``[(record, findings)]``.

    This is the boundary helper every producer must use: nothing in ``refused`` may be produced.
    """
    admitted: list = []
    refused: list = []
    for record in records:
        findings = validate_record(record, now=now)
        if findings:
            refused.append((record, findings))
        else:
            admitted.append(record)
    return admitted, refused


def require_admitted(records: list, now: datetime | None = None) -> None:
    """Raise on the first record that fails admission. Every producer must call this before sending."""
    for index, record in enumerate(records):
        findings = validate_record(record, now=now)
        if findings:
            raise ValueError(f"record {index} refused by admission: {findings[0]['code']}: {findings[0]['detail']}")


def utcnow() -> datetime:
    return datetime.now(timezone.utc)
