"""One USGS request; output only aggregate admission results."""

import os
import uuid

from livelens.bounded_sources import PollState, poll_usgs
from livelens.contract import validate_record


def main():
    path = os.environ.get("LIVELENS_USGS_STATE", os.path.expanduser("~/.capy/work/livelens-usgs-verification.sqlite3"))
    state = PollState(path)
    try:
        records = poll_usgs(state=state, instance_id=str(uuid.uuid4()), host="local-verification")
        invalid = sum(bool(validate_record(record)) for record in records)
        if not records or invalid:
            raise RuntimeError("USGS admission did not pass")
        state.failed("https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_hour.geojson", "admission_only")
        print(f"source=usgs request_count=1 admitted={len(records)} invalid={invalid} payloads=withheld")
    finally:
        state.close()


if __name__ == "__main__":
    main()
