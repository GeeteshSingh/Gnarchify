"""Constant-memory, per-process request and concurrency budget."""

import threading
import time

from starlette.responses import JSONResponse


class RequestBudget:
    def __init__(self, capacity=120, refill_per_second=2.0, max_inflight=8, clock=time.monotonic):
        self.capacity = capacity
        self.refill_per_second = refill_per_second
        self.max_inflight = max_inflight
        self.clock = clock
        self.tokens = float(capacity)
        self.last = clock()
        self.inflight = 0
        self.accepted = 0
        self.rate_rejected = 0
        self.concurrency_rejected = 0
        self.lock = threading.Lock()

    def acquire(self):
        with self.lock:
            now = self.clock()
            self.tokens = min(self.capacity, self.tokens + max(0.0, now - self.last) * self.refill_per_second)
            self.last = now
            if self.inflight >= self.max_inflight:
                self.concurrency_rejected = min(2**63 - 1, self.concurrency_rejected + 1)
                return 503
            if self.tokens < 1:
                self.rate_rejected = min(2**63 - 1, self.rate_rejected + 1)
                return 429
            self.tokens -= 1
            self.inflight += 1
            self.accepted = min(2**63 - 1, self.accepted + 1)
            return None

    def release(self):
        with self.lock:
            self.inflight -= 1

    def snapshot(self):
        with self.lock:
            return {"capacity": self.capacity, "remaining": int(self.tokens),
                    "refill_per_second": self.refill_per_second,
                    "max_inflight": self.max_inflight, "inflight": self.inflight,
                    "accepted": self.accepted, "rate_rejected": self.rate_rejected,
                    "concurrency_rejected": self.concurrency_rejected,
                    "scope": "one process; all HTTP clients share this budget"}


class BoundedRequests:
    def __init__(self, app, budget):
        self.app = app
        self.budget = budget

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        denied = self.budget.acquire()
        if denied is not None:
            response = JSONResponse({"detail": "request budget exceeded"}, status_code=denied,
                                    headers={"Retry-After": "1"})
            await response(scope, receive, send)
            return
        try:
            await self.app(scope, receive, send)
        finally:
            self.budget.release()
