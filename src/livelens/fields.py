"""Bounded, sanitised display fields derived for the Data Explorer.

This is the per-source allow-list that Silver persists alongside envelope identity: never a raw
payload, never an unbounded string. Every extractor returns only the keys listed in
``DISPLAY_FIELDS`` and drops a field it cannot represent (missing, wrong type, empty after
sanitising), so the Explorer renders an explicit "not provided" instead of an empty string.
"""

from __future__ import annotations

import base64
import binascii
import csv
import io
import json
import math

from livelens import contract

MAX_TEXT = 200
MAX_CSV_COLUMNS = 8
MAX_CSV_FIELD = 200
MAX_HEADER_NAME = 48
HEADER_TOKEN = ";header="
CSV_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")

DISPLAY_FIELDS = {
    contract.WIKIMEDIA: (
        ("page_title", "Page title", "text"),
        ("namespace", "Namespace", "text"),
        ("change_type", "Change type", "text"),
        ("bot", "Bot", "text"),
        ("minor", "Minor edit", "text"),
        ("comment", "Comment", "text"),
    ),
    contract.USGS: (
        ("place", "Place", "text"),
        ("magnitude", "Magnitude", "number"),
        ("magnitude_type", "Magnitude type", "text"),
        ("depth_km", "Depth (km)", "number"),
        ("alert", "Alert level", "text"),
    ),
    contract.UPLOAD_CSV: (
        ("csv_columns", "Columns", "text"),
    ),
}


def sanitise_text(value, limit=MAX_TEXT):
    """Strip control characters, collapse whitespace and cap the length; None when empty."""
    if not isinstance(value, str):
        return None
    cleaned = "".join(char for char in value if ord(char) >= 32 and ord(char) != 127)
    cleaned = " ".join(cleaned.split()).strip()
    return cleaned[:limit] or None


def neutralise(value):
    """Neutralise a spreadsheet formula trigger the same way the CSV export already does."""
    if isinstance(value, str) and value[:1] in CSV_FORMULA_PREFIXES:
        return "'" + value
    return value


def _flag(value):
    if value is True:
        return "true"
    if value is False:
        return "false"
    return None


def _number(value):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    if not math.isfinite(value):
        return None
    return round(float(value), 3)


def encode_header(header):
    """Encode a bounded header into the CSV cursor token so Silver can label row cells."""
    capped = []
    for index, name in enumerate(header[:MAX_CSV_COLUMNS]):
        label = sanitise_text(name, MAX_HEADER_NAME) or f"column {index + 1}"
        capped.append(label)
    raw = json.dumps(capped, separators=(",", ":")).encode("utf-8")
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def _decode_header(cursor):
    if not isinstance(cursor, str) or HEADER_TOKEN not in cursor:
        return None
    token = cursor.split(HEADER_TOKEN, 1)[1].split(";", 1)[0]
    try:
        padded = token + "=" * (-len(token) % 4)
        value = json.loads(base64.urlsafe_b64decode(padded.encode("ascii")))
    except (ValueError, UnicodeError, binascii.Error):
        return None
    if not isinstance(value, list) or len(value) > MAX_CSV_COLUMNS:
        return None
    return [label for label in value if isinstance(label, str)][:MAX_CSV_COLUMNS]


def _csv_columns(raw, cursor):
    header = _decode_header(cursor)
    try:
        text = raw.decode("utf-8")
        row = next(csv.reader(io.StringIO(text, newline=""), strict=True))
    except (UnicodeError, csv.Error, StopIteration):
        return None
    if not header:
        header = [f"column {index + 1}" for index in range(min(len(row), MAX_CSV_COLUMNS))]
    columns = []
    for index, value in enumerate(row[:MAX_CSV_COLUMNS]):
        name = header[index] if index < len(header) else f"column {index + 1}"
        columns.append({"name": name, "value": neutralise(sanitise_text(value, MAX_CSV_FIELD))})
    return columns or None


def extract(source, *, event=None, raw=None, cursor=None):
    """Return the allowed, bounded display fields for one record; never raises on bad payload."""
    try:
        if source == contract.WIKIMEDIA:
            if not isinstance(event, dict):
                return {}
            values = {
                "page_title": sanitise_text(event.get("title")),
                "namespace": (str(event["namespace"])
                              if isinstance(event.get("namespace"), int)
                              and not isinstance(event.get("namespace"), bool) else None),
                "change_type": sanitise_text(event.get("type")),
                "bot": _flag(event.get("bot")),
                "minor": _flag(event.get("minor")),
                "comment": sanitise_text(event.get("comment")),
            }
        elif source == contract.USGS:
            if not isinstance(event, dict):
                return {}
            properties = event.get("properties")
            if not isinstance(properties, dict):
                return {}
            geometry = event.get("geometry")
            coordinates = geometry.get("coordinates") if isinstance(geometry, dict) else None
            depth = coordinates[2] if isinstance(coordinates, list) and len(coordinates) > 2 else None
            values = {
                "place": sanitise_text(properties.get("place")),
                "magnitude": _number(properties.get("mag")),
                "magnitude_type": sanitise_text(properties.get("magType")),
                "depth_km": _number(depth),
                "alert": sanitise_text(properties.get("alert")),
            }
        elif source == contract.UPLOAD_CSV:
            if raw is None:
                return {}
            values = {"csv_columns": _csv_columns(raw, cursor)}
        else:
            return {}
    except (KeyError, TypeError, ValueError, OverflowError):
        return {}
    return {key: value for key, value in values.items() if value is not None or key == "csv_columns"}


def summary(source, data):
    """Render stored display fields as one bounded string for the CSV export column."""
    if not isinstance(data, dict):
        return None
    if source == contract.UPLOAD_CSV:
        columns = data.get("csv_columns")
        if not isinstance(columns, list):
            return None
        parts = []
        for column in columns[:MAX_CSV_COLUMNS]:
            if not isinstance(column, dict):
                continue
            name = sanitise_text(column.get("name"), MAX_HEADER_NAME) or "column"
            value = column.get("value")
            parts.append(f"{name}: {value if value is not None else 'not provided'}")
        return neutralise("; ".join(parts)) or None
    return None
