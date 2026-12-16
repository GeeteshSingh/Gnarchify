#!/usr/bin/env python3
"""Deterministic SYNTHETIC Bronze event generator for scalability tests.

Every record is built by the product's own Bronze envelope contract
(:mod:`livelens.contract` / :mod:`livelens.wikimedia` shapes) so the events are
indistinguishable from a real Wikimedia adapter's output to the consumer, but
the payload is fabricated, not fetched from any third party. Records are
labelled synthetic in the ``producer.endpoint`` field and the run manifest, and
the generated ``meta.dt`` timestamps are the generator wall clock.

The event id is derived only from (seed, i), so a run can be reconciled exactly
against what the consumer stored: a missing id is a lost event, a repeated id is
a duplicate. Nothing here touches the network.

  from synth_events import build, records
  rec = build(i)          # one contract-valid envelope, unique per i
"""

from __future__ import annotations

import hashlib
import json
import os
import sys
import uuid
from datetime import datetime, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "src"))

from livelens import contract  # noqa: E402

SYNTHETIC_ENDPOINT = "synthetic://scalability/gnar-70"
INSTANCE = str(uuid.uuid4())


def _iso(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def build(i: int, *, seed: str = "gnar70", now: datetime | None = None) -> dict:
    """One unique, contract-valid Bronze envelope for sequence ``i``.

    The payload is a fabricated Wikimedia recent-change document. ``id`` is derived
    from the seed so that ``wikimedia_event_id`` is stable and unique per ``i``.
    """
    now = now or datetime.now(timezone.utc)
    rc_id = int(hashlib.sha256(f"{seed}:{i}".encode()).hexdigest()[:15], 16)
    event = {
        "$schema": "/mediawiki/recentchange/1.0.1",
        "meta": {"id": f"{seed}-{i}", "domain": "synthetic.example", "dt": _iso(now)},
        "id": rc_id,
        "type": "edit",
        "namespace": 0,
        "title": f"Synthetic page {i}",
        "comment": "synthetic scalability event",
        "bot": i % 7 == 0,
        "minor": i % 5 == 0,
        "wiki": "synthetic",
    }
    raw = json.dumps(event, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    record = {
        "schema_version": contract.SCHEMA_VERSION,
        "source_id": contract.WIKIMEDIA,
        "event_id": contract.wikimedia_event_id(event),
        "entity_id": contract.wikimedia_entity_id(event),
        "event_time": event["meta"]["dt"],
        "event_time_basis": "source_declared",
        "ingest_time": _iso(now),
        "retention_class": contract.RETENTION_CLASS,
        "source_schema": event["$schema"],
        "payload": {"encoding": "utf-8", "media_type": "application/json",
                    "bytes": len(raw), "sha256": hashlib.sha256(raw).hexdigest(),
                    "data": raw.decode("utf-8")},
        "hints": {"transport": "SSE", "workload": None},
        "producer": {"adapter_id": "synthetic.scalability", "adapter_version": "0.1.0",
                     "instance_id": INSTANCE, "host": "synthetic",
                     "sequence": i, "endpoint": SYNTHETIC_ENDPOINT, "cursor": str(i),
                     "attempt": 1, "http_status": 200, "etag": None, "last_modified": None},
    }
    return record


def records(count: int, *, seed: str = "gnar70", validate: bool = True) -> list[tuple[str, bytes]]:
    """Pre-build ``count`` records as ``(event_id, kafka_value_bytes)``.

    ``validate`` runs the real admission check on every record so the offered stream
    is exactly what the product would admit; disable only to measure generator cost.
    """
    now = datetime.now(timezone.utc)
    out = []
    for i in range(count):
        record = build(i, seed=seed, now=now)
        if validate:
            findings = contract.validate_record(record, now=now)
            if findings:
                raise ValueError(f"record {i} refused at admission: {findings[0]}")
        out.append((record["event_id"], json.dumps(record, separators=(",", ":")).encode()))
    return out
