#!/usr/bin/env python3
"""Seed an explorer database from the real captured USGS values (CSV adapter path).

The capture files record only the fields the adapter needs (id, event time, updated, magnitude).
Every row is rebuilt into CSV bytes and pushed through the product's own bounded CSV adapter and
the Silver projection, so the rows in the database were ingested, validated and stored by real code.
No coordinate, title or place is invented: the CSV adapter does not require them.

  python3 scripts/seed_explorer_demo.py --db ~/.capy/work/explorer.sqlite3
"""

import argparse
import json
import os
import sys
from datetime import datetime, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from livelens import bounded_sources, silver  # noqa: E402

CAPTURES = os.path.join(os.path.dirname(__file__), "..", "evidence", "captures")


def _time(value):
    if isinstance(value, str):
        return value.replace("+00:00", "Z")
    return datetime.fromtimestamp(value / 1000, timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _csv_text(name):
    path = os.path.join(CAPTURES, name)
    lines = ["time,id,updated,mag"]
    with open(path, encoding="utf-8") as handle:
        for line in handle:
            row = json.loads(line)
            lines.append(f"{_time(row['t'])},{row['id']},{_time(row['u'])},{row['m']}")
    return ("\n".join(lines) + "\n").encode("utf-8")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", required=True)
    args = parser.parse_args()
    received = datetime(2026, 12, 7, 12, 0, tzinfo=timezone.utc)
    store = silver.Silver(args.db)
    total = 0
    try:
        for name in ("usgs_geojson_2026-12-06T043942Z.jsonl", "usgs_csv_2026-12-06T040601Z.jsonl"):
            raw = _csv_text(name)
            records = bounded_sources.csv_records(
                raw, received_at=received, file_mtime=received, instance_id="11111111-1111-4111-8111-111111111111",
                host="seed", content_type="text/csv")
            for record in records:
                if store.apply(record):
                    total += 1
        counts = dict(store.db.execute("SELECT source_id, count(*) FROM events GROUP BY source_id").fetchall())
    finally:
        store.close()
    print(json.dumps({"inserted": total, "events": counts}, separators=(",", ":")))


if __name__ == "__main__":
    main()
