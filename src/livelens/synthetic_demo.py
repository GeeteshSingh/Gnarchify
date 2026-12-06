"""Deterministic synthetic preview; not DEMO_REPLAY and not live data."""

import os

import uvicorn
from fastapi import FastAPI

from livelens.api_limits import BoundedRequests, RequestBudget

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
budget = RequestBudget()
app.add_middleware(BoundedRequests, budget=budget)

BANNER = "SYNTHETIC PREVIEW — NOT LIVE"


@app.get("/")
def root():
    return {"banner": BANNER, "mode": "SYNTHETIC_PREVIEW",
            "routes": ["/health", "/provenance", "/metrics/windows", "/limits"]}


@app.get("/health")
def health():
    return {"banner": BANNER, "mode": "SYNTHETIC_PREVIEW", "status": "synthetic_only",
            "broker": "not_connected", "source": "not_connected"}


@app.get("/provenance")
def provenance():
    return {"banner": BANNER, "mode": "SYNTHETIC_PREVIEW", "input": "hand-authored synthetic fixture",
            "live": False, "demo_replay": "not_established", "pipeline_run_link": None,
            "freshness": "not applicable; synthetic fixture"}


@app.get("/metrics/windows")
def windows():
    return {"banner": BANNER, "mode": "SYNTHETIC_PREVIEW", "source": "synthetic",
            "windows": [{"minute": "2026-12-05T20:00:00Z", "count": 2},
                        {"minute": "2026-12-05T20:01:00Z", "count": 3}]}


@app.get("/limits")
def limits():
    return {"banner": BANNER, "mode": "SYNTHETIC_PREVIEW", **budget.snapshot()}


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=int(os.environ.get("LIVELENS_DEMO_PORT", "8000")), workers=1)
