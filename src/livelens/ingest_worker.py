"""Adapter worker: run one configured source for real, reporting lifecycle stats as it publishes.

Launched by the control plane (one subprocess per running source) as
``python -m livelens.ingest_worker --source-id <id>`` with the pipeline configuration in the
environment. The worker reads its own configuration from the durable registry, so the process
command line never carries a secret. It stops when the parent terminates it (SIGTERM) after a
pause/disconnect.
"""

import argparse
import os
import signal
import socket
import sys
import time
import traceback
import uuid
from datetime import datetime, timezone

from livelens import bounded_sources, csv_ingest, pipeline, sources


def _now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


class Stats:
    """Coalesce per-record accounting into bounded writes; flush on exit."""

    def __init__(self, registry, source_id):
        self.registry = registry
        self.source_id = source_id
        self.pending = 0
        self.last_event = None
        self.last_flush = time.monotonic()
        self.started = False

    def record(self):
        self.pending += 1
        self.last_event = _now()
        if not self.started or self.pending >= 20 or time.monotonic() - self.last_flush >= 2.0:
            self.flush()

    def flush(self):
        if self.pending:
            self.registry.add_records(self.source_id, self.pending, self.last_event)
            self.pending = 0
            self.started = True
        self.last_flush = time.monotonic()

    def fail(self, detail):
        self.flush()
        self.registry.set_state(self.source_id, "failed", last_error=str(detail)[:500])


def _run_wikimedia(config, env, stats):
    endpoint = config["endpoint"]
    state = pipeline.SourceState(env["LIVELENS_SOURCE_DB"])
    try:
        producer = pipeline.producer(env["LIVELENS_KAFKA_BOOTSTRAP"])
        pipeline.source(endpoint, producer, config["user_agent"], state=state,
                        topic=env["LIVELENS_TOPIC"], on_record=stats.record,
                        quarantine_topic=env.get("LIVELENS_QUARANTINE_TOPIC") or None)
    finally:
        state.close()


def _run_usgs(config, env, stats):
    poll = bounded_sources.PollState(env["LIVELENS_USGS_POLL_DB"])
    interval = config.get("poll_interval_seconds", sources.MIN_POLL_SECONDS)
    instance = str(uuid.uuid4())
    host = socket.gethostname()
    try:
        while True:
            try:
                records = bounded_sources.poll_usgs(state=poll, instance_id=instance, host=host,
                                                    endpoint=config["endpoint"])
                producer = pipeline.producer(env["LIVELENS_KAFKA_BOOTSTRAP"])
                bounded_sources.publish_usgs(records, state=poll, producer=producer,
                                             topic=env["LIVELENS_TOPIC"], endpoint=config["endpoint"])
                for _ in records:
                    stats.record()
                stats.flush()
            except RuntimeError as exc:
                if "interval has not elapsed" not in str(exc):
                    stats.fail(exc)
            except Exception as exc:  # noqa: BLE001 - a transient upstream error must not kill the worker
                stats.fail(exc)
            time.sleep(interval)
    finally:
        poll.close()


def _run_csv(config, env, stats):
    spool_dir = config["spool_dir"]
    from pathlib import Path
    raw = csv_ingest.read_spool(Path(spool_dir), config["digest"])
    state = csv_ingest.CsvState(env["LIVELENS_CSV_STATE_DB"])
    try:
        producer = pipeline.producer(env["LIVELENS_KAFKA_BOOTSTRAP"])
        count = csv_ingest.publish_csv(
            raw, state=state, spool_dir=spool_dir, producer=producer, topic=env["LIVELENS_TOPIC"],
            received_at=datetime.now(timezone.utc),
            file_mtime=datetime.fromisoformat(config["file_mtime"]),
            instance_id=str(uuid.uuid4()), host=socket.gethostname())
        for _ in range(count):
            stats.record()
        stats.flush()
    finally:
        state.close()


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("--source-id", required=True)
    args = parser.parse_args(argv)
    env = os.environ
    registry = sources.SourceRegistry(sources.default_path(env))
    stats = Stats(registry, args.source_id)

    def _flush_and_exit(_signum, _frame):
        try:
            stats.flush()
        finally:
            sys.exit(0)

    signal.signal(signal.SIGTERM, _flush_and_exit)
    try:
        source = registry.get(args.source_id)
        if source is None:
            print(f"source {args.source_id} not found", file=sys.stderr)
            return 2
        config = source["config"]
        kind = source["kind"]
        try:
            if kind == sources.WIKIMEDIA:
                _run_wikimedia(config, env, stats)
            elif kind == sources.USGS:
                _run_usgs(config, env, stats)
            elif kind == sources.CSV:
                _run_csv(config, env, stats)
                registry.set_state(args.source_id, "inactive")
            else:
                raise ValueError(f"unsupported kind {kind}")
        except Exception as exc:  # noqa: BLE001
            stats.fail(exc)
            traceback.print_exc()
            sys.stderr.flush()
            raise
        return 0
    finally:
        try:
            stats.flush()
        finally:
            registry.close()


if __name__ == "__main__":
    sys.exit(main())
