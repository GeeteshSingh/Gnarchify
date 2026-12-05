"""Explicit, local-broker CSV publish and bounded durable batch metadata."""

import ipaddress
import hashlib
import socket
import sqlite3
from datetime import datetime

from confluent_kafka.admin import AdminClient

from livelens import bounded_sources, pipeline

MAX_BATCHES = 1000


def _loopback_host(host):
    if host == "localhost":
        try:
            addresses = socket.getaddrinfo(host, None, type=socket.SOCK_STREAM)
            return bool(addresses) and all(ipaddress.ip_address(item[4][0]).is_loopback for item in addresses)
        except (OSError, ValueError):
            return False
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


def require_local_broker(bootstrap):
    """Refuse non-loopback bootstrap or advertised broker endpoints."""
    if bootstrap.count(":") != 1:
        raise ValueError("CSV publishing requires a single local IPv4 broker")
    host, port = bootstrap.rsplit(":", 1)
    if not _loopback_host(host) or not port.isdecimal() or not 0 < int(port) <= 65535:
        raise ValueError("CSV publishing requires a single local IPv4 broker")
    try:
        metadata = AdminClient({"bootstrap.servers": bootstrap, "socket.timeout.ms": 1000}).list_topics(timeout=3)
    except Exception:
        raise RuntimeError("local broker metadata unavailable") from None
    if not metadata.brokers or any(not _loopback_host(broker.host) for broker in metadata.brokers.values()):
        raise ValueError("CSV publishing refuses non-local advertised brokers")


class CsvState:
    def __init__(self, path):
        self.db = sqlite3.connect(path)
        self.db.execute("PRAGMA synchronous=FULL")
        self.db.execute("""CREATE TABLE IF NOT EXISTS csv_batches (
            digest TEXT PRIMARY KEY, file_mtime TEXT NOT NULL, total INTEGER NOT NULL,
            acknowledged INTEGER NOT NULL, stage TEXT NOT NULL, uncertain_runs INTEGER NOT NULL)""")
        self.db.commit()

    def begin(self, digest, file_mtime, total):
        if len(digest) != 64 or any(c not in "0123456789abcdef" for c in digest):
            raise ValueError("invalid file digest")
        if not 0 <= total <= bounded_sources.MAX_ROWS:
            raise ValueError("invalid CSV batch size")
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            row = self.db.execute("SELECT file_mtime, total FROM csv_batches WHERE digest=?", (digest,)).fetchone()
            if row is None:
                if self.db.execute("SELECT count(*) FROM csv_batches").fetchone()[0] >= MAX_BATCHES:
                    raise RuntimeError("CSV batch metadata capacity reached")
                self.db.execute("INSERT INTO csv_batches VALUES (?, ?, ?, 0, 'publishing', 0)",
                                (digest, file_mtime, total))
                return file_mtime
            if row[1] != total:
                raise ValueError("CSV batch identity conflict")
            self.db.execute("""UPDATE csv_batches SET
                uncertain_runs=uncertain_runs+CASE WHEN stage='publishing' THEN 1 ELSE 0 END,
                acknowledged=0, stage='publishing' WHERE digest=?""", (digest,))
            return row[0]

    def acknowledged(self, digest):
        with self.db:
            updated = self.db.execute("""UPDATE csv_batches SET acknowledged=acknowledged+1
                WHERE digest=? AND stage='publishing' AND acknowledged<total""", (digest,))
            if updated.rowcount != 1:
                raise RuntimeError("CSV acknowledgement state failed")

    def complete(self, digest):
        with self.db:
            updated = self.db.execute("""UPDATE csv_batches SET stage='complete'
                WHERE digest=? AND stage='publishing' AND acknowledged=total""", (digest,))
            if updated.rowcount != 1:
                raise RuntimeError("CSV completion state failed")

    def failed(self, digest):
        with self.db:
            updated = self.db.execute("""UPDATE csv_batches SET stage='failed', uncertain_runs=uncertain_runs+1
                WHERE digest=? AND stage='publishing'""", (digest,))
            if updated.rowcount != 1:
                raise RuntimeError("CSV failure state failed")

    def close(self):
        self.db.close()


def publish_csv(raw, *, file_mtime, received_at, instance_id, host, state, producer, topic):
    """Validate all rows, then publish with durable acknowledgements; retries re-send from row one."""
    kwargs = dict(received_at=received_at, file_mtime=file_mtime, instance_id=instance_id, host=host)
    records = bounded_sources.csv_records(raw, **kwargs)
    digest = hashlib.sha256(raw).hexdigest()
    pinned_mtime = state.begin(digest, file_mtime.isoformat(), len(records))
    try:
        if pinned_mtime != file_mtime.isoformat():
            kwargs["file_mtime"] = datetime.fromisoformat(pinned_mtime)
            records = bounded_sources.csv_records(raw, **kwargs)
        for record in records:
            pipeline.send(producer, topic, record)
            state.acknowledged(digest)
        state.complete(digest)
    except Exception:
        state.failed(digest)
        raise
    return len(records)
