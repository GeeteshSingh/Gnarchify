"""Read path under write contention.

The projection is a rollback-journal SQLite file written by the consumer (one commit per record,
`synchronous=FULL`). A rollback-journal reader and a writer exclude each other, so a read that
opens with a 5 s busy timeout can sit behind the writer for seconds and then fail. This module
gives the read-only API one bounded, retrying way to read instead: a short per-attempt timeout,
a few quick re-attempts that let the writer finish its commit, and an honest, retryable HTTP
status when the database stays busy past the budget.

It does not change the storage model: same journal mode, same file, same single writer.
"""

from __future__ import annotations

import sqlite3
import time
from pathlib import Path

from fastapi import HTTPException

# Per-attempt lock wait, then a short pause. Six attempts inside ~1.7 s: measured against the live
# consumer, 39 of 40 reads get the lock inside that budget, and a read that still fails returns a
# clean 503 with Retry-After instead of the 5 s stall or the 500 it used to.
ATTEMPT_TIMEOUT = 0.15
PAUSES = (0.02, 0.05, 0.10, 0.20, 0.40)
RETRY_AFTER_SECONDS = "1"


def is_busy(exc: BaseException) -> bool:
    text = str(exc).lower()
    return "locked" in text or "busy" in text


def busy_http_error(detail: str = "projection busy") -> HTTPException:
    return HTTPException(status_code=503, detail=detail, headers={"Retry-After": RETRY_AFTER_SECONDS})


class RetryingConnection:
    """A read-only SQLite connection whose `execute` retries while the writer holds the lock.

    It stands in for the connection the API already used: `execute`, `close`, and the context
    manager protocol. A read that still cannot get the lock after the retry budget raises one
    clean 503 with `Retry-After` instead of a 500 or a multi-second stall.
    """

    def __init__(self, path: str, attempts: int = len(PAUSES) + 1, timeout: float = ATTEMPT_TIMEOUT):
        self._path = path
        self._attempts = attempts
        self._timeout = timeout
        self._db: sqlite3.Connection | None = None

    def _open(self) -> sqlite3.Connection:
        if self._db is None:
            self._db = sqlite3.connect(
                f"{Path(self._path).resolve().as_uri()}?mode=ro", uri=True, timeout=self._timeout
            )
        return self._db

    def _drop(self) -> None:
        if self._db is not None:
            try:
                self._db.close()
            except sqlite3.Error:
                pass
            self._db = None

    def execute(self, sql: str, params=()):
        last: sqlite3.OperationalError | None = None
        for attempt in range(self._attempts):
            try:
                return self._open().execute(sql, params)
            except sqlite3.OperationalError as exc:
                if not is_busy(exc):
                    raise
                last = exc
                self._drop()
                if attempt < len(PAUSES):
                    time.sleep(PAUSES[attempt])
        raise busy_http_error() from last

    def close(self) -> None:
        self._drop()

    def __enter__(self) -> "RetryingConnection":
        return self

    def __exit__(self, *_exc) -> None:
        self.close()


def connect_readonly(path: str, attempts: int = len(PAUSES) + 1, timeout: float = ATTEMPT_TIMEOUT) -> RetryingConnection:
    return RetryingConnection(path, attempts=attempts, timeout=timeout)


def execute_read(path: str, sql: str, params=(), attempts: int = len(PAUSES) + 1):
    """One statement against a read-only connection, with the bounded retry."""
    with connect_readonly(path, attempts=attempts) as db:
        return db.execute(sql, params).fetchall()


def read_or_busy(path: str, fn, attempts: int = len(PAUSES) + 1):
    """Run `fn(connection)` with the bounded retry and convert a persistent lock into a 503."""
    with connect_readonly(path, attempts=attempts) as db:
        try:
            return fn(db)
        except sqlite3.OperationalError as exc:
            if is_busy(exc):
                raise busy_http_error() from exc
            raise
