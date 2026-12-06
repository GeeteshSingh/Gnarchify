"""Test helpers: isolate ambient LIVELENS_* configuration."""

import os
from contextlib import contextmanager


@contextmanager
def clean_env(values=None):
    """Run with only the given LIVELENS_* variables; restore the caller's values afterwards."""
    saved = {key: os.environ.pop(key) for key in [k for k in os.environ if k.startswith("LIVELENS_")]}
    try:
        os.environ.update({key: str(value) for key, value in (values or {}).items()})
        yield
    finally:
        for key in [k for k in os.environ if k.startswith("LIVELENS_")]:
            del os.environ[key]
        os.environ.update(saved)


def child_env(**values):
    """Environment for a subprocess: no inherited LIVELENS_* state."""
    env = {key: value for key, value in os.environ.items() if not key.startswith("LIVELENS_")}
    env.update({key: str(value) for key, value in values.items()})
    return env


def reset_request_budget():
    """Refill the API's per-process request budget.

    The budget is deliberately shared by every route in one process, so a suite that issues more
    requests than the refill rate would otherwise start failing on 429 partway through. Tests that
    issue many requests call this so a rate limiter never masquerades as a contract failure.
    """
    from livelens import api

    budget = api.request_budget
    with budget.lock:
        budget.tokens = float(budget.capacity)
        budget.inflight = 0
