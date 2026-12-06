"""Read backends for the MCP tools.

`ApiBackend` is the only place a socket is opened, and it opens exactly one kind of socket: an HTTP
GET to the configured loopback LiveLens API base. Any other URL is refused before a connection is
made. `FixtureBackend` answers from an in-memory dict (the replay/incident fixture) and does no I/O
at all. Neither backend writes, deletes, spawns a process or runs a shell.
"""

import copy
import json
import os
import urllib.error
import urllib.parse
import urllib.request
from ipaddress import ip_address

from livelens.mcp.tools import ToolError

DEFAULT_API_BASE = "http://127.0.0.1:8000"
MAX_RESPONSE_BYTES = 2 * 1024 * 1024

# tool -> (path, ordered query parameter names, fixed params)
ROUTES = {
    "get_pipeline_health": ("/health/snapshot", (), {}),
    "get_source_classification": ("/classification", ("source",), {}),
    "get_consumer_lag": ("/v3/consumer-lag", ("topic", "limit"), {}),
    "get_data_quality_metrics": ("/v3/data-quality", ("source", "limit"), {}),
    "get_recent_anomalies": ("/metrics/anomalies", ("source",), {}),
    "inspect_dead_letter_events": ("/v3/dead-letters", ("limit", "offset"), {}),
    "get_pipeline_lineage": ("/v3/lineage", ("limit",), {}),
    "get_recovery_history": ("/v3/recovery", ("limit",), {}),
}


def _is_loopback(host):
    if host in ("localhost",):
        return True
    try:
        return ip_address(host).is_loopback
    except ValueError:
        return False


def validate_api_base(base):
    parsed = urllib.parse.urlparse(base)
    if parsed.scheme != "http":
        raise ToolError("invalid_config", "API base must be an http URL")
    if not parsed.hostname or not _is_loopback(parsed.hostname):
        raise ToolError("invalid_config", "API base must be a loopback address")
    if parsed.query or parsed.fragment:
        raise ToolError("invalid_config", "API base must not carry a query or fragment")
    return base.rstrip("/")


def api_base_from_env():
    return validate_api_base(os.environ.get("LIVELENS_API_BASE", DEFAULT_API_BASE))


class ApiBackend:
    """HTTPS GET against the loopback API only; every other target is rejected pre-connect."""

    def __init__(self, base=None, timeout=10.0):
        self.base = validate_api_base(base or api_base_from_env())
        self.timeout = timeout

    def url_for(self, name, args):
        if name not in ROUTES:
            raise ToolError("unknown_tool", f"no such tool: {name}")
        path, params, fixed = ROUTES[name]
        query = dict(fixed)
        for key in params:
            if key in args and args[key] is not None:
                query[key] = args[key]
        encoded = urllib.parse.urlencode({k: v for k, v in query.items()})
        url = f"{self.base}{path}" + (f"?{encoded}" if encoded else "")
        self._guard(url)
        return url

    def _guard(self, url):
        parsed = urllib.parse.urlparse(url)
        if not url.startswith(self.base + "/") or parsed.hostname is None or not _is_loopback(parsed.hostname):
            raise ToolError("invalid_target", "refusing a request outside the loopback API base")

    def fetch(self, name, args):
        url = self.url_for(name, args)
        request = urllib.request.Request(url, method="GET", headers={"Accept": "application/json"})
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:  # noqa: S310 - loopback, guarded above
                raw = response.read(MAX_RESPONSE_BYTES + 1)
        except urllib.error.HTTPError as error:
            raise ToolError("upstream_http_error", f"API returned HTTP {error.code}") from None
        except (urllib.error.URLError, OSError) as error:
            raise ToolError("api_unavailable", f"API unreachable: {type(error).__name__}") from None
        if len(raw) > MAX_RESPONSE_BYTES:
            raise ToolError("response_too_large", "API response exceeded the byte cap")
        try:
            return json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            raise ToolError("invalid_response", "API response was not valid JSON") from None


class FixtureBackend:
    """Deterministic, in-memory backend over replay/incident fixtures. No file or network I/O."""

    def __init__(self, data):
        if not isinstance(data, dict):
            raise ToolError("invalid_fixture", "fixture must be an object keyed by tool name")
        self.data = data

    def fetch(self, name, args):
        if name not in ROUTES:
            raise ToolError("unknown_tool", f"no such tool: {name}")
        source = args.get("source")
        for key in ((f"{name}:{source}" if source else None), name):
            if key and key in self.data:
                return copy.deepcopy(self.data[key])
        return {"available": False, "reason": "no fixture data for this tool"}
