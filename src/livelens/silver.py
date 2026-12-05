"""Minimal durable, idempotent Wikimedia projection and minute counts."""

import sqlite3
from datetime import datetime, timezone

from livelens import contract


class Silver:
    def __init__(self, path: str):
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
        """)

    def close(self):
        self.db.close()

    def apply(self, record: dict) -> bool:
        """Persist a valid observation and its aggregate atomically; return false for a duplicate."""
        findings = contract.validate_record(record)
        if findings:
            raise ValueError(findings[0]["code"])
        if record["source_id"] != contract.WIKIMEDIA:
            raise ValueError("unsupported source")
        if record["event_time_basis"] != "source_declared":
            raise ValueError("unsupported event time basis")
        event_time = datetime.fromisoformat(record["event_time"].replace("Z", "+00:00"))
        minute = event_time.astimezone(timezone.utc).replace(second=0, microsecond=0).isoformat().replace("+00:00", "Z")
        with self.db:
            existing = self.db.execute(
                "SELECT payload_sha256 FROM events WHERE event_id = ?", (record["event_id"],)
            ).fetchone()
            if existing:
                if existing[0] != record["payload"]["sha256"]:
                    raise ValueError("Q_EVENT_ID_MISMATCH")
                return False
            self.db.execute(
                "INSERT INTO events VALUES (?, ?, ?, ?, ?)",
                (record["event_id"], record["entity_id"], record["event_time"],
                 record["ingest_time"], record["payload"]["sha256"]),
            )
            self.db.execute(
                "INSERT INTO minute_counts VALUES (?, 1) "
                "ON CONFLICT(minute) DO UPDATE SET count = count + 1", (minute,)
            )
        return True

    def counts(self):
        return self.db.execute("SELECT minute, count FROM minute_counts ORDER BY minute").fetchall()
