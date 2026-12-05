"""Adversarial fixture loader.

Fixtures are data authored by someone other than the detector author, in the
format described in Appendix A of docs/DETECTOR_LABELLING_RULE.md. This module
validates them strictly and turns them into the same ``Trace`` objects the
synthetic suites use, so both are scored by the identical harness.

Transport is carried in ``params["transport_hint"]`` for reporting and for the
transport-invariance check only. Nothing here hands it to the classifier: the
classifier's own signature test (tests/test_detect.py) enforces that it can only
receive arrival timestamps and an end-of-input flag.
"""
from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence

from ..detect.workload import LABELS
from .fixtures import Trace

SCHEMA = "livelens.adversarial.fixtures/1"
DEFAULT_PATH = (Path(__file__).resolve().parents[3]
                / "tests" / "fixtures" / "adversarial" / "adversarial_fixtures.json")

REQUIRED_CATEGORIES = (
    "periodic_event_driven",
    "irregular_micro_batches",
    "overlapping_batches",
    "sparse_and_idle",
    "runtime_change",
    "duplicate_and_delayed",
    "transport_variants",
    "control",
)


class FixtureError(ValueError):
    """A fixture file that cannot be trusted to carry an honest label."""


@dataclass(frozen=True)
class AdversarialSuite:
    path: Path
    sha256: str
    author: str
    rule_version: str
    producer: Dict[str, str]
    traces: List[Trace]

    def by_category(self) -> Dict[str, List[Trace]]:
        out: Dict[str, List[Trace]] = {}
        for t in self.traces:
            out.setdefault(t.category, []).append(t)
        return out

    def transport_groups(self) -> Dict[str, List[Trace]]:
        """Arrival patterns delivered through more than one mechanism."""
        groups: Dict[str, List[Trace]] = {}
        for t in self.traces:
            key = hashlib.sha256(
                ";".join(f"{a:.6f}" for a in t.arrivals).encode()).hexdigest()
            groups.setdefault(key, []).append(t)
        return {k: v for k, v in groups.items() if len(v) > 1}


def _require(cond: bool, where: str, msg: str) -> None:
    if not cond:
        raise FixtureError(f"{where}: {msg}")


def _validate_fixture(fx: Dict[str, Any], where: str) -> None:
    for key in ("id", "category", "label", "arrivals", "eval_time", "mechanism", "rule_basis"):
        _require(key in fx, where, f"missing {key!r}")
    _require(isinstance(fx["id"], str) and fx["id"].strip() != "", where, "id must be a non-empty string")
    _require(fx["category"] in REQUIRED_CATEGORIES, where,
             f"category {fx['category']!r} is not one of {REQUIRED_CATEGORIES}")
    _require(fx["label"] in LABELS, where, f"label {fx['label']!r} is not one of {LABELS}")
    lenient = fx.get("lenient") or []
    _require(isinstance(lenient, list) and all(x in LABELS for x in lenient), where,
             "lenient must be a list of known labels")
    _require(fx["label"] in lenient or not lenient, where, "lenient must include the primary label")
    _require(isinstance(fx["rule_basis"], str) and fx["rule_basis"].strip() != "", where,
             "rule_basis must cite the labelling rule"); 

    arr = fx["arrivals"]
    _require(isinstance(arr, list) and len(arr) >= 1, where, "arrivals must be a non-empty list")
    _require(all(isinstance(x, (int, float)) for x in arr), where, "arrivals must be numbers")
    _require(all(b >= a for a, b in zip(arr, arr[1:])), where, "arrivals must be non-decreasing")
    _require(isinstance(fx["eval_time"], (int, float)) and fx["eval_time"] >= arr[-1], where,
             "eval_time must be at or after the last arrival")

    change_at, after = fx.get("change_at"), fx.get("label_after")
    _require((change_at is None) == (after is None), where,
             "change_at and label_after are set together or both null")
    if change_at is not None:
        _require(isinstance(change_at, (int, float)) and arr[0] < change_at <= fx["eval_time"], where,
                 "change_at must fall inside the observed window")
        _require(after in LABELS and after != fx["label"], where,
                 "label_after must be a known label different from the label before the change")
    _require(isinstance(fx.get("eof", False), bool), where, "eof must be a boolean")
    _require("transport_hint" in fx, where, "transport_hint must be recorded (it is reported, never classified)")


def validate(doc: Dict[str, Any]) -> None:
    _require(isinstance(doc, dict), "file", "top level must be an object")
    _require(doc.get("schema") == SCHEMA, "file", f"schema must be {SCHEMA!r}")
    for key in ("rule_version", "rule_sha256", "author", "producer", "fixtures"):
        _require(key in doc, "file", f"missing {key!r}")
    _require(isinstance(doc["author"], str) and doc["author"].strip() != "", "file",
             "author must be named; an anonymous fixture suite cannot be attributed")
    _require(isinstance(doc["producer"], dict) and "script" in doc["producer"] and "sha256" in doc["producer"],
             "file", "producer must name the generating script and its sha256")
    fixtures = doc["fixtures"]
    _require(isinstance(fixtures, list) and fixtures, "file", "fixtures must be a non-empty list")
    ids = set()
    for i, fx in enumerate(fixtures):
        where = f"fixture[{i}]"
        _require(isinstance(fx, dict), where, "must be an object")
        _validate_fixture(fx, f"{where} ({fx.get('id', '?')})")
        _require(fx["id"] not in ids, where, f"duplicate id {fx['id']!r}")
        ids.add(fx["id"])
    present = {fx["category"] for fx in fixtures}
    missing = [c for c in REQUIRED_CATEGORIES if c not in present]
    _require(not missing, "file", f"categories with no fixture: {missing}")


def _trace(fx: Dict[str, Any]) -> Trace:
    params = {
        "transport_hint": fx["transport_hint"],
        "mechanism": fx["mechanism"],
        "rule_basis": fx["rule_basis"],
    }
    return Trace(
        name=fx["id"],
        category=fx["category"],
        expected=fx["label"],
        acceptable=tuple(fx["lenient"] or [fx["label"]]),
        arrivals=list(fx["arrivals"]),
        eval_time=float(fx["eval_time"]),
        bounded_complete=bool(fx.get("eof", False)),
        change_at=fx.get("change_at"),
        expected_after=fx.get("label_after"),
        seed=0,
        params=params,
    )


def load(path: Optional[Path] = None) -> AdversarialSuite:
    p = Path(path) if path is not None else DEFAULT_PATH
    raw = p.read_bytes()
    doc = json.loads(raw.decode("utf-8"))
    validate(doc)
    return AdversarialSuite(
        path=p,
        sha256=hashlib.sha256(raw).hexdigest(),
        author=doc["author"],
        rule_version=str(doc["rule_version"]),
        producer=dict(doc["producer"]),
        traces=[_trace(fx) for fx in doc["fixtures"]],
    )


def categories(traces: Sequence[Trace]) -> List[str]:
    return list(dict.fromkeys(t.category for t in traces))
