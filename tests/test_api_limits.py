import os
import sys
import unittest
import asyncio

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from fastapi import FastAPI
from fastapi.testclient import TestClient

from livelens.api_limits import BoundedRequests, RequestBudget


class RequestBudgetTests(unittest.TestCase):
    def test_rate_refill_and_concurrency_accounting(self):
        clock = [0.0]
        budget = RequestBudget(capacity=2, refill_per_second=1, max_inflight=1, clock=lambda: clock[0])
        self.assertIsNone(budget.acquire())
        self.assertEqual(budget.acquire(), 503)
        budget.release()
        self.assertIsNone(budget.acquire())
        budget.release()
        self.assertEqual(budget.acquire(), 429)
        clock[0] = 1.0
        self.assertIsNone(budget.acquire())
        budget.release()
        snapshot = budget.snapshot()
        self.assertEqual(snapshot["inflight"], 0)
        self.assertEqual(snapshot["accepted"], 3)
        self.assertEqual(snapshot["rate_rejected"], 1)
        self.assertEqual(snapshot["concurrency_rejected"], 1)

    def test_http_limit_ignores_forwarded_identity_and_has_retry_header(self):
        budget = RequestBudget(capacity=2, refill_per_second=0, max_inflight=1, clock=lambda: 0)
        app = FastAPI()
        app.add_middleware(BoundedRequests, budget=budget)

        @app.get("/")
        def endpoint():
            return {"ok": True}

        client = TestClient(app)
        self.assertEqual(client.get("/", headers={"X-Forwarded-For": "1.2.3.4"}).status_code, 200)
        self.assertEqual(client.get("/", headers={"X-Forwarded-For": "5.6.7.8"}).status_code, 200)
        response = client.get("/", headers={"X-Forwarded-For": "9.10.11.12"})
        self.assertEqual(response.status_code, 429)
        self.assertEqual(response.headers["retry-after"], "1")
        self.assertEqual(budget.snapshot()["rate_rejected"], 1)

    def test_slot_released_on_handler_failure(self):
        budget = RequestBudget(capacity=2, refill_per_second=0, max_inflight=1, clock=lambda: 0)
        app = FastAPI()
        app.add_middleware(BoundedRequests, budget=budget)

        @app.get("/")
        def endpoint():
            raise RuntimeError("synthetic failure")

        response = TestClient(app, raise_server_exceptions=False).get("/")
        self.assertEqual(response.status_code, 500)
        self.assertEqual(budget.snapshot()["inflight"], 0)


class MiddlewareConcurrencyTests(unittest.IsolatedAsyncioTestCase):
    async def test_inflight_limit_rejects_and_recovers(self):
        entered = asyncio.Event()
        release = asyncio.Event()
        sent = []

        async def handler(scope, receive, send):
            entered.set()
            await release.wait()
            await send({"type": "http.response.start", "status": 200, "headers": []})
            await send({"type": "http.response.body", "body": b""})

        async def receive():
            return {"type": "http.request", "body": b""}

        async def send(message):
            sent.append(message)

        budget = RequestBudget(capacity=3, refill_per_second=0, max_inflight=1, clock=lambda: 0)
        middleware = BoundedRequests(handler, budget)
        scope = {"type": "http", "method": "GET", "path": "/", "headers": []}
        first = asyncio.create_task(middleware(scope, receive, send))
        await asyncio.wait_for(entered.wait(), 2)
        await middleware(scope, receive, send)
        self.assertEqual(sent[0]["status"], 503)
        release.set()
        await asyncio.wait_for(first, 2)
        self.assertEqual(budget.snapshot()["inflight"], 0)
        self.assertEqual(budget.snapshot()["concurrency_rejected"], 1)
