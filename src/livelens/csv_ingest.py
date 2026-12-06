"""CSV spool and publisher.

Trust boundary: the untrusted part is file *content*. Broker endpoints are operator
configuration (compose/environment) and are never derived from, or influenced by, input.
A CSV file is read once under bounds, strictly validated, and written to an immutable,
digest-named spool file. Only the publisher reads the spool; it re-validates the bytes and
re-derives deterministic envelopes before publishing.
"""

import fcntl
import hashlib
import os
import sqlite3
import stat
from datetime import datetime, timezone
from pathlib import Path

from livelens import bounded_sources, pipeline

MAX_BATCHES = 1000
MAX_SPOOL_FILES = MAX_BATCHES
REASONS = ("Q_PAYLOAD_TOO_LARGE", "Q_ENCODING_INVALID", "Q_SCHEMA_INVALID", "Q_FIELD_TOO_LARGE",
           "Q_FIELD_TYPE", "Q_EVENT_TIME_INVALID", "Q_SOURCE_SCHEMA_UNKNOWN")


class CsvState:
    def __init__(self, path):
        self.owner_pid = os.getpid()
        self.active_digest = None
        lock_dir = os.path.expanduser("~/.capy/work")
        self.lock_fd = os.open(lock_dir, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC)
        try:
            fcntl.flock(self.lock_fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            self.db = sqlite3.connect(path)
            try:
                self.db.execute("PRAGMA synchronous=FULL")
                self.db.executescript("""
                    CREATE TABLE IF NOT EXISTS csv_batches (
                        digest TEXT PRIMARY KEY, file_mtime TEXT NOT NULL, total INTEGER NOT NULL,
                        acknowledged INTEGER NOT NULL, stage TEXT NOT NULL, uncertain_runs INTEGER NOT NULL);
                    CREATE TABLE IF NOT EXISTS csv_rejects (
                        reason TEXT PRIMARY KEY, count INTEGER NOT NULL);
                """)
                self.db.commit()
            except BaseException:
                self.db.close()
                raise
        except BaseException:
            os.close(self.lock_fd)
            raise

    def _require_owner(self):
        if os.getpid() != self.owner_pid:
            raise RuntimeError("CSV batch state cannot be used after fork")

    def begin(self, digest, file_mtime, total):
        self._require_owner()
        if self.active_digest is not None:
            raise RuntimeError("CSV batch owner already active")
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
                self.active_digest = digest
                return file_mtime
            if row[1] != total:
                raise ValueError("CSV batch identity conflict")
            self.db.execute("""UPDATE csv_batches SET
                uncertain_runs=uncertain_runs+CASE WHEN stage='publishing' THEN 1 ELSE 0 END,
                acknowledged=0, stage='publishing' WHERE digest=?""", (digest,))
            self.active_digest = digest
            return row[0]

    def batch(self, digest):
        self._require_owner()
        return self.db.execute("SELECT file_mtime, total, acknowledged, stage FROM csv_batches WHERE digest=?",
                               (digest,)).fetchone()

    def acknowledged(self, digest):
        self._require_owner()
        if digest != self.active_digest:
            raise RuntimeError("CSV batch is not owned by this state")
        with self.db:
            updated = self.db.execute("""UPDATE csv_batches SET acknowledged=acknowledged+1
                WHERE digest=? AND stage='publishing' AND acknowledged<total""", (digest,))
            if updated.rowcount != 1:
                raise RuntimeError("CSV acknowledgement state failed")

    def complete(self, digest):
        self._require_owner()
        if digest != self.active_digest:
            raise RuntimeError("CSV batch is not owned by this state")
        with self.db:
            updated = self.db.execute("""UPDATE csv_batches SET stage='complete'
                WHERE digest=? AND stage='publishing' AND acknowledged=total""", (digest,))
            if updated.rowcount != 1:
                raise RuntimeError("CSV completion state failed")
        self.active_digest = None

    def failed(self, digest):
        self._require_owner()
        if digest != self.active_digest:
            raise RuntimeError("CSV batch is not owned by this state")
        with self.db:
            updated = self.db.execute("""UPDATE csv_batches SET stage='failed', uncertain_runs=uncertain_runs+1
                WHERE digest=? AND stage='publishing'""", (digest,))
            if updated.rowcount != 1:
                raise RuntimeError("CSV failure state failed")
        self.active_digest = None

    def reject(self, reason):
        self._require_owner()
        if reason not in REASONS:
            reason = "Q_SCHEMA_INVALID"
        with self.db:
            self.db.execute("""INSERT INTO csv_rejects VALUES (?, 1)
                ON CONFLICT(reason) DO UPDATE SET count=count+1""", (reason,))

    def rejects(self):
        return dict(self.db.execute("SELECT reason, count FROM csv_rejects ORDER BY reason"))

    def close(self):
        self._require_owner()
        try:
            self.db.close()
        finally:
            os.close(self.lock_fd)


def _digest(raw):
    return hashlib.sha256(raw).hexdigest()


def _spool_path(spool_dir, digest):
    if len(digest) != 64 or any(c not in "0123456789abcdef" for c in digest):
        raise ValueError("invalid spool digest")
    return Path(spool_dir) / f"{digest}.csv"


def write_spool(spool_dir, digest, raw):
    """Immutable digest-named spool file; an existing file must already match byte-for-byte."""
    spool_dir = Path(spool_dir)
    spool_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
    if len(list(spool_dir.iterdir())) >= MAX_SPOOL_FILES and not (spool_dir / f"{digest}.csv").exists():
        raise RuntimeError("CSV spool capacity reached")
    path = _spool_path(spool_dir, digest)
    try:
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW | os.O_CLOEXEC, 0o600)
    except FileExistsError:
        if read_spool(spool_dir, digest) != raw:
            raise RuntimeError("CSV spool integrity mismatch") from None
        return path
    try:
        os.write(fd, raw)
        os.fsync(fd)
    finally:
        os.close(fd)
    return path


def read_spool(spool_dir, digest):
    path = _spool_path(spool_dir, digest)
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC)
    try:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode):
            raise ValueError("CSV spool entry is not a regular file")
        if info.st_size > bounded_sources.MAX_DOCUMENT:
            raise ValueError("Q_PAYLOAD_TOO_LARGE")
        chunks, total = [], 0
        while True:
            chunk = os.read(fd, 65536)
            if not chunk:
                break
            total += len(chunk)
            if total > bounded_sources.MAX_DOCUMENT:
                raise ValueError("Q_PAYLOAD_TOO_LARGE")
            chunks.append(chunk)
    finally:
        os.close(fd)
    raw = b"".join(chunks)
    if _digest(raw) != digest:
        raise RuntimeError("CSV spool integrity mismatch")
    return raw


def spool_csv(raw, *, state, spool_dir, received_at, file_mtime, instance_id, host, content_type="text/csv"):
    """Validate the whole file, then persist it under its digest. Returns (digest, row count)."""
    options = dict(received_at=received_at, file_mtime=file_mtime, instance_id=instance_id,
                   host=host, content_type=content_type)
    records = bounded_sources.csv_records(raw, **options)
    digest = _digest(raw)
    pinned = state.begin(digest, file_mtime.isoformat(), len(records))
    if pinned != file_mtime.isoformat():
        options["file_mtime"] = datetime.fromisoformat(pinned)
        records = bounded_sources.csv_records(raw, **options)
    write_spool(spool_dir, digest, raw)
    return digest, len(records)


def publish_spool(digest, *, state, spool_dir, producer, topic, received_at, instance_id, host):
    """Publish only spool bytes; acknowledge each row durably before the next send."""
    row = state.batch(digest)
    if row is None or state.active_digest != digest:
        raise RuntimeError("CSV batch is not owned by this state")
    pinned_mtime, total, _, _ = row
    raw = read_spool(spool_dir, digest)
    records = bounded_sources.csv_records(raw, received_at=received_at,
                                          file_mtime=datetime.fromisoformat(pinned_mtime),
                                          instance_id=instance_id, host=host)
    if len(records) != total:
        raise RuntimeError("CSV spool row count changed")
    try:
        for record in records:
            pipeline.send(producer, topic, record, from_spool=True)
            state.acknowledged(digest)
        state.complete(digest)
    except Exception:
        state.failed(digest)
        raise
    return total


def publish_csv(raw, *, state, spool_dir, received_at, file_mtime, instance_id, host, producer, topic,
                content_type="text/csv"):
    digest, _ = spool_csv(raw, state=state, spool_dir=spool_dir, received_at=received_at,
                          file_mtime=file_mtime, instance_id=instance_id, host=host,
                          content_type=content_type)
    return publish_spool(digest, state=state, spool_dir=spool_dir, producer=producer, topic=topic,
                         received_at=received_at, instance_id=instance_id, host=host)


__all__ = ["CsvState", "spool_csv", "publish_spool", "publish_csv", "write_spool", "read_spool",
           "MAX_BATCHES", "MAX_SPOOL_FILES", "REASONS"]
