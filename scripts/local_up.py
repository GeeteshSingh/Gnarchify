#!/usr/bin/env python3
"""One-command isolated local run: broker, consumer, optional source, read-only API, dashboard.

Design rules: never touch another project's containers, volumes or ports; no secrets in
status output; a failed component is reported and the run fails visibly instead of
appearing healthy. See docs/LOCAL_RUN_CONTRACT.md.
"""

import argparse
import json
import os
import shutil
import signal
import subprocess
import sys
import time
import urllib.error
import urllib.request
from dataclasses import replace
from pathlib import Path

BASE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BASE / "src"))
from livelens import local_run, pipeline  # noqa: E402

STOP = False


def log(message):
    print(message, flush=True)


def compose(cfg, *args, timeout=180):
    env = dict(os.environ, **local_run.compose_env(cfg))
    return subprocess.run(local_run.compose_command(cfg, *args), env=env, cwd=BASE,
                          capture_output=True, text=True, timeout=timeout)


def wait_for(predicate, timeout, interval=0.5):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if predicate():
            return True
        if STOP:
            return False
        time.sleep(interval)
    return False


def api_ok(cfg):
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{cfg.api_port}/health", timeout=2) as response:
            return response.status == 200
    except (OSError, urllib.error.URLError):
        return False


def dashboard_probe(cfg, url=None):
    """(healthy, reason) for the dashboard port, so a failure can say what it saw.

    `url` overrides the address to probe; None means the run had no dashboard (recorded
    state or configuration), which is healthy-by-decision rather than a failure.
    """
    if url is None:
        url = local_run.dashboard_url(cfg)
    if url is None:
        return True, "disabled by configuration"
    url = url.rstrip("/") + "/"
    try:
        with urllib.request.urlopen(url, timeout=2) as response:
            if response.status == 200:
                return True, "HTTP 200"
            return False, f"HTTP {response.status}"
    except urllib.error.URLError as error:
        return False, f"no HTTP answer on {url} ({error.reason})"
    except OSError as error:
        return False, f"no HTTP answer on {url} ({error})"


def replay_probe(cfg):
    """(healthy, reason) for the replay origin: it answers 200 when artifacts are verified and 404
    when they are not published. Either way the port is reachable and the dashboard can render a
    distinct state instead of a network error."""
    url = f"http://127.0.0.1:{cfg.replay_port}/manifest.json"
    try:
        with urllib.request.urlopen(url, timeout=2) as response:
            return response.status == 200, f"HTTP {response.status}"
    except urllib.error.HTTPError as error:
        return error.code == 404, f"HTTP {error.code}"
    except urllib.error.URLError as error:
        return False, f"no HTTP answer on {url} ({error.reason})"
    except OSError as error:
        return False, f"no HTTP answer on {url} ({error})"


def log_tail(logs, name, lines=20):
    """The child's own last words, so a startup failure is diagnosable without hunting for a file."""
    path = logs / f"{name}.log"
    try:
        content = path.read_text(encoding="utf-8", errors="replace").splitlines()
    except OSError as error:
        log(f"--- {path} unavailable ({error})")
        return
    if not content:
        log(f"--- {path} is empty: the child printed nothing before it stopped")
        return
    log(f"--- last {min(lines, len(content))} line(s) of {path} ---")
    for line in content[-lines:]:
        log(f"    {line}")


def container_healthy(cfg):
    result = subprocess.run(["docker", "inspect", "--format", "{{.State.Health.Status}}",
                             f"{cfg.project}-kafka"], capture_output=True, text=True, timeout=20)
    return result.returncode == 0 and result.stdout.strip() == "healthy"


def start(cfg, name, argv, logs, status, cwd=None):
    log_path = logs / f"{name}.log"
    handle = open(log_path, "ab", buffering=0)
    process = subprocess.Popen(argv, cwd=cwd or BASE, env=dict(os.environ, **cfg.child_env()),
                               stdout=handle, stderr=subprocess.STDOUT, start_new_session=True)
    status["components"][name] = {"state": "running", "pid": process.pid}
    local_run.write_status(cfg.runtime_file, status)
    return process, handle


def terminate(process, timeout=10):
    if process is None or process.poll() is not None:
        return
    try:
        os.killpg(process.pid, signal.SIGTERM)
    except ProcessLookupError:
        return
    try:
        process.wait(timeout=timeout)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(process.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        process.wait(timeout=timeout)


def pid_is_ours(pid, cfg):
    try:
        cmdline = Path(f"/proc/{pid}/cmdline").read_bytes().replace(b"\0", b" ").decode("utf-8", "replace")
    except OSError:
        return False
    ours = any(word in cmdline for word in ("livelens", "uvicorn", "vite", "serve_demo_replay"))
    return ours and (str(cfg.root) in cmdline or str(BASE) in cmdline)


def preflight(cfg):
    missing = []
    for module in ("confluent_kafka", "fastapi", "uvicorn", "jsonschema"):
        try:
            __import__(module)
        except ImportError:
            missing.append(module)
    if cfg.dashboard and shutil.which("npm") is None:
        missing.append("npm (needed for the dashboard; pass --no-dashboard for a headless run)")
    return missing


def install_dashboard(logs):
    """npm ci on a fresh checkout, so the one command also covers first-run setup."""
    log("installing dashboard dependencies (npm ci in frontend/)")
    result = subprocess.run(["npm", "ci", "--no-audit", "--no-fund"], cwd=BASE / "frontend",
                            capture_output=True, text=True, timeout=600)
    (logs / "npm-ci.log").write_text((result.stdout or "") + (result.stderr or ""), encoding="utf-8")
    if result.returncode != 0:
        detail = (result.stderr or result.stdout or "").strip().splitlines()
        return detail[-1] if detail else "no output"
    return None


def up(cfg, keep_broker):
    missing = preflight(cfg)
    if missing:
        log(f"refusing to start: interpreter {sys.executable} is missing {', '.join(missing)}; "
            "run this script with the project virtualenv python (or pass --no-dashboard)")
        return 2
    root, logs = cfg.root, cfg.logs_dir
    previous = local_run.read_status(cfg.runtime_file)
    if previous and previous.get("state") == "running" and api_ok(cfg):
        log(f"already running: project={cfg.project} api=http://127.0.0.1:{cfg.api_port}")
        return 0
    probes = [("LIVELENS_API_PORT", cfg.api_port), ("LIVELENS_KAFKA_PORT", cfg.kafka_port),
              ("LIVELENS_REPLAY_PORT", cfg.replay_port)]
    if cfg.dashboard:
        probes.append(("LIVELENS_FRONTEND_PORT", cfg.frontend_port))
    for label, port in probes:
        if not local_run.port_available(port):
            log(f"refusing to start: {label}={port} is already in use by another process")
            return 2
    if shutil.which("docker") is None:
        log("refusing to start: docker is not available")
        return 2
    root.mkdir(parents=True, exist_ok=True, mode=0o700)
    logs.mkdir(parents=True, exist_ok=True, mode=0o700)
    status = local_run.blank_status(cfg)
    local_run.write_status(cfg.runtime_file, status)
    children = {}
    broker_started = False

    def fail(message):
        status["state"] = "failed"
        status["last_error"] = message
        for process, _ in children.values():
            terminate(process)
        for name in children:
            component = status["components"][name]
            if component.get("state") != "failed":
                component["state"] = "stopped"
        if broker_started:
            compose(cfg, "stop", "kafka", timeout=90)
            status["components"]["broker"]["state"] = "stopped"
        local_run.write_status(cfg.runtime_file, status)
        log(f"FAILED: {message}")
        return 1

    log(f"starting isolated project {cfg.project} (state: {root})")
    log(json.dumps(local_run.describe(cfg), indent=2, sort_keys=True))
    if cfg.dashboard:
        log(f"dashboard: http://127.0.0.1:{cfg.frontend_port} (supervised child of this command)")
    else:
        log("dashboard: disabled by configuration; the API alone is being started")
    result = compose(cfg, "up", "-d", "kafka")
    status["components"]["broker"] = {"state": "starting", "pid": None}
    local_run.write_status(cfg.runtime_file, status)
    if result.returncode != 0:
        detail = (result.stderr or result.stdout or "").strip().splitlines()
        return fail("broker start failed" + (f": {detail[-1]}" if detail else ""))
    broker_started = True
    if not wait_for(lambda: container_healthy(cfg) and local_run.tcp_reachable("127.0.0.1", cfg.kafka_port), 120):
        return fail("broker did not become healthy")
    status["components"]["broker"] = {"state": "healthy", "pid": None}

    consumer_args = [sys.executable, "-m", "livelens", "consumer", "--db", str(root / "silver.sqlite3"),
                     "--bootstrap", cfg.bootstrap, "--topic", cfg.topic, "--group", f"{cfg.project}-consumer"]
    children["consumer"] = start(cfg, "consumer", consumer_args, logs, status)

    if cfg.source == "wikimedia":
        argv = [sys.executable, "-m", "livelens", "source", "--source-db", str(root / "source.sqlite3"),
                "--bootstrap", cfg.bootstrap, "--topic", cfg.topic,
                "--quarantine-topic", pipeline.QUARANTINE_TOPIC]
    elif cfg.source == "usgs":
        argv = [sys.executable, "-m", "livelens", "usgs", "--poll-db", str(root / "usgs-poll.sqlite3"),
                "--bootstrap", cfg.bootstrap, "--topic", cfg.topic]
    else:
        argv = None
    if argv:
        children["source"] = start(cfg, "source", argv, logs, status)
    else:
        status["components"]["source"] = {"state": "disabled", "pid": None}

    api_args = [sys.executable, "-m", "uvicorn", "livelens.api:app", "--host", "127.0.0.1",
                "--port", str(cfg.api_port), "--log-level", "warning"]
    children["api"] = start(cfg, "api", api_args, logs, status)
    if not wait_for(lambda: api_ok(cfg), 60):
        return fail("API did not become readable")
    status["components"]["api"]["state"] = "healthy"

    published = local_run.replay_artifacts_published(cfg)
    replay_args = [sys.executable, str(BASE / "scripts" / "serve_demo_replay.py"),
                   "--directory", str(cfg.replay_artifacts), "--port", str(cfg.replay_port)]
    if not published:
        replay_args.append("--allow-unpublished")
    children["replay"] = start(cfg, "replay", replay_args, logs, status)
    if not wait_for(lambda: replay_probe(cfg)[0], 30):
        healthy, reason = replay_probe(cfg)
        status["components"]["replay"] = {"state": "failed", "pid": None,
                                          "reason": f"no answer within 30 s: {reason}"}
        log_tail(logs, "replay")
        return fail(f"replay origin did not answer on http://127.0.0.1:{cfg.replay_port}/ "
                    f"within 30 s ({reason}); the run stops here")
    if published:
        status["components"]["replay"] = {"state": "healthy", "pid": children["replay"][0].pid,
                                          "reason": f"HTTP 200 on {cfg.replay_port}"}
        log(f"replay: http://127.0.0.1:{cfg.replay_port} (verified artifacts from "
            f"{cfg.replay_artifacts})")
    else:
        status["components"]["replay"] = {"state": "missing", "pid": children["replay"][0].pid,
                                          "reason": "artifacts not published"}
        log(f"REPLAY ARTIFACTS NOT PUBLISHED at {cfg.replay_artifacts}: Historical Replay will "
            "show 'artifacts not published'. Publish them with "
            f"scripts/export_demo_replay.py --output {cfg.replay_artifacts} (needs a broker and "
            "public USGS access) or set LIVELENS_REPLAY_ARTIFACTS to a verified directory.")
    if cfg.dashboard:
        if not (BASE / "frontend" / "node_modules" / ".bin" / "vite").exists():
            problem = install_dashboard(logs)
            if problem:
                log_tail(logs, "npm-ci")
                status["components"]["dashboard"] = {"state": "failed", "pid": None,
                                                     "reason": "npm ci failed"}
                return fail(f"npm ci failed: {problem}; the run stops here")
        dashboard_args = [str(BASE / "frontend" / "node_modules" / ".bin" / "vite"),
                          "--host", "127.0.0.1"]
        children["dashboard"] = start(cfg, "dashboard", dashboard_args, logs, status,
                                      cwd=BASE / "frontend")
        deadline = time.monotonic() + 90
        while time.monotonic() < deadline:
            healthy, reason = dashboard_probe(cfg)
            if healthy:
                break
            code = children["dashboard"][0].poll()
            if code is not None:
                status["components"]["dashboard"] = {"state": "failed", "pid": None,
                                                     "reason": f"exited with code {code}"}
                log_tail(logs, "dashboard")
                return fail(f"dashboard child exited with code {code} before answering on "
                            f"127.0.0.1:{cfg.frontend_port}; the run stops here")
            if STOP:
                return fail("interrupted while waiting for the dashboard")
            time.sleep(0.5)
        else:
            healthy, reason = dashboard_probe(cfg)
        if not healthy:
            status["components"]["dashboard"] = {"state": "failed", "pid": None,
                                                 "reason": f"no answer within 90 s: {reason}"}
            log_tail(logs, "dashboard")
            return fail(f"dashboard did not answer on http://127.0.0.1:{cfg.frontend_port}/ "
                        f"within 90 s ({reason}); the run stops here")
        status["components"]["dashboard"] = {"state": "healthy", "pid": children["dashboard"][0].pid,
                                             "reason": f"HTTP 200 on {cfg.frontend_port}"}
    else:
        status["components"]["dashboard"] = {"state": "disabled", "pid": None}
    status["state"] = "running"
    local_run.write_status(cfg.runtime_file, status)
    log(f"running: api http://127.0.0.1:{cfg.api_port}"
        + (f", dashboard http://127.0.0.1:{cfg.frontend_port}" if cfg.dashboard
           else ", dashboard disabled"))

    while not STOP:
        time.sleep(1)
        for name in list(children):
            process = children[name][0]
            code = process.poll()
            if code is None:
                continue
            if name == "source" and cfg.source == "usgs" and code == 0:
                children.pop(name)
                status["components"]["source"] = {"state": "completed", "pid": None}
                local_run.write_status(cfg.runtime_file, status)
                continue
            recorded = local_run.read_status(cfg.runtime_file) or {}
            if recorded.get("state") in {"stopped", "failed"}:
                log(f"{name} stopped because another process ended this run "
                    f"({recorded.get('state')}); exiting quietly")
                status["components"][name]["state"] = "stopped"
                return 0
            status["components"][name] = {"state": "failed", "pid": None,
                                          "reason": f"exited with code {code}"}
            log_tail(logs, name)
            return fail(f"{name} exited with code {code}; see {logs.name}/{name}.log")

    for name, (process, _) in children.items():
        terminate(process)
        status["components"][name]["state"] = "stopped"
    if broker_started and not keep_broker:
        compose(cfg, "stop", "kafka", timeout=90)
        status["components"]["broker"]["state"] = "stopped"
    elif broker_started:
        status["components"]["broker"]["state"] = "left_running"
    status["state"] = "stopped"
    local_run.write_status(cfg.runtime_file, status)
    log(f"stopped project {cfg.project}")
    return 0


def down(cfg, remove_volumes):
    previous = local_run.read_status(cfg.runtime_file) or {}
    # Record the stop before signalling anyone: a supervisor still attached to these children
    # reads this file to tell "someone ended the run" from "a child crashed".
    previous["state"] = "stopped"
    for component in (previous.get("components") or {}).values():
        component["state"] = "stopped"
    local_run.write_status(cfg.runtime_file, previous or local_run.blank_status(cfg))
    for name, component in (previous.get("components") or {}).items():
        pid = component.get("pid")
        if isinstance(pid, int) and pid_is_ours(pid, cfg):
            try:
                os.killpg(pid, signal.SIGTERM)
            except ProcessLookupError:
                pass
    time.sleep(1)
    args = ["down"] + (["-v"] if remove_volumes else [])
    result = compose(cfg, *args, timeout=120)
    previous["state"] = "stopped"
    for component in (previous.get("components") or {}).values():
        component["state"] = "stopped"
    local_run.write_status(cfg.runtime_file, previous or local_run.blank_status(cfg))
    if result.returncode != 0:
        log("docker compose down failed; containers may remain")
        return 1
    log(f"stopped project {cfg.project}" + (" and removed its volume" if remove_volumes else " (volumes preserved)"))
    return 0


def status(cfg):
    data = local_run.read_status(cfg.runtime_file)
    if data is None:
        log(json.dumps({"project": cfg.project, "state": "not_started"}, indent=2))
        return 1
    recorded = data.get("dashboard_url", local_run.dashboard_url(cfg))
    if recorded is None:
        dashboard_up, dashboard_reason = True, "disabled for this run"
    else:
        dashboard_up, dashboard_reason = dashboard_probe(cfg, recorded)
    replay_up, replay_reason = replay_probe(cfg)
    data["probes"] = {"api_reachable": api_ok(cfg),
                      "kafka_reachable": local_run.tcp_reachable("127.0.0.1", cfg.kafka_port),
                      "broker_container_healthy": container_healthy(cfg),
                      "replay_reachable": replay_up,
                      "replay_reason": replay_reason,
                      "dashboard_reachable": dashboard_up,
                      "dashboard_reason": dashboard_reason}
    component = data.setdefault("components", {}).setdefault("dashboard", {})
    if recorded is None:
        component["state"] = "disabled"
        component["reason"] = dashboard_reason
    else:
        component["state"] = "healthy" if dashboard_up else "failed"
        component["reason"] = dashboard_reason
    data["dashboard_url"] = recorded
    log(json.dumps(data, indent=2, sort_keys=True))
    healthy = (data.get("state") == "running" and data["probes"]["api_reachable"]
               and data["probes"]["replay_reachable"] and dashboard_up)
    if not healthy:
        log(f"status: degraded or failed — dashboard: {dashboard_reason}")
    return 0 if healthy else 1


def main():
    parser = argparse.ArgumentParser(description="LiveLens isolated local run")
    parser.add_argument("--down", action="store_true", help="stop this project; volumes are preserved")
    parser.add_argument("--remove-volumes", action="store_true", help="with --down, delete the Kafka volume")
    parser.add_argument("--status", action="store_true", help="print recorded state plus live probes")
    parser.add_argument("--keep-broker", action="store_true", help="leave the broker running on Ctrl-C")
    parser.add_argument("--no-dashboard", action="store_true",
                        help="start broker, consumer and API only (headless or CI; no node toolchain needed)")
    args = parser.parse_args()
    try:
        cfg = local_run.config_from_env(os.environ)
        if args.no_dashboard:
            cfg = replace(cfg, dashboard=False)
    except local_run.ConfigError as exc:
        log(f"invalid configuration: {exc}")
        return 2
    if args.remove_volumes and not args.down:
        log("--remove-volumes requires --down")
        return 2
    if args.status:
        return status(cfg)
    if args.down:
        return down(cfg, args.remove_volumes)

    def handle(signum, frame):
        global STOP
        STOP = True
    signal.signal(signal.SIGINT, handle)
    signal.signal(signal.SIGTERM, handle)
    return up(cfg, args.keep_broker)


if __name__ == "__main__":
    sys.exit(main())
