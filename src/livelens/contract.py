"""Bronze envelope contract: deterministic identities and the schema path.

Pure functions, no I/O. Adapters call these to derive identities; Silver recomputes them to
detect an adapter bug (``Q_EVENT_ID_MISMATCH``). The rules are documented in
``docs/contracts/bronze_envelope.md`` and pinned by ``tests/test_contract.py``.
"""

from __future__ import annotations

import hashlib
import json
import os

SCHEMA_VERSION = "bronze.envelope/1"
RETENTION_CLASS = "short_24h"
SCHEMA_PATH = os.path.join(os.path.dirname(__file__), "..", "..", "docs", "contracts", "bronze_envelope.schema.json")

WIKIMEDIA = "wikimedia.recentchange"
USGS = "usgs.earthquake.summary"
UPLOAD_CSV = "upload.csv"


def _digest(*parts: object) -> str:
    return "sha256:" + hashlib.sha256("|".join(str(p) for p in parts).encode("utf-8")).hexdigest()


def wikimedia_event_id(event: dict) -> str:
    """Identity of one recent-change event.

    ``rc_id`` is the primary key of the event within one wiki and never changes on redelivery.
    The domain is part of the key because ``rc_id`` is only unique per wiki. The documented
    fallback (``id`` absent, which happens on a small fraction of log events) uses the
    per-event UUID from ``meta.id`` so those events still deduplicate.
    """
    meta = event["meta"]
    if event.get("id") is not None:
        return _digest(WIKIMEDIA, meta["domain"], event["id"])
    return _digest(WIKIMEDIA, event["wiki"], meta["id"])


def wikimedia_entity_id(event: dict) -> str:
    """Identity of the page the change is about, as observed.

    A page move or rename yields a new entity id; that limitation is stated in the contract.
    """
    return _digest("wikimedia.page", event["wiki"], event["namespace"], event["title"])


def usgs_entity_id(feature: dict) -> str:
    """Identity of the earthquake, stable across revisions."""
    return _digest("usgs.earthquake", feature["id"])


def usgs_event_id(feature: dict) -> str:
    """Identity of one observation of an earthquake.

    USGS republishes the same event as magnitude and location are revised and stamps
    ``properties.updated`` (epoch ms) on every revision. Two redeliveries of the same revision
    therefore produce the same id, while a real revision produces a new one. If USGS ever
    changes content without bumping ``updated``, the new record collapses onto the old id; the
    contract records that as a known limitation and Silver counts the mismatch.
    """
    updated = feature.get("properties", {}).get("updated")
    if updated is None:
        raise ValueError("usgs feature without properties.updated cannot be given a revision identity")
    return _digest(USGS, feature["id"], updated)


def csv_entity_id(file_sha256: str, row_number: int) -> str:
    """Identity of one data row of an immutable file."""
    if row_number < 1:
        raise ValueError("row_number is 1-based")
    return _digest("upload.row", file_sha256, row_number)


def csv_event_id(file_sha256: str, row_number: int) -> str:
    """A CSV row is not revised in place, so observation identity equals entity identity."""
    return csv_entity_id(file_sha256, row_number)


def canonical_json(value: object) -> bytes:
    """Stable serialisation helper for hashing and tests (sorted keys, no whitespace, UTF-8)."""
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
