"""Ingestion control plane: bounded validation/preview, adapter process lifecycle, provisioning.

Configuration lives in :mod:`livelens.sources`. This module owns the real subprocesses (one per
running source, launched from the stored config with an explicit argv), the bounded upstream
probes the UI uses for validate/preview, the pipeline-level state for ``GET /ingest/state``, and
startup provisioning of the registry and Bronze topic.

Nothing here trusts upstream bytes: validators and previews reuse the same bounded parsers the
adapters publish through, and every read has a timeout and a size cap.
"""

import json
import os
import signal
import sqlite3
import subprocess
import sys
import time
import uuid
from datetime import datetime, timezone
from email.parser import BytesParser
from email.policy import default as email_policy
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from livelens import bounded_sources, contract, csv_ingest, pipeline, sources, wikimedia

MAX_MULTIPART = bounded_sources.MAX_DOCUMENT + 8192
PREVIEW_LIMIT = 5
PROBE_TIMEOUT = 5
PROVISION_TOPIC_PARTITIONS = 3
SRC_ROOT = str(Path(__file__).resolve().parents[1])

_RUNNING = {}


class ControlError(RuntimeError):
    def __init__(self, code, detail, status=409):
        super().__init__(detail)
        self.code = code
        self.detail = detail
        self.status = status


def _now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _local_root(env):
    root = env.get("LIVELENS_LOCAL_ROOT")
    if root:
        return Path(os.path.expanduser(root))
    project = env.get("LIVELENS_PROJECT", "livelens-local")
    return Path(os.path.expanduser("~/.capy/work/livelens-local")) / project


# ---------------------------------------------------------------- lifecycle

def _worker_env(env):
    child = dict(env)
    child["PYTHONPATH"] = os.pathsep.join(
        [SRC_ROOT] + [p for p in [env.get("PYTHONPATH")] if p])
    return child


def _log_path(env, src_id):
    return _local_root(env) / "logs" / f"source-{src_id}.log"


def _spawn(src_id, env):
    log_path = _log_path(env, src_id)
    log_path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    handle = open(log_path, "ab", buffering=0)
    argv = [sys.executable, "-m", "livelens.ingest_worker", "--source-id", src_id]
    process = subprocess.Popen(argv, env=_worker_env(env), start_new_session=True,
                               stdout=handle, stderr=subprocess.STDOUT)
    _RUNNING[src_id] = process
    return process


def _terminate(process, timeout=8):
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


def _alive(process):
    return process is not None and process.poll() is None


def _stderr_tail(path, lines=10, max_chars=500):
    """Whole-line tail of an adapter's log, control characters stripped and bounded.

    The last ``lines`` complete lines that fit within ``max_chars``. A window that starts
    mid-file drops its partial first line; a file with no trailing newline drops its partial
    last line. If a single line alone exceeds the budget its bounded suffix is returned.
    """
    window = 16384
    try:
        size = Path(path).stat().st_size
        data = Path(path).read_bytes()[-window:]
    except OSError:
        return ""
    text = data.decode("utf-8", "replace")
    clean = "".join(ch if ch in "\n\t" or ord(ch) >= 0x20 else " " for ch in text)
    parts = clean.split("\n")
    if size > window:
        parts = parts[1:]
    if not text.endswith("\n"):
        parts = parts[:-1]
    candidates = [line.rstrip() for line in parts if line.strip()]
    selected = []
    total = 0
    for line in reversed(candidates):
        if len(selected) >= lines:
            break
        extra = len(line) + (1 if selected else 0)
        if total + extra > max_chars:
            if not selected:
                selected.append(line[-max_chars:])
            break
        selected.append(line)
        total += extra
    selected.reverse()
    return "\n".join(selected).strip()


def reap():
    """Reflect exited worker processes honestly instead of leaving a stale 'running'."""
    reg = sources.SourceRegistry()
    try:
        for src_id, process in list(_RUNNING.items()):
            code = process.poll()
            if code is None:
                continue
            _RUNNING.pop(src_id, None)
            if code == 0:
                reg.set_state(src_id, "inactive")
                continue
            headline = f"adapter process exited with status {code}"
            tail = _stderr_tail(_log_path(os.environ, src_id))
            detail = f"{headline}: {tail}" if tail else headline
            reg.set_state(src_id, "failed", last_error=detail[:500])
    finally:
        reg.close()


def start(source_id, env=None):
    env = os.environ if env is None else env
    reg = sources.SourceRegistry(sources.default_path(env))
    try:
        source = reg.get(source_id)
        if source is None:
            raise ControlError("E_NOT_FOUND", f"source {source_id} not found", 404)
        if _alive(_RUNNING.get(source_id)):
            return reg.get(source_id)
        process = _spawn(source_id, env)
        _RUNNING[source_id] = process
        reg.set_state(source_id, "connecting", pid=process.pid, started_at_floor=_now())
        return reg.get(source_id)
    finally:
        reg.close()


def pause(source_id, env=None):
    env = os.environ if env is None else env
    reg = sources.SourceRegistry(sources.default_path(env))
    try:
        if reg.get(source_id) is None:
            raise ControlError("E_NOT_FOUND", f"source {source_id} not found", 404)
        _terminate(_RUNNING.pop(source_id, None))
        reg.set_state(source_id, "paused")
        return reg.get(source_id)
    finally:
        reg.close()


def resume(source_id, env=None):
    env = os.environ if env is None else env
    reg = sources.SourceRegistry(sources.default_path(env))
    try:
        source = reg.get(source_id)
        if source is None:
            raise ControlError("E_NOT_FOUND", f"source {source_id} not found", 404)
        if _alive(_RUNNING.get(source_id)):
            return reg.get(source_id)
        process = _spawn(source_id, env)
        _RUNNING[source_id] = process
        reg.set_state(source_id, "connecting", pid=process.pid, started_at_floor=_now())
        return reg.get(source_id)
    finally:
        reg.close()


def disconnect(source_id, env=None):
    env = os.environ if env is None else env
    reg = sources.SourceRegistry(sources.default_path(env))
    try:
        if reg.get(source_id) is None:
            raise ControlError("E_NOT_FOUND", f"source {source_id} not found", 404)
        _terminate(_RUNNING.pop(source_id, None))
        reg.set_state(source_id, "inactive")
        return reg.get(source_id)
    finally:
        reg.close()


def publish_recover(source_id, action, env=None):
    """Recover a stalled publish for one source: retry (reopen + spawn) or abandon (clear)."""
    if action not in ("retry", "abandon"):
        raise ControlError("E_INVALID_ACTION", "action must be retry or abandon", 422)
    env = os.environ if env is None else env
    reg = sources.SourceRegistry(sources.default_path(env))
    try:
        source = reg.get(source_id)
        if source is None:
            raise ControlError("E_NOT_FOUND", f"source {source_id} not found", 404)
        if source["kind"] != sources.CSV:
            raise ControlError("E_UNSUPPORTED", "only upload.csv sources publish in tracked batches", 422)
        path = env.get("LIVELENS_CSV_STATE_DB")
        if not path:
            raise ControlError("E_UNSUPPORTED", "CSV batch state is not configured", 422)
        if not csv_ingest.mark_publish(path, source["config"]["digest"], action):
            raise ControlError("E_NO_BATCH", "no publishing or failed batch for this source", 409)
        if action == "retry" and not _alive(_RUNNING.get(source_id)):
            process = _spawn(source_id, env)
            _RUNNING[source_id] = process
            reg.set_state(source_id, "connecting", pid=process.pid, started_at_floor=_now())
        return reg.get(source_id)
    finally:
        reg.close()


def publish_recover_digest(digest, action, env=None):
    """Recover a batch with no owning source by its digest (legacy uploads)."""
    if action not in ("retry", "abandon"):
        raise ControlError("E_INVALID_ACTION", "action must be retry or abandon", 422)
    env = os.environ if env is None else env
    path = env.get("LIVELENS_CSV_STATE_DB")
    if not path:
        raise ControlError("E_UNSUPPORTED", "CSV batch state is not configured", 422)
    try:
        changed = csv_ingest.mark_publish(path, digest, action)
    except ValueError:
        raise ControlError("E_INVALID_DIGEST", "digest must be 64 lowercase hex characters", 422) from None
    if not changed:
        raise ControlError("E_NOT_FOUND", "no publishing or failed batch with that digest", 404)
    return {"digest": digest, "action": action}


def stop_all():
    for process in list(_RUNNING.values()):
        _terminate(process)
    _RUNNING.clear()


def is_running(source_id):
    return _alive(_RUNNING.get(source_id))


# ---------------------------------------------------------------- probes
def _wikimedia_samples(config, limit):
    endpoint = config["endpoint"]
    headers = {"User-Agent": config["user_agent"], "Accept": "text/event-stream"}
    request = Request(endpoint, headers=headers)
    samples, cursor = [], None
    with urlopen(request, timeout=PROBE_TIMEOUT) as stream:
        if stream.headers.get_content_type() != "text/event-stream":
            raise ControlError("E_UPSTREAM_TYPE", "upstream is not an event stream", 200)
        deadline = time.monotonic() + PROBE_TIMEOUT
        for raw, next_cursor in pipeline.frames(stream):
            if time.monotonic() > deadline:
                break
            try:
                record = wikimedia.envelope(raw, instance_id=str(uuid.uuid4()), host="probe",
                                            sequence=len(samples), cursor=next_cursor or "0",
                                            received_at=datetime.now(timezone.utc), endpoint=endpoint)
            except ValueError:
                continue
            samples.append({
                "event_time": record["event_time"],
                "entity_id_digest": record["entity_id"],
                "bytes": record["payload"]["bytes"],
            })
            cursor = next_cursor
            if len(samples) >= limit:
                break
    return samples, cursor


def _usgs_document(config):
    request = Request(config["endpoint"], headers={"User-Agent": "LiveLensBot/0.1",
                                                  "Accept": "application/json"})
    with urlopen(request, timeout=PROBE_TIMEOUT) as response:
        if response.headers.get_content_type() not in ("application/json", "application/geo+json"):
            raise ControlError("E_UPSTREAM_TYPE", "upstream is not JSON", 200)
        return response.read(bounded_sources.MAX_DOCUMENT + 1)


def _usgs_samples(config, limit):
    raw = _usgs_document(config)
    features = bounded_sources.usgs_features(raw)
    samples = []
    for feature, feature_raw in features[:limit]:
        samples.append({
            "event_time": bounded_sources.usgs_feature_time(feature),
            "entity_id_digest": contract.usgs_entity_id(feature),
            "bytes": len(feature_raw),
        })
    return samples, len(features)


def _csv_records(config):
    raw = csv_ingest.read_spool(Path(config["spool_dir"]), config["digest"])
    return bounded_sources.csv_records(
        raw, received_at=datetime.now(timezone.utc),
        file_mtime=datetime.fromisoformat(config["file_mtime"]),
        instance_id=str(uuid.uuid4()), host="probe")


def validate(kind, config):
    """One bounded, real connectivity/parse check. Returns (ok, detail)."""
    try:
        if kind == sources.WIKIMEDIA:
            samples, _ = _wikimedia_samples(config, 1)
            if samples:
                return True, "event stream reachable; first frame parsed"
            return True, "event stream reachable (only keepalive frames seen)"
        if kind == sources.USGS:
            raw = _usgs_document(config)
            count = len(bounded_sources.usgs_features(raw))
            return True, f"feed reachable; {count} features parsed"
        if kind == sources.CSV:
            records = _csv_records(config)
            return True, f"spool readable; {len(records)} rows validated"
    except ControlError as exc:
        return False, exc.detail
    except (HTTPError, URLError, TimeoutError, OSError) as exc:
        return False, f"upstream unreachable ({type(exc).__name__})"
    except (ValueError, UnicodeError) as exc:
        return False, f"upstream rejected ({str(exc)[:120]})"
    return False, "unsupported kind"


def preview(kind, config):
    """Bounded real sample: at most 5 records, one request."""
    try:
        if kind == sources.WIKIMEDIA:
            samples, _ = _wikimedia_samples(config, PREVIEW_LIMIT)
            return {"ok": True, "records": samples, "count": len(samples),
                    "truncated": len(samples) >= PREVIEW_LIMIT, "detail": "live stream sample"}
        if kind == sources.USGS:
            samples, total = _usgs_samples(config, PREVIEW_LIMIT)
            return {"ok": True, "records": samples, "count": len(samples),
                    "truncated": total > len(samples), "detail": f"{total} features upstream"}
        if kind == sources.CSV:
            records = _csv_records(config)
            samples = [{"row": index + 1, "digest": record["event_id"]}
                       for index, record in enumerate(records[:PREVIEW_LIMIT])]
            return {"ok": True, "records": samples, "count": len(samples),
                    "truncated": len(records) > len(samples), "detail": f"{len(records)} rows in spool"}
    except ControlError as exc:
        return {"ok": False, "records": [], "count": 0, "truncated": False, "detail": exc.detail}
    except (HTTPError, URLError, TimeoutError, OSError) as exc:
        return {"ok": False, "records": [], "count": 0, "truncated": False,
                "detail": f"upstream unreachable ({type(exc).__name__})"}
    except (ValueError, UnicodeError) as exc:
        return {"ok": False, "records": [], "count": 0, "truncated": False,
                "detail": f"upstream rejected ({str(exc)[:120]})"}
    return {"ok": False, "records": [], "count": 0, "truncated": False, "detail": "unsupported kind"}


# ---------------------------------------------------------------- ingest state
def _provision_path(env):
    return sources.default_path(env)


def provision(env=None):
    """Ensure the registry exists and, when the broker answers, the Bronze topic. Bounded."""
    env = os.environ if env is None else env
    report = {"registry_ready": False, "topic_ready": False, "created_topic": False,
              "data_mode": _data_mode(env), "detail": ""}
    try:
        reg = sources.SourceRegistry(_provision_path(env))
        try:
            reg.reconcile()
        finally:
            reg.close()
        report["registry_ready"] = True
    except (OSError, sqlite3.Error) as exc:
        report["detail"] = f"registry unavailable: {type(exc).__name__}"
        return report
    bootstrap = env.get("LIVELENS_KAFKA_BOOTSTRAP")
    topic = env.get("LIVELENS_TOPIC", pipeline.BRONZE)
    if not bootstrap:
        report["detail"] = "broker not configured (LIVELENS_KAFKA_BOOTSTRAP)"
        return report
    try:
        from confluent_kafka import KafkaException
        from confluent_kafka.admin import AdminClient, NewTopic
    except ImportError:  # pragma: no cover
        report["detail"] = "kafka client unavailable"
        return report
    admin = AdminClient({"bootstrap.servers": bootstrap, "socket.timeout.ms": 1000})
    try:
        metadata = admin.list_topics(timeout=2)
    except Exception:
        report["detail"] = "broker unreachable; start it with scripts/local_up.py"
        return report
    if topic in metadata.topics:
        report["topic_ready"] = True
        report["detail"] = "broker reachable; Bronze topic present"
        return report
    try:
        futures = admin.create_topics(
            [NewTopic(topic, num_partitions=PROVISION_TOPIC_PARTITIONS, replication_factor=1)],
            request_timeout=5)
        for future in futures.values():
            future.result(timeout=5)
        report["topic_ready"] = True
        report["created_topic"] = True
        report["detail"] = "broker reachable; Bronze topic created"
    except KafkaException as exc:
        report["detail"] = f"topic could not be created: {str(exc)[:160]}"
    except Exception as exc:  # noqa: BLE001 - provision must never crash the API
        report["detail"] = f"topic provisioning failed: {type(exc).__name__}"
    return report


def _data_mode(env):
    configured = env.get("LIVELENS_DATA_MODE", "")
    if configured in ("live", "replay"):
        return configured
    return "idle"


def _broker_probe(env):
    bootstrap = env.get("LIVELENS_KAFKA_BOOTSTRAP")
    if not bootstrap:
        return {"reachable": None, "scope": "broker probe not configured", "checked_at": None}
    topic = env.get("LIVELENS_TOPIC", pipeline.BRONZE)
    try:
        from confluent_kafka.admin import AdminClient
        metadata = AdminClient({"bootstrap.servers": bootstrap, "socket.timeout.ms": 1000}).list_topics(timeout=2)
        present = topic in metadata.topics
        return {"reachable": bool(metadata.brokers), "topic_present": present,
                "scope": "broker metadata only", "checked_at": _now()}
    except Exception:
        return {"reachable": False, "topic_present": False,
                "scope": "broker metadata only", "checked_at": _now()}


def _consumer_group(env):
    return env.get("LIVELENS_CONSUMER_GROUP") or f"{env.get('LIVELENS_PROJECT', 'livelens-local')}-consumer"


def _unmeasured(env, reason):
    return {"measured": False, "messages": None, "group": _consumer_group(env),
            "observed_at": _now(), "reason": reason}


def _consumer_lag(env):
    """Real broker lag for the projection consumer: latest offset minus committed offset.

    Returns ``measured: true`` with a message count, or ``measured: false`` with an explicit
    reason. It never invents a number: no broker, no group offsets or no topic all read as
    unavailable, not as zero.
    """
    bootstrap = env.get("LIVELENS_KAFKA_BOOTSTRAP")
    if not bootstrap:
        return _unmeasured(env, "broker not configured (LIVELENS_KAFKA_BOOTSTRAP)")
    group = _consumer_group(env)
    topic = env.get("LIVELENS_TOPIC", pipeline.BRONZE)
    try:
        from confluent_kafka import Consumer, ConsumerGroupTopicPartitions, TopicPartition
        from confluent_kafka.admin import AdminClient
    except Exception:
        return _unmeasured(env, "confluent_kafka is not installed; lag cannot be measured")
    admin = AdminClient({"bootstrap.servers": bootstrap, "socket.timeout.ms": 1500})
    try:
        metadata = admin.list_topics(timeout=3)
        topic_meta = metadata.topics.get(topic)
        partitions = sorted(topic_meta.partitions) if topic_meta is not None else []
    except Exception as exc:
        return _unmeasured(env, f"broker metadata unavailable: {type(exc).__name__}")
    if not partitions:
        return _unmeasured(env, f"topic {topic} is not present on the broker")
    try:
        request = ConsumerGroupTopicPartitions(group, [TopicPartition(topic, p) for p in partitions])
        committed = admin.list_consumer_group_offsets([request], request_timeout=3)[group].result(timeout=4)
        committed_by_partition = {tp.partition: tp.offset for tp in committed.topic_partitions
                                  if tp.topic == topic}
    except Exception as exc:
        return _unmeasured(env, f"consumer-group offsets unavailable for {group}: {type(exc).__name__}")
    probe = Consumer({"bootstrap.servers": bootstrap, "group.id": "livelens-lag-probe",
                      "enable.auto.commit": False})
    lag = 0
    measured = 0
    try:
        for partition in partitions:
            try:
                low, high = probe.get_watermark_offsets(TopicPartition(topic, partition), timeout=2, cached=False)
            except Exception:
                continue
            offset = committed_by_partition.get(partition)
            if offset is None or offset < 0:
                offset = low
            if high < 0:
                continue
            lag += max(0, high - offset)
            measured += 1
    finally:
        probe.close()
    if measured == 0:
        return _unmeasured(env, "broker watermarks unavailable; lag cannot be measured")
    return {"measured": True, "messages": lag, "group": group,
            "observed_at": _now(), "reason": None}


def _registry_probe(env):
    url = env.get("LIVELENS_APICURIO_URL")
    if not url:
        return {"reachable": None, "checked_at": None}
    try:
        with urlopen(Request(url, headers={"Accept": "application/json"}), timeout=2) as response:
            return {"reachable": response.status < 500, "checked_at": _now()}
    except (HTTPError, URLError, TimeoutError, OSError):
        return {"reachable": False, "checked_at": _now()}


def _consumer_probe(env):
    path = env.get("LIVELENS_DB")
    if not path or not os.path.isfile(path):
        return {"running": None, "reason": "projection database not configured", "last_heartbeat_at": None}
    try:
        with __import__("livelens.readpath", fromlist=["readpath"]).connect_readonly(path) as db:
            row = db.execute("SELECT last_heartbeat_at FROM consumer_health WHERE id=1").fetchone()
    except sqlite3.Error:
        return {"running": None, "reason": "consumer heartbeat unreadable", "last_heartbeat_at": None}
    if not row or not row[0]:
        return {"running": None, "reason": "no consumer heartbeat recorded", "last_heartbeat_at": None}
    try:
        age = (datetime.now(timezone.utc) - datetime.fromisoformat(row[0].replace("Z", "+00:00"))).total_seconds()
    except (TypeError, ValueError):
        return {"running": None, "reason": "consumer heartbeat malformed", "last_heartbeat_at": row[0]}
    return {"running": 0 <= age <= 30, "reason": None, "last_heartbeat_at": row[0]}


def _publish_view(item, publish_by_digest):
    if item["kind"] != sources.CSV:
        return None
    batch = publish_by_digest.get(item["config"].get("digest"))
    if batch is None:
        return None
    return {"digest": batch["digest"], "stage": batch["stage"], "started_at": batch["started_at"],
            "stuck_seconds": batch["stuck_seconds"], "stalled": batch["stalled"],
            "acknowledged": batch["acknowledged"], "total": batch["total"], "reason": batch["reason"]}


def ingest_state(env=None):
    env = os.environ if env is None else env
    broker = _broker_probe(env)
    reg = sources.SourceRegistry(_provision_path(env))
    try:
        listed = reg.list()
    finally:
        reg.close()
    configured = env.get("LIVELENS_DATA_MODE", "")
    if configured in ("live", "replay"):
        data_mode, mode_source = configured, "explicit"
    else:
        active = any(item["state"] in ("running", "connecting") for item in listed)
        data_mode, mode_source = ("live" if active else "idle"), "derived"
    csv_path = env.get("LIVELENS_CSV_STATE_DB")
    if csv_path:
        csv_ingest.reap_stalled_publish(csv_path)
    publish_by_digest = {}
    for batch in csv_ingest.publish_batches(csv_path) if csv_path else []:
        publish_by_digest[batch["digest"]] = batch
    digest_owner = {item["config"].get("digest"): item["id"]
                    for item in listed if item["kind"] == sources.CSV
                    and isinstance(item.get("config"), dict)}
    batch_list = [{
        "digest": batch["digest"], "source_id": digest_owner.get(batch["digest"]),
        "stage": batch["stage"], "started_at": batch["started_at"],
        "age_seconds": batch["stuck_seconds"], "acknowledged": batch["acknowledged"],
        "total": batch["total"], "stalled": batch["stalled"], "reason": batch["reason"],
    } for batch in publish_by_digest.values()]
    batch_list.sort(key=lambda b: b["started_at"] or "")
    topic = env.get("LIVELENS_TOPIC", pipeline.BRONZE)
    if not env.get("LIVELENS_KAFKA_BOOTSTRAP"):
        provision_detail = "broker not configured (LIVELENS_KAFKA_BOOTSTRAP)"
    elif broker["reachable"] is False:
        provision_detail = "broker unreachable; start it with scripts/local_up.py"
    elif broker.get("topic_present"):
        provision_detail = "broker reachable; Bronze topic present"
    else:
        provision_detail = "broker reachable; Bronze topic missing (restart the API to provision)"
    return {
        "schema": "livelens.ingest-control/1",
        "data_mode": data_mode,
        "data_mode_source": mode_source,
        "broker": {"reachable": broker["reachable"], "scope": broker["scope"],
                   "checked_at": broker["checked_at"]},
        "topic": {"name": topic, "present": bool(broker.get("topic_present"))},
        "registry": _registry_probe(env),
        "consumer": _consumer_probe(env),
        "projection": _consumer_lag(env),
        "batches": batch_list,
        "sources": [{"id": item["id"], "kind": item["kind"], "state": item["state"],
                     "records_ingested": item["records_ingested"], "lag": None,
                     "lag_reason": "per-source lag is not separable from pipeline-wide offsets; see projection.lag",
                     "publish": _publish_view(item, publish_by_digest)
                     } for item in listed],
        "provisioning": {"registry_ready": True, "topic_ready": bool(broker.get("topic_present")),
                         "detail": provision_detail},
        "generated_at": _now(),
    }


# ---------------------------------------------------------------- uploads
def parse_multipart_file(content_type, body):
    """Extract one ``file`` part from a bounded multipart body using the stdlib parser."""
    if not content_type or "multipart/form-data" not in content_type.lower():
        raise ControlError("E_UPLOAD_TYPE", "content-type must be multipart/form-data", 422)
    if len(body) > MAX_MULTIPART:
        raise ControlError("E_UPLOAD_TOO_LARGE", "upload exceeds the size limit", 413)
    message = BytesParser(policy=email_policy).parsebytes(
        b"Content-Type: " + content_type.encode("latin-1") + b"\r\nMIME-Version: 1.0\r\n\r\n" + body)
    if not message.is_multipart():
        raise ControlError("E_UPLOAD_TYPE", "malformed multipart body", 422)
    for part in message.walk():
        if part.get_content_maintype() == "multipart":
            continue
        if part.get_param("name", header="content-disposition") != "file":
            continue
        payload = part.get_payload(decode=True)
        if payload is None:
            raise ControlError("E_UPLOAD_TYPE", "file part is not base64/8bit", 422)
        return part.get_filename(), payload
    raise ControlError("E_UPLOAD_TYPE", "no 'file' field in the upload", 422)


def store_upload(filename, raw, env=None):
    """Validate and spool a CSV upload, returning the created upload.csv source id."""
    env = os.environ if env is None else env
    state_path, spool_dir = csv_ingest.resolve_paths(env=env)
    state = csv_ingest.CsvState(state_path)
    try:
        # A CSV upload is untrusted content: spool_csv validates the whole file before persistence.
        received_at = datetime.now(timezone.utc)
        digest, rows = csv_ingest.spool_csv(
            raw, state=state, spool_dir=spool_dir, received_at=received_at,
            file_mtime=received_at, instance_id=str(uuid.uuid4()), host="upload", content_type="text/csv")
        reg = sources.SourceRegistry(sources.default_path(env))
        try:
            source_id, deduplicated = reg.add(sources.CSV, {
                "digest": digest, "filename": filename or "upload.csv", "rows": rows,
                "spool_dir": str(spool_dir), "file_mtime": received_at.isoformat(),
            })
        finally:
            reg.close()
        return source_id, deduplicated
    except (ValueError, UnicodeError) as exc:
        try:
            state.reject(str(exc))
        except Exception:  # noqa: BLE001 - rejection accounting is best-effort
            pass
        raise ControlError("E_UPLOAD_REJECTED", f"upload rejected: {str(exc)[:160]}", 422) from None
    finally:
        state.close()


__all__ = ["start", "pause", "resume", "disconnect", "validate", "preview", "ingest_state",
           "provision", "parse_multipart_file", "store_upload", "reap", "stop_all", "ControlError"]
