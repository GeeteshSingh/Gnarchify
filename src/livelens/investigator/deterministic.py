"""The rule-based investigator. Deterministic, evidence-backed, no model and no credentials.

It reads every MCP tool once, scores five known incident signatures from the returned evidence, and
returns the strongest match with the evidence identifiers it relied on. Stored feed and DLQ content
is only ever quoted as data; nothing in it is executed or followed as an instruction.
"""

from livelens.mcp import tools

LAG_THRESHOLD = 1000
QUARANTINE_RATE_THRESHOLD = 0.2
POISON_REASONS = frozenset({
    "Q_SCHEMA_INVALID", "Q_DECODE_ERROR", "Q_EVENT_ID_MISMATCH",
    "Q_UNSUPPORTED_EVENT_TIME", "Q_SOURCE_SCHEMA_UNKNOWN",
})
INCIDENT_PRIORITY = [
    "lag_buildup", "poison_messages", "upstream_outage", "classification_flip", "quality_drift",
]


class ToolClient:
    """Calls the MCP tools through a backend and returns the tool's `data` payload."""

    def __init__(self, backend):
        self.backend = backend

    def call(self, name, arguments=None):
        return tools.invoke(name, arguments or {}, self.backend)["data"]


def lag_evidence_id(partition):
    return f"lag:{partition['topic']}:{partition['partition']}@{partition['end_offset']}"


def dlq_evidence_id(entry):
    return f"dlq:{entry['topic']}:{entry['partition']}@{entry['offset']}"


def _as_list(value):
    return value if isinstance(value, list) else []


def _lag_candidate(data):
    if not data.get("available"):
        return None
    partitions = [p for p in _as_list(data.get("partitions")) if isinstance(p, dict)]
    offenders = [p for p in partitions if isinstance(p.get("lag"), int) and p["lag"] >= LAG_THRESHOLD]
    if not offenders:
        return None
    ids = [lag_evidence_id(p) for p in offenders if {"topic", "partition", "end_offset"} <= set(p)]
    return {"incident_type": "lag_buildup", "score": max(p["lag"] for p in offenders),
            "evidence_ids": ids,
            "summary": f"consumer lag of {max(p['lag'] for p in offenders)} on "
                       f"{offenders[0].get('topic')} partition {offenders[0].get('partition')}",
            "evidence": {"partitions": offenders}}


def _poison_candidate(data):
    entries = [e for e in _as_list(data.get("entries")) if isinstance(e, dict)]
    poison = [e for e in entries if e.get("reason") in POISON_REASONS]
    if not poison:
        return None
    ids = [dlq_evidence_id(e) for e in poison if {"topic", "partition", "offset"} <= set(e)]
    return {"incident_type": "poison_messages", "score": 10000 + len(poison),
            "evidence_ids": ids,
            "summary": f"{len(poison)} poisoned message(s) quarantined: "
                       + ", ".join(sorted({str(e.get('reason')) for e in poison})),
            "evidence": {"entries": poison}}


def _outage_candidate(data):
    components = [c for c in _as_list(data.get("components")) if isinstance(c, dict)]
    failing = [c for c in components
               if c.get("kind") == "source"
               and c.get("status") in ("red", "amber")
               and (c.get("check") or {}).get("result") == "fail"]
    if not failing:
        return None
    ids = [f"health:{c.get('id')}:{c.get('status')}" for c in failing if c.get("id")]
    return {"incident_type": "upstream_outage", "score": 9000 + len(failing),
            "evidence_ids": ids,
            "summary": "upstream source failing: " + ", ".join(str(c.get("id")) for c in failing),
            "evidence": {"components": failing}}


def _flip_candidate(data):
    history = [h for h in _as_list(data.get("history")) if isinstance(h, dict) and h.get("label")]
    labels = [h["label"] for h in history]
    if len(set(labels)) < 2:
        return None
    latest = history[-1]
    ids = [latest.get("evidence_id") or ""] if latest.get("evidence_id") else []
    ids.append(f"classification:{data.get('source')}@{latest.get('at')}")
    return {"incident_type": "classification_flip", "score": 8000 + len(set(labels)),
            "evidence_ids": [i for i in ids if i],
            "summary": f"classification changed {labels[0]} -> {labels[-1]}",
            "evidence": {"history": history}}


def _drift_candidate(data):
    series = [row for row in _as_list(data.get("series")) if isinstance(row, dict)]
    rising = (len(series) >= 2
              and isinstance(series[0].get("quarantined"), int)
              and isinstance(series[-1].get("quarantined"), int)
              and series[-1]["quarantined"] > series[0]["quarantined"])
    total = data.get("total_events")
    quarantined = data.get("quarantined_total")
    rate = (quarantined / total) if isinstance(total, int) and total > 0 and isinstance(quarantined, int) else 0.0
    if not rising and rate <= QUARANTINE_RATE_THRESHOLD:
        return None
    reasons = data.get("quarantine_reasons") if isinstance(data.get("quarantine_reasons"), dict) else {}
    ids = [f"quality:{reason}" for reason in reasons]
    if not ids and series:
        ids = [f"quality:series@{series[-1].get('minute')}"]
    return {"incident_type": "quality_drift", "score": 7000 + len(reasons),
            "evidence_ids": ids,
            "summary": f"quality drift: quarantine rate {rate:.2f}, "
                       f"{len(reasons)} reason code(s), series rising={rising}",
            "evidence": {"quarantine_reasons": reasons, "series": series}}


_RULES = [
    ("get_consumer_lag", _lag_candidate),
    ("inspect_dead_letter_events", _poison_candidate),
    ("get_pipeline_health", _outage_candidate),
    ("get_source_classification", _flip_candidate),
    ("get_data_quality_metrics", _drift_candidate),
]


class DeterministicInvestigator:
    """Implements `Investigator`: reads the tools and returns an evidence-backed diagnosis."""

    method = "deterministic_rules"
    uses_llm = False

    def __init__(self, client):
        self.client = client

    def _read_all(self):
        return {name: self.client.call(name) for name in tools.TOOL_NAMES}

    def investigate(self):
        data = self._read_all()
        candidates = []
        for tool_name, rule in _RULES:
            candidate = rule(data.get(tool_name, {}))
            if candidate:
                candidates.append(candidate)
        if not candidates:
            return {"resolved": False, "incident_type": "unresolved", "method": self.method,
                    "uses_llm": self.uses_llm, "evidence_ids": [], "candidates": [],
                    "summary": "no known incident signature matched the observed evidence"}
        candidates.sort(key=lambda c: (-c["score"], INCIDENT_PRIORITY.index(c["incident_type"])))
        best = candidates[0]
        return {"resolved": True, "incident_type": best["incident_type"],
                "method": self.method, "uses_llm": self.uses_llm,
                "summary": best["summary"], "evidence_ids": best["evidence_ids"],
                "evidence": best["evidence"],
                "candidates": [{"incident_type": c["incident_type"], "score": c["score"]}
                               for c in candidates]}
