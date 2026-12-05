"""ModeTracker: hysteresis + auditable manual override around WorkloadDetector.

Control-plane only. It consumes arrival timestamps and emits decisions; it owns
no connections, offsets or data. A label change can therefore never, by itself,
cause event loss, reconnects or duplicate processing. (End-to-end proof of that
property requires the pipeline tests in backlog task V1-14; this module only
guarantees the classifier side of the contract.)
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Dict, Optional

from .audit import AuditLog
from .calibration import IsotonicCalibrator
from .workload import LABELS, UNKNOWN, Decision, DetectorConfig, WorkloadDetector


@dataclass(frozen=True)
class Snapshot:
    source_id: str
    now: float
    effective_label: str
    auto_label: str
    override: Optional[Dict[str, Any]]
    raw_confidence: float
    confidence: float
    reason: str
    features: Dict[str, Optional[float]]


class ModeTracker:
    def __init__(self, source_id: str, cfg: DetectorConfig = DetectorConfig(),
                 calibrator: Optional[IsotonicCalibrator] = None,
                 audit: Optional[AuditLog] = None, confirm_ticks: int = 3):
        if confirm_ticks < 1:
            raise ValueError("confirm_ticks must be >= 1")
        self.source_id = source_id
        self.detector = WorkloadDetector(cfg)
        self.calibrator = calibrator
        self.audit = audit if audit is not None else AuditLog()
        self.k = confirm_ticks
        self._committed = UNKNOWN
        self._pending: Optional[str] = None
        self._pending_n = 0
        self._override: Optional[Dict[str, Any]] = None
        self._last: Optional[Decision] = None

    # ---- data-plane hooks (pure bookkeeping) -------------------------------
    def observe(self, t: float) -> None:
        self.detector.observe(t)

    def observe_eof(self) -> None:
        self.detector.mark_eof()

    # ---- control plane -----------------------------------------------------
    @property
    def effective_label(self) -> str:
        return self._override["label"] if self._override else self._committed

    def tick(self, now: float) -> Snapshot:
        d = self.detector.evaluate(now)
        self._last = d
        if d.label == self._committed:
            self._pending, self._pending_n = None, 0
        else:
            if d.label == self._pending:
                self._pending_n += 1
            else:
                self._pending, self._pending_n = d.label, 1
            if d.reason == "bounded_complete" or self._pending_n >= self.k:
                self._commit(d, now)
        return self.snapshot(now)

    def _commit(self, d: Decision, now: float) -> None:
        old = self._committed
        self._committed = d.label
        self._pending, self._pending_n = None, 0
        self.audit.append(
            kind="AUTO_TRANSITION", ts=now, source_id=self.source_id, actor="detector",
            from_label=old, to_label=d.label, reason=d.reason,
            shadowed_by_override=self._override is not None, evidence=d.features,
        )

    def set_override(self, label: str, actor: str, reason: str, now: float) -> None:
        if label not in LABELS:
            raise ValueError(f"unknown label {label!r}")
        if not actor.strip() or not reason.strip():
            raise ValueError("override requires non-empty actor and reason")
        before = self.effective_label
        self._override = {"label": label, "actor": actor, "reason": reason, "since": now}
        self.audit.append(kind="OVERRIDE_SET", ts=now, source_id=self.source_id, actor=actor,
                          from_label=before, to_label=label, reason=reason)

    def clear_override(self, actor: str, reason: str, now: float) -> None:
        if self._override is None:
            raise ValueError("no active override")
        if not actor.strip() or not reason.strip():
            raise ValueError("clearing an override requires non-empty actor and reason")
        before = self._override["label"]
        self._override = None
        self.audit.append(kind="OVERRIDE_CLEARED", ts=now, source_id=self.source_id, actor=actor,
                          from_label=before, to_label=self._committed, reason=reason)

    def snapshot(self, now: float) -> Snapshot:
        d = self._last or self.detector.evaluate(now)
        raw = d.raw_confidence
        conf = self.calibrator.apply(raw) if self.calibrator else raw
        return Snapshot(self.source_id, now, self.effective_label, self._committed,
                        dict(self._override) if self._override else None,
                        raw, conf, d.reason, d.features)
