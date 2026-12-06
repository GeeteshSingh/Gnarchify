"""Read-only API; never returns raw source data."""

import os
import sqlite3
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

from confluent_kafka.admin import AdminClient
from fastapi import FastAPI, HTTPException, Request, Response

from livelens import anomaly, explore, overrides, pipeline
from livelens.health import build_snapshot as build_health_snapshot
from livelens.api_limits import BoundedRequests, RequestBudget
from livelens.detect.workload import WorkloadDetector

app = FastAPI()
request_budget = RequestBudget()
app.add_middleware(BoundedRequests, budget=request_budget)


def measured_at():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


@app.get("/limits")
def limits():
    return request_budget.snapshot()


def database():
    path = os.environ.get("LIVELENS_DB")
    if not path or not os.path.isfile(path):
        raise HTTPException(status_code=503, detail="projection unavailable")
    return sqlite3.connect(f"{Path(path).resolve().as_uri()}?mode=ro", uri=True)


def source_status():
    checked_at = measured_at()
    path = os.environ.get("LIVELENS_SOURCE_DB")
    if not path or not os.path.isfile(path):
        return {"status": "unknown", "reason": "source state unavailable", "checked_at": checked_at}
    try:
        with closing(sqlite3.connect(f"{Path(path).resolve().as_uri()}?mode=ro", uri=True)) as db:
            rows = db.execute(
                "SELECT acknowledged_at, rejected, last_reason, rejected_at FROM source_state LIMIT 2"
            ).fetchall()
    except sqlite3.Error:
        return {"status": "unknown", "reason": "source state unavailable or requires migration", "checked_at": checked_at}
    if len(rows) != 1:
        return {"status": "unknown", "reason": "expected exactly one source state", "checked_at": checked_at}
    acknowledged_at, rejected, last_reason, rejected_at = rows[0]
    status = "unknown"
    if acknowledged_at:
        try:
            age = (datetime.now(timezone.utc) - datetime.fromisoformat(acknowledged_at.replace("Z", "+00:00"))).total_seconds()
            status = "recent_ack" if 0 <= age <= 120 else "unknown"
        except (TypeError, ValueError):
            pass
    if rejected_at and (not acknowledged_at or rejected_at >= acknowledged_at):
        try:
            rejected_age = (datetime.now(timezone.utc) - datetime.fromisoformat(rejected_at.replace("Z", "+00:00"))).total_seconds()
            status = "rejected" if 0 <= rejected_age <= 120 else "unknown"
        except (TypeError, ValueError):
            status = "unknown"
    return {"status": status, "last_acknowledged_at": acknowledged_at, "rejected_total": rejected,
            "last_rejection_reason": last_reason, "last_rejected_at": rejected_at,
            "process_liveness": "unknown", "checked_at": checked_at}


def broker_status():
    bootstrap = os.environ.get("LIVELENS_KAFKA_BOOTSTRAP")
    if not bootstrap:
        return {"status": "unknown", "reason": "broker probe not configured", "checked_at": None}
    checked_at = measured_at()
    try:
        metadata = AdminClient({"bootstrap.servers": bootstrap, "socket.timeout.ms": 1000}).list_topics(timeout=2)
        return {"status": "reachable" if metadata.brokers else "unavailable",
                "scope": "broker metadata only", "checked_at": checked_at}
    except Exception:
        return {"status": "unavailable", "scope": "broker metadata only", "checked_at": checked_at}


def consumer_status(row):
    """Counters written by the consumer process; absence is unknown, not healthy."""
    checked_at = measured_at()
    if row is None:
        return {"status": "unknown", "reason": "no consumer counters recorded", "checked_at": checked_at}
    consecutive, total, code, at, message_at, heartbeat = row
    age = None
    if heartbeat:
        try:
            age = (datetime.now(timezone.utc)
                   - datetime.fromisoformat(heartbeat.replace("Z", "+00:00"))).total_seconds()
        except (TypeError, ValueError):
            age = None
    if consecutive >= pipeline.RETRIABLE_DEGRADE_THRESHOLD:
        status, reason = "degraded", "consecutive retriable consume errors"
    elif age is None or age > pipeline.CONSUMER_STALE_SECONDS:
        status, reason = "degraded", "consumer loop has not polled recently"
    elif consecutive:
        status, reason = "retrying", "retriable consume errors below threshold"
    else:
        status = "progressing" if message_at else "quiet"
        reason = "last message consumed and committed" if message_at else "polling, no message yet"
    return {"status": status, "reason": reason, "scope": "consumer loop only; no end-to-end delivery claim",
            "consecutive_retriable_errors": consecutive, "total_retriable_errors": total,
            "last_retriable_code": code, "last_retriable_at": at, "last_message_at": message_at,
            "last_heartbeat_at": heartbeat, "heartbeat_age_seconds": None if age is None else round(age, 1),
            "degrade_threshold": pipeline.RETRIABLE_DEGRADE_THRESHOLD,
            "stale_after_seconds": pipeline.CONSUMER_STALE_SECONDS, "checked_at": checked_at}


@app.get("/health")
def health():
    try:
        with closing(database()) as db:
            count, latest = db.execute("SELECT count(*), max(ingest_time) FROM events").fetchone()
            quarantined = db.execute("SELECT count(*) FROM quarantine").fetchone()[0]
            try:
                consumer_row = db.execute("""SELECT consecutive_retriable, total_retriable,
                    last_retriable_code, last_retriable_at, last_message_at, last_heartbeat_at
                    FROM consumer_health WHERE id=1""").fetchone()
            except sqlite3.Error:
                consumer_row = None
    except sqlite3.Error:
        raise HTTPException(status_code=503, detail="projection unavailable") from None
    broker = broker_status()
    source = source_status()
    consumer = consumer_status(consumer_row)
    status = ("ok" if broker["status"] == "reachable" and source["status"] == "recent_ack"
              and consumer["status"] != "degraded"
              and count < 100_000 and quarantined < 100_000 else "degraded")
    return {"status": "ok", "scope": "projection only", "overall_status": status,
            "overall_status_basis": "recent acknowledgement, broker metadata and consumer error counters; liveness and completeness unknown",
            "components": {
        "projection": {"status": "readable", "event_count": count, "quarantine_count": quarantined,
                       "event_capacity": 100_000, "quarantine_capacity": 100_000,
                       "retention": "no automatic expiry; consumption stops at capacity",
                       "latest_ingest_time": latest, "checked_at": measured_at()},
        "broker": broker, "source": source, "consumer": consumer,
    }, "limitations": ["source process liveness and completeness are unknown",
                       "broker probe does not verify topic delivery",
                       "consumer counters are written by the consumer process and are only as fresh as its last write",
                       "a quiet consumer with a fresh heartbeat is not proof that records are being delivered"]}


def _override_log():
    try:
        log = overrides.open_log()
    except (OSError, sqlite3.Error):
        raise HTTPException(status_code=503, detail="override store unavailable") from None
    if log is None:
        raise HTTPException(status_code=503, detail="override store not configured (LIVELENS_OVERRIDE_DB)")
    return log


@app.post("/classification/override", status_code=201)
def create_override(payload: dict):
    log = _override_log()
    try:
        try:
            overrides.validate(payload.get("source"), "actor", "reason", None, None)
        except overrides.OverrideError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from None
        try:
            # A broken chain must not be extended: an override appended onto it could never be
            # verified, so the write is refused with the same reason the read route gives.
            state = log.read(payload.get("source"))
        except overrides.OverrideError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from None
        except (OSError, sqlite3.Error):
            raise HTTPException(status_code=503, detail="override store unavailable") from None
        if not state["chain_valid"]:
            raise HTTPException(status_code=503, detail="override history integrity check failed")
        # `from_label` is an audit fact, not a client assertion: derive it from the label the
        # detector reports right now, and refuse rather than record a claim we cannot verify.
        computed = _detect(payload.get("source"))[0].label
        claimed = payload.get("from_label")
        if claimed is not None and claimed != computed:
            raise HTTPException(
                status_code=409,
                detail="from_label does not match the computed label; the computed label is "
                       f"{computed} — re-read the classification and retry")
        try:
            entry = log.append(payload.get("source"), payload.get("actor"), payload.get("reason"),
                               computed, payload.get("to_label"))
        except overrides.OverrideError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from None
        except overrides.OverrideCapacityError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from None
        return {"entry": entry, "current": log.read(entry["source"])["current"]}
    finally:
        log.close()


@app.get("/classification/override")
def read_override(source: Literal["wikimedia.recentchange", "usgs.earthquake.summary", "upload.csv"] = "wikimedia.recentchange"):
    log = _override_log()
    try:
        return log.read(source)
    finally:
        log.close()


@app.get("/health/snapshot")
def health_snapshot():
    return build_health_snapshot(budget=request_budget)


@app.get("/metrics/windows")
def windows(source: Literal["wikimedia.recentchange", "usgs.earthquake.summary", "upload.csv"] = "wikimedia.recentchange"):
    try:
        with closing(database()) as db:
            if source == "wikimedia.recentchange":
                rows = db.execute("SELECT minute, count FROM minute_counts ORDER BY minute DESC LIMIT 1440").fetchall()
            else:
                rows = db.execute("SELECT minute, count FROM source_counts WHERE source=? ORDER BY minute DESC LIMIT 1440",
                                  (source,)).fetchall()
    except sqlite3.Error:
        raise HTTPException(status_code=503, detail="projection unavailable") from None
    attribution = {
        "wikimedia.recentchange": ("Source: Wikimedia projects, CC BY-SA 4.0", "https://www.wikimedia.org/"),
        "usgs.earthquake.summary": ("Credit: U.S. Geological Survey, Department of the Interior/USGS",
                                    "https://earthquake.usgs.gov/"),
        "upload.csv": ("Source: user-provided CSV", None),
    }[source]
    return {"windows": [{"minute": minute, "count": count} for minute, count in rows],
            "window": "1 minute", "time_basis": "source event time", "source": source,
            "attribution": attribution[0], "attribution_url": attribution[1]}


@app.get("/metrics/anomalies")
def anomalies(source: Literal["wikimedia.recentchange", "usgs.earthquake.summary", "upload.csv"] = "wikimedia.recentchange"):
    observed = windows(source)
    return {
        "source": source,
        "method": "rolling_mad_observed_windows",
        "baseline_min": anomaly.MIN_BASELINE,
        "baseline_limit": anomaly.BASELINE_LIMIT,
        "threshold": anomaly.THRESHOLD,
        "calibration": "uncalibrated heuristic, not a probability",
        "limitations": ["missing minutes are not treated as zero", "late events can change prior scores",
                        "zero MAD and insufficient baseline are unscored"],
        "windows": anomaly.score_windows(observed["windows"]),
    }


def _detect(source):
    """The detector's own instantaneous answer for one source, shared by every route that needs it."""
    try:
        with closing(database()) as db:
            rows = db.execute("""SELECT ingest_time FROM events WHERE source_id=?
                ORDER BY julianday(ingest_time) DESC, event_id DESC LIMIT 1000""", (source,)).fetchall()
    except sqlite3.Error:
        raise HTTPException(status_code=503, detail="projection unavailable") from None
    detector = WorkloadDetector()
    try:
        for (timestamp,) in reversed(rows):
            parsed = datetime.fromisoformat(timestamp.replace("Z", "+00:00"))
            if parsed.tzinfo is None:
                raise ValueError("timezone missing")
            detector.observe(parsed.timestamp())
    except (TypeError, ValueError, OverflowError):
        raise HTTPException(status_code=503, detail="projection time invalid") from None
    now = datetime.now(timezone.utc)
    return detector.evaluate(now.timestamp()), len(rows), now


@app.get("/classification")
def classification(source: Literal["wikimedia.recentchange", "usgs.earthquake.summary", "upload.csv"] = "wikimedia.recentchange"):
    decision, sample_size, now = _detect(source)
    override = None
    if os.environ.get("LIVELENS_OVERRIDE_DB"):
        # A configured store that cannot be read or verified must not look like "no override".
        try:
            log = overrides.open_log()
        except (OSError, sqlite3.Error):
            raise HTTPException(status_code=503, detail="override store unavailable") from None
        try:
            state = log.read(source)
        except (OSError, sqlite3.Error):
            raise HTTPException(status_code=503, detail="override store unavailable") from None
        finally:
            log.close()
        if not state["chain_valid"]:
            raise HTTPException(status_code=503, detail="override history integrity check failed")
        override = state["current"]
    if override is not None:
        return {
            "source": source, "label": override["label"], "reason": "operator override in effect",
            "classification_kind": "instantaneous_sample", "stability": "not_established",
            "raw_confidence": decision.raw_confidence,
            "confidence_basis": "uncalibrated heuristic; not a probability",
            "evaluated_at": now.isoformat(timespec="milliseconds").replace("+00:00", "Z"),
            "sample_size": sample_size, "sample_limit": 1000,
            "observation_basis": "deduplicated Silver ingest timestamps",
            "override_applied": True,
            "computed_label": decision.label,
            "override": override,
            "limitations": ["not a source-health signal", "bounded-input EOF not inferred",
                            "no hysteresis or classification history", "source arrivals omitted by dedup are not observed",
                            "the reported label is an operator override, not a detector output"],
        }
    return {
        "source": source, "label": decision.label, "reason": decision.reason,
        "classification_kind": "instantaneous_sample", "stability": "not_established",
        "raw_confidence": decision.raw_confidence,
        "confidence_basis": "uncalibrated heuristic; not a probability",
        "evaluated_at": now.isoformat(timespec="milliseconds").replace("+00:00", "Z"),
        "sample_size": sample_size, "sample_limit": 1000,
        "observation_basis": "deduplicated Silver ingest timestamps",
        "override_applied": False,
        "computed_label": decision.label,
        "limitations": ["not a source-health signal", "bounded-input EOF not inferred",
                        "no hysteresis or classification history", "source arrivals omitted by dedup are not observed"],
    }


@app.get("/provenance")
def provenance():
    configured = os.environ.get("LIVELENS_DATA_MODE", "unspecified")
    if configured not in ("live", "synthetic", "unspecified"):
        configured = "unspecified"
    return {
        "source": "wikimedia.recentchange",
        "mode": configured,
        "mode_basis": "operator configured; not verified from records",
        "replay": {"status": "unknown", "reason": "upstream replay coverage and completeness not verified"},
        "delivery": "no end-to-end delivery guarantee established",
        "attribution": "Source: Wikimedia projects, CC BY-SA 4.0",
        "attribution_url": "https://www.wikimedia.org/",
    }


@app.get("/sources/usgs")
def usgs_source():
    checked_at = measured_at()
    path = os.environ.get("LIVELENS_USGS_POLL_DB")
    if not path or not os.path.isfile(path):
        return {"status": "unknown", "checked_at": checked_at, "reason": "poll state unavailable"}
    try:
        with closing(sqlite3.connect(f"{Path(path).resolve().as_uri()}?mode=ro", uri=True)) as db:
            rows = db.execute("""SELECT attempts, completed, unknown_loss_batches, potential_unacknowledged,
                invalid_features, stage, batch_total, acknowledged, last_reason, accounting_since FROM polls LIMIT 2""").fetchall()
    except sqlite3.Error:
        return {"status": "unknown", "checked_at": checked_at, "reason": "poll state unavailable or requires migration"}
    if len(rows) != 1:
        return {"status": "unknown", "checked_at": checked_at, "reason": "expected exactly one poll state"}
    attempts, completed, unknown, potential, invalid, stage, total, acked, reason, since = rows[0]
    return {"status": "observed", "checked_at": checked_at, "attempts": attempts, "completed": completed,
            "unknown_loss_batches": unknown, "potential_unacknowledged_observations": potential,
            "invalid_features": invalid, "last_stage": stage, "last_reason": reason,
            "inflight_unresolved": stage in ("fetching", "publishing"),
            "last_batch_total": total, "last_batch_acknowledged": acked,
            "counters_since": since, "historical_loss": "unknown",
            "counter_meaning": "unknown_loss_batches counts uncertain batches, not lost events; "
                               "potential_unacknowledged_observations is an upper bound within observed failed batches; "
                               "invalid_features counts identifiable features only, not malformed documents",
            "scope": "local poll accounting only; upstream completeness is unknown"}


@app.get("/sources/csv")
def csv_source():
    checked_at = measured_at()
    path = os.environ.get("LIVELENS_CSV_STATE_DB")
    if not path or not os.path.isfile(path):
        return {"status": "unknown", "checked_at": checked_at, "reason": "CSV batch state unavailable"}
    try:
        with closing(sqlite3.connect(f"{Path(path).resolve().as_uri()}?mode=ro", uri=True)) as db:
            row = db.execute("""SELECT count(*),
                coalesce(sum(stage='complete'), 0), coalesce(sum(stage='failed'), 0),
                coalesce(sum(stage='publishing'), 0), coalesce(sum(uncertain_runs), 0),
                coalesce(sum(CASE WHEN stage!='complete' THEN total-acknowledged ELSE 0 END), 0)
                FROM csv_batches""").fetchone()
    except sqlite3.Error:
        return {"status": "unknown", "checked_at": checked_at, "reason": "CSV batch state unavailable"}
    total, completed, failed, unresolved, uncertain_runs, potential = row
    return {"status": "observed", "checked_at": checked_at, "batches": total,
            "completed_batches": completed, "failed_batches": failed,
            "inflight_unresolved_batches": unresolved, "uncertain_runs": uncertain_runs,
            "potential_unacknowledged_rows": potential, "batch_capacity": 1000,
            "scope": "local CSV batch metadata; uncertain rows are not proven lost"}


@app.get("/explore/tiers")
def explore_tiers():
    with closing(database()) as db:
        return _explore_call(explore.tiers, db)


@app.get("/explore/{tier}/schema")
def explore_schema(tier: str):
    return _explore_call(explore.schema, tier)


@app.get("/explore/{tier}/export.csv")
def explore_export(request: Request, tier: str, source: str | None = None):
    query = request.query_params
    with closing(database()) as db:
        body, meta = _explore_call(
            explore.export_csv, db, tier, source, query.get("from"), query.get("to"),
            query.get("q"), query.get("limit"))
    return Response(content=body, media_type="text/csv; charset=utf-8", headers={
        "Content-Disposition": f'attachment; filename="livelens-{tier}.csv"',
        "X-Livelens-Rows": str(meta["rows"]),
        "X-Livelens-Truncated": "true" if meta["truncated"] else "false",
        "X-Livelens-Limit": str(meta["limit"]),
        "Cache-Control": "no-store",
    })


@app.get("/explore/{tier}")
def explore_page(request: Request, tier: str, source: str | None = None):
    query = request.query_params
    with closing(database()) as db:
        return _explore_call(
            explore.page, db, tier, source, query.get("from"), query.get("to"),
            query.get("q"), query.get("cursor"), query.get("limit"))


def _explore_call(fn, *args, **kwargs):
    try:
        return fn(*args, **kwargs)
    except explore.ExploreError as exc:
        raise HTTPException(status_code=exc.status, detail=exc.detail) from None
    except sqlite3.Error:
        raise HTTPException(status_code=503, detail="projection unavailable") from None
