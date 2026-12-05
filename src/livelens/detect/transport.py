"""Transport detection.

Answers ONE question: HOW do bytes reach us (SSE, WebSocket, HTTP polling, file)?
It deliberately says nothing about workload (streaming vs batch). A polled HTTP
endpoint can be a stream; an SSE connection can be idle; a file can keep growing.
The workload classifier (workload.py) never receives this value.
"""
from __future__ import annotations

from dataclasses import dataclass
from enum import Enum
from typing import Optional, Tuple


class Transport(str, Enum):
    SSE = "SSE"
    WEBSOCKET = "WEBSOCKET"
    HTTP_POLL = "HTTP_POLL"
    FILE_TAIL = "FILE_TAIL"      # file observed to grow
    FILE_STATIC = "FILE_STATIC"  # file observed NOT to grow
    UNKNOWN = "UNKNOWN"


@dataclass(frozen=True)
class TransportObservation:
    content_type: Optional[str] = None
    upgrade_header: Optional[str] = None
    is_file: bool = False
    file_growing: Optional[bool] = None   # None = growth not observed yet
    poll_interval_s: Optional[float] = None
    connection_held_open: Optional[bool] = None


@dataclass(frozen=True)
class TransportResult:
    transport: Transport
    evidence: Tuple[str, ...]


def detect_transport(obs: TransportObservation) -> TransportResult:
    if obs.is_file:
        if obs.file_growing is True:
            return TransportResult(Transport.FILE_TAIL, ("file size increased between observations",))
        if obs.file_growing is False:
            return TransportResult(Transport.FILE_STATIC, ("file size unchanged across observations",))
        return TransportResult(Transport.UNKNOWN, ("file source but growth not yet observed",))
    if obs.upgrade_header and obs.upgrade_header.strip().lower() == "websocket":
        return TransportResult(Transport.WEBSOCKET, ("Upgrade: websocket",))
    if obs.content_type and obs.content_type.split(";")[0].strip().lower() == "text/event-stream":
        return TransportResult(Transport.SSE, ("Content-Type: text/event-stream",))
    if obs.poll_interval_s is not None and obs.connection_held_open is not True:
        return TransportResult(
            Transport.HTTP_POLL,
            (f"repeated requests every ~{obs.poll_interval_s:g}s, connection not held open",),
        )
    return TransportResult(Transport.UNKNOWN, ("no distinguishing transport evidence",))
