"""Pure helpers for the isolated local run: configuration, compose wiring, status files.

No I/O beyond small file writes and port probes; the supervisor in ``scripts/local_up.py``
owns processes. Nothing here stores a secret: the User-Agent is kept out of status output.
"""

import json
import os
import re
import socket
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

PROJECT_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,30}$")
TOPIC_RE = re.compile(r"^[A-Za-z0-9._-]{1,249}$")
LOOPBACK_RE = re.compile(r"^(127\.0\.0\.1|localhost):(\d{1,5})$")
SOURCES = ("none", "wikimedia", "usgs")
DASHBOARD_MODES = ("on", "off")
DATA_MODES = ("live", "replay", "unspecified")
COMPONENTS = ("broker", "consumer", "source", "api", "replay", "dashboard")
REPLAY_FILES = ("pipeline_run.json", "demo.json", "manifest.json")
MAX_ERROR = 500


class ConfigError(ValueError):
    pass


def _port(env, name, default):
    raw = env.get(name, str(default))
    if not raw.isdecimal():
        raise ConfigError(f"{name} must be an integer port")
    value = int(raw)
    if not 1 <= value <= 65535:
        raise ConfigError(f"{name} must be between 1 and 65535")
    return value


@dataclass(frozen=True)
class Config:
    project: str
    root: Path
    api_port: int
    kafka_port: int
    replay_port: int
    replay_artifacts: Path
    apicurio_port: int
    bootstrap: str
    topic: str
    source: str
    user_agent: str | None
    data_mode: str
    frontend_port: int
    dashboard: bool

    @property
    def runtime_file(self):
        return self.root / "runtime.json"

    @property
    def logs_dir(self):
        return self.root / "logs"

    def child_env(self):
        """Environment for API/consumer/source. Secrets stay here, never in status files."""
        env = {
            "PYTHONPATH": str(Path(__file__).resolve().parents[2] / "src"),
            "LIVELENS_DB": str(self.root / "silver.sqlite3"),
            "LIVELENS_SOURCE_DB": str(self.root / "source.sqlite3"),
            "LIVELENS_USGS_POLL_DB": str(self.root / "usgs-poll.sqlite3"),
            "LIVELENS_CSV_STATE_DB": str(self.root / "csv-state.sqlite3"),
            "LIVELENS_SOURCES_DB": str(self.root / "sources.sqlite3"),
            "LIVELENS_TOPIC": self.topic,
            "LIVELENS_OVERRIDE_DB": str(self.root / "overrides.sqlite3"),
            "LIVELENS_KAFKA_BOOTSTRAP": self.bootstrap,
            "LIVELENS_DATA_MODE": self.data_mode,
            # Read by frontend/vite.config.ts; the dashboard proxies /api and the replay files.
            "LIVELENS_FRONTEND_PORT": str(self.frontend_port),
            "LIVELENS_API_PORT": str(self.api_port),
            "LIVELENS_REPLAY_PORT": str(self.replay_port),
        }
        if self.user_agent:
            env["LIVELENS_USER_AGENT"] = self.user_agent
        return env


def config_from_env(env):
    project = env.get("LIVELENS_PROJECT", "livelens-local")
    if not PROJECT_RE.fullmatch(project):
        raise ConfigError("LIVELENS_PROJECT must match ^[a-z0-9][a-z0-9_-]{0,30}$")
    root = Path(os.path.expanduser(
        env.get("LIVELENS_LOCAL_ROOT", f"~/.capy/work/livelens-local/{project}")))
    if not root.is_absolute():
        raise ConfigError("LIVELENS_LOCAL_ROOT must be absolute")
    if root == Path("/") or root == Path.home():
        raise ConfigError("LIVELENS_LOCAL_ROOT must be a dedicated directory")
    api_port = _port(env, "LIVELENS_API_PORT", 8000)
    kafka_port = _port(env, "LIVELENS_KAFKA_PORT", 9092)
    replay_port = _port(env, "LIVELENS_REPLAY_PORT", 8001)
    apicurio_port = _port(env, "LIVELENS_APICURIO_PORT", 8081)
    frontend_port = _port(env, "LIVELENS_FRONTEND_PORT", 5173)
    artifacts = Path(os.path.expanduser(env.get(
        "LIVELENS_REPLAY_ARTIFACTS",
        str(Path(__file__).resolve().parents[2] / "evidence" / "demo_replay_usgs_verified_2026-12-06"))))
    if not artifacts.is_absolute():
        raise ConfigError("LIVELENS_REPLAY_ARTIFACTS must be absolute")
    if len({api_port, kafka_port, replay_port, apicurio_port, frontend_port}) != 5:
        raise ConfigError("API, Kafka, replay, registry and dashboard ports must be distinct")
    bootstrap = env.get("LIVELENS_BOOTSTRAP", f"127.0.0.1:{kafka_port}")
    if not LOOPBACK_RE.fullmatch(bootstrap):
        raise ConfigError("LIVELENS_BOOTSTRAP must be loopback host:port")
    if int(bootstrap.rsplit(":", 1)[1]) != kafka_port:
        raise ConfigError("LIVELENS_BOOTSTRAP port must equal LIVELENS_KAFKA_PORT")
    topic = env.get("LIVELENS_TOPIC", "livelens.bronze.raw.v1")
    if not TOPIC_RE.fullmatch(topic):
        raise ConfigError("LIVELENS_TOPIC is not a valid Kafka topic name")
    source = env.get("LIVELENS_SOURCE", "none")
    if source not in SOURCES:
        raise ConfigError(f"LIVELENS_SOURCE must be one of {', '.join(SOURCES)}")
    user_agent = env.get("LIVELENS_USER_AGENT")
    if user_agent is not None and ("\n" in user_agent or "\r" in user_agent or len(user_agent) > 256):
        raise ConfigError("LIVELENS_USER_AGENT must be a single line of at most 256 characters")
    if source == "wikimedia" and not user_agent:
        raise ConfigError("LIVELENS_SOURCE=wikimedia requires LIVELENS_USER_AGENT")
    data_mode = env.get("LIVELENS_DATA_MODE", "unspecified")
    if data_mode not in DATA_MODES:
        raise ConfigError(f"LIVELENS_DATA_MODE must be one of {', '.join(DATA_MODES)}")
    dashboard_mode = env.get("LIVELENS_DASHBOARD", "on")
    if dashboard_mode not in DASHBOARD_MODES:
        raise ConfigError(f"LIVELENS_DASHBOARD must be one of {', '.join(DASHBOARD_MODES)}")
    return Config(project, root, api_port, kafka_port, replay_port, artifacts, apicurio_port,
                  bootstrap, topic, source, user_agent, data_mode, frontend_port,
                  dashboard_mode == "on")


def compose_env(cfg):
    return {
        "LIVELENS_KAFKA_PORT": str(cfg.kafka_port),
        "LIVELENS_KAFKA_CONTAINER": f"{cfg.project}-kafka",
        "LIVELENS_KAFKA_VOLUME": f"{cfg.project}-kafka-data",
        "LIVELENS_APICURIO_PORT": str(cfg.apicurio_port),
        "LIVELENS_APICURIO_CONTAINER": f"{cfg.project}-apicurio",
    }


def compose_command(cfg, *args):
    base = Path(__file__).resolve().parents[2]
    return ["docker", "compose", "-p", cfg.project,
            "-f", str(base / "docker-compose.yml"),
            "-f", str(base / "docker-compose.local.yml"), *args]


def port_available(port, host="127.0.0.1"):
    with socket.socket() as sock:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            sock.bind((host, port))
            return True
        except OSError:
            return False


def tcp_reachable(host, port, timeout=0.5):
    try:
        with socket.create_connection((host, port), timeout=timeout):
            return True
    except OSError:
        return False


def now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def replay_artifacts_published(cfg):
    """True only when the configured directory holds exactly the three verified artifacts."""
    try:
        return set(os.listdir(cfg.replay_artifacts)) == set(REPLAY_FILES)
    except OSError:
        return False


def dashboard_url(cfg):
    """The dashboard URL the run will answer on, or None when the dashboard is disabled.

    Always present in the status contract, so a headless run is a stated decision rather than
    an absence a reader has to interpret as a failure.
    """
    return f"http://127.0.0.1:{cfg.frontend_port}" if cfg.dashboard else None


def blank_status(cfg):
    return {
        "schema": "livelens.local-run/1",
        "project": cfg.project,
        "state": "starting",
        "started_at": now(),
        "updated_at": now(),
        "api_port": cfg.api_port,
        "kafka_port": cfg.kafka_port,
        "replay_port": cfg.replay_port,
        "replay_artifacts": str(cfg.replay_artifacts),
        "replay_artifacts_published": replay_artifacts_published(cfg),
        "frontend_port": cfg.frontend_port,
        "dashboard_url": dashboard_url(cfg),
        "bootstrap": cfg.bootstrap,
        "topic": cfg.topic,
        "source": cfg.source,
        "data_mode": cfg.data_mode,
        "components": {name: {"state": "pending", "pid": None} for name in COMPONENTS},
        "last_error": None,
        "secrets_included": False,
    }


def write_status(path, status):
    """Atomic, owner-only status file; truncates error text and never accepts secrets."""
    status["updated_at"] = now()
    if status.get("last_error"):
        status["last_error"] = str(status["last_error"])[:MAX_ERROR]
    payload = json.dumps(status, sort_keys=True, indent=2).encode("utf-8")
    tmp = path.with_name(path.name + ".tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | os.O_CLOEXEC, 0o600)
    try:
        os.write(fd, payload)
        os.fsync(fd)
    finally:
        os.close(fd)
    os.replace(tmp, path)


def read_status(path):
    try:
        with open(path, encoding="utf-8") as stream:
            data = json.load(stream)
    except (OSError, ValueError):
        return None
    return data if isinstance(data, dict) else None


def describe(cfg):
    """Public contract summary printed at startup; contains no secret values."""
    return {
        "project": cfg.project,
        "state_dir": str(cfg.root),
        "api_url": f"http://127.0.0.1:{cfg.api_port}",
        "kafka_bootstrap": cfg.bootstrap,
        "replay_url": f"http://127.0.0.1:{cfg.replay_port}",
        "replay_artifacts": str(cfg.replay_artifacts),
        "replay_artifacts_published": replay_artifacts_published(cfg),
        "dashboard_url": dashboard_url(cfg),
        "topic": cfg.topic,
        "source": cfg.source,
        "data_mode": cfg.data_mode,
        "frontend_proxy": {
            "/api": f"http://127.0.0.1:{cfg.api_port}",
            "/demo.json": f"http://127.0.0.1:{cfg.replay_port}",
        },
        "secrets_included": False,
    }
