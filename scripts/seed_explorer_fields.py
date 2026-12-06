#!/usr/bin/env python3
"""Seed an explorer database from live public feeds through the product's own adapters.

Fetches one bounded USGS FeatureCollection, a few live Wikimedia recent-change frames and a
small user CSV, then applies the resulting envelopes through ``Silver``. Nothing is invented:
every row is admitted by the same validators the product uses.

  python3 scripts/seed_explorer_fields.py --db ~/.capy/work/explorer-fields.sqlite3
"""

import argparse
import io
import json
import os
import sys
import urllib.request
import uuid
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from livelens import bounded_sources, contract, silver, wikimedia  # noqa: E402

USGS_URL = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_hour.geojson"
WIKIMEDIA_URL = "https://stream.wikimedia.org/v2/stream/recentchange"
USER_AGENT = "LiveLens-explorer-harness/0.1 (local evidence run)"
MAX_WIKIMEDIA = 6

CSV_TEXT = """time,name,city,note,score
2026-12-06T19:00:00Z,Alice,Delhi,first upload,=1+1
2026-12-06T19:01:00Z,Bruno,Pune,second upload,42
2026-12-06T19:02:00Z,Chitra,Chennai,third upload,-3
"""


def _get(url):
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=30) as response:
        return response.read(bounded_sources.MAX_DOCUMENT + 1)


def _wikimedia_frames(limit=MAX_WIKIMEDIA):
    request = urllib.request.Request(WIKIMEDIA_URL, headers={
        "User-Agent": USER_AGENT, "Accept": "text/event-stream"})
    frames = []
    with urllib.request.urlopen(request, timeout=30) as response:
        data = []
        for line in response:
            line = line.rstrip(b"\r\n")
            if not line:
                if data:
                    frames.append(b"\n".join(data))
                    data = []
                    if len(frames) >= limit:
                        break
                continue
            if line.startswith(b"data:"):
                data.append(line[5:].lstrip(b" "))
    return frames


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", required=True)
    args = parser.parse_args()
    now = datetime.now(timezone.utc) + timedelta(minutes=5)
    instance = str(uuid.uuid4())
    store = silver.Silver(args.db)
    inserted = 0
    try:
        usgs = bounded_sources.usgs_records(
            _get(USGS_URL), received_at=now, instance_id=instance, host="harness", endpoint=USGS_URL)
        for record in usgs:
            inserted += bool(store.apply(record))
        for raw in _wikimedia_frames():
            try:
                record = wikimedia.envelope(raw, instance_id=instance, host="harness", sequence=0,
                                            cursor=None, received_at=now)
            except ValueError:
                continue
            inserted += bool(store.apply(record))
        csv_raw = CSV_TEXT.encode("utf-8")
        records = bounded_sources.csv_records(
            csv_raw, received_at=now, file_mtime=now, instance_id=instance, host="harness",
            content_type="text/csv")
        for record in records:
            inserted += bool(store.apply(record))
        counts = dict(store.db.execute("SELECT source_id, count(*) FROM events GROUP BY source_id"))
        displays = store.db.execute("SELECT count(*) FROM event_display").fetchone()[0]
    finally:
        store.close()
    print(json.dumps({"inserted": inserted, "events": counts, "display_rows": displays},
                     separators=(",", ":")))


if __name__ == "__main__":
    main()
