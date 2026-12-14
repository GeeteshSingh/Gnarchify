#!/usr/bin/env python3
"""Seed the live control plane for the workspace harness.

`mode` decides the home variant by writing the real stores the API reads:
  idle     no sources, no processed records
  active   one running source, processed records and two quarantined rows
  failure  one failed source carrying a real last_error, same processed records

The evidence screens read the same stores, so their numbers equal the API's.
"""

import argparse
import json
import os
import sqlite3
import sys
from datetime import datetime, timezone

PROJECTION_SCHEMA = """
CREATE TABLE IF NOT EXISTS events (event_id TEXT PRIMARY KEY, entity_id TEXT NOT NULL, event_time TEXT NOT NULL, ingest_time TEXT NOT NULL, payload_sha256 TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS minute_counts (minute TEXT PRIMARY KEY, count INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS source_counts (source TEXT NOT NULL, minute TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY(source, minute));
CREATE TABLE IF NOT EXISTS consumer_health (id INTEGER PRIMARY KEY CHECK (id = 1), consecutive_retriable INTEGER NOT NULL, total_retriable INTEGER NOT NULL, last_retriable_code INTEGER, last_retriable_at TEXT, last_message_at TEXT, last_heartbeat_at TEXT);
CREATE TABLE IF NOT EXISTS quarantine (topic TEXT NOT NULL, partition_id INTEGER NOT NULL, offset_id INTEGER NOT NULL, source TEXT NOT NULL, reason TEXT NOT NULL, digest TEXT NOT NULL, PRIMARY KEY (topic, partition_id, offset_id));
"""
SOURCES_SCHEMA = """
CREATE TABLE IF NOT EXISTS sources (id TEXT PRIMARY KEY, kind TEXT NOT NULL, config TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS source_stats (id TEXT PRIMARY KEY, state TEXT NOT NULL DEFAULT 'inactive', last_error TEXT, records_ingested INTEGER NOT NULL DEFAULT 0, last_event_at TEXT, pid INTEGER, started_at TEXT, updated_at TEXT);
"""
STAMP = "2026-12-14T08:00:00.000Z"


def seed_projection(path, populate):
    conn = sqlite3.connect(path)
    conn.executescript(PROJECTION_SCHEMA)
    for table in ("events", "minute_counts", "source_counts", "consumer_health", "quarantine"):
        conn.execute(f"DELETE FROM {table}")
    if populate:
        for index in range(3):
            conn.execute("INSERT INTO events VALUES (?,?,?,?,?)", (
                f"evt-{index}", f"entity-{index}", f"2026-12-14T08:0{index}:00.000Z",
                f"2026-12-14T08:0{index}:05.000Z", f"sha-{index}"))
        for index in range(3):
            minute = f"2026-12-14T08:0{index}:00Z"
            conn.execute("INSERT INTO minute_counts VALUES (?,?)", (minute, 10 * (index + 1)))
            conn.execute("INSERT INTO source_counts VALUES (?,?,?)", ("wikimedia.recentchange", minute, 10 * (index + 1)))
        conn.execute("INSERT INTO consumer_health VALUES (?,?,?,?,?,?,?)",
                     (1, 0, 4, None, None, "2026-12-14T08:04:00.000Z", "2026-12-14T08:05:00.000Z"))
        conn.execute("INSERT INTO quarantine VALUES ('livelens.bronze.raw.v1',0,101,'wikimedia.recentchange','schema_mismatch','digest-a')")
        conn.execute("INSERT INTO quarantine VALUES ('livelens.bronze.raw.v1',1,202,'upload.csv','csv_injection_guard','digest-b')")
    conn.commit()
    conn.close()


def seed_sources(path, mode):
    conn = sqlite3.connect(path)
    conn.executescript(SOURCES_SCHEMA)
    conn.execute("DELETE FROM sources")
    conn.execute("DELETE FROM source_stats")
    if mode == "active":
        config = json.dumps({"endpoint": "https://stream.wikimedia.org/v2/stream/recentchange", "user_agent": "LiveLens harness"}, sort_keys=True, separators=(",", ":"))
        conn.execute("INSERT INTO sources VALUES (?,?,?,1,?,?)", ("wikimedia-harness", "wikimedia.recentchange", config, STAMP, STAMP))
        conn.execute("INSERT INTO source_stats VALUES (?,?,?,?,?,?,?,?)", (
            "wikimedia-harness", "running", None, 128, "2026-12-14T08:03:00.000Z", None, STAMP, STAMP))
    elif mode == "failure":
        config = json.dumps({"endpoint": "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_hour.geojson", "poll_interval_seconds": 60}, sort_keys=True, separators=(",", ":"))
        conn.execute("INSERT INTO sources VALUES (?,?,?,1,?,?)", ("usgs-harness", "usgs.earthquake.summary", config, STAMP, STAMP))
        conn.execute("INSERT INTO source_stats VALUES (?,?,?,?,?,?,?,?)", (
            "usgs-harness", "failed", "upstream returned HTTP 503 after 3 attempts", 0, None, None, STAMP, STAMP))
    conn.commit()
    conn.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--projection", required=True)
    parser.add_argument("--sources", required=True)
    parser.add_argument("--mode", choices=["idle", "active", "failure"], required=True)
    args = parser.parse_args()
    for path in (args.projection, args.sources):
        parent = os.path.dirname(path)
        if parent:
            os.makedirs(parent, exist_ok=True)
    seed_projection(args.projection, args.mode != "idle")
    seed_sources(args.sources, args.mode)
    print(json.dumps({"mode": args.mode, "projection": args.projection, "sources": args.sources}))


if __name__ == "__main__":
    main()
