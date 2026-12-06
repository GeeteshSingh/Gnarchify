#!/usr/bin/env python3
"""AC-V1-07: label flips during a 10,000-event replay through a real broker.

This is the 10k rerun, with a different shape from the 85-event harness:

- the **real source adapter** (``pipeline.source``) streams Wikimedia-shaped
  frames from a local SSE server, so an adapter connection actually exists;
- the **real broker** and a **real consumer group** move and project the events;
- **21 audited label changes** are forced through ``ModeTracker.set_override``
  while events are still being ingested (20 changes is the minimum the criterion
  asks for; the tracker's audit log is the record).

The claim is narrow and is printed with the result: forced control-plane label
changes did not lose or duplicate events, did not reconnect the adapter and did
not rebalance the consumer. It is not a claim about live-feed completeness.

  python3 scripts/verify_label_flip_invariants_10k.py --events 10000
"""
from __future__ import annotations

import argparse
import json
import os
import tempfile
import threading
import time
import uuid
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from confluent_kafka import TopicPartition
from confluent_kafka.admin import AdminClient, NewTopic

from livelens import pipeline, silver
from livelens.detect.audit import AuditLog
from livelens.detect.tracker import ModeTracker

BOOTSTRAP = "localhost:9092"
EVENTS = 10000
FLIPS = 21
FLIP_EVERY = 400


def _event(index: int) -> dict:
    now = datetime.now(timezone.utc) - timedelta(milliseconds=index % 1000)
    return {
        "$schema": "/mediawiki/recentchange/1.0.0",
        "meta": {
            "dt": now.isoformat(timespec="milliseconds").replace("+00:00", "Z"),
            "domain": "en.wikipedia.org",
            "id": str(uuid.uuid4()),
            "stream": "mediawiki.recentchange",
            "topic": "eqiad.mediawiki.recentchange",
            "partition": 0,
            "offset": index,
        },
        "id": 700000000 + index,
        "type": "edit",
        "namespace": 0,
        "title": f"Synthetic page {index}",
        "wiki": "enwiki",
        "user": "SyntheticUser",
        "bot": False,
        "timestamp": int(now.timestamp()),
        "comment": "",
        "revision": {"new": index + 1, "old": index},
        "length": {"new": 1000 + index, "old": 999 + index},
    }


class _Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    events = EVENTS

    def log_message(self, *_args):
        pass

    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "close")
        self.end_headers()
        try:
            for i in range(self.events):
                body = json.dumps(_event(i), separators=(",", ":")).encode()
                frame = (b'event: message\nid: ["eqiad",' + str(i).encode() + b']\ndata: '
                         + body + b"\n\n")
                self.wfile.write(frame)
                self.wfile.flush()
                if i % 50 == 0:
                    time.sleep(0.001)
        except (BrokenPipeError, ConnectionResetError):
            pass


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--events", type=int, default=EVENTS)
    ap.add_argument("--flips", type=int, default=FLIPS)
    ap.add_argument("--bootstrap", default=BOOTSTRAP)
    a = ap.parse_args()
    n_events = a.events
    _Handler.events = n_events

    server = ThreadingHTTPServer(("127.0.0.1", 0), _Handler)
    server.daemon_threads = True
    port = server.server_address[1]
    threading.Thread(target=server.serve_forever, daemon=True).start()

    topic = "livelens.test.labels10k." + uuid.uuid4().hex
    group = "labels10k-" + uuid.uuid4().hex
    admin = AdminClient({"bootstrap.servers": a.bootstrap})
    admin.create_topics([NewTopic(topic, 1, 1, config={"retention.ms": "3600000"})])[topic].result(30)

    tracker = ModeTracker("wikimedia.recentchange", audit=AuditLog())
    rebalances = {"assigned": 0, "revoked": 0}
    opened = {"urlopen": 0}
    source_error = []
    source_result = {}

    producer = pipeline.producer(a.bootstrap)
    consumer = pipeline.consumer(a.bootstrap, group, topic)
    consumer.subscribe([topic], on_assign=lambda *_: rebalances.__setitem__("assigned", rebalances["assigned"] + 1),
                       on_revoke=lambda *_: rebalances.__setitem__("revoked", rebalances["revoked"] + 1))

    original_urlopen = pipeline.urlopen

    def counting_urlopen(*args, **kwargs):
        opened["urlopen"] += 1
        return original_urlopen(*args, **kwargs)

    with tempfile.TemporaryDirectory() as tmp:
        os.environ["LIVELENS_DB"] = os.path.join(tmp, "projection.db")
        store = silver.Silver(os.environ["LIVELENS_DB"])
        state_path = os.path.join(tmp, "state.db")

        def run_source():
            state = pipeline.SourceState(state_path)
            try:
                pipeline.urlopen = counting_urlopen
                count, cursor = pipeline.source(
                    f"http://127.0.0.1:{port}/v2/stream/recentchange", producer,
                    "LiveLens-test/0.1 (label-flip harness)", state=state, limit=n_events,
                    topic=topic,
                )
                source_result.update({"count": count, "cursor": cursor})
            except Exception as exc:  # reported, not hidden
                source_error.append(f"{type(exc).__name__}: {exc}")
            finally:
                pipeline.urlopen = original_urlopen
                state.close()

        thread = threading.Thread(target=run_source, daemon=True)
        started = time.monotonic()
        thread.start()
        print(f"source started; topic={topic} group={group} port={port}", flush=True)

        seen = inserted = duplicates = 0
        changes = 0
        next_flip_at = FLIP_EVERY
        labels = ["STREAMING", "MICRO_BATCH"]
        deadline = started + max(2400.0, n_events / 4.0)
        while (thread.is_alive() or seen < n_events) and time.monotonic() < deadline:
            result = pipeline.consume_one(consumer, store, timeout=0.5)
            if result is not None:
                seen += 1
                inserted += result is True
                duplicates += result is False
            if seen and seen % 500 == 0:
                print(f"seen={seen} inserted={inserted} duplicates={duplicates} flips={changes}",
                      flush=True)
            while changes < a.flips and seen >= next_flip_at:
                label = labels[changes % 2]
                tracker.set_override(label, actor="label-flip-verify",
                                     reason=f"forced flip {changes + 1}", now=time.time())
                changes += 1
                next_flip_at += FLIP_EVERY
        while seen < n_events and time.monotonic() < deadline:
            if pipeline.consume_one(consumer, store, timeout=1.0) is not None:
                seen += 1
                inserted += 1
        thread.join(timeout=30)
        print(f"ingest loop ended: seen={seen} source_alive={thread.is_alive()} "
              f"source_result={source_result} error={source_error}", flush=True)

        unique = store.db.execute("SELECT count(*), count(DISTINCT event_id) FROM events").fetchone()
        import sqlite3
        with sqlite3.connect(state_path) as db:
            rejected = db.execute("SELECT COALESCE(SUM(rejected), 0) FROM source_state").fetchone()[0]
        member = consumer.memberid()
        stable_rebalances = dict(rebalances)
        _, high = consumer.get_watermark_offsets(TopicPartition(topic, 0), timeout=10)
        audit = tracker.audit.records
        audited_changes = sum(1 for r in audit if r.get("from_label") != r.get("to_label"))
        consumer.close()
        store.close()
    os.environ.pop("LIVELENS_DB", None)
    server.shutdown()
    try:
        admin.delete_topics([topic])
    except Exception:
        pass

    result = {
        "events_requested": n_events,
        "adapter_returned": source_result.get("count"),
        "adapter_errors": source_error,
        "events_consumed": seen,
        "inserted": inserted,
        "duplicates": duplicates,
        "projection_rows": unique[0],
        "distinct_event_ids": unique[1],
        "bronze_watermark": high,
        "adapter_connections": opened["urlopen"],
        "source_rejections": int(rejected),
        "forced_label_changes_requested": a.flips,
        "forced_label_changes_audited": audited_changes,
        "effective_labels_seen": sorted({r["to_label"] for r in audit if r.get("to_label")}),
        "consumer_rebalances": stable_rebalances,
        "consumer_member_stable": bool(member),
        "elapsed_s": round(time.monotonic() - started, 2),
        "scope": ("local broker, real source adapter + consumer group, synthetic Wikimedia-shaped "
                  "events; label changes are forced through the tracker's audited override path, "
                  "not inferred from live feed semantics; no claim about live-feed completeness"),
    }
    ok = (
        not source_error
        and source_result.get("count") == n_events
        and seen == n_events
        and inserted == n_events
        and duplicates == 0
        and unique == (n_events, n_events)
        and high == n_events
        and opened["urlopen"] == 1
        and int(rejected) == 0
        and audited_changes >= 20
        and stable_rebalances == {"assigned": 1, "revoked": 0}
    )
    result["invariant_holds"] = ok
    print(json.dumps(result, indent=2))
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
