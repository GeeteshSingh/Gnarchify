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
import re
import sqlite3
import stat
from datetime import datetime, timezone
from pathlib import Path

from livelens import bounded_sources, pipeline

MAX_BATCHES = 1000
PUBLISH_STALE_SECONDS = 900
MAX_SPOOL_FILES = MAX_BATCHES
DEFAULT_ROOT = "~/.capy/work/livelens-local"
PROJECT_RE = re.compile(r"[a-z0-9][a-z0-9_-]{0,30}")
REASONS = ("Q_PAYLOAD_TOO_LARGE", "Q_ENCODING_INVALID", "Q_SCHEMA_INVALID", "Q_FIELD_TOO_LARGE",
           "Q_FIELD_TYPE", "Q_EVENT_TIME_INVALID", "Q_SOURCE_SCHEMA_UNKNOWN")


def _ensure_reason_columns(db):
    columns = {row[1] for row in db.execute("PRAGMA table_info(csv_batches)")}
    if "stage_at" not in columns:
        db.execute("ALTER TABLE csv_batches ADD COLUMN stage_at TEXT")
    if "last_reason" not in columns:
        db.execute("ALTER TABLE csv_batches ADD COLUMN last_reason TEXT")


def _now_iso():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _age_seconds(started_at, now=None):
    if not started_at:
        return None
    reference = now or datetime.now(timezone.utc)
    try:
        started = datetime.fromisoformat(started_at.replace("Z", "+00:00"))
    except (TypeError, ValueError):
        return None
    return max(0, int((reference - started).total_seconds()))


def publish_batches(path, now=None, threshold=PUBLISH_STALE_SECONDS):
    """Read-only publish-batch report, newest first. A batch past ``threshold`` is stalled."""
    if not path or not os.path.isfile(path):
        return []
    try:
        with sqlite3.connect(f"{Path(path).resolve().as_uri()}?mode=ro", uri=True) as db:
            columns = {row[1] for row in db.execute("PRAGMA table_info(csv_batches)")}
            stage_at = "stage_at" if "stage_at" in columns else "NULL"
            last_reason = "last_reason" if "last_reason" in columns else "NULL"
            rows = db.execute(f"""SELECT digest, file_mtime, total, acknowledged, stage,
                uncertain_runs, {stage_at}, {last_reason} FROM csv_batches
                WHERE stage IN ('publishing', 'failed') ORDER BY {stage_at} DESC""").fetchall()
    except sqlite3.Error:
        return []
    batches = []
    reference = now or datetime.now(timezone.utc)
    for digest, file_mtime, total, acknowledged, stage, uncertain, stage_at, reason in rows:
        age = _age_seconds(stage_at, reference)
        batches.append({"digest": digest, "file_mtime": file_mtime, "total": total,
                        "acknowledged": acknowledged, "stage": stage, "uncertain_runs": uncertain,
                        "started_at": stage_at, "stuck_seconds": age,
                        "reason": reason,
                        "stalled": stage == "publishing" and (age is None or age >= threshold)})
    return batches


def reap_stalled_publish(path, threshold=PUBLISH_STALE_SECONDS, now=None):
    """Mark publishes stuck past the threshold failed with a reason. Never deletes data."""
    if not path or not os.path.isfile(path):
        return 0
    reference = now or datetime.now(timezone.utc)
    reason = f"publish stalled for more than {threshold} s (or has no start time); marked failed"
    stale = [batch for batch in publish_batches(path, reference, threshold) if batch["stalled"]]
    if not stale:
        return 0
    with sqlite3.connect(path) as db:
        _ensure_reason_columns(db)
        with db:
            for batch in stale:
                db.execute("UPDATE csv_batches SET stage='failed', uncertain_runs=uncertain_runs+1, "
                           "last_reason=? WHERE digest=? AND stage='publishing'",
                           (reason, batch["digest"]))
    return len(stale)


def mark_publish(path, digest, action):
    """Operator recovery for one batch: 'abandon' clears it, 'retry' reopens it for a worker."""
    if len(digest) != 64 or any(c not in "0123456789abcdef" for c in digest):
        raise ValueError("invalid file digest")
    if action not in ("abandon", "retry"):
        raise ValueError("invalid publish action")
    with sqlite3.connect(path) as db:
        _ensure_reason_columns(db)
        with db:
            if action == "abandon":
                row = db.execute("UPDATE csv_batches SET stage='abandoned', uncertain_runs=0, last_reason=? "
                                 "WHERE digest=? AND stage IN ('publishing', 'failed')",
                                 ("abandoned by an operator; ingested records are retained", digest))
            else:
                row = db.execute("UPDATE csv_batches SET stage='publishing', acknowledged=0, "
                                 "stage_at=?, last_reason=NULL "
                                 "WHERE digest=? AND stage IN ('publishing', 'failed')",
                                 (_now_iso(), digest))
            return row.rowcount == 1


class CsvState:
    def __init__(self, path):
        self.owner_pid = os.getpid()
        self.active_digest = None
        state_dir = Path(path).resolve().parent
        state_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
        # The advisory lock guards this batch state, so it lives in the state's own directory: a
        # caller-supplied path works on any host, and no home-directory convention is assumed.
        self.lock_fd = os.open(state_dir, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC)
        try:
            fcntl.flock(self.lock_fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            self.db = sqlite3.connect(path)
            os.chmod(path, 0o600)
            try:
                self.db.execute("PRAGMA synchronous=FULL")
                self.db.executescript("""
                    CREATE TABLE IF NOT EXISTS csv_batches (
                        digest TEXT PRIMARY KEY, file_mtime TEXT NOT NULL, total INTEGER NOT NULL,
                        acknowledged INTEGER NOT NULL, stage TEXT NOT NULL, uncertain_runs INTEGER NOT NULL,
                        stage_at TEXT, last_reason TEXT);
                    CREATE TABLE IF NOT EXISTS csv_rejects (
                        reason TEXT PRIMARY KEY, count INTEGER NOT NULL);
                """)
                self._migrate()
                self.db.commit()
            except BaseException:
                self.db.close()
                raise
        except BaseException:
            os.close(self.lock_fd)
            raise

    def _migrate(self):
        columns = {row[1] for row in self.db.execute("PRAGMA table_info(csv_batches)")}
        if "stage_at" not in columns:
            self.db.execute("ALTER TABLE csv_batches ADD COLUMN stage_at TEXT")
        if "last_reason" not in columns:
            self.db.execute("ALTER TABLE csv_batches ADD COLUMN last_reason TEXT")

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
                self.db.execute("INSERT INTO csv_batches(digest, file_mtime, total, acknowledged, stage, "
                                "uncertain_runs, stage_at) VALUES (?, ?, ?, 0, 'publishing', 0, ?)",
                                (digest, file_mtime, total, _now_iso()))
                self.active_digest = digest
                return file_mtime
            if row[1] != total:
                raise ValueError("CSV batch identity conflict")
            self.db.execute("""UPDATE csv_batches SET
                uncertain_runs=uncertain_runs+CASE WHEN stage='publishing' THEN 1 ELSE 0 END,
                acknowledged=0, stage='publishing', stage_at=?, last_reason=NULL WHERE digest=?""",
                            (_now_iso(), digest))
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


def _local_root(env):
    if env.get("LIVELENS_LOCAL_ROOT"):
        root = Path(os.path.expanduser(env["LIVELENS_LOCAL_ROOT"]))
    else:
        project = env.get("LIVELENS_PROJECT", "livelens-local")
        if not PROJECT_RE.fullmatch(project):
            raise ValueError("LIVELENS_PROJECT must match ^[a-z0-9][a-z0-9_-]{0,30}$")
        root = Path(os.path.expanduser(DEFAULT_ROOT)) / project
    if not root.is_absolute():
        raise ValueError("LIVELENS_LOCAL_ROOT must be absolute")
    if root == Path("/") or root == Path.home():
        raise ValueError("LIVELENS_LOCAL_ROOT must be a dedicated directory")
    return root


def _repository_of(path):
    for candidate in (path, *path.parents):
        if (candidate / ".git").exists():
            return candidate
    return None


def resolve_paths(state_arg=None, spool_arg=None, env=None):
    """Absolute CSV state and spool paths that never land in a bare cwd or a repository.

    Defaults live under LIVELENS_LOCAL_ROOT; explicit paths must still be absolute and outside
    the working directory and any git work tree, so a default run cannot dirty the checkout.
    """
    env = os.environ if env is None else env
    root = _local_root(env)
    if state_arg is None and env.get("LIVELENS_CSV_STATE_DB"):
        state_arg = env["LIVELENS_CSV_STATE_DB"]
    chosen = {"state": root / "csv-state.sqlite3" if state_arg is None else Path(state_arg),
              "spool": root / "csv-spool" if spool_arg is None else Path(spool_arg)}
    cwd = Path.cwd().resolve()
    resolved = {}
    for name, path in chosen.items():
        path = Path(os.path.expanduser(str(path)))
        if not path.is_absolute():
            raise ValueError(f"CSV {name} path must be absolute")
        path = Path(os.path.abspath(path))
        if path == cwd or cwd in path.parents:
            raise ValueError(f"CSV {name} path must not be inside the working directory")
        if _repository_of(path if path.exists() else path.parent) is not None:
            raise ValueError(f"CSV {name} path must not be inside a git repository")
        resolved[name] = path
    return resolved["state"], resolved["spool"]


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
