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
