"""Append-only classification overrides with a hash-chained audit trail.

An override changes the *reported* classification label for one source. It never opens, closes or
reconfigures a source connection, never touches broker offsets and never rewrites a record: the store
is a separate SQLite file that only ever receives INSERTs, enforced by triggers.

Every entry carries `prev_sha256` and `entry_sha256` over its own fields, so removing or editing an
entry in the middle of a history is detectable on read (`chain_valid`).
"""

import hashlib
import json
import os
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

from livelens import contract
from livelens.detect.workload import LABELS

MAX_ACTOR = 64
MAX_REASON = 500
MAX_ENTRIES_PER_SOURCE = 200
MAX_SOURCES = 8
CLEAR = None


class OverrideError(ValueError):
    """Bad request; the message is safe to return to the caller."""


class OverrideCapacityError(RuntimeError):
    """The append-only log is full for this source."""


def _now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _clean(value, limit, field):
    if not isinstance(value, str):
        raise OverrideError(f"{field} must be a string")
    text = value.strip()
    if not text:
        raise OverrideError(f"{field} is required")
    if len(text) > limit:
        raise OverrideError(f"{field} must be at most {limit} characters")
    if any(character < " " or character == "\x7f" for character in text):
        raise OverrideError(f"{field} must not contain control characters")
    return text


def validate(source, actor, reason, from_label, to_label):
    if not isinstance(source, str) or not source:
        raise OverrideError("source is required")
    if source not in contract.SUPPORTED_SOURCES:
        raise OverrideError("source must be one of " + ", ".join(contract.SUPPORTED_SOURCES))
    actor = _clean(actor, MAX_ACTOR, "actor")
    reason = _clean(reason, MAX_REASON, "reason")
    if from_label is not None and from_label not in LABELS:
        raise OverrideError("from_label must be one of " + ", ".join(LABELS))
    if to_label is not None and to_label not in LABELS:
        raise OverrideError("to_label must be one of " + ", ".join(LABELS) + " or null to clear")
    if from_label is not None and to_label is not None and from_label == to_label:
        raise OverrideError("from_label and to_label are identical; nothing to override")
    return actor, reason, from_label, to_label


def digest(entry):
    body = {key: entry[key] for key in
            ("id", "source", "actor", "reason", "from_label", "to_label", "recorded_at", "prev_sha256")}
    return hashlib.sha256(json.dumps(body, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


class OverrideLog:
    def __init__(self, path):
        parent = Path(path).resolve().parent
        parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        self.db = sqlite3.connect(path)
        os.chmod(path, 0o600)
        self.db.execute("PRAGMA synchronous=FULL")
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS classification_overrides (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                source TEXT NOT NULL,
                actor TEXT NOT NULL,
                reason TEXT NOT NULL,
                from_label TEXT,
                to_label TEXT,
                recorded_at TEXT NOT NULL,
                prev_sha256 TEXT NOT NULL,
                entry_sha256 TEXT NOT NULL
            );
            CREATE TRIGGER IF NOT EXISTS overrides_append_only_update
                BEFORE UPDATE ON classification_overrides
                BEGIN SELECT RAISE(ABORT, 'classification overrides are append-only'); END;
            CREATE TRIGGER IF NOT EXISTS overrides_append_only_delete
                BEFORE DELETE ON classification_overrides
                BEGIN SELECT RAISE(ABORT, 'classification overrides are append-only'); END;
            CREATE INDEX IF NOT EXISTS overrides_by_source ON classification_overrides(source, id DESC);
        """)
        self.db.commit()

    def close(self):
        self.db.close()

    def _entries(self, source):
        rows = self.db.execute("""SELECT id, source, actor, reason, from_label, to_label, recorded_at,
            prev_sha256, entry_sha256 FROM classification_overrides WHERE source=? ORDER BY id""",
                               (source,)).fetchall()
        return [dict(zip(("id", "source", "actor", "reason", "from_label", "to_label", "recorded_at",
                          "prev_sha256", "entry_sha256"), row)) for row in rows]

    def append(self, source, actor, reason, from_label, to_label):
        actor, reason, from_label, to_label = validate(source, actor, reason, from_label, to_label)
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            count, sources = self.db.execute(
                "SELECT count(*), count(DISTINCT source) FROM classification_overrides WHERE source=?",
                (source,)).fetchone()
            if count >= MAX_ENTRIES_PER_SOURCE:
                raise OverrideCapacityError("classification override log is full for this source")
            if count == 0:
                known = self.db.execute(
                    "SELECT count(DISTINCT source) FROM classification_overrides").fetchone()[0]
                if known >= MAX_SOURCES:
                    raise OverrideCapacityError("classification override log holds too many sources")
            previous = self.db.execute(
                "SELECT entry_sha256 FROM classification_overrides WHERE source=? ORDER BY id DESC LIMIT 1",
                (source,)).fetchone()
            next_id = self.db.execute(
                "SELECT coalesce(max(id), 0) + 1 FROM classification_overrides").fetchone()[0]
            entry = {"id": next_id, "source": source, "actor": actor, "reason": reason,
                     "from_label": from_label, "to_label": to_label, "recorded_at": _now(),
                     "prev_sha256": previous[0] if previous else "0" * 64}
            entry["entry_sha256"] = digest(entry)
            self.db.execute(
                """INSERT INTO classification_overrides
                (id, source, actor, reason, from_label, to_label, recorded_at, prev_sha256, entry_sha256)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (entry["id"], source, actor, reason, from_label, to_label, entry["recorded_at"],
                 entry["prev_sha256"], entry["entry_sha256"]))
        return entry

    def read(self, source):
        entries = self._entries(source)
        previous = "0" * 64
        valid = True
        for entry in entries:
            if entry["prev_sha256"] != previous or entry["entry_sha256"] != digest(entry):
                valid = False
            previous = entry["entry_sha256"]
        current = entries[-1] if entries else None
        return {
            "source": source,
            "current": None if current is None or current["to_label"] is None else {
                "label": current["to_label"], "actor": current["actor"], "reason": current["reason"],
                "recorded_at": current["recorded_at"], "from_label": current["from_label"],
                "entry_sha256": current["entry_sha256"]},
            "cleared_at": current["recorded_at"] if current is not None and current["to_label"] is None else None,
            "history": entries,
            "history_entries": len(entries),
            "capacity_per_source": MAX_ENTRIES_PER_SOURCE,
            "append_only": True,
            "chain_valid": valid,
            "scope": "reported label only; overrides never touch source connections, broker offsets or records",
        }

    def active(self, source):
        """Return (current, chain_valid) without recomputing anything the caller did not ask for."""
        state = self.read(source)
        return state["current"], state["chain_valid"]

    def effective_label(self, source):
        entries = self.db.execute(
            "SELECT to_label FROM classification_overrides WHERE source=? ORDER BY id DESC LIMIT 1",
            (source,)).fetchone()
        return entries[0] if entries else None


def open_log(env=None):
    env = os.environ if env is None else env
    path = env.get("LIVELENS_OVERRIDE_DB")
    if not path:
        return None
    return OverrideLog(path)
