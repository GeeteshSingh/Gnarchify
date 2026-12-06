#!/usr/bin/env python3
"""Fail when a projection holds events although no source was started.

    python3 scripts/check_projection.py --db <silver.sqlite3> --source none

Used by scripts/measure_4gb_start.sh as its contamination guard: with `LIVELENS_SOURCE=none` the
projection must be empty, otherwise the numbers being measured belong to something else (a leaked
consumer from a previous run, another stack's broker on a reused port). The same assertion is what
tests/test_check_projection.py exercises, so the guard is covered without Docker.

Exit codes: 0 empty or a source was started; 1 events present with no source; 2 the database could
not be read (a guard that cannot read its input must not pass).
"""

import argparse
import sqlite3
import sys
from pathlib import Path


def die(message, code=2):
    print(message, file=sys.stderr)
    sys.exit(code)


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--db", required=True)
    parser.add_argument("--source", default="none")
    args = parser.parse_args()

    path = Path(args.db)
    if not path.is_file():
        die(f"REFUSING: projection database {path} does not exist")
    try:
        with sqlite3.connect(f"{path.resolve().as_uri()}?mode=ro", uri=True) as db:
            rows = db.execute("SELECT source_id, count(*) FROM events GROUP BY source_id ORDER BY source_id").fetchall()
    except sqlite3.Error as error:
        die(f"REFUSING: cannot read {path}: {error}")

    total = sum(count for _, count in rows)
    print(f"projection: {total} event(s) from {rows}")
    if total and args.source == "none":
        die(f"REFUSING: LIVELENS_SOURCE=none but {total} event(s) are projected from {rows}; "
            "the measurement is contaminated by another process", code=1)
    print("projection matches the configured source")
    return 0


if __name__ == "__main__":
    sys.exit(main())
