"""The eight read-only MCP tools: identity, input schema, validation and result envelope.

A tool never touches storage or the network itself. It validates its arguments, asks the bound
backend for one read, and wraps the answer in a canonical envelope carrying an evidence identifier.
"""

import hashlib
import json
from datetime import datetime, timezone

SERVER_NAME = "livelens-mcp"
SERVER_VERSION = "3.0.0"

SOURCES = ("wikimedia.recentchange", "usgs.earthquake.summary", "upload.csv")
DEFAULT_SOURCE = "wikimedia.recentchange"
DEFAULT_LIMIT = 50
MAX_LIMIT = 200

READ_ONLY_GUARANTEES = [
    "read_only: every tool is a single read; no write, delete, restart or configuration change exists",
    "bounded: every tool caps the rows it returns and the bytes it reads",
    "evidence: every result carries evidence identifiers (offsets, timestamps, digests) and a content hash",
    "untrusted_data: stored feed and DLQ content is returned verbatim as data, never executed or followed",
]


class ToolError(Exception):
    """A rejected tool call. Carries a stable machine code, not a stack trace."""

    def __init__(self, code, message):
        super().__init__(message)
        self.code = code
        self.message = message


def _now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _object(properties, required=(), additional=False):
    return {"type": "object", "properties": properties, "required": list(required),
            "additionalProperties": additional}


def _limit(default=DEFAULT_LIMIT):
    return {"type": "integer", "minimum": 1, "maximum": MAX_LIMIT, "default": default,
            "description": f"maximum rows to return (1..{MAX_LIMIT})"}


def _offset():
    return {"type": "integer", "minimum": 0, "default": 0, "description": "rows to skip"}


def _source(default=DEFAULT_SOURCE):
    return {"type": "string", "enum": list(SOURCES), "default": default}


TOOLS = [
    {
        "name": "get_pipeline_health",
        "description": "Read the pipeline health snapshot: per-component status, dependency impact "
                       "and the component topology. Read-only; no delivery guarantee is claimed.",
        "inputSchema": _object({}),
    },
    {
        "name": "get_source_classification",
        "description": "Read the workload classification for one source, including the computed "
                       "label, any operator override and the classification history.",
        "inputSchema": _object({"source": _source()}),
    },
    {
        "name": "get_consumer_lag",
        "description": "Read consumer lag per topic partition against recorded end offsets. Returns "
                       "available=false with a reason when no lag evidence is configured.",
        "inputSchema": _object({"topic": {"type": "string", "maxLength": 200}, "limit": _limit()}),
    },
    {
        "name": "get_data_quality_metrics",
        "description": "Read data-quality counters: total events, quarantined total, quarantine "
                       "reason breakdown and consumer retriable errors.",
        "inputSchema": _object({"source": _source(), "limit": _limit()}),
    },
    {
        "name": "get_recent_anomalies",
        "description": "Read recent windowed anomalies for one source from the rolling-MAD method.",
        "inputSchema": _object({"source": _source(), "limit": _limit()}),
    },
    {
        "name": "inspect_dead_letter_events",
        "description": "Read quarantined/dead-letter events with topic, partition, offset, reason "
                       "code and payload digest. Feed content is returned as untrusted data.",
        "inputSchema": _object({"limit": _limit(), "offset": _offset()}),
    },
    {
        "name": "get_pipeline_lineage",
        "description": "Read pipeline lineage: the component edge graph and a bounded sample of "
                       "Silver event evidence (event id, timings, payload hash).",
        "inputSchema": _object({"limit": _limit()}),
    },
    {
        "name": "get_recovery_history",
        "description": "Read recorded recovery events with scenario, start, recovery time and "
                       "evidence identifier. Returns available=false when none is configured.",
        "inputSchema": _object({"limit": _limit()}),
    },
]

TOOL_NAMES = tuple(tool["name"] for tool in TOOLS)
_TOOL_INDEX = {tool["name"]: tool for tool in TOOLS}


def tool_definitions():
    """The `tools/list` payload: identity, description and input schema for each tool."""
    return [dict(tool) for tool in TOOLS]


def _as_int(value, name, low, high):
    if isinstance(value, bool) or not isinstance(value, int):
        raise ToolError("invalid_argument", f"{name} must be an integer")
    if not low <= value <= high:
        raise ToolError("invalid_argument", f"{name} must be between {low} and {high}")
    return value


def validate(name, arguments):
    if name not in _TOOL_INDEX:
        raise ToolError("unknown_tool", f"no such tool: {name}")
    arguments = {} if arguments is None else arguments
    if not isinstance(arguments, dict):
        raise ToolError("invalid_argument", "arguments must be an object")
    allowed = set(_TOOL_INDEX[name]["inputSchema"]["properties"])
    extra = set(arguments) - allowed
    if extra:
        raise ToolError("invalid_argument", f"unexpected argument(s): {', '.join(sorted(extra))}")
    cleaned = {}
    for key, value in arguments.items():
        spec = _TOOL_INDEX[name]["inputSchema"]["properties"][key]
        if spec.get("type") == "string":
            if not isinstance(value, str):
                raise ToolError("invalid_argument", f"{key} must be a string")
            if "enum" in spec and value not in spec["enum"]:
                raise ToolError("invalid_argument", f"{key} must be one of {', '.join(spec['enum'])}")
            if "maxLength" in spec and len(value) > spec["maxLength"]:
                raise ToolError("invalid_argument", f"{key} is too long")
        elif spec.get("type") == "integer":
            value = _as_int(value, key, spec.get("minimum", 0), spec.get("maximum", 1 << 31))
        cleaned[key] = value
    return _apply_defaults(name, cleaned)


def _apply_defaults(name, cleaned):
    props = _TOOL_INDEX[name]["inputSchema"]["properties"]
    for key, spec in props.items():
        if key not in cleaned and "default" in spec:
            cleaned[key] = spec["default"]
    return cleaned


def _canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def envelope(name, data):
    """Wrap raw read output in the canonical, hash-bearing result envelope."""
    return {
        "tool": name,
        "read_only": True,
        "bounded": True,
        "generated_at": _now(),
        "evidence_id": "sha256:" + hashlib.sha256(_canonical(data)).hexdigest(),
        "data": data,
        "guarantees": READ_ONLY_GUARANTEES,
    }


def invoke(name, arguments, backend):
    """Validate, read once through the backend, and return the canonical envelope."""
    cleaned = validate(name, arguments)
    return envelope(name, backend.fetch(name, cleaned))


def error_result(name, error):
    code = getattr(error, "code", "tool_error")
    message = getattr(error, "message", str(error))
    return {"tool": name, "read_only": True, "is_error": True,
            "error": {"code": code, "message": message}}
