#!/usr/bin/env python3
"""Reference server for the ingestion-control contract, used only by the frontend
browser harness while the GNAR-25 backend is in review.

Implements exactly the surface docs/INGESTION_CONTROL_CONTRACT.md specifies:
GET /sources, POST /sources, PATCH /sources/{id}, POST /sources/{id}/validate,
POST /sources/{id}/preview, POST /sources/{id}/(start|pause|resume|disconnect),
DELETE /sources/{id}?purge_data=false, POST /uploads/csv, GET /ingest/state.
It also serves the projection endpoints the shell reads so the workspace renders
inside the real app. In-memory only; every run starts empty.
"""
import json
import os
import re
import sys
import threading
import uuid
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

MAX_UPLOAD = 5 * 1024 * 1024
ADAPTERS = ["wikimedia", "usgs", "csv", "url"]
LOCK = threading.Lock()
STATE = {"sources": {}, "requests": [], "purged": False}
POLICY = {"fail_validate": False, "forbidden": False}


def now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def source_json(source):
    return {
        "id": source["id"], "adapter": source["adapter"], "name": source["name"],
        "state": source["state"], "last_error": source["last_error"],
        "records_ingested": source["records_ingested"], "last_event_at": source["last_event_at"],
        "config": source["config"],
    }


def new_source(adapter, name, config):
    ident = f"{adapter}-{uuid.uuid4().hex[:8]}"
    return {"id": ident, "adapter": adapter, "name": name, "state": "idle", "last_error": None,
            "records_ingested": 0, "last_event_at": None, "config": config or {}}


def projection_endpoints(path, query):
    if path == "/health":
        return {"status": "ok", "scope": "projection only", "overall_status": "ok", "components": {
            "projection": {"status": "readable", "checked_at": now()},
            "broker": {"status": "reachable", "checked_at": now(), "reason": "harness broker"},
            "source": {"status": "unknown", "checked_at": None},
            "consumer": {"status": "quiet", "checked_at": now(), "heartbeat_age_seconds": 1.0},
        }}
    if path == "/metrics/windows":
        return {"windows": [{"minute": "2026-12-07T00:00:00Z", "count": 4}, {"minute": "2026-12-07T00:01:00Z", "count": 9}]}
    if path == "/provenance":
        return {"mode": "synthetic", "mode_basis": "operator configured; not verified from records",
                "replay": {"status": "unknown"}, "attribution": "Reference contract server; synthetic data."}
    if path == "/classification":
        return {"source": query.get("source", ["wikimedia.recentchange"])[0],
                "classification_kind": "instantaneous_sample", "stability": "not_established",
                "confidence_basis": "uncalibrated heuristic; not a probability",
                "observation_basis": "deduplicated Silver ingest timestamps",
                "label": "STREAMING", "reason": "continuous_arrivals", "raw_confidence": 0.7,
                "sample_limit": 1000, "sample_size": 120, "evaluated_at": now()}
    if path == "/classification/override":
        return {"source": query.get("source", ["wikimedia.recentchange"])[0], "current": None,
                "cleared_at": None, "history": [], "capacity_per_source": 200,
                "chain_valid": True, "append_only": True}
    if path == "/metrics/anomalies":
        return {"source": query.get("source", ["wikimedia.recentchange"])[0],
                "method": "rolling_mad_observed_windows",
                "calibration": "uncalibrated heuristic, not a probability",
                "threshold": 3.5, "baseline_min": 10, "baseline_limit": 60,
                "windows": [{"minute": "2026-12-07T00:01:00Z", "count": 9, "status": "scored",
                             "score": 4.2, "is_anomaly": True}]}
    if path == "/sources/usgs":
        return {"status": "unknown", "checked_at": now()}
    return None


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        pass

    def send_json(self, status, payload):
        body = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def body(self):
        length = int(self.headers.get("Content-Length") or 0)
        return self.rfile.read(length) if length else b""

    def record(self, method, path):
        STATE["requests"].append({"method": method, "path": path})

    def route(self, method):
        parsed = urlparse(self.path)
        path, query = parsed.path, parse_qs(parsed.query)
        self.record(method, self.path)
        raw = self.body()

        if path == "/_reset":
            STATE.update({"sources": {}, "requests": [], "purged": False})
            return self.send_json(200, {"ok": True})
        if path == "/_requests":
            return self.send_json(200, {"requests": STATE["requests"], "purged": STATE["purged"]})
        if path.startswith("/_"):
            return self.send_json(404, {"detail": "unknown control route"})

        built_in = projection_endpoints(path, query)
        if built_in is not None and method == "GET":
            return self.send_json(200, built_in)

        with LOCK:
            if method == "GET" and path == "/sources":
                return self.send_json(200, {"sources": [source_json(s) for s in STATE["sources"].values()], "adapters": ADAPTERS})
            if method == "GET" and path == "/ingest/state":
                return self.send_json(200, {"sources": [source_json(s) for s in STATE["sources"].values()]})
            if method == "POST" and path == "/sources":
                try:
                    data = json.loads(raw or b"{}")
                except json.JSONDecodeError:
                    return self.send_json(400, {"detail": "body is not JSON"})
                if data.get("adapter") not in ADAPTERS:
                    return self.send_json(422, {"detail": "unsupported adapter"})
                source = new_source(data["adapter"], str(data.get("name") or data["adapter"])[:120], data.get("config") or {})
                STATE["sources"][source["id"]] = source
                return self.send_json(201, {"source": source_json(source)})
            if method == "POST" and path == "/uploads/csv":
                text = raw[:4096].decode("latin-1", "replace")
                match = re.search(r'filename="([^"]+)"', text)
                filename = match.group(1) if match else ""
                if not filename.lower().endswith(".csv"):
                    return self.send_json(415, {"detail": "only .csv uploads are accepted"})
                if len(raw) > MAX_UPLOAD:
                    return self.send_json(413, {"detail": "upload exceeds the 5 MiB limit"})
                source = new_source("csv", filename[:120], {"filename": filename})
                STATE["sources"][source["id"]] = source
                return self.send_json(201, {"source": source_json(source), "records": 2})

            match = re.match(r"^/sources/([^/]+)(?:/(validate|preview|start|pause|resume|disconnect))?$", path)
            if not match:
                return self.send_json(404, {"detail": "not found"})
            ident, action = match.group(1), match.group(2)
            source = STATE["sources"].get(ident)
            if source is None:
                return self.send_json(404, {"detail": "unknown source"})

            if method == "PATCH" and action is None:
                data = json.loads(raw or b"{}")
                if "name" in data:
                    source["name"] = str(data["name"])[:120]
                if isinstance(data.get("config"), dict):
                    source["config"].update(data["config"])
                return self.send_json(200, {"source": source_json(source)})
            if method == "DELETE" and action is None:
                purge = (query.get("purge_data") or ["false"])[0].lower() == "true"
                del STATE["sources"][ident]
                STATE["purged"] = purge
                return self.send_json(200, {"removed": True, "purged": purge, "source_id": ident})
            if method == "POST" and action:
                if "forbidden" in source["name"].lower():
                    return self.send_json(403, {"detail": "this session may not control that source"})
                if action == "validate":
                    if POLICY["fail_validate"] or "broken" in source["name"].lower() or "fail" in str(source["config"].get("url", "")):
                        source["state"] = "failed"
                        source["last_error"] = "Connection failed: HTTP 503 from the upstream feed."
                        return self.send_json(200, {"ok": False, "detail": source["last_error"]})
                    return self.send_json(200, {"ok": True, "detail": "Endpoint reachable; the adapter accepted the configuration."})
                if action == "preview":
                    samples = [{"id": f"evt-{i}", "type": "edit", "title": f"Sample record {i}", "timestamp": now()} for i in range(1, 6)]
                    return self.send_json(200, {"records": samples})
                if action == "start":
                    source["state"] = "running"
                    source["last_error"] = None
                    source["records_ingested"] += 3
                    source["last_event_at"] = now()
                    return self.send_json(200, {"source": source_json(source)})
                if action == "pause":
                    source["state"] = "paused"
                    return self.send_json(200, {"source": source_json(source)})
                if action == "resume":
                    source["state"] = "running"
                    source["records_ingested"] += 2
                    source["last_event_at"] = now()
                    return self.send_json(200, {"source": source_json(source)})
                if action == "disconnect":
                    source["state"] = "idle"
                    return self.send_json(200, {"source": source_json(source)})
            return self.send_json(405, {"detail": "method not allowed"})

    def do_GET(self):
        self.route("GET")

    def do_POST(self):
        self.route("POST")

    def do_PATCH(self):
        self.route("PATCH")

    def do_DELETE(self):
        self.route("DELETE")


def main():
    port = int(os.environ.get("SOURCES_API_PORT", "8031"))
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    print(f"listening on 127.0.0.1:{port}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    sys.exit(main())
