"""Classification override audit trail: precedence, clear, immutability, bounds, budget.

Runs the real API handlers against a temporary projection and override store. Prints aggregate
results only; the actor and reason used here are placeholders.
"""

import json
import os
import sqlite3
import tempfile
from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from livelens import api, bounded_sources, overrides, silver

SOURCE = "usgs.earthquake.summary"
ACTOR = "verification"


def arrivals(count=85):
    base = datetime.now(timezone.utc) - timedelta(seconds=45)
    offsets, moment = [], 0.0
    for _ in range(45):
        moment += 0.05
        offsets.append(moment)
    for _ in range(10):
        for step in range(4):
            moment += 3.0 if step == 0 else 0.01
            offsets.append(moment)
    return [base + timedelta(seconds=offset) for offset in offsets[:count]]


def projection(path):
    from test_contract import USGS_FEATURE
    store = silver.Silver(path)
    for index, received in enumerate(arrivals()):
        feature = json.loads(json.dumps(USGS_FEATURE))
        feature["id"] = f"override-verify-{index:03d}"
        feature["properties"] = dict(feature["properties"], time=1796501100000 + index,
                                     updated=1796501100000 + index)
        raw = json.dumps({"type": "FeatureCollection", "features": [feature]}, separators=(",", ":")).encode()
        record = bounded_sources.usgs_records(
            raw, received_at=received, endpoint="https://example.test/feed",
            instance_id="123e4567-e89b-12d3-a456-426614174000", host="override-verify")[0]
        store.apply(record)
    store.close()


def main():
    with tempfile.TemporaryDirectory() as tmp:
        projection_db = os.path.join(tmp, "projection.db")
        override_db = os.path.join(tmp, "overrides.db")
        projection(projection_db)
        os.environ["LIVELENS_DB"] = projection_db
        os.environ["LIVELENS_OVERRIDE_DB"] = override_db
        client = TestClient(api.app)
        computed = client.get(f"/classification?source={SOURCE}").json()
        accepted = client.post("/classification/override",
                               json={"source": SOURCE, "actor": ACTOR, "reason": "scheduled maintenance",
                                     "from_label": computed["label"], "to_label": "STREAMING"})
        overridden = client.get(f"/classification?source={SOURCE}").json()
        rejected = client.post("/classification/override", json={"source": SOURCE, "reason": "no actor"})
        cleared = client.post("/classification/override",
                              json={"source": SOURCE, "actor": ACTOR, "reason": "maintenance finished",
                                    "from_label": "STREAMING", "to_label": None})
        after_clear = client.get(f"/classification?source={SOURCE}").json()
        state = client.get(f"/classification/override?source={SOURCE}").json()
        tamper = []
        for statement in ("UPDATE classification_overrides SET to_label='BATCH' WHERE id=1",
                          "DELETE FROM classification_overrides WHERE id=1"):
            try:
                with sqlite3.connect(override_db) as db:
                    db.execute(statement)
                tamper.append("accepted")
            except sqlite3.DatabaseError as error:
                tamper.append("append-only" if "append-only" in str(error) else "other error")
        with sqlite3.connect(override_db) as db:
            tables = sorted(row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'"))
        accepted_before = client.get("/limits").json()["accepted"]
        client.post("/classification/override",
                    json={"source": SOURCE, "actor": ACTOR, "reason": "budget check",
                          "from_label": "MICRO_BATCH", "to_label": "UNKNOWN"})
        accepted_after = client.get("/limits").json()["accepted"]
        budget_delta = accepted_after - accepted_before
        with_override_capacity = overrides.MAX_ENTRIES_PER_SOURCE
        del os.environ["LIVELENS_OVERRIDE_DB"]
        unconfigured = client.post("/classification/override",
                                   json={"source": SOURCE, "actor": ACTOR, "reason": "no store",
                                          "from_label": "UNKNOWN", "to_label": "BATCH"}).status_code
        unconfigured_label = client.get(f"/classification?source={SOURCE}").json()
        os.environ.pop("LIVELENS_DB", None)

    entry = accepted.json()["entry"]
    if not (accepted.status_code == 201 and overridden["label"] == "STREAMING"
            and overridden["override_applied"] and overridden["computed_label"] == computed["label"]):
        raise RuntimeError("override did not take precedence over the computed label")
    if rejected.status_code != 422:
        raise RuntimeError("an override without an actor was accepted")
    if not (cleared.status_code == 201 and cleared.json()["current"] is None
            and after_clear["label"] == computed["label"] and not after_clear["override_applied"]):
        raise RuntimeError("clearing the override did not restore the computed label")
    if not (state["history_entries"] == 2 and state["chain_valid"]
            and [item["to_label"] for item in state["history"]] == ["STREAMING", None]):
        raise RuntimeError("override history is not a complete, valid chain")
    if tamper != ["append-only", "append-only"]:
        raise RuntimeError(f"history was mutable: {tamper}")
    if budget_delta != 2:
        raise RuntimeError("override writes bypass the request budget")
    if not (unconfigured == 503 and not unconfigured_label["override_applied"]):
        raise RuntimeError("an unconfigured store was not refused")
    print(json.dumps({
        "computed_label": computed["label"], "reported_label_with_override": overridden["label"],
        "override_applied": overridden["override_applied"], "computed_label_preserved": overridden["computed_label"],
        "missing_actor_status": rejected.status_code, "cleared_current": cleared.json()["current"],
        "label_after_clear": after_clear["label"], "history_entries": state["history_entries"],
        "history_labels": [item["to_label"] for item in state["history"]],
        "chain_valid": state["chain_valid"], "tamper_attempts": tamper, "store_tables": tables,
        "request_budget_delta": budget_delta, "capacity_per_source": with_override_capacity,
        "unconfigured_store_status": unconfigured,
        "scope": "reported label only; overrides never touch source connections, broker offsets or stored records",
    }, indent=2))


if __name__ == "__main__":
    main()
