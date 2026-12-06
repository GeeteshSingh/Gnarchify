"""Bounded USGS feature and CSV row admission; no raw input is logged."""

import csv
import hashlib
import io
import json
import math
import sqlite3
import time
from datetime import datetime, timezone
from urllib.request import Request, urlopen

from livelens import contract, fields

MAX_DOCUMENT = 1024 * 1024
MAX_ROWS = 1000
MAX_COLUMNS = 64
MAX_FIELD = 4096
USGS_URL = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_hour.geojson"


class SnapshotError(ValueError):
    def __init__(self, total, invalid):
        super().__init__("Q_SOURCE_SCHEMA_UNKNOWN")
        self.total = total
        self.invalid = invalid


class PollState:
    """Persist attempt time before network access, including failed requests."""

    def __init__(self, path):
        self.db = sqlite3.connect(path)
        self.db.execute("PRAGMA synchronous=FULL")
        self.db.execute("CREATE TABLE IF NOT EXISTS polls (endpoint TEXT PRIMARY KEY, attempted REAL NOT NULL)")
        columns = {row[1] for row in self.db.execute("PRAGMA table_info(polls)")}
        additions = {
            "attempts": "INTEGER NOT NULL DEFAULT 0",
            "completed": "INTEGER NOT NULL DEFAULT 0",
            "unknown_loss_batches": "INTEGER NOT NULL DEFAULT 0",
            "potential_unacknowledged": "INTEGER NOT NULL DEFAULT 0",
            "invalid_features": "INTEGER NOT NULL DEFAULT 0",
            "stage": "TEXT NOT NULL DEFAULT 'idle'",
            "batch_total": "INTEGER",
            "acknowledged": "INTEGER NOT NULL DEFAULT 0",
            "last_reason": "TEXT",
            "accounting_since": "TEXT",
        }
        for name, definition in additions.items():
            if name not in columns:
                self.db.execute(f"ALTER TABLE polls ADD COLUMN {name} {definition}")
        since = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
        self.db.execute("UPDATE polls SET accounting_since=? WHERE accounting_since IS NULL", (since,))
        self.db.commit()

    def claim(self, endpoint, now):
        if not isinstance(endpoint, str) or not endpoint or len(endpoint) > 2048 or not math.isfinite(now):
            raise ValueError("invalid poll identity or clock")
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            previous = self.db.execute("SELECT attempted FROM polls WHERE endpoint=?", (endpoint,)).fetchone()
            if previous and now - previous[0] < 60:
                raise RuntimeError("USGS poll interval has not elapsed")
            if not previous and self.db.execute("SELECT count(*) FROM polls").fetchone()[0] >= 8:
                raise RuntimeError("poll state capacity reached")
            since = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
            self.db.execute("""INSERT INTO polls(endpoint, attempted, attempts, stage, accounting_since) VALUES (?, ?, 1, 'fetching', ?)
                ON CONFLICT(endpoint) DO UPDATE SET attempted=excluded.attempted, attempts=attempts+1,
                unknown_loss_batches=unknown_loss_batches+CASE WHEN stage IN ('fetching','publishing') THEN 1 ELSE 0 END,
                potential_unacknowledged=potential_unacknowledged+CASE WHEN stage='publishing'
                    THEN max(0, coalesce(batch_total,0)-acknowledged) ELSE 0 END,
                stage='fetching', batch_total=NULL, acknowledged=0, last_reason=NULL""", (endpoint, now, since))

    def batch(self, endpoint, total):
        if isinstance(total, bool) or not isinstance(total, int) or not 0 <= total <= MAX_ROWS:
            raise ValueError("invalid poll batch size")
        with self.db:
            cursor = self.db.execute("UPDATE polls SET stage='publishing', batch_total=? WHERE endpoint=? AND stage='fetching'",
                                     (total, endpoint))
            if cursor.rowcount != 1:
                raise RuntimeError("poll state transition failed")

    def acknowledged(self, endpoint):
        with self.db:
            cursor = self.db.execute("""UPDATE polls SET acknowledged=acknowledged+1
                WHERE endpoint=? AND stage='publishing' AND acknowledged<batch_total""", (endpoint,))
            if cursor.rowcount != 1:
                raise RuntimeError("poll acknowledgement state failed")

    def complete(self, endpoint):
        with self.db:
            cursor = self.db.execute("""UPDATE polls SET stage='idle', completed=completed+1
                WHERE endpoint=? AND stage='publishing' AND acknowledged=batch_total""", (endpoint,))
            if cursor.rowcount != 1:
                raise RuntimeError("poll completion state failed")

    def failed(self, endpoint, reason, *, total=None, invalid=0):
        if (reason not in ("invalid_features", "fetch_or_schema", "publish_or_checkpoint",
                           "producer_initialization", "empty_smoke", "admission_only")
                or (total is not None and (isinstance(total, bool) or not isinstance(total, int) or not 0 <= total <= MAX_ROWS))
                or isinstance(invalid, bool) or not isinstance(invalid, int) or not 0 <= invalid <= MAX_ROWS):
            raise ValueError("invalid poll failure metadata")
        with self.db:
            cursor = self.db.execute("""UPDATE polls SET
                unknown_loss_batches=unknown_loss_batches+1,
                potential_unacknowledged=potential_unacknowledged+
                    CASE WHEN stage='publishing' THEN max(0, coalesce(batch_total,0)-acknowledged)
                         ELSE coalesce(?,0) END,
                invalid_features=invalid_features+?, stage='failed', last_reason=?
                WHERE endpoint=? AND stage IN ('fetching','publishing')""", (total, invalid, reason, endpoint))
            if cursor.rowcount != 1:
                raise RuntimeError("poll failure accounting failed")

    def close(self):
        self.db.close()


def poll_usgs(*, state, instance_id, host, endpoint=USGS_URL, clock=time.time):
    """Perform one serial, rate-limited poll and return admitted feature envelopes."""
    now = clock()
    state.claim(endpoint, now)
    try:
        request = Request(endpoint, headers={"User-Agent": "LiveLensBot/0.1", "Accept": "application/json"})
        with urlopen(request, timeout=30) as response:
            if response.headers.get_content_type() not in ("application/json", "application/geo+json"):
                raise ValueError("Q_FIELD_TYPE")
            data = response.read(MAX_DOCUMENT + 1)
        records = usgs_records(data, received_at=datetime.now(timezone.utc),
                               instance_id=instance_id, host=host, endpoint=endpoint)
    except SnapshotError as exc:
        state.failed(endpoint, "invalid_features", total=exc.total, invalid=exc.invalid)
        raise ValueError("USGS snapshot rejected; counts recorded") from None
    except Exception:
        state.failed(endpoint, "fetch_or_schema")
        raise
    state.batch(endpoint, len(records))
    return records


def publish_usgs(records, *, state, producer, topic, endpoint=USGS_URL):
    """Account for each broker acknowledgement; uncertain failures retain an upper bound."""
    from livelens import pipeline
    try:
        for record in records:
            pipeline.send(producer, topic, record)
            state.acknowledged(endpoint)
        state.complete(endpoint)
    except Exception:
        state.failed(endpoint, "publish_or_checkpoint")
        raise


def _unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Q_SCHEMA_INVALID")
        result[key] = value
    return result


def _decoder():
    def invalid_constant(_value):
        raise ValueError("Q_SCHEMA_INVALID")
    return json.JSONDecoder(object_pairs_hook=_unique_object, parse_constant=invalid_constant)


def _utc(value):
    if value.tzinfo is None:
        raise ValueError("Q_EVENT_TIME_INVALID")
    return value.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def decode_usgs_feature(raw):
    try:
        return _decoder().decode(raw.decode("utf-8"))
    except (UnicodeError, ValueError):
        raise ValueError("Q_SCHEMA_INVALID") from None


def _record(raw, *, source, event_id, entity_id, event_time, basis, received_at,
            instance_id, host, sequence, endpoint, cursor, transport, media_type):
    result = {
        "schema_version": contract.SCHEMA_VERSION, "source_id": source,
        "event_id": event_id, "entity_id": entity_id, "event_time": event_time,
        "event_time_basis": basis, "ingest_time": _utc(received_at),
        "retention_class": contract.RETENTION_CLASS, "source_schema": None,
        "payload": {"encoding": "utf-8", "media_type": media_type, "bytes": len(raw),
                    "sha256": hashlib.sha256(raw).hexdigest(), "data": raw.decode("utf-8")},
        "hints": {"transport": transport, "workload": None},
        "producer": {"adapter_id": source + ".adapter", "adapter_version": "0.1.0",
                     "instance_id": instance_id, "host": host, "sequence": sequence,
                     "endpoint": endpoint, "cursor": cursor, "attempt": 1,
                     "http_status": 200 if transport == "HTTP_POLL" else None,
                     "etag": None, "last_modified": None},
    }
    findings = contract.validate_record(result, now=received_at)
    if findings:
        raise ValueError(findings[0]["code"])
    return result


def usgs_features(raw):
    """Extract exact feature byte slices from one bounded GeoJSON FeatureCollection."""
    if len(raw) > MAX_DOCUMENT:
        raise ValueError("Q_PAYLOAD_TOO_LARGE")
    try:
        text = raw.decode("utf-8")
        decoder = _decoder()
        document = decoder.decode(text)
        if not isinstance(document, dict) or document.get("type") != "FeatureCollection":
            raise ValueError("Q_SOURCE_SCHEMA_UNKNOWN")
        features = document.get("features")
        if not isinstance(features, list) or len(features) > MAX_ROWS:
            raise ValueError("Q_SOURCE_SCHEMA_UNKNOWN")
        skip = json.decoder.WHITESPACE.match
        pos = skip(text, 0).end()
        if text[pos] != "{":
            raise ValueError("Q_SOURCE_SCHEMA_UNKNOWN")
        pos += 1
        found = None
        while True:
            pos = skip(text, pos).end()
            if text[pos] == "}":
                break
            key, pos = decoder.raw_decode(text, pos)
            pos = skip(text, pos).end()
            if text[pos] != ":":
                raise ValueError("Q_SCHEMA_INVALID")
            pos = skip(text, pos + 1).end()
            if key == "features":
                if text[pos] != "[":
                    raise ValueError("Q_SOURCE_SCHEMA_UNKNOWN")
                pos += 1
                found = []
                while True:
                    pos = skip(text, pos).end()
                    if text[pos] == "]":
                        pos += 1
                        break
                    start = pos
                    feature, pos = decoder.raw_decode(text, pos)
                    found.append((feature, text[start:pos].encode("utf-8")))
                    pos = skip(text, pos).end()
                    if text[pos] == ",":
                        pos += 1
                    elif text[pos] != "]":
                        raise ValueError("Q_SCHEMA_INVALID")
            else:
                _, pos = decoder.raw_decode(text, pos)
            pos = skip(text, pos).end()
            if text[pos] == ",":
                pos += 1
            elif text[pos] != "}":
                raise ValueError("Q_SCHEMA_INVALID")
        if found is None or len(found) != len(features):
            raise ValueError("Q_SOURCE_SCHEMA_UNKNOWN")
        return found
    except (UnicodeError, json.JSONDecodeError, IndexError, TypeError):
        raise ValueError("Q_SCHEMA_INVALID") from None


def usgs_feature_time(feature):
    try:
        if (not isinstance(feature, dict) or feature.get("type") != "Feature"
                or not isinstance(feature.get("id"), str) or not feature["id"]
                or not isinstance(feature.get("properties"), dict)):
            raise ValueError("Q_SOURCE_SCHEMA_UNKNOWN")
        props = feature["properties"]
        if (isinstance(props.get("time"), bool) or not isinstance(props.get("time"), int)
                or isinstance(props.get("updated"), bool) or not isinstance(props.get("updated"), int)
                or not -(2**63) <= props["updated"] < 2**63):
            raise ValueError("Q_SOURCE_SCHEMA_UNKNOWN")
        geometry = feature.get("geometry")
        if not isinstance(geometry, dict) or geometry.get("type") != "Point":
            raise ValueError("Q_SOURCE_SCHEMA_UNKNOWN")
        coordinates = geometry.get("coordinates")
        if (not isinstance(coordinates, list) or len(coordinates) != 3
                or any(isinstance(value, bool) or not isinstance(value, (int, float))
                       or not math.isfinite(value) for value in coordinates)
                or not -180 <= coordinates[0] <= 180 or not -90 <= coordinates[1] <= 90):
            raise ValueError("Q_SOURCE_SCHEMA_UNKNOWN")
        return _utc(datetime.fromtimestamp(props["time"] / 1000, timezone.utc))
    except (KeyError, TypeError, OverflowError, OSError):
        raise ValueError("Q_SOURCE_SCHEMA_UNKNOWN") from None


def usgs_records(raw, *, received_at, instance_id, host, endpoint):
    records = []
    features = usgs_features(raw)
    invalid = 0
    for sequence, (feature, feature_raw) in enumerate(features):
        try:
            timestamp = usgs_feature_time(feature)
            records.append(_record(
                feature_raw, source=contract.USGS, event_id=contract.usgs_event_id(feature),
                entity_id=contract.usgs_entity_id(feature), event_time=timestamp, basis="source_declared",
                received_at=received_at, instance_id=instance_id, host=host, sequence=sequence,
                endpoint=endpoint, cursor=None, transport="HTTP_POLL", media_type="application/geo+json",
            ))
        except (ValueError, KeyError, TypeError, OverflowError, OSError):
            invalid += 1
    if invalid:
        raise SnapshotError(len(features), invalid)
    return records


def csv_records(raw, *, received_at, file_mtime, instance_id, host, content_type="text/csv"):
    """Validate the entire file before returning any byte-exact row envelopes."""
    if len(raw) > MAX_DOCUMENT:
        raise ValueError("Q_PAYLOAD_TOO_LARGE")
    if content_type.split(";", 1)[0].strip().lower() not in ("text/csv", "application/csv"):
        raise ValueError("Q_FIELD_TYPE")
    if b"\x00" in raw or raw.startswith(b"\xef\xbb\xbf"):
        raise ValueError("Q_ENCODING_INVALID")
    try:
        text = raw.decode("utf-8")
        if any(ord(char) < 32 and char not in "\t\r\n" or ord(char) == 127 for char in text):
            raise ValueError("Q_ENCODING_INVALID")
        stream = io.StringIO(text, newline="")
        reader = csv.reader(stream, strict=True)
        header = next(reader)
        if (not header or len(header) > MAX_COLUMNS or len(set(header)) != len(header)
                or any(not name or len(name) > MAX_FIELD for name in header)):
            raise ValueError("Q_SCHEMA_INVALID")
        digest = hashlib.sha256(raw).hexdigest()
        records = []
        while True:
            start = stream.tell()
            try:
                row = next(reader)
            except StopIteration:
                break
            end = stream.tell()
            if len(records) >= MAX_ROWS or len(row) != len(header) or any(len(cell) > MAX_FIELD for cell in row):
                raise ValueError("Q_FIELD_TOO_LARGE")
            number = len(records) + 1
            row_raw = text[start:end].encode("utf-8")
            if "time" in header:
                try:
                    when = datetime.fromisoformat(row[header.index("time")].replace("Z", "+00:00"))
                except ValueError:
                    raise ValueError("Q_EVENT_TIME_INVALID") from None
                basis = "source_declared"
            else:
                when, basis = file_mtime, "file_mtime"
            records.append(_record(
                row_raw, source=contract.UPLOAD_CSV, event_id=contract.csv_event_id(digest, number),
                entity_id=contract.csv_entity_id(digest, number), event_time=_utc(when), basis=basis,
                received_at=received_at, instance_id=instance_id, host=host, sequence=number - 1,
                endpoint=None, cursor=f"file_sha256={digest};row={number}" + fields.HEADER_TOKEN + fields.encode_header(header),
                transport="FILE_STATIC",
                media_type="text/csv",
            ))
        return records
    except (UnicodeError, csv.Error, StopIteration, IndexError, TypeError):
        raise ValueError("Q_SCHEMA_INVALID") from None
