"""Minimal durable, idempotent Wikimedia projection and minute counts."""

import hashlib
import json
import sqlite3
from datetime import datetime, timezone

from livelens import contract


class Silver:
    def __init__(self, path: str, max_events: int = 100_000):
        if max_events < 1:
            raise ValueError("max_events must be positive")
        self.max_events = max_events
        self.db = sqlite3.connect(path)
        self.db.execute("PRAGMA synchronous=FULL")
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS events (
                event_id TEXT PRIMARY KEY,
                entity_id TEXT NOT NULL,
                event_time TEXT NOT NULL,
                ingest_time TEXT NOT NULL,
                payload_sha256 TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS minute_counts (
                minute TEXT PRIMARY KEY,
                count INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS quarantine (
                topic TEXT NOT NULL,
                partition_id INTEGER NOT NULL,
                offset_id INTEGER NOT NULL,
                source TEXT NOT NULL,
                reason TEXT NOT NULL,
                digest TEXT NOT NULL,
                PRIMARY KEY (topic, partition_id, offset_id)
            );
        """)
        columns = {row[1] for row in self.db.execute("PRAGMA table_info(events)")}
        if "semantic_sha256" not in columns:
            self.db.execute("ALTER TABLE events ADD COLUMN semantic_sha256 TEXT")
            self.db.commit()

    def close(self):
        self.db.close()

    def apply(self, record: dict) -> bool:
        """Persist a valid observation and its aggregate atomically; return false for a duplicate."""
        findings = contract.validate_record(record)
        if findings:
            raise ValueError(findings[0]["code"])
        if record["source_id"] != contract.WIKIMEDIA:
            raise ValueError("unsupported source")
        if record["source_schema"] not in ("/mediawiki/recentchange/1.0.0", "/mediawiki/recentchange/1.0.1"):
            raise ValueError("Q_SOURCE_SCHEMA_UNKNOWN")
        if record["event_time_basis"] != "source_declared":
            raise ValueError("unsupported event time basis")
        event_time = datetime.fromisoformat(record["event_time"].replace("Z", "+00:00"))
        minute = event_time.astimezone(timezone.utc).replace(second=0, microsecond=0).isoformat().replace("+00:00", "Z")
        event = json.loads(contract.decode_payload(record["payload"]))
        meta = event.get("meta")
        if isinstance(meta, dict):
            for field in ("offset", "partition", "topic"):
                meta.pop(field, None)
        semantic_sha256 = hashlib.sha256(contract.canonical_json(event)).hexdigest()
        with self.db:
            existing = self.db.execute(
                "SELECT entity_id, event_time, semantic_sha256 FROM events WHERE event_id = ?", (record["event_id"],)
            ).fetchone()
            if existing:
                if existing != (record["entity_id"], record["event_time"], semantic_sha256):
                    raise ValueError("Q_EVENT_ID_MISMATCH")
                return False
            if self.db.execute("SELECT count(*) FROM events").fetchone()[0] >= self.max_events:
                raise RuntimeError("Silver capacity reached; offset not committed")
            self.db.execute(
                "INSERT INTO events (event_id, entity_id, event_time, ingest_time, payload_sha256, semantic_sha256) VALUES (?, ?, ?, ?, ?, ?)",
                (record["event_id"], record["entity_id"], record["event_time"],
                 record["ingest_time"], record["payload"]["sha256"], semantic_sha256),
            )
            self.db.execute(
                "INSERT INTO minute_counts VALUES (?, 1) "
                "ON CONFLICT(minute) DO UPDATE SET count = count + 1", (minute,)
            )
        return True

    def counts(self):
        return self.db.execute("SELECT minute, count FROM minute_counts ORDER BY minute").fetchall()

    def quarantine(self, topic, partition, offset, reason, digest):
        with self.db:
            exists = self.db.execute(
                "SELECT 1 FROM quarantine WHERE topic=? AND partition_id=? AND offset_id=?",
                (topic, partition, offset),
            ).fetchone()
            if not exists and self.db.execute("SELECT count(*) FROM quarantine").fetchone()[0] >= self.max_events:
                raise RuntimeError("quarantine capacity reached; offset not committed")
            self.db.execute(
                "INSERT OR IGNORE INTO quarantine VALUES (?, ?, ?, ?, ?, ?)",
                (topic, partition, offset, contract.WIKIMEDIA, reason, digest),
            )
