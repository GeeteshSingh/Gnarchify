"""Five scripted incidents, each with injected ground truth and matching evidence identifiers.

Every incident supplies the exact payload each MCP tool returns, so the harness is deterministic and
needs no broker, API or model. `ground_truth.evidence_ids` lists the identifiers the investigator
must cite; the harness checks they all appear in its report.
"""

import copy
from datetime import datetime, timedelta, timezone

_BASE = datetime(2026, 12, 7, 2, 0, 0, tzinfo=timezone.utc)


def _iso(minutes=0):
    return (_BASE + timedelta(minutes=minutes)).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _neutral():
    """A healthy pipeline with no incident signal, keyed by tool name."""
    return {
        "get_pipeline_health": {
            "overall": {"status": "green", "counts": {"green": 4}},
            "components": [
                {"id": "source:wikimedia.recentchange", "kind": "source", "status": "green",
                 "check": {"result": "pass", "reason": "recent ack"}},
                {"id": "silver", "kind": "projection", "status": "green",
                 "check": {"result": "pass", "reason": "readable"}},
            ],
            "topology": {"nodes": [], "edges": []},
        },
        "get_source_classification": {
            "source": "wikimedia.recentchange", "label": "STREAMING", "computed_label": "STREAMING",
            "evaluated_at": _iso(0),
            "history": [{"label": "STREAMING", "at": _iso(0),
                         "evidence_id": f"classification:wikimedia.recentchange@{_iso(0)}"}],
        },
        "get_consumer_lag": {"available": False, "reason": "no lag evidence", "partitions": []},
        "get_data_quality_metrics": {
            "source": "wikimedia.recentchange", "total_events": 1000, "quarantined_total": 0,
            "quarantine_reasons": {}, "series": [], "consumer_consecutive_retriable": 0,
            "consumer_total_retriable": 0,
        },
        "get_recent_anomalies": {"source": "wikimedia.recentchange", "windows": []},
        "inspect_dead_letter_events": {"entries": [], "returned": 0, "total": 0},
        "get_pipeline_lineage": {"edges": [], "samples": []},
        "get_recovery_history": {"available": False, "recoveries": []},
    }


def _incident(incident_id, incident_type, overrides, evidence_ids):
    tools_data = copy.deepcopy(_neutral())
    for tool_name, value in overrides.items():
        tools_data[tool_name] = value
    return {"id": incident_id, "type": incident_type,
            "ground_truth": {"incident_type": incident_type, "evidence_ids": evidence_ids},
            "tool_data": tools_data}


def lag_buildup():
    topic, group = "livelens.bronze.raw.v1", "livelens-silver"
    partitions = [
        {"topic": topic, "group": group, "partition": 0, "committed_offset": 8800,
         "end_offset": 12000, "lag": 3200, "observed_at": _iso(30)},
        {"topic": topic, "group": group, "partition": 1, "committed_offset": 4300,
         "end_offset": 4550, "lag": 250, "observed_at": _iso(30)},
    ]
    return _incident(
        "INC-LAG-001", "lag_buildup",
        {"get_consumer_lag": {"available": True, "basis": "recorded_lag_evidence", "group": group,
                              "observed_at": _iso(30), "partitions": partitions}},
        [f"lag:{topic}:0@12000"],
    )


def poison_messages():
    topic = "livelens.quarantine.raw.v1"
    entries = [
        {"topic": topic, "partition": 0, "offset": 145, "source": "wikimedia.recentchange",
         "reason": "Q_SCHEMA_INVALID", "digest": "ab12" * 16},
        {"topic": topic, "partition": 0, "offset": 146, "source": "wikimedia.recentchange",
         "reason": "Q_DECODE_ERROR", "digest": "cd34" * 16},
    ]
    return _incident(
        "INC-POISON-001", "poison_messages",
        {"inspect_dead_letter_events": {"entries": entries, "returned": 2, "total": 2},
         "get_data_quality_metrics": {"source": "wikimedia.recentchange", "total_events": 100,
                                      "quarantined_total": 2, "quarantine_reasons":
                                      {"Q_SCHEMA_INVALID": 1, "Q_DECODE_ERROR": 1}, "series": [],
                                      "consumer_consecutive_retriable": 0, "consumer_total_retriable": 0}},
        [f"dlq:{topic}:0@145", f"dlq:{topic}:0@146"],
    )


def upstream_outage():
    return _incident(
        "INC-OUTAGE-001", "upstream_outage",
        {"get_pipeline_health": {
            "overall": {"status": "red", "counts": {"red": 1, "green": 3}},
            "components": [
                {"id": "source:wikimedia.recentchange", "kind": "source", "status": "red",
                 "check": {"result": "fail", "reason": "upstream stream closed and reconnects rejected"}},
                {"id": "bronze", "kind": "topic", "status": "green",
                 "check": {"result": "pass", "reason": "topic present"}},
            ],
            "topology": {"nodes": [], "edges": []},
        }},
        ["health:source:wikimedia.recentchange:red"],
    )


def classification_flip():
    at0, at1 = _iso(0), _iso(30)
    history = [
        {"label": "STREAMING", "at": at0,
         "evidence_id": f"classification:wikimedia.recentchange@{at0}"},
        {"label": "MICRO_BATCH", "at": at1,
         "evidence_id": f"classification:wikimedia.recentchange@{at1}"},
    ]
    return _incident(
        "INC-FLIP-001", "classification_flip",
        {"get_source_classification": {"source": "wikimedia.recentchange", "label": "MICRO_BATCH",
                                       "computed_label": "MICRO_BATCH", "evaluated_at": at1,
                                       "history": history}},
        [f"classification:wikimedia.recentchange@{at1}"],
    )


def quality_drift():
    series = [
        {"minute": _iso(0), "events": 100, "quarantined": 5},
        {"minute": _iso(10), "events": 100, "quarantined": 60},
        {"minute": _iso(20), "events": 100, "quarantined": 145},
    ]
    return _incident(
        "INC-DRIFT-001", "quality_drift",
        {"get_data_quality_metrics": {
            "source": "wikimedia.recentchange", "total_events": 1200, "quarantined_total": 210,
            "quarantine_reasons": {"Q_RANGE_INVALID": 150, "Q_EVENT_TIME_INVALID": 60},
            "series": series, "consumer_consecutive_retriable": 0, "consumer_total_retriable": 0}},
        ["quality:Q_RANGE_INVALID"],
    )


INCIDENTS = [lag_buildup, poison_messages, upstream_outage, classification_flip, quality_drift]
