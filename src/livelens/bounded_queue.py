"""A fixed-capacity queue with an explicit backpressure policy and a dropped-event counter.

The master spec requires bounded queues everywhere with a documented policy (drop, block or spill)
and a counter for anything dropped. This is the V2 reusable component and its evidence target; the
V1 adapters keep their existing confluent-kafka producer queue.

Policies:
    drop   a put on a full queue is refused and counted in ``dropped`` (lossy, never silent)
    block  a put on a full queue waits for room, counted in ``blocked`` (no loss, backpressure)
"""

from __future__ import annotations

import threading
from collections import deque


class BoundedQueue:
    def __init__(self, capacity: int, policy: str = "drop"):
        if capacity < 1:
            raise ValueError("capacity must be positive")
        if policy not in ("drop", "block"):
            raise ValueError("policy must be 'drop' or 'block'")
        self.capacity = capacity
        self.policy = policy
        self._items = deque()
        self._cond = threading.Condition()
        self.dropped = 0
        self.blocked = 0
        self.accepted = 0

    def put(self, item) -> bool:
        with self._cond:
            if len(self._items) >= self.capacity:
                if self.policy == "drop":
                    self.dropped += 1
                    return False
                self.blocked += 1
                while len(self._items) >= self.capacity:
                    self._cond.wait()
            self._items.append(item)
            self.accepted += 1
            self._cond.notify_all()
            return True

    def get(self):
        with self._cond:
            while not self._items:
                self._cond.wait()
            item = self._items.popleft()
            self._cond.notify_all()
            return item

    def qsize(self) -> int:
        with self._cond:
            return len(self._items)

    def stats(self) -> dict:
        with self._cond:
            return {"capacity": self.capacity, "policy": self.policy, "qsize": len(self._items),
                    "accepted": self.accepted, "dropped": self.dropped, "blocked": self.blocked}
