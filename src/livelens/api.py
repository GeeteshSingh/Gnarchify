"""Read-only API; never returns raw source data."""

import os
import sqlite3
from contextlib import closing

from fastapi import FastAPI, HTTPException

app = FastAPI()


def database():
    path = os.environ.get("LIVELENS_DB")
    if not path or not os.path.isfile(path):
        raise HTTPException(status_code=503, detail="projection unavailable")
    return sqlite3.connect(f"file:{os.path.abspath(path)}?mode=ro", uri=True)


@app.get("/health")
def health():
    try:
        with closing(database()) as db:
            db.execute("SELECT count(*) FROM events").fetchone()
    except sqlite3.Error:
        raise HTTPException(status_code=503, detail="projection unavailable") from None
    return {"status": "ok", "scope": "projection only"}


@app.get("/metrics/windows")
def windows():
    try:
        with closing(database()) as db:
            rows = db.execute("SELECT minute, count FROM minute_counts ORDER BY minute DESC LIMIT 1440").fetchall()
    except sqlite3.Error:
        raise HTTPException(status_code=503, detail="projection unavailable") from None
    return {"windows": [{"minute": minute, "count": count} for minute, count in rows]}
