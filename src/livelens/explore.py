"""Bounded, read-only Data Explorer over the local projection.

Every query is server-authored SQL over a fixed set of indexed or time-bounded tiers; the client
supplies filters only, never SQL. Nothing here pages without a limit, and no query can leave the
window bounded by ``from``/``to``.
"""

import base64
import csv
import io
import json
import sqlite3
import time
from datetime import datetime, timedelta, timezone

from livelens import contract

MAX_PAGE = 100
MAX_EXPORT = 5000
MAX_Q = 100
MAX_CURSOR = 512
DEFAULT_LIMIT = 50
DEFAULT_WINDOW_DAYS = 30
CSV_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")

TIERS = {
    "bronze": {
        "label": "Bronze",
        "semantics": "Raw envelopes as observed: one row per admitted record before entity-level "
                     "deduplication. Payload bytes are deliberately not stored in the read-only "
                     "projection, so this tier shows envelope identity and timing only.",
        "columns": [
            ("event_id", "text", "Deterministic identity of this observation."),
            ("entity_id", "text", "Identity of the object the observation is about."),
            ("source_id", "text", "Configured source that produced the record."),
            ("event_time", "text", "Time the source says the event happened (RFC 3339 UTC)."),
            ("ingest_time", "text", "Adapter clock at receipt (RFC 3339 UTC); never an ordering input upstream."),
            ("payload_sha256", "text", "SHA-256 of the original payload bytes."),
            ("semantic_sha256", "text", "Digest of the source-meaningful payload fields."),
        ],
        "searchable": ["event_id", "entity_id"],
    },
    "silver": {
        "label": "Silver",
        "semantics": "Deduplicated, validated latest state: one row per entity, aggregated from "
                     "records that passed admission and identity checks.",
        "columns": [
            ("source_id", "text", "Configured source that produced the records."),
            ("entity_id", "text", "Identity of the object the observations are about."),
            ("event_count", "integer", "Number of validated observations folded into this row."),
            ("first_event_time", "text", "Earliest event time seen for the entity."),
            ("latest_event_time", "text", "Most recent event time seen for the entity."),
            ("latest_ingest_time", "text", "Most recent receipt time for the entity."),
        ],
        "searchable": ["entity_id"],
    },
    "gold": {
        "label": "Gold",
        "semantics": "Aggregates only: counts per event-time minute, with no record identity. "
                     "Free-text search is not supported because there is no text column.",
        "columns": [
            ("source", "text", "Source the minute count belongs to."),
            ("minute", "text", "Event-time minute (RFC 3339 UTC, minute precision)."),
            ("count", "integer", "Records whose event time falls in that minute."),
        ],
        "searchable": [],
    },
}

SOURCES = contract.SUPPORTED_SOURCES


class ExploreError(Exception):
    def __init__(self, status, detail):
        super().__init__(detail)
        self.status = status
        self.detail = detail


def _time(value, name):
    if value is None or value == "":
        return None
    if not isinstance(value, str) or len(value) > 40:
        raise ExploreError(422, f"{name} must be an RFC 3339 timestamp")
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        raise ExploreError(422, f"{name} must be an RFC 3339 timestamp") from None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _check_tier(tier):
    if tier not in TIERS:
        raise ExploreError(404, f"unknown tier: {tier}")


def _check_source(source):
    if source in (None, ""):
        return None
    if source not in SOURCES and source != "unknown":
        raise ExploreError(422, "unknown source")
    return source


def _encode_cursor(values):
    raw = json.dumps(values, separators=(",", ":")).encode("utf-8")
    return base64.urlsafe_b64encode(raw).decode("ascii")


def _decode_cursor(cursor):
    if not cursor:
        return None
    if len(cursor) > MAX_CURSOR:
        raise ExploreError(422, "cursor too long")
    try:
        return json.loads(base64.urlsafe_b64decode(cursor.encode("ascii")))
    except (ValueError, UnicodeError, json.JSONDecodeError):
        raise ExploreError(422, "invalid cursor") from None


def _anchor(db, tier, column):
    source = f"({_gold_source()})" if tier == "gold" else "events"
    row = db.execute(f"SELECT max({column}) FROM {source}").fetchone()
    return row[0] if row and row[0] else None


def _gold_source():
    return (
        "SELECT 'wikimedia.recentchange' AS source, minute, count FROM minute_counts "
        "UNION ALL SELECT source, minute, count FROM source_counts"
    )


def _window(db, tier, start, end):
    start_in, end_out = _time(start, "from"), _time(end, "to")
    anchor = _anchor(db, tier, "ingest_time" if tier != "gold" else "minute")
    if start_in is None and end_out is None:
        if anchor is None:
            end_out = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
        else:
            parsed = datetime.fromisoformat(anchor.replace("Z", "+00:00"))
            end_out = parsed.isoformat(timespec="milliseconds").replace("+00:00", "Z")
        start_in = (datetime.fromisoformat(end_out.replace("Z", "+00:00"))
                    - timedelta(days=DEFAULT_WINDOW_DAYS)).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    elif start_in is None:
        start_in = (datetime.fromisoformat(end_out.replace("Z", "+00:00"))
                    - timedelta(days=DEFAULT_WINDOW_DAYS)).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    elif end_out is None:
        end_out = (datetime.fromisoformat(start_in.replace("Z", "+00:00"))
                   + timedelta(days=DEFAULT_WINDOW_DAYS)).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    if start_in > end_out:
        raise ExploreError(422, "from must not be after to")
    if tier == "gold":
        # Gold minutes are stored at second precision, so compare like for like.
        start_in, end_out = start_in[:19] + "Z", end_out[:19] + "Z"
    return start_in, end_out


def _where(tier, source, start, end, term, cursor):
    """Return (sql fragment, params) with every predicate server-authored."""
    clauses, params = [], []
    if tier == "bronze":
        if source:
            clauses.append("source_id = :source")
            params.append(("source", source))
        clauses.append("event_time >= :start AND event_time <= :end")
        params += [("start", start), ("end", end)]
        if term:
            clauses.append("(entity_id LIKE :q ESCAPE '\\' OR event_id LIKE :q ESCAPE '\\')")
            params.append(("q", "%" + term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"))
        if cursor:
            clauses.append("(julianday(ingest_time) < :ck OR (julianday(ingest_time) = :ck AND event_id < :cid))")
            params += [("ck", cursor["k"]), ("cid", cursor["id"])]
        return " AND ".join(clauses), params
    if tier == "silver":
        if source:
            clauses.append("source_id = :source")
            params.append(("source", source))
        clauses.append("event_time >= :start AND event_time <= :end")
        params += [("start", start), ("end", end)]
        if term:
            clauses.append("entity_id LIKE :q ESCAPE '\\'")
            params.append(("q", "%" + term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"))
        having = ""
        if cursor:
            having = (" HAVING (julianday(max(ingest_time)) < :ck OR "
                      "(julianday(max(ingest_time)) = :ck AND entity_id < :cid))")
            params += [("ck", cursor["k"]), ("cid", cursor["id"])]
        return " AND ".join(clauses), params, having
    # gold
    inner = []
    if source:
        inner.append("source = :source")
        params.append(("source", source))
    inner.append("minute >= :start AND minute <= :end")
    params += [("start", start), ("end", end)]
    if cursor:
        inner.append("(minute < :ck OR (minute = :ck AND source < :cid))")
        params += [("ck", cursor["k"]), ("cid", cursor["id"])]
    return " AND ".join(inner), params


def _limit(value, maximum):
    if value is None:
        return DEFAULT_LIMIT
    try:
        parsed = int(value)
    except (TypeError, ValueError):
        raise ExploreError(422, "limit must be an integer") from None
    if parsed < 1 or parsed > maximum:
        raise ExploreError(422, f"limit must be between 1 and {maximum}")
    return parsed


def page(db, tier, source=None, start=None, end=None, q=None, cursor=None, limit=None):
    _check_tier(tier)
    source = _check_source(source)
    if q is not None and (not isinstance(q, str) or len(q) > MAX_Q):
        raise ExploreError(422, f"q must be at most {MAX_Q} characters")
    term = (q or "").strip() or None
    if term and not TIERS[tier]["searchable"]:
        raise ExploreError(422, f"{tier} does not support free-text search")
    limit = _limit(limit, MAX_PAGE)
    start, end = _window(db, tier, start, end)
    decoded = _decode_cursor(cursor)
    if decoded and (not isinstance(decoded, dict) or "k" not in decoded or "id" not in decoded):
        raise ExploreError(422, "invalid cursor")

    began = time.perf_counter()
    columns = [name for name, _, _ in TIERS[tier]["columns"]]

    if tier == "bronze":
        where, params = _where(tier, source, start, end, term, decoded)
        sql = (f"SELECT {', '.join(columns)} FROM events WHERE {where} "
               "ORDER BY julianday(ingest_time) DESC, event_id DESC LIMIT :take")
        count_sql = f"SELECT count(*) FROM events WHERE {where}"
        rows = db.execute(sql, dict(params, take=limit + 1)).fetchall()
    elif tier == "silver":
        where, params, having = _where(tier, source, start, end, term, decoded)
        sql = ("SELECT source_id, entity_id, count(*) AS event_count, min(event_time) AS first_event_time, "
               "max(event_time) AS latest_event_time, max(ingest_time) AS latest_ingest_time "
               f"FROM events WHERE {where} GROUP BY source_id, entity_id{having} "
               "ORDER BY julianday(max(ingest_time)) DESC, entity_id DESC LIMIT :take")
        count_sql = ("SELECT count(*) FROM (SELECT source_id, entity_id FROM events "
                     f"WHERE {where} GROUP BY source_id, entity_id)")
        rows = db.execute(sql, dict(params, take=limit + 1)).fetchall()
    else:
        where, params = _where(tier, source, start, end, term, decoded)
        sql = (f"SELECT source, minute, count FROM ({_gold_source()}) WHERE {where} "
               "ORDER BY minute DESC, source DESC LIMIT :take")
        count_sql = f"SELECT count(*) FROM ({_gold_source()}) WHERE {where}"
        rows = db.execute(sql, dict(params, take=limit + 1)).fetchall()

    has_more = len(rows) > limit
    rows = rows[:limit]
    total = db.execute(count_sql, dict(params)).fetchone()[0]
    elapsed = round((time.perf_counter() - began) * 1000, 2)

    next_cursor = None
    if has_more and rows:
        if tier == "bronze":
            last = rows[-1]
            next_cursor = _encode_cursor({"k": db.execute(
                "SELECT julianday(?)", (last[4],)).fetchone()[0], "id": last[0]})
        elif tier == "silver":
            last = rows[-1]
            next_cursor = _encode_cursor({"k": db.execute(
                "SELECT julianday(?)", (last[5],)).fetchone()[0], "id": last[1]})
        else:
            last = rows[-1]
            next_cursor = _encode_cursor({"k": last[1], "id": last[0]})

    return {
        "tier": tier, "label": TIERS[tier]["label"], "semantics": TIERS[tier]["semantics"],
        "source": source, "from": start, "to": end, "q": term, "limit": limit,
        "columns": columns,
        "rows": [dict(zip(columns, row)) for row in rows],
        "total": total, "estimated_total": False,
        "next_cursor": next_cursor, "measured_ms": elapsed,
    }


def tiers(db):
    began = time.perf_counter()
    result = []
    for tier, spec in TIERS.items():
        if tier == "bronze":
            counts = db.execute("SELECT source_id, count(*) FROM events GROUP BY source_id").fetchall()
        elif tier == "silver":
            counts = db.execute(
                "SELECT source_id, count(DISTINCT entity_id) FROM events GROUP BY source_id").fetchall()
        else:
            counts = db.execute(
                f"SELECT source, count(*) FROM ({_gold_source()}) GROUP BY source").fetchall()
        sources = [{"source": source, "row_count": count} for source, count in counts]
        result.append({
            "id": tier, "label": spec["label"], "semantics": spec["semantics"],
            "row_count": sum(entry["row_count"] for entry in sources), "sources": sources,
            "searchable": bool(spec["searchable"]),
            "columns": [name for name, _, _ in spec["columns"]],
        })
    return {"tiers": result, "measured_ms": round((time.perf_counter() - began) * 1000, 2)}


def schema(tier):
    _check_tier(tier)
    return {"tier": tier, "label": TIERS[tier]["label"], "semantics": TIERS[tier]["semantics"],
            "searchable": bool(TIERS[tier]["searchable"]),
            "columns": [{"name": name, "type": kind, "description": text}
                        for name, kind, text in TIERS[tier]["columns"]]}


def _cell(value):
    """Neutralise spreadsheet formula triggers in exported text cells."""
    if isinstance(value, str) and value[:1] in CSV_FORMULA_PREFIXES:
        return "'" + value
    return value


def export_csv(db, tier, source=None, start=None, end=None, q=None, limit=None):
    _check_tier(tier)
    source = _check_source(source)
    if q is not None and (not isinstance(q, str) or len(q) > MAX_Q):
        raise ExploreError(422, f"q must be at most {MAX_Q} characters")
    term = (q or "").strip() or None
    if term and not TIERS[tier]["searchable"]:
        raise ExploreError(422, f"{tier} does not support free-text search")
    limit = _limit(limit, MAX_EXPORT)
    start, end = _window(db, tier, start, end)
    columns = [name for name, _, _ in TIERS[tier]["columns"]]

    if tier == "bronze":
        where, params = _where("bronze", source, start, end, term, None)
        sql = (f"SELECT {', '.join(columns)} FROM events WHERE {where} "
               "ORDER BY julianday(ingest_time) DESC, event_id DESC LIMIT :take")
    elif tier == "silver":
        where, params, _ = _where("silver", source, start, end, term, None)
        sql = ("SELECT source_id, entity_id, count(*) AS event_count, min(event_time) AS first_event_time, "
               "max(event_time) AS latest_event_time, max(ingest_time) AS latest_ingest_time "
               f"FROM events WHERE {where} GROUP BY source_id, entity_id "
               "ORDER BY julianday(max(ingest_time)) DESC, entity_id DESC LIMIT :take")
    else:
        where, params = _where("gold", source, start, end, term, None)
        sql = (f"SELECT source, minute, count FROM ({_gold_source()}) WHERE {where} "
               "ORDER BY minute DESC, source DESC LIMIT :take")

    rows = db.execute(sql, dict(params, take=limit + 1)).fetchall()
    truncated = len(rows) > limit
    rows = rows[:limit]
    buffer = io.StringIO()
    writer = csv.writer(buffer, lineterminator="\r\n")
    writer.writerow(columns)
    for row in rows:
        writer.writerow([_cell(value) for value in row])
    return buffer.getvalue(), {"rows": len(rows), "truncated": truncated, "limit": limit,
                               "from": start, "to": end}
