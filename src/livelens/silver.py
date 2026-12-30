"""Minimal durable, idempotent Wikimedia projection and minute counts."""

import hashlib
import json
import sqlite3
from datetime import datetime, timezone

from livelens import bounded_sources, contract, fields


class Silver:
    def __init__(self, path: str, max_events: int = 100_000):
        if max_events < 1:
            raise ValueError("max_events must be positive")
        self.max_events = max_events
        self.db = sqlite3.connect(path, timeout=15)
        self.db.execute("PRAGMA busy_timeout=15000")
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
            CREATE TABLE IF NOT EXISTS source_counts (
                source TEXT NOT NULL,
                minute TEXT NOT NULL,
                count INTEGER NOT NULL,
                PRIMARY KEY(source, minute)
            );
            CREATE TABLE IF NOT EXISTS usgs_latest (
                entity_id TEXT PRIMARY KEY,
                updated INTEGER NOT NULL,
                event_id TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS consumer_health (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                consecutive_retriable INTEGER NOT NULL,
                total_retriable INTEGER NOT NULL,
                last_retriable_code INTEGER,
                last_retriable_at TEXT,
                last_message_at TEXT,
                last_heartbeat_at TEXT
            );
            CREATE TABLE IF NOT EXISTS event_display (
                event_id TEXT PRIMARY KEY,
                source_id TEXT NOT NULL,
                display_json TEXT NOT NULL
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
        if "source_id" not in columns:
            self.db.execute("ALTER TABLE events ADD COLUMN source_id TEXT NOT NULL DEFAULT 'wikimedia.recentchange'")
            self.db.commit()
        self.db.execute("""CREATE INDEX IF NOT EXISTS events_source_ingest
            ON events(source_id, julianday(ingest_time) DESC, event_id DESC)""")
        self.db.commit()

    def close(self):
        self.db.close()

    def consumer_heartbeat(self):
        """Liveness of the consumer loop itself: written on every poll, message or not."""
        now = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
        with self.db:
            self.db.execute("""INSERT INTO consumer_health VALUES (1, 0, 0, NULL, NULL, NULL, ?)
                ON CONFLICT(id) DO UPDATE SET last_heartbeat_at=excluded.last_heartbeat_at""", (now,))

    def consumer_retriable_error(self, code):
        """Count a retriable broker error so a stuck consumer cannot keep reporting ok."""
        now = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
        with self.db:
            self.db.execute("""INSERT INTO consumer_health VALUES (1, 1, 1, ?, ?, NULL, ?)
                ON CONFLICT(id) DO UPDATE SET
                    consecutive_retriable=consecutive_retriable+1, total_retriable=total_retriable+1,
                    last_retriable_code=excluded.last_retriable_code,
                    last_retriable_at=excluded.last_retriable_at""",
                            (int(code), now, now))

    def consumer_progress(self):
        """Record that a message was consumed and committed, clearing the consecutive count."""
        now = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
        with self.db:
            self.db.execute("""INSERT INTO consumer_health VALUES (1, 0, 0, NULL, NULL, ?, ?)
                ON CONFLICT(id) DO UPDATE SET consecutive_retriable=0, last_message_at=excluded.last_message_at,
                    last_heartbeat_at=excluded.last_heartbeat_at""",
                            (now, now))

    def consumer_health(self):
        row = self.db.execute("""SELECT consecutive_retriable, total_retriable, last_retriable_code,
            last_retriable_at, last_message_at, last_heartbeat_at FROM consumer_health WHERE id=1""").fetchone()
        if row is None:
            return None
        return dict(zip(("consecutive_retriable", "total_retriable", "last_retriable_code",
                         "last_retriable_at", "last_message_at", "last_heartbeat_at"), row))

    def apply(self, record: dict) -> bool:
        """Persist a valid observation and its aggregate atomically; return false for a duplicate."""
        findings = contract.validate_record(record)
        if findings:
            raise ValueError(findings[0]["code"])
        source = record["source_id"]
        if source not in contract.SUPPORTED_SOURCES:
            raise ValueError("unsupported source")
        if source == contract.WIKIMEDIA and record["source_schema"] not in ("/mediawiki/recentchange/1.0.0", "/mediawiki/recentchange/1.0.1"):
            raise ValueError("Q_SOURCE_SCHEMA_UNKNOWN")
        if source != contract.UPLOAD_CSV and record["event_time_basis"] != "source_declared":
            raise ValueError("unsupported event time basis")
        if source == contract.UPLOAD_CSV and record["event_time_basis"] not in ("source_declared", "file_mtime"):
            raise ValueError("unsupported event time basis")
        event_time = datetime.fromisoformat(record["event_time"].replace("Z", "+00:00"))
        minute = event_time.astimezone(timezone.utc).replace(second=0, microsecond=0).isoformat().replace("+00:00", "Z")
        raw = contract.decode_payload(record["payload"])
        updated = None
        display = {}
        if source == contract.UPLOAD_CSV:
            semantic_sha256 = hashlib.sha256(raw).hexdigest()
            display = fields.extract(source, raw=raw,
                                     cursor=(record.get("producer") or {}).get("cursor"))
        else:
            event = bounded_sources.decode_usgs_feature(raw) if source == contract.USGS else json.loads(raw)
            display = fields.extract(source, event=event)
            if source == contract.WIKIMEDIA:
                meta = event.get("meta")
                if isinstance(meta, dict):
                    for field in ("offset", "partition", "topic"):
                        meta.pop(field, None)
                semantic_sha256 = hashlib.sha256(contract.canonical_json(event)).hexdigest()
            else:
                source_time = datetime.fromisoformat(bounded_sources.usgs_feature_time(event).replace("Z", "+00:00"))
                if event_time != source_time:
                    raise ValueError("Q_EVENT_TIME_INVALID")
                updated = event["properties"]["updated"]
                if isinstance(updated, bool) or not isinstance(updated, int):
                    raise ValueError("Q_SOURCE_SCHEMA_UNKNOWN")
                semantic_sha256 = contract.observation_digest(event)
        with self.db:
            existing = self.db.execute(
                "SELECT entity_id, event_time, semantic_sha256, source_id FROM events WHERE event_id = ?", (record["event_id"],)
            ).fetchone()
            if existing:
                if existing != (record["entity_id"], record["event_time"], semantic_sha256, source):
                    raise ValueError("Q_EVENT_ID_MISMATCH")
                return False
            if self.db.execute("SELECT count(*) FROM events").fetchone()[0] >= self.max_events:
                raise RuntimeError("Silver capacity reached; offset not committed")
            self.db.execute(
                "INSERT INTO events (event_id, entity_id, event_time, ingest_time, payload_sha256, semantic_sha256, source_id) VALUES (?, ?, ?, ?, ?, ?, ?)",
                (record["event_id"], record["entity_id"], record["event_time"],
                 record["ingest_time"], record["payload"]["sha256"], semantic_sha256, source),
            )
            if display:
                self.db.execute(
                    "INSERT OR REPLACE INTO event_display (event_id, source_id, display_json) VALUES (?, ?, ?)",
                    (record["event_id"], source,
                     json.dumps(display, ensure_ascii=False, separators=(",", ":"))))
            if record["event_time_basis"] == "source_declared":
                if source == contract.WIKIMEDIA:
                    self.db.execute("INSERT INTO minute_counts VALUES (?, 1) "
                                    "ON CONFLICT(minute) DO UPDATE SET count = count + 1", (minute,))
                else:
                    self.db.execute("INSERT INTO source_counts VALUES (?, ?, 1) "
                                    "ON CONFLICT(source, minute) DO UPDATE SET count = count + 1", (source, minute))
            if source == contract.USGS:
                self.db.execute("""INSERT INTO usgs_latest VALUES (?, ?, ?)
                    ON CONFLICT(entity_id) DO UPDATE SET updated=excluded.updated, event_id=excluded.event_id
                    WHERE excluded.updated > usgs_latest.updated OR
                    (excluded.updated = usgs_latest.updated AND excluded.event_id > usgs_latest.event_id)""",
                    (record["entity_id"], updated, record["event_id"]))
        return True

    def counts(self):
        return self.db.execute("SELECT minute, count FROM minute_counts ORDER BY minute").fetchall()

    def quarantine(self, topic, partition, offset, reason, digest, source=contract.WIKIMEDIA):
        with self.db:
            exists = self.db.execute(
                "SELECT 1 FROM quarantine WHERE topic=? AND partition_id=? AND offset_id=?",
                (topic, partition, offset),
            ).fetchone()
            if not exists and self.db.execute("SELECT count(*) FROM quarantine").fetchone()[0] >= self.max_events:
                raise RuntimeError("quarantine capacity reached; offset not committed")
            self.db.execute(
                "INSERT OR IGNORE INTO quarantine VALUES (?, ?, ?, ?, ?, ?)",
                (topic, partition, offset, source, reason, digest),
            )
