"""Append-only, hash-chained audit log.

Every automatic classification transition and every manual override is recorded
with actor, reason, evidence snapshot and a SHA-256 link to the previous record.

Limitation (documented, not hidden): a hash chain is tamper-EVIDENT only if the
head hash is anchored somewhere the writer cannot rewrite (e.g. a periodic
checkpoint to a separate store). Someone who can rewrite the whole file can
rebuild a valid chain.
"""
from __future__ import annotations

import hashlib
import json
from typing import Any, Dict, List, Optional, Tuple

GENESIS = "0" * 64


def _canon(rec: Dict[str, Any]) -> str:
    return json.dumps(rec, sort_keys=True, separators=(",", ":"), default=str)


def _round(obj: Any) -> Any:
    if isinstance(obj, float):
        return round(obj, 6)
    if isinstance(obj, dict):
        return {k: _round(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_round(v) for v in obj]
    return obj


class AuditLog:
    def __init__(self, path: Optional[str] = None):
        self.records: List[Dict[str, Any]] = []
        self.path = path

    @property
    def head(self) -> str:
        return self.records[-1]["hash"] if self.records else GENESIS

    def append(self, **fields: Any) -> Dict[str, Any]:
        rec = _round(dict(fields))
        rec["seq"] = len(self.records)
        rec["prev_hash"] = self.head
        rec["hash"] = hashlib.sha256((rec["prev_hash"] + _canon(rec)).encode()).hexdigest()
        self.records.append(rec)
        if self.path:
            with open(self.path, "a", encoding="utf-8") as fh:
                fh.write(json.dumps(rec, sort_keys=True) + "\n")
        return rec

    @staticmethod
    def verify(records: List[Dict[str, Any]]) -> Tuple[bool, str]:
        prev = GENESIS
        for i, r in enumerate(records):
            body = {k: v for k, v in r.items() if k != "hash"}
            if r.get("seq") != i:
                return False, f"seq mismatch at {i}"
            if r.get("prev_hash") != prev:
                return False, f"broken link at {i}"
            expect = hashlib.sha256((prev + _canon(body)).encode()).hexdigest()
            if r.get("hash") != expect:
                return False, f"hash mismatch at {i}"
            prev = r["hash"]
        return True, "ok"

    @staticmethod
    def load(path: str) -> List[Dict[str, Any]]:
        with open(path, encoding="utf-8") as fh:
            return [json.loads(line) for line in fh if line.strip()]
