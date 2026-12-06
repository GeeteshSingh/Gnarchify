"""Health snapshot semantics on real probes: healthy, direct failure, replay.

Builds snapshots from real probes (broker metadata, projection SQLite) and prints only component
ids, statuses and dependency impact. A live end-to-end capture is taken separately in the evidence
file with `curl /health/snapshot` against a running supervisor.
"""

import json
import os
import tempfile
from datetime import datetime, timezone

from livelens import health, pipeline, silver

DEAD_BROKER = "127.0.0.1:19099"


def summary(snapshot):
    return {
        "overall": snapshot["overall"]["status"],
        "mode": snapshot["mode"],
        "components": {component["id"]: component["status"] for component in snapshot["components"]},
        "dependency_impact": {component["id"]: component["dependency_impact"]["affected"]
                              for component in snapshot["components"]
                              if component["dependency_impact"]["affected"]},
        "nodes": len(snapshot["topology"]["nodes"]),
        "edges": len(snapshot["topology"]["edges"]),
    }


def seeded_projection(path):
    store = silver.Silver(path)
    from test_contract import USGS_FEATURE
    from livelens import bounded_sources
    raw = json.dumps({"type": "FeatureCollection", "features": [USGS_FEATURE]}, separators=(",", ":")).encode()
    for record in bounded_sources.usgs_records(
            raw, received_at=datetime.now(timezone.utc), endpoint="https://example.test/feed",
            instance_id="123e4567-e89b-12d3-a456-426614174000", host="health-verify"):
        store.apply(record)
    store.close()


def main():
    with tempfile.TemporaryDirectory() as tmp:
        projection = os.path.join(tmp, "projection.db")
        seeded_projection(projection)
        source = os.path.join(tmp, "source.db")
        state = pipeline.SourceState(source)
        state.acknowledge("https://example.test/stream", pipeline.BRONZE, "cursor")
        state.close()
        base = {"LIVELENS_DB": projection, "LIVELENS_SOURCE_DB": source,
                "LIVELENS_KAFKA_BOOTSTRAP": "localhost:9092", "LIVELENS_DATA_MODE": "live"}

        healthy = summary(health.build_snapshot(base))
        failed = summary(health.build_snapshot(dict(base, LIVELENS_KAFKA_BOOTSTRAP=DEAD_BROKER)))
        replay_missing = summary(health.build_snapshot(dict(base, LIVELENS_DATA_MODE="replay")))
        recorded = os.path.join(tmp, "health.json")
        with open(recorded, "w", encoding="utf-8") as stream:
            json.dump(health.build_snapshot(base), stream)
        replay_recorded = summary(health.build_snapshot(
            dict(base, LIVELENS_DATA_MODE="replay", LIVELENS_HEALTH_SNAPSHOT=recorded)))
        rendered = json.dumps([healthy, failed, replay_missing, replay_recorded])
        for forbidden in (tmp, "LiveLensBot", "User-Agent"):
            if forbidden in rendered:
                raise RuntimeError(f"snapshot leaked {forbidden}")

    if healthy["components"]["kafka"] != "green" or healthy["components"]["silver"] != "green":
        raise RuntimeError("healthy snapshot is not green on its own probes")
    if failed["components"]["kafka"] != "red":
        raise RuntimeError("dead broker did not read red")
    if failed["components"]["silver"] == "red":
        raise RuntimeError("downstream death was inferred from an upstream failure")
    if failed["components"]["silver"] != "amber":
        raise RuntimeError("dependency impact did not mark the dependant amber")
    if replay_missing["overall"] != "grey" or any(s != "grey" for s in replay_missing["components"].values()):
        raise RuntimeError("replay without a recording did not read grey")
    if replay_recorded["components"] != healthy["components"]:
        raise RuntimeError("recorded replay did not reproduce the recorded statuses")
    print(json.dumps({"healthy": healthy, "broker_failure": failed, "replay_without_recording": replay_missing,
                      "replay_with_recording": replay_recorded,
                      "scope": "real broker metadata and SQLite probes on loopback; statuses are observations, "
                               "not a delivery guarantee"}, indent=2))


if __name__ == "__main__":
    main()
