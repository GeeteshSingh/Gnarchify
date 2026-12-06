"""Persisted source registry: durable source configurations and per-source lifecycle stats.

One SQLite file beside the other project state holds two tables: ``sources`` (what the operator
configured) and ``source_stats`` (what the adapter process last reported). Removing a
configuration is distinct from deleting ingested data: :meth:`SourceRegistry.delete` never touches
Broker or projection data, and only drops its own two rows.

No raw payloads and no secrets are stored or returned here; a User-Agent is held in ``config`` but
only ever surfaced as ``user_agent_set``.
"""

import json
import os
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit

WIKIMEDIA = "wikimedia.recentchange"
USGS = "usgs.earthquake.summary"
CSV = "upload.csv"
KINDS = (WIKIMEDIA, USGS, CSV)

STATES = ("inactive", "connecting", "running", "paused", "failed", "unknown")
DEFAULT_WIKIMEDIA = "https://stream.wikimedia.org/v2/stream/recentchange"
DEFAULT_USGS = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_hour.geojson"
MIN_POLL_SECONDS = 60
MAX_POLL_SECONDS = 86400
MAX_USER_AGENT = 256


class ConfigError(ValueError):
    def __init__(self, detail, field=None, code="E_INVALID_CONFIG"):
        super().__init__(detail)
        self.detail = detail
        self.field = field
        self.code = code


def now_iso():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def default_path(env=None):
    """Registry path beside the other SQLite state; explicit env wins."""
    env = os.environ if env is None else env
    explicit = env.get("LIVELENS_SOURCES_DB")
    if explicit:
        return explicit
    root = env.get("LIVELENS_LOCAL_ROOT")
    if root:
        return str(Path(os.path.expanduser(root)) / "sources.sqlite3")
    project = env.get("LIVELENS_PROJECT", "livelens-local")
    return str(Path(os.path.expanduser("~/.capy/work/livelens-local")) / project / "sources.sqlite3")


def _public_https_url(value, field):
    """A source endpoint is https to a non-local, non-private host; no credentials in the URL."""
    if not isinstance(value, str) or not value or len(value) > 2048:
        raise ConfigError("endpoint must be a URL string under 2048 characters", field)
    try:
        parts = urlsplit(value)
    except ValueError:
        raise ConfigError("endpoint is not a valid URL", field) from None
    if parts.scheme != "https":
        raise ConfigError("endpoint must use https", field)
    if not parts.hostname:
        raise ConfigError("endpoint must have a host", field)
    if parts.username or parts.password:
        raise ConfigError("endpoint must not embed credentials", field)
    host = parts.hostname.lower()
    if host in ("localhost", "localhost.localdomain") or host.endswith(".local"):
        raise ConfigError("endpoint must not target a local host", field)
    import ipaddress

    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        address = None
    if address is not None and (address.is_private or address.is_loopback or address.is_link_local
                                or address.is_reserved or address.is_multicast or address.is_unspecified):
        raise ConfigError("endpoint must not target a private or loopback address", field)
    return value


def _bounded_int(value, field, minimum, maximum):
    if isinstance(value, bool) or not isinstance(value, int) or not minimum <= value <= maximum:
        raise ConfigError(f"{field} must be an integer between {minimum} and {maximum}", field)
    return value


def normalize_config(kind, config, *, partial=False):
    """Validate and normalize a source config for ``kind``. Unknown keys are refused."""
    if kind not in KINDS:
        raise ConfigError(f"kind must be one of {', '.join(KINDS)}", "kind", "E_INVALID_KIND")
    if not isinstance(config, dict):
        raise ConfigError("config must be an object", "config")
    if kind == WIKIMEDIA:
        allowed = {"endpoint", "user_agent"}
        unknown = set(config) - allowed
        if unknown:
            raise ConfigError(f"unsupported config field(s): {', '.join(sorted(unknown))}", "config")
        endpoint = _public_https_url(config.get("endpoint", DEFAULT_WIKIMEDIA), "config.endpoint")
        user_agent = config.get("user_agent")
        if user_agent is None and partial:
            return {**{"endpoint": endpoint}}
        if not isinstance(user_agent, str) or not user_agent.strip():
            raise ConfigError("user_agent is required and must be a non-empty string",
                              "config.user_agent")
        user_agent = user_agent.strip()
        if len(user_agent) > MAX_USER_AGENT or "\n" in user_agent or "\r" in user_agent:
            raise ConfigError("user_agent must be one line of at most 256 characters",
                              "config.user_agent")
        return {"endpoint": endpoint, "user_agent": user_agent}
    if kind == USGS:
        allowed = {"endpoint", "poll_interval_seconds"}
        unknown = set(config) - allowed
        if unknown:
            raise ConfigError(f"unsupported config field(s): {', '.join(sorted(unknown))}", "config")
        endpoint = _public_https_url(config.get("endpoint", DEFAULT_USGS), "config.endpoint")
        interval = _bounded_int(config.get("poll_interval_seconds", MIN_POLL_SECONDS),
                                "config.poll_interval_seconds", MIN_POLL_SECONDS, MAX_POLL_SECONDS)
        return {"endpoint": endpoint, "poll_interval_seconds": interval}
    # upload.csv: created only by the upload endpoint, so config arrives complete.
    allowed = {"digest", "filename", "rows", "spool_dir", "file_mtime"}
    unknown = set(config) - allowed
    if unknown:
        raise ConfigError(f"unsupported config field(s): {', '.join(sorted(unknown))}", "config")
    digest = config.get("digest")
    if not isinstance(digest, str) or len(digest) != 64 or any(c not in "0123456789abcdef" for c in digest):
        raise ConfigError("digest must be a 64-character lowercase hex sha256", "config.digest")
    filename = config.get("filename")
    if not isinstance(filename, str) or not filename or len(filename) > 255:
        raise ConfigError("filename must be a short non-empty string", "config.filename")
    rows = _bounded_int(config.get("rows"), "config.rows", 0, 1000)
    spool_dir = config.get("spool_dir")
    if not isinstance(spool_dir, str) or not os.path.isabs(spool_dir) or len(spool_dir) > 4096:
        raise ConfigError("spool_dir must be an absolute path", "config.spool_dir")
    mtime = config.get("file_mtime")
    if not isinstance(mtime, str):
        raise ConfigError("file_mtime is required", "config.file_mtime")
    return {"digest": digest, "filename": filename, "rows": rows,
            "spool_dir": spool_dir, "file_mtime": mtime}


def config_summary(kind, config):
    """Public, secret-free summary for list responses."""
    if kind == WIKIMEDIA:
        return {"endpoint": config.get("endpoint"), "user_agent_set": bool(config.get("user_agent"))}
    if kind == USGS:
        return {"endpoint": config.get("endpoint"),
                "poll_interval_seconds": config.get("poll_interval_seconds")}
    return {"filename": config.get("filename"), "rows": config.get("rows"),
            "digest": config.get("digest")}


class SourceRegistry:
    """Durable configuration store. Open one instance per request/process."""

    def __init__(self, path=None):
        self.path = str(path or default_path())
        Path(self.path).parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        self.db = sqlite3.connect(self.path, timeout=10)
        os.chmod(self.path, 0o600)
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute("PRAGMA busy_timeout=5000")
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS sources (
                id TEXT PRIMARY KEY, kind TEXT NOT NULL, config TEXT NOT NULL,
                enabled INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS source_stats (
                id TEXT PRIMARY KEY, state TEXT NOT NULL DEFAULT 'inactive', last_error TEXT,
                records_ingested INTEGER NOT NULL DEFAULT 0, last_event_at TEXT,
                pid INTEGER, started_at TEXT, updated_at TEXT);
        """)
        self.db.commit()

    def close(self):
        self.db.close()

    # -- configuration -----------------------------------------------------
    def add(self, kind, config, enabled=True):
        config = normalize_config(kind, config)
        canonical = json.dumps(config, sort_keys=True, separators=(",", ":"))
        row = self.db.execute("SELECT id, config FROM sources WHERE kind=?", (kind,)).fetchall()
        for existing_id, existing_config in row:
            if json.dumps(json.loads(existing_config), sort_keys=True, separators=(",", ":")) == canonical:
                return existing_id, True
        source_id = uuid.uuid4().hex
        stamp = now_iso()
        with self.db:
            self.db.execute("INSERT INTO sources(id, kind, config, enabled, created_at, updated_at) "
                            "VALUES (?, ?, ?, ?, ?, ?)",
                            (source_id, kind, canonical, 1 if enabled else 0, stamp, stamp))
            self.db.execute("INSERT INTO source_stats(id, state, updated_at) VALUES (?, 'inactive', ?)",
                            (source_id, stamp))
        return source_id, False

    def update(self, source_id, *, config=None, enabled=None):
        source = self.get(source_id)
        if source is None:
            return None
        merged = dict(source["config"])
        if config is not None:
            if not isinstance(config, dict):
                raise ConfigError("config must be an object", "config")
            merged.update(normalize_config(source["kind"], config, partial=True))
            merged = normalize_config(source["kind"], merged)
        sets, values = ["updated_at=?"], [now_iso()]
        if config is not None:
            sets.append("config=?")
            values.append(json.dumps(merged, sort_keys=True, separators=(",", ":")))
        if enabled is not None:
            sets.append("enabled=?")
            values.append(1 if enabled else 0)
        values.append(source_id)
        with self.db:
            self.db.execute(f"UPDATE sources SET {', '.join(sets)} WHERE id=?", values)
        return self.get(source_id)

    def delete(self, source_id, purge=False):
        source = self.get(source_id)
        if source is None:
            return None
        with self.db:
            self.db.execute("DELETE FROM sources WHERE id=?", (source_id,))
            self.db.execute("DELETE FROM source_stats WHERE id=?", (source_id,))
        return source

    def get(self, source_id):
        row = self.db.execute(
            "SELECT s.id, s.kind, s.config, s.enabled, s.created_at, s.updated_at, "
            "st.state, st.last_error, st.records_ingested, st.last_event_at "
            "FROM sources s LEFT JOIN source_stats st ON st.id = s.id WHERE s.id=?",
            (source_id,)).fetchone()
        return self._row(row) if row else None

    def list(self):
        rows = self.db.execute(
            "SELECT s.id, s.kind, s.config, s.enabled, s.created_at, s.updated_at, "
            "st.state, st.last_error, st.records_ingested, st.last_event_at "
            "FROM sources s LEFT JOIN source_stats st ON st.id = s.id ORDER BY s.created_at, s.id"
        ).fetchall()
        return [self._row(row) for row in rows]

    @staticmethod
    def _row(row):
        (source_id, kind, config, enabled, created, updated,
         state, last_error, records, last_event) = row
        try:
            parsed = json.loads(config)
        except ValueError:
            parsed = {}
        return {
            "id": source_id, "kind": kind, "enabled": bool(enabled),
            "config": parsed, "config_summary": config_summary(kind, parsed),
            "state": state or "inactive", "last_error": last_error,
            "records_ingested": records or 0, "last_event_at": last_event,
            "created_at": created, "updated_at": updated,
        }

    # -- lifecycle stats (written by the worker) ---------------------------
    def set_state(self, source_id, state, *, pid=None, last_error=None, started_at_floor=None):
        if state not in STATES:
            raise ConfigError(f"unknown state {state!r}")
        stamp = now_iso()
        with self.db:
            self.db.execute("INSERT INTO source_stats(id, state, pid, last_error, started_at, updated_at) "
                            "VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET "
                            "state=excluded.state, "
                            "pid=COALESCE(excluded.pid, source_stats.pid), "
                            "last_error=excluded.last_error, "
                            "started_at=CASE WHEN ? IS NOT NULL THEN ? ELSE source_stats.started_at END, "
                            "updated_at=excluded.updated_at",
                            (source_id, state, pid, last_error, started_at_floor, stamp,
                             started_at_floor, started_at_floor))
            # A lifecycle transition is a change to the configuration record too, so GET /sources
            # reflects it: updated_at must not stay frozen at created_at.
            self.db.execute("UPDATE sources SET updated_at=? WHERE id=?", (stamp, source_id))

    def add_records(self, source_id, count, last_event_at=None):
        stamp = now_iso()
        with self.db:
            self.db.execute("INSERT INTO source_stats(id, state, records_ingested, last_event_at, updated_at) "
                            "VALUES (?, 'running', ?, ?, ?) ON CONFLICT(id) DO UPDATE SET "
                            "state='running', "
                            "records_ingested=source_stats.records_ingested+excluded.records_ingested, "
                            "last_event_at=COALESCE(excluded.last_event_at, source_stats.last_event_at), "
                            "last_error=NULL, updated_at=excluded.updated_at",
                            (source_id, max(0, int(count)), last_event_at, stamp))

    def stats(self, source_id):
        row = self.db.execute("SELECT state, last_error, records_ingested, last_event_at, pid "
                              "FROM source_stats WHERE id=?", (source_id,)).fetchone()
        if row is None:
            return {"state": "inactive", "last_error": None, "records_ingested": 0,
                    "last_event_at": None, "pid": None}
        return {"state": row[0], "last_error": row[1], "records_ingested": row[2],
                "last_event_at": row[3], "pid": row[4]}

    def reconcile(self):
        """A process we no longer own cannot honestly claim running/connecting."""
        with self.db:
            self.db.execute("UPDATE source_stats SET state='unknown', pid=NULL, updated_at=? "
                            "WHERE state IN ('running','connecting')", (now_iso(),))


__all__ = ["SourceRegistry", "ConfigError", "normalize_config", "config_summary",
           "default_path", "KINDS", "STATES", "WIKIMEDIA", "USGS", "CSV"]
