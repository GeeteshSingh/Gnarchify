"""Read-only pipeline health snapshot.

Every status comes from a probe executed for this snapshot or from a recorded snapshot in replay
mode. There are no timers, no heartbeats counted as health, and no inference that a downstream
component died because an upstream one failed.

Status meanings:
  green  the component's own check passed, the observation is fresh, and no dependency is degraded
  amber  the component's own check passed but a dependency is degraded, or its data is degraded
  red    the component's own check failed directly
  grey   unknown, stale, not monitored, not configured, or not recorded in a replay artifact
"""

import json
import os
import sqlite3
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi import HTTPException

from livelens import csv_ingest, pipeline, sources

GREEN, AMBER, RED, GREY = "green", "amber", "red", "grey"
SCHEMA = "livelens.health/1"
FRESHNESS_SECONDS = {
    "source:wikimedia": 120,
    "source:usgs": 3600,
    "source:csv": 86400,
    "kafka": 30,
    "bronze": 60,
    "dlq": 60,
    "silver": 60,
    "gold": 300,
    "schema_registry": 120,
    "api": 30,
}
TOPIC_BRONZE = pipeline.BRONZE
TOPIC_DLQ = pipeline.QUARANTINE_TOPIC


def measured_at():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _deadline(observed_at, seconds):
    if seconds is None:
        return None
    return (datetime.fromisoformat(observed_at.replace("Z", "+00:00"))
            + timedelta(seconds=seconds)).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _age(observed_at):
    try:
        moment = datetime.fromisoformat(observed_at.replace("Z", "+00:00"))
    except (AttributeError, TypeError, ValueError):
        return None
    return (datetime.now(timezone.utc) - moment).total_seconds()


def _check(result, reason, metrics=None, evidence_ref="", data="fresh"):
    return {"result": result, "reason": reason, "metrics": metrics or {},
            "evidence_ref": evidence_ref, "data": data, "observed_at": measured_at()}


def _human_age(seconds):
    if seconds is None:
        return "an unknown time"
    seconds = int(seconds)
    if seconds < 90:
        return f"{seconds} s"
    if seconds < 5400:
        return f"{seconds // 60} min"
    if seconds < 172800:
        return f"{seconds // 3600} h"
    return f"{seconds // 86400} d"


def _readonly(path):
    # Reads here go through the same bounded retry as the API's own reads, so a probe waits a
    # fraction of a second for the consumer's commit instead of blocking for seconds.
    from livelens import readpath
    return readpath.connect_readonly(path)


# --- probes -----------------------------------------------------------------------------------

def probe_broker(env):
    bootstrap = env.get("LIVELENS_KAFKA_BOOTSTRAP")
    if not bootstrap:
        return _check("unknown", "broker probe not configured (LIVELENS_KAFKA_BOOTSTRAP)")
    from confluent_kafka.admin import AdminClient
    started = time.monotonic()
    try:
        metadata = AdminClient({"bootstrap.servers": bootstrap,
                                "socket.timeout.ms": 1000}).list_topics(timeout=2)
    except Exception:
        return _check("fail", "broker metadata request failed", evidence_ref="probe:kafka:metadata")
    brokers = len(metadata.brokers)
    topics = metadata.topics
    return _check("pass" if brokers else "fail", "broker metadata readable" if brokers else "no brokers in metadata",
                  metrics={"broker_count": brokers, "topic_count": len(topics),
                           "duration_ms": round((time.monotonic() - started) * 1000, 1)},
                  evidence_ref="probe:kafka:metadata")


def probe_topic(topic, absent="amber"):
    """Topic metadata probe. `absent` decides how a missing topic reads: degraded data or unknown."""
    def probe(env):
        bootstrap = env.get("LIVELENS_KAFKA_BOOTSTRAP")
        if not bootstrap:
            return _check("unknown", "broker probe not configured (LIVELENS_KAFKA_BOOTSTRAP)")
        from confluent_kafka.admin import AdminClient
        try:
            metadata = AdminClient({"bootstrap.servers": bootstrap,
                                    "socket.timeout.ms": 1000}).list_topics(timeout=2)
        except Exception:
            return _check("fail", "topic metadata unavailable", evidence_ref="probe:kafka:topic")
        entry = metadata.topics.get(topic)
        if entry is None:
            if absent == "red":
                return _check("fail", f"topic {topic} is missing on the broker; publishing cannot proceed",
                              metrics={"present": False}, evidence_ref="probe:kafka:topic")
            if absent == "grey":
                return _check("unknown", f"DLQ topic {topic} is not provisioned and no rejected frames "
                              "are recorded; absent, not a fault", metrics={"present": False},
                              evidence_ref="probe:kafka:topic")
            return _check("pass", f"topic {topic} is missing on the broker; ingestion is degraded until it "
                          "is provisioned", metrics={"present": False},
                          evidence_ref="probe:kafka:topic",
                          data="degraded" if absent == "amber" else "fresh")
        error = entry.error
        partitions = entry.partitions
        if error is not None and getattr(error, "code", lambda: 0)() != 0:
            return _check("pass", f"topic {topic} exists but broker metadata reports an error on it",
                          metrics={"present": True}, evidence_ref="probe:kafka:topic", data="degraded")
        return _check("pass", f"topic {topic} present with {len(partitions)} partitions",
                      metrics={"present": True, "partitions": len(partitions)},
                      evidence_ref="probe:kafka:topic")
    return probe


def probe_silver(env):
    path = env.get("LIVELENS_DB")
    if not path or not os.path.isfile(path):
        return _check("unknown", "projection database not configured or missing (LIVELENS_DB)")
    from livelens import readpath
    try:
        with readpath.connect_readonly(path) as db:
            events = db.execute("SELECT count(*) FROM events").fetchone()[0]
            quarantined = db.execute("SELECT count(*) FROM quarantine").fetchone()[0]
            consumer = db.execute("""SELECT consecutive_retriable, total_retriable FROM consumer_health
                WHERE id=1""").fetchone()
    except (sqlite3.OperationalError, HTTPException) as exc:
        if not isinstance(exc, sqlite3.OperationalError):
            exc = sqlite3.OperationalError(str(getattr(exc, "detail", exc)))
        text = str(exc).lower()
        if "locked" in text or "busy" in text:
            return _check("unknown", "projection database busy: the writer held the lock past the probe's read timeout",
                          evidence_ref="probe:sqlite:LIVELENS_DB")
        return _check("fail", "projection database unreadable", evidence_ref="probe:sqlite:LIVELENS_DB")
    except sqlite3.Error:
        return _check("fail", "projection database unreadable", evidence_ref="probe:sqlite:LIVELENS_DB")
    metrics = {"event_count": events, "quarantine_count": quarantined}
    degraded = quarantined >= 100_000 or events >= 100_000
    reason = f"projection database readable: {events} events, {quarantined} quarantined"
    if consumer is not None:
        metrics["consumer_consecutive_retriable_errors"] = consumer[0]
        if consumer[0] >= pipeline.RETRIABLE_DEGRADE_THRESHOLD:
            degraded = True
            reason = (f"projection readable but the consumer has {consumer[0]} consecutive retriable "
                      "errors; projection is behind")
    elif degraded:
        reason = f"projection readable but near capacity: {events} events, {quarantined} quarantined"
    return _check("pass", reason, metrics=metrics, evidence_ref="probe:sqlite:LIVELENS_DB",
                  data="degraded" if degraded else "fresh")


def probe_gold(env):
    path = env.get("LIVELENS_DB")
    if not path or not os.path.isfile(path):
        return _check("unknown", "projection database not configured or missing (LIVELENS_DB)")
    from livelens import readpath
    try:
        with readpath.connect_readonly(path) as db:
            rows, latest = db.execute("SELECT count(*), max(minute) FROM minute_counts").fetchone()
            sources = db.execute("SELECT count(DISTINCT source) FROM source_counts").fetchone()[0]
    except (sqlite3.Error, HTTPException) as exc:
        if isinstance(exc, HTTPException):
            return _check("unknown", "projection database busy: the writer held the lock past the probe's read budget",
                          evidence_ref="probe:sqlite:LIVELENS_DB#gold")
        return _check("fail", "aggregate tables unreadable", evidence_ref="probe:sqlite:LIVELENS_DB#gold")
    if not rows:
        return _check("unknown", "no aggregate windows recorded yet",
                      metrics={"window_count": 0}, evidence_ref="probe:sqlite:LIVELENS_DB#gold")
    check = _check("pass", f"aggregate windows readable: {rows} windows from {sources} sources; "
                   f"latest window {latest}",
                   metrics={"window_count": rows, "latest_window": latest, "sources": sources},
                   evidence_ref="probe:sqlite:LIVELENS_DB#gold")
    if isinstance(latest, str) and latest.endswith("Z"):
        check["observed_at"] = latest
    return check


def _configured_kinds(env):
    path = env.get("LIVELENS_SOURCES_DB")
    if not path or not os.path.isfile(path):
        return None
    try:
        with _readonly(path) as db:
            return {row[0] for row in db.execute("SELECT DISTINCT kind FROM sources")}
    except sqlite3.Error:
        return None


def probe_source_wikimedia(env):
    kinds = _configured_kinds(env)
    if kinds is not None and sources.WIKIMEDIA not in kinds:
        return _check("unknown", "no Wikimedia source is configured; its acknowledgement state is "
                      "absent, not a fault", evidence_ref="probe:sqlite:LIVELENS_SOURCE_DB")
    path = env.get("LIVELENS_SOURCE_DB")
    if not path or not os.path.isfile(path):
        return _check("unknown", "source state not configured or missing (LIVELENS_SOURCE_DB)")
    try:
        with _readonly(path) as db:
            rows = db.execute("""SELECT acknowledged_at, rejected, last_reason, rejected_at
                FROM source_state LIMIT 2""").fetchall()
    except sqlite3.Error:
        return _check("fail", "source state unreadable", evidence_ref="probe:sqlite:LIVELENS_SOURCE_DB")
    if not rows:
        return _check("unknown", "no Wikimedia source is configured; its acknowledgement state is "
                      "absent, not a fault", evidence_ref="probe:sqlite:LIVELENS_SOURCE_DB")
    # Several historic source rows can coexist; report the most recent acknowledgement and the
    # worst rejection across them rather than calling a multi-row store an anomaly.
    acknowledged_at = max((r[0] for r in rows if r[0]), default=None)
    rejected = sum(r[1] or 0 for r in rows)
    last_reason = next((r[2] for r in rows if r[2]), None)
    rejected_at = max((r[3] for r in rows if r[3]), default=None)
    metrics = {"rejected_total": rejected, "last_rejection_reason": last_reason,
               "last_rejection_at": rejected_at}
    if not acknowledged_at:
        return _check("unknown", "no acknowledgement recorded yet", metrics=metrics,
                      evidence_ref="probe:sqlite:LIVELENS_SOURCE_DB")
    degraded = bool(rejected_at) and (not acknowledged_at or rejected_at >= acknowledged_at)
    check = _check("pass", "last acknowledgement recorded",
                   metrics=dict(metrics, last_acknowledged_at=acknowledged_at),
                   evidence_ref="probe:sqlite:LIVELENS_SOURCE_DB",
                   data="degraded" if degraded else "fresh")
    check["observed_at"] = acknowledged_at
    return check


def probe_source_usgs(env):
    path = env.get("LIVELENS_USGS_POLL_DB")
    if not path or not os.path.isfile(path):
        return _check("unknown", "poll state not configured or missing (LIVELENS_USGS_POLL_DB)")
    try:
        with _readonly(path) as db:
            rows = db.execute("""SELECT attempted, attempts, completed, unknown_loss_batches, stage,
                last_reason FROM polls LIMIT 2""").fetchall()
    except sqlite3.Error:
        return _check("fail", "poll state unreadable", evidence_ref="probe:sqlite:LIVELENS_USGS_POLL_DB")
    if not rows:
        return _check("unknown", "no poll state row recorded yet",
                      evidence_ref="probe:sqlite:LIVELENS_USGS_POLL_DB")
    if len(rows) != 1:
        return _check("unknown", "expected exactly one poll state row",
                      evidence_ref="probe:sqlite:LIVELENS_USGS_POLL_DB")
    attempted, attempts, completed, unknown_loss, stage, reason = rows[0]
    observed_at = datetime.fromtimestamp(attempted, timezone.utc).isoformat(
        timespec="milliseconds").replace("+00:00", "Z")
    if stage in ("fetching", "publishing"):
        summary = (f"last poll is still in stage {stage} ({completed} of {attempts} attempts complete); "
                   f"the batch has not been acknowledged, so data is not yet projected")
    elif unknown_loss:
        summary = (f"{unknown_loss} poll batch(es) have unknown loss and are counted, not proven lost; "
                   f"{completed} of {attempts} attempts complete")
    else:
        summary = f"polling normally: {completed} of {attempts} attempts complete, last stage {stage}"
    check = _check("pass", summary,
                   metrics={"attempts": attempts, "completed": completed,
                            "unknown_loss_batches": unknown_loss, "last_stage": stage,
                            "last_reason": reason},
                   evidence_ref="probe:sqlite:LIVELENS_USGS_POLL_DB")
    check["observed_at"] = observed_at
    if stage in ("fetching", "publishing") or unknown_loss:
        check["data"] = "degraded"
    return check


def probe_source_csv(env):
    path = env.get("LIVELENS_CSV_STATE_DB")
    if not path or not os.path.isfile(path):
        return _check("unknown", "CSV batch state not configured or missing (LIVELENS_CSV_STATE_DB)")
    try:
        with _readonly(path) as db:
            row = db.execute("""SELECT count(*), coalesce(sum(stage='complete'), 0),
                coalesce(sum(stage='failed'), 0), coalesce(sum(stage='publishing'), 0),
                coalesce(max(uncertain_runs), 0), max(file_mtime) FROM csv_batches""").fetchone()
    except sqlite3.Error:
        return _check("fail", "CSV batch state unreadable", evidence_ref="probe:sqlite:LIVELENS_CSV_STATE_DB")
    batches, completed, failed, publishing, uncertain, latest_mtime = row
    if not batches:
        return _check("unknown", "no CSV batch recorded yet", metrics={"batches": 0, "capacity": csv_ingest.MAX_BATCHES},
                      evidence_ref="probe:sqlite:LIVELENS_CSV_STATE_DB")
    open_batches = csv_ingest.publish_batches(path)
    stalled = [batch for batch in open_batches if batch["stalled"]]
    check = _check("pass", "batch metadata readable",
                   metrics={"batches": batches, "completed": completed, "failed": failed,
                            "unresolved": publishing, "uncertain_runs": uncertain,
                            "capacity": csv_ingest.MAX_BATCHES,
                            "publish_batches": [
                                {"digest": batch["digest"][:12], "stage": batch["stage"],
                                 "started_at": batch["started_at"], "stuck_seconds": batch["stuck_seconds"],
                                 "stalled": batch["stalled"], "reason": batch["reason"],
                                 "acknowledged": batch["acknowledged"], "total": batch["total"]}
                                for batch in open_batches[:20]]},
                   evidence_ref="probe:sqlite:LIVELENS_CSV_STATE_DB")
    if stalled:
        worst = stalled[0]
        check["result"] = "fail"
        check["reason"] = (f"{len(stalled)} published batch{'es' if len(stalled) != 1 else ''} stalled "
                           f"{_human_age(worst['stuck_seconds'])} ago (digest {worst['digest'][:12]}, "
                           f"{worst['acknowledged']}/{worst['total']} acknowledged); retry or abandon")
        check["data"] = "degraded"
    elif failed or publishing or uncertain:
        check["data"] = "degraded"
        failed_batch = next((b for b in open_batches if b["stage"] == "failed"), None)
        if failed_batch:
            detail = failed_batch["reason"] or "the adapter reported a failure"
            check["reason"] = (f"CSV publish {failed_batch['digest'][:12]} failed "
                               f"({detail}); retry or abandon. {failed} failed, {publishing} unfinished batch(es)")
        else:
            check["reason"] = (f"{publishing} CSV publish batch(es) in progress within the "
                               f"{csv_ingest.PUBLISH_STALE_SECONDS} s budget; {completed} complete")
    else:
        check["reason"] = f"{completed} CSV publish batch(es) complete; no unresolved batch"
    if isinstance(latest_mtime, str) and latest_mtime.endswith("+00:00"):
        check["observed_at"] = latest_mtime.replace("+00:00", "Z")
    elif isinstance(latest_mtime, str) and len(latest_mtime) == 10:
        check["observed_at"] = latest_mtime + "T00:00:00.000Z"
    return check


def probe_registry(env):
    url = env.get("LIVELENS_APICURIO_URL")
    if not url:
        return _check("unknown", "schema registry not configured (LIVELENS_APICURIO_URL unset); "
                      "envelopes are validated locally, so this is not monitored, not a fault")
    from urllib.error import URLError
    from urllib.request import Request, urlopen
    try:
        with urlopen(Request(url, headers={"Accept": "application/json"}), timeout=2) as response:
            status = response.status
    except (URLError, OSError, ValueError):
        return _check("fail", "schema registry request failed", evidence_ref="probe:http:LIVELENS_APICURIO_URL")
    return _check("pass" if status < 500 else "fail", "schema registry responded",
                  metrics={"http_status": status}, evidence_ref="probe:http:LIVELENS_APICURIO_URL")


def probe_api(env, budget):
    snapshot = budget.snapshot() if budget is not None and hasattr(budget, "snapshot") else {}
    metrics = {key: snapshot.get(key) for key in
               ("remaining", "capacity", "inflight", "max_inflight", "rate_rejected") if key in snapshot}
    degraded = False
    if isinstance(snapshot.get("remaining"), (int, float)) and snapshot["remaining"] <= 0:
        degraded = True
    try:
        with sqlite3.connect(":memory:") as db:
            db.execute("SELECT 1").fetchone()
    except sqlite3.Error:
        return _check("fail", "API cannot run local queries", evidence_ref="probe:api:self")
    if degraded:
        return _check("pass", "API answered this snapshot, but its request budget is exhausted "
                      f"({metrics.get('remaining', 0)} of {metrics.get('capacity', '?')} remaining)",
                      metrics=metrics, evidence_ref="probe:api:self", data="degraded")
    return _check("pass", "API answered this snapshot request", metrics=metrics,
                  evidence_ref="probe:api:self", data="fresh")


def probe_dashboard(env):
    return _check("unknown", "dashboard liveness is not monitored (no telemetry is recorded); "
                  "unknown does not mean the dashboard is down")


# --- composition ----------------------------------------------------------------------------

STATIC_COMPONENTS = [
    ("kafka", "broker", "kafka"),
    ("bronze", "topic", "bronze"),
    ("dlq", "topic", "dlq"),
    ("silver", "projection", "silver"),
    ("gold", "projection", "gold"),
    ("schema_registry", "dependency", "schema_registry"),
    ("api", "service", "api"),
    ("dashboard", "client", "dashboard"),
]

DEPENDENTS = {
    "kafka": ["bronze", "dlq"],
    "bronze": ["silver"],
    "silver": ["gold", "api"],
    "gold": ["api"],
    "api": ["dashboard"],
}

DATA_EDGES = [
    ("bronze", "silver", "data", "consumed records"),
    ("silver", "gold", "data", "aggregate windows"),
    ("silver", "api", "data", "read-only queries"),
    ("gold", "api", "data", "read-only queries"),
    ("api", "dashboard", "data", "typed JSON"),
]
CONTROL_EDGES = [
    ("kafka", "bronze", "control", "topic on broker"),
    ("kafka", "dlq", "control", "topic on broker"),
    ("silver", "kafka", "control", "consumer group offsets"),
]


def _status_from(check, freshness):
    if check["result"] == "fail":
        return RED
    if check["result"] == "unknown":
        return GREY
    age = _age(check["observed_at"])
    if freshness is not None and (age is None or age > freshness):
        return GREY
    if check.get("data") == "degraded":
        return AMBER
    return GREEN


def _component(cid, kind, check, freshness, basis="probe"):
    status = _status_from(check, freshness)
    if status == GREY and check["result"] == "pass":
        age = _age(check["observed_at"])
        check = dict(check, reason=f"{check['reason']}; the last observation is {_human_age(age)} old, "
                     f"past the {_human_age(freshness)} freshness window, so this is stale, not a failure")
    observed_at = None if check["result"] == "unknown" else check["observed_at"]
    return {
        "id": cid, "kind": kind, "status": status, "basis": basis,
        "observed_at": observed_at,
        "freshness_deadline": _deadline(observed_at, freshness) if observed_at else None,
        "check": {"result": check["result"], "reason": check["reason"]},
        "dependency_impact": {"affected": [], "reason": None},
        "metrics": check["metrics"],
        "evidence_ref": check["evidence_ref"],
    }


def _source_components(env):
    out = []
    if env.get("LIVELENS_SOURCE_DB"):
        out.append(("source:wikimedia.recentchange", "source", probe_source_wikimedia, 120))
    if env.get("LIVELENS_USGS_POLL_DB"):
        out.append(("source:usgs.earthquake.summary", "source", probe_source_usgs, 3600))
    if env.get("LIVELENS_CSV_STATE_DB"):
        out.append(("source:upload.csv", "source", probe_source_csv, 86400))
    return out


def build_snapshot(env=None, budget=None):
    env = os.environ if env is None else env
    mode = env.get("LIVELENS_DATA_MODE", "unspecified")
    if mode == "replay":
        return _replay_snapshot(env)
    probes = {
        "kafka": (probe_broker, FRESHNESS_SECONDS["kafka"]),
        "bronze": (probe_topic(TOPIC_BRONZE), FRESHNESS_SECONDS["bronze"]),
        "dlq": (probe_topic(TOPIC_DLQ, absent="grey"), FRESHNESS_SECONDS["dlq"]),
        "silver": (probe_silver, FRESHNESS_SECONDS["silver"]),
        "gold": (probe_gold, FRESHNESS_SECONDS["gold"]),
        "schema_registry": (probe_registry, FRESHNESS_SECONDS["schema_registry"]),
        "api": (probe_api, FRESHNESS_SECONDS["api"]),
        "dashboard": (probe_dashboard, None),
    }
    components, order, dependents = [], [], dict(DEPENDENTS)
    for cid, kind, probe, freshness in _source_components(env):
        components.append(_component(cid, kind, probe(env), freshness))
        order.append(cid)
        dependents[cid] = ["bronze"]
    for cid, kind, key in STATIC_COMPONENTS:
        probe, freshness = probes[key]
        if key == "api":
            check = probe_api(env, budget) if budget is not None else probe_api(env, None)
        else:
            check = probe(env)
        components.append(_component(cid, kind, check, freshness))
        order.append(cid)
    return _assemble(components, order, dependents, mode="live")


def _assemble(components, order, dependents, mode):
    """Compute the overall status; propagate dependency impact only when dependents is not None."""
    by_id = {component["id"]: component for component in components}
    for cid in (order if dependents is not None else []):
        component = by_id[cid]
        if component["status"] not in (RED, AMBER):
            continue
        for dependent in dependents.get(cid, []):
            target = by_id.get(dependent)
            if target is None:
                continue
            if target["status"] == GREEN:
                target["status"] = AMBER
                dependent_reason = f"depends on {cid}, which is {component['status']}: {component['check']['reason']}"
                target["dependency_impact"]["reason"] = dependent_reason
                if target["status"] == AMBER and dependent_reason not in target["check"]["reason"]:
                    target["check"]["reason"] = f"{target['check']['reason']}; amber because it {dependent_reason}"
            target["dependency_impact"]["affected"].append(cid)
    worst = {component["status"] for component in components}
    overall = (RED if RED in worst else AMBER if AMBER in worst
               else GREEN if GREEN in worst else GREY)
    counts = {colour: sum(1 for component in components if component["status"] == colour)
              for colour in (GREEN, AMBER, RED, GREY)}
    nodes = [{"id": component["id"], "kind": component["kind"], "status": component["status"]}
             for component in components]
    edges = [{"from": source["id"], "to": "bronze", "kind": "data", "label": "records"}
             for source in components if source["kind"] == "source"]
    edges += [{"from": source["id"], "to": "dlq", "kind": "data", "label": "rejected frames"}
              for source in components if source["kind"] == "source"]
    edges += [{"from": a, "to": b, "kind": kind, "label": label} for a, b, kind, label in
              DATA_EDGES + CONTROL_EDGES]
    edges = [edge for edge in edges if edge["from"] in by_id and edge["to"] in by_id]
    return {
        "schema": SCHEMA,
        "mode": mode,
        "generated_at": measured_at(),
        "overall": {"status": overall, "basis": "worst component status", "counts": counts},
        "components": components,
        "topology": {"nodes": nodes, "edges": edges},
        "limits": {
            "derivation": "each status comes from a probe run for this snapshot, or from a recorded snapshot in replay mode",
            "dependency_rule": "a red or amber dependency marks dependants amber and names it; it never marks them red",
            "isolation_rule": "each source is probed separately; one source's failure is not attributed to another",
            "freshness": "a passing check older than the component deadline becomes grey",
            "not_monitored": "components with no configured probe are grey, never green",
            "overall_rule": "red if any component is red, else amber if any is amber, else grey when "
                            "nothing is green, else green; grey components do not vote",
            "replay_rule": "replayed statuses are reported exactly as recorded; dependency impact is "
                           "not recomputed for a recording",
            "no_delivery_guarantee": True,
        },
    }


def _replay_snapshot(env):
    path = env.get("LIVELENS_HEALTH_SNAPSHOT")
    recorded = None
    reason = "no recorded health snapshot configured (LIVELENS_HEALTH_SNAPSHOT)"
    if path:
        try:
            with open(path, "rb") as stream:
                payload = json.load(stream)
            if isinstance(payload, dict) and isinstance(payload.get("components"), list):
                recorded = {item["id"]: item for item in payload["components"]
                            if isinstance(item, dict) and isinstance(item.get("id"), str)}
                reason = "recorded snapshot loaded"
            else:
                reason = "recorded snapshot has no component list"
        except (OSError, ValueError, KeyError):
            recorded = None
            reason = "recorded snapshot unreadable"
    components, order = [], []
    ids = list(recorded or {})
    for cid in ("api", "dashboard"):
        if cid not in ids:
            ids.append(cid)
    for cid in ids:
        item = (recorded or {}).get(cid)
        if item is None:
            components.append({
                "id": cid, "kind": "unknown", "status": GREY, "basis": "recorded",
                "observed_at": None, "freshness_deadline": None,
                "check": {"result": "unknown", "reason": "not recorded in the replay artifact"},
                "dependency_impact": {"affected": [], "reason": None},
                "metrics": {}, "evidence_ref": "replay:LIVELENS_HEALTH_SNAPSHOT"})
            order.append(cid)
            continue
        status = item.get("status") if item.get("status") in (GREEN, AMBER, RED, GREY) else GREY
        check = item.get("check") if isinstance(item.get("check"), dict) else {}
        components.append({
            "id": cid, "kind": item.get("kind", "unknown"), "status": status, "basis": "recorded",
            "observed_at": item.get("observed_at"),
            "freshness_deadline": item.get("freshness_deadline"),
            "check": {"result": check.get("result", "unknown"), "reason": check.get("reason", "recorded")},
            "dependency_impact": item.get("dependency_impact") or {"affected": [], "reason": None},
            "metrics": item.get("metrics") if isinstance(item.get("metrics"), dict) else {},
            "evidence_ref": "replay:LIVELENS_HEALTH_SNAPSHOT"})
        order.append(cid)
    result = _assemble(components, order, None, mode="replay")
    result["replay"] = {"recorded": recorded is not None, "reason": reason,
                        "scope": "statuses are replayed as recorded, not re-probed"}
    return result
