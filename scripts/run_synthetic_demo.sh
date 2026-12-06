#!/bin/sh
set -eu
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
VENV=${LIVELENS_DEMO_VENV:-"$HOME/.capy/work/venvs/livelens-synthetic-preview"}
if [ ! -x "$VENV/bin/python" ]; then
    python3 -m venv "$VENV"
fi
"$VENV/bin/python" -m pip install -r "$ROOT/requirements.txt"
export PYTHONPATH="$ROOT/src"
exec "$VENV/bin/python" -m livelens.synthetic_demo
