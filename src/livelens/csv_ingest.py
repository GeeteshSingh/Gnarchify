"""Bounded CSV batch metadata; publication is disabled without egress isolation."""

import fcntl
import os
import sqlite3

from livelens import bounded_sources

MAX_BATCHES = 1000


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
                self.db.execute("""CREATE TABLE IF NOT EXISTS csv_batches (
                    digest TEXT PRIMARY KEY, file_mtime TEXT NOT NULL, total INTEGER NOT NULL,
                    acknowledged INTEGER NOT NULL, stage TEXT NOT NULL, uncertain_runs INTEGER NOT NULL)""")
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

    def close(self):
        self._require_owner()
        try:
            self.db.close()
        finally:
            os.close(self.lock_fd)


def publish_csv(raw, *, file_mtime, received_at, instance_id, host, state, producer, topic):
    """Fail closed: broker metadata preflight cannot enforce producer destinations."""
    raise RuntimeError("CSV publication disabled: local-only transport is not enforced")
