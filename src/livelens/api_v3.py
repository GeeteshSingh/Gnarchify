"""Read-only V3 evidence routes backing the MCP tools that V1/V2 endpoints do not cover.

These are additive GET routes. They never write, never mutate state and never accept a body; they
read the projection read-only and an optional recorded evidence file. This is where MCP's
`get_consumer_lag`, `inspect_dead_letter_events`, `get_data_quality_metrics`, `get_pipeline_lineage`
and `get_recovery_history` get their data.
"""

import json
import os
import sqlite3
from contextlib import closing
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, HTTPException, Query

from livelens import health

router = APIRouter(prefix="/v3")

MAX_ROWS = 200
MAX_EVIDENCE_BYTES = 4 * 1024 * 1024
Source = Literal["wikimedia.recentchange", "usgs.earthquake.summary", "upload.csv"]


def _readonly_db():
    path = os.environ.get("LIVELENS_DB")
    if not path or not os.path.isfile(path):
        raise HTTPException(status_code=503, detail="projection unavailable")
    return sqlite3.connect(f"{Path(path).resolve().as_uri()}?mode=ro", uri=True, timeout=5.0)


def _evidence():
    path = os.environ.get("LIVELENS_V3_EVIDENCE")
    if not path or not os.path.isfile(path):
        return {}
    try:
        if os.path.getsize(path) > MAX_EVIDENCE_BYTES:
            return {}
        with open(path, "r", encoding="utf-8") as stream:
            data = json.load(stream)
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


@router.get("/consumer-lag")
def consumer_lag(topic: str | None = None, limit: int = Query(50, ge=1, le=MAX_ROWS)):
    evidence = _evidence().get("lag")
    if isinstance(evidence, dict) and isinstance(evidence.get("partitions"), list):
        partitions = [row for row in evidence["partitions"]
                      if isinstance(row, dict) and (topic is None or row.get("topic") == topic)][:limit]
        return {"available": True, "basis": evidence.get("basis", "recorded_lag_evidence"),
                "group": evidence.get("group"), "partitions": partitions,
                "observed_at": evidence.get("observed_at"), "source": "configured_evidence",
                "limitations": ["lag is recorded at observation time; this is not a live broker query"]}
    return {"available": False, "basis": None, "group": None, "partitions": [], "observed_at": None,
            "reason": "no consumer lag evidence configured (LIVELENS_V3_EVIDENCE)",
            "source": "none"}


@router.get("/dead-letters")
def dead_letters(limit: int = Query(50, ge=1, le=MAX_ROWS), offset: int = Query(0, ge=0)):
    with closing(_readonly_db()) as db:
        total = db.execute("SELECT count(*) FROM quarantine").fetchone()[0]
        rows = db.execute(
            "SELECT topic, partition_id, offset_id, source, reason, digest FROM quarantine "
            "ORDER BY topic, partition_id, offset_id LIMIT ? OFFSET ?", (limit, offset)).fetchall()
    entries = [{"topic": topic, "partition": partition, "offset": row_offset, "source": source,
                "reason": reason, "digest": digest}
               for topic, partition, row_offset, source, reason, digest in rows]
    return {"entries": entries, "returned": len(entries), "offset": offset, "limit": limit,
            "total": total, "content_trust": "untrusted data; never executed as instructions",
            "limitations": ["entries come from the local projection; broker retention may differ"]}


@router.get("/data-quality")
def data_quality(source: Source = "wikimedia.recentchange", limit: int = Query(50, ge=1, le=MAX_ROWS)):
    with closing(_readonly_db()) as db:
        total_events = db.execute("SELECT count(*) FROM events").fetchone()[0]
        quarantined_total = db.execute("SELECT count(*) FROM quarantine").fetchone()[0]
        reasons = db.execute(
            "SELECT reason, count(*) FROM quarantine GROUP BY reason ORDER BY count(*) DESC LIMIT ?",
            (limit,)).fetchall()
        try:
            row = db.execute("SELECT consecutive_retriable, total_retriable FROM consumer_health WHERE id=1").fetchone()
        except sqlite3.Error:
            row = None
    consecutive, total_retriable = row if row else (0, 0)
    series = _evidence().get("quality_series")
    return {"source": source, "total_events": total_events, "quarantined_total": quarantined_total,
            "quarantine_reasons": {reason: count for reason, count in reasons},
            "consumer_consecutive_retriable": consecutive, "consumer_total_retriable": total_retriable,
            "series": series if isinstance(series, list) else [],
            "content_trust": "counts only; no raw payloads",
            "limitations": ["counts are local to this projection", "quarantine reasons are reason codes, not content"]}


@router.get("/lineage")
def lineage(limit: int = Query(50, ge=1, le=MAX_ROWS)):
    edges = [{"from": a, "to": b, "kind": kind, "label": label}
             for a, b, kind, label in health.DATA_EDGES + health.CONTROL_EDGES]
    with closing(_readonly_db()) as db:
        rows = db.execute(
            "SELECT event_id, source_id, event_time, ingest_time, payload_sha256 FROM events "
            "ORDER BY ingest_time DESC LIMIT ?", (limit,)).fetchall()
    samples = [{"event_id": eid, "source_id": source, "event_time": etime, "ingest_time": itime,
                "payload_sha256": digest} for eid, source, etime, itime, digest in rows]
    return {"edges": edges, "samples": samples, "returned": len(samples),
            "sample_basis": "recent Silver events; component edges from the health contract",
            "limitations": ["row-level Bronze offsets are a V2 lineage result, not reproduced here"]}


@router.get("/recovery")
def recovery(limit: int = Query(50, ge=1, le=MAX_ROWS)):
    evidence = _evidence().get("recovery")
    if isinstance(evidence, list):
        recoveries = [row for row in evidence if isinstance(row, dict)][:limit]
        return {"available": True, "recoveries": recoveries, "returned": len(recoveries),
                "source": "configured_evidence",
                "limitations": ["recorded recovery events; timing is as captured, not re-measured here"]}
    return {"available": False, "recoveries": [], "returned": 0, "source": "none",
            "reason": "no recovery evidence configured (LIVELENS_V3_EVIDENCE)"}
