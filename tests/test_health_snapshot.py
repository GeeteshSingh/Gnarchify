import contextlib
import json
import os
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from fastapi.testclient import TestClient

from livelens import api, health, pipeline, silver
from support import clean_env

def passing(reason="probe passed"):
    return health._check("pass", reason, evidence_ref="probe:test")


def unknown(reason="not configured"):
    return health._check("unknown", reason, evidence_ref="probe:test")


def failing(reason="simulated direct failure"):
    return health._check("fail", reason, evidence_ref="probe:test")


def iso(moment):
    return moment.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


class SnapshotTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.db = os.path.join(self.tmp.name, "projection.db")
        silver.Silver(self.db).close()
        self.source_db = os.path.join(self.tmp.name, "source.db")
        pipeline.SourceState(self.source_db).close()
        self.env = {"LIVELENS_DB": self.db, "LIVELENS_SOURCE_DB": self.source_db,
                    "LIVELENS_DATA_MODE": "live"}

    def controlled(self, broker="pass", topics="pass"):
        """Make infrastructure probes deterministic so a test owns every status it asserts."""
        stack = contextlib.ExitStack()
        self.addCleanup(stack.close)
        stack.enter_context(patch.object(
            health, "probe_broker", lambda env: passing("broker metadata") if broker == "pass" else failing("broker down")))
        stack.enter_context(patch.object(
            health, "probe_topic",
            lambda *args, **kwargs: (lambda env: passing("topic present") if topics == "pass" else failing("topic metadata unavailable"))))
        stack.enter_context(patch.object(health, "probe_registry", lambda env: unknown("registry not configured")))
        stack.enter_context(patch.object(health, "probe_dashboard", lambda env: unknown("not monitored")))
        return stack

    def component(self, snapshot, cid):
        return next(item for item in snapshot["components"] if item["id"] == cid)

    def acknowledge(self, moment=None):
        moment = moment or datetime.now(timezone.utc)
        state = pipeline.SourceState(self.source_db)
        state.acknowledge("https://example.test/stream", pipeline.BRONZE, "cursor")
        with state.db:
            state.db.execute("UPDATE source_state SET acknowledged_at=?", (iso(moment),))
        state.close()

    def test_snapshot_shape_is_typed_and_bounded(self):
        self.controlled()
        snapshot = health.build_snapshot(self.env)
        self.assertEqual(snapshot["schema"], health.SCHEMA)
        self.assertIn(snapshot["overall"]["status"], (health.GREEN, health.AMBER, health.RED, health.GREY))
        for component in snapshot["components"]:
            self.assertEqual(set(component),
                             {"id", "kind", "status", "basis", "observed_at", "freshness_deadline",
                              "check", "dependency_impact", "metrics", "evidence_ref"})
            self.assertIn(component["status"], (health.GREEN, health.AMBER, health.RED, health.GREY))
            self.assertIn(component["check"]["result"], ("pass", "fail", "unknown"))
            self.assertIsInstance(component["dependency_impact"]["affected"], list)
        ids = {node["id"] for node in snapshot["topology"]["nodes"]}
        self.assertEqual(ids, {component["id"] for component in snapshot["components"]})
        for edge in snapshot["topology"]["edges"]:
            self.assertIn(edge["kind"], ("data", "control"))
            self.assertIn(edge["from"], ids)
            self.assertIn(edge["to"], ids)
        self.assertIn("silver", ids)
        self.assertTrue(any(edge["kind"] == "data" for edge in snapshot["topology"]["edges"]))
        self.assertTrue(any(edge["kind"] == "control" for edge in snapshot["topology"]["edges"]))
        rendered = json.dumps(snapshot)
        self.assertNotIn(self.tmp.name, rendered)
        self.assertNotIn("user-agent", rendered.lower())
        self.assertNotIn("cursor", rendered)

    def test_direct_failure_is_red_and_downstream_is_not_inferred_dead(self):
        self.controlled(broker="fail", topics="fail")
        snapshot = health.build_snapshot(self.env)
        self.assertEqual(self.component(snapshot, "kafka")["status"], health.RED)
        self.assertEqual(self.component(snapshot, "bronze")["status"], health.RED)
        silver_component = self.component(snapshot, "silver")
        self.assertEqual(silver_component["status"], health.AMBER)
        self.assertEqual(silver_component["check"]["result"], "pass")
        self.assertIn("bronze", silver_component["dependency_impact"]["affected"])
        self.assertEqual(snapshot["overall"]["status"], health.RED)

    def test_dependency_impact_marks_dependants_amber_not_red(self):
        self.controlled()
        with patch.object(health, "probe_source_wikimedia", lambda env: failing("stream ended")):
            snapshot = health.build_snapshot(self.env)
        source = self.component(snapshot, "source:wikimedia.recentchange")
        self.assertEqual(source["status"], health.RED)
        for cid in ("bronze", "silver", "gold", "api"):
            component = self.component(snapshot, cid)
            self.assertIn(component["status"], (health.AMBER, health.GREY), cid)
            self.assertNotEqual(component["status"], health.RED, cid)
        self.assertEqual(self.component(snapshot, "bronze")["check"]["result"], "pass")
        self.assertIn("source:wikimedia.recentchange",
                      self.component(snapshot, "bronze")["dependency_impact"]["affected"])
        self.assertIn("depends on source:wikimedia.recentchange",
                      self.component(snapshot, "bronze")["dependency_impact"]["reason"])
        # An amber component's reason must say why it is amber, not read like success.
        self.assertIn("amber because it depends on", self.component(snapshot, "bronze")["check"]["reason"])
        self.assertIn("stream ended", self.component(snapshot, "bronze")["check"]["reason"])
        self.assertIn("amber because it depends on", self.component(snapshot, "api")["check"]["reason"])

    def test_unmonitored_reasons_state_what_is_true_and_that_it_is_not_a_fault(self):
        self.assertIn("not a fault", health.probe_registry({})["reason"])
        self.assertIn("unknown does not mean", health.probe_dashboard({})["reason"])
        self.assertIn("API answered", health.probe_api({}, None)["reason"])
        self.assertEqual(health.probe_api({}, None)["result"], "pass")

    def test_recovery_returns_green(self):
        self.controlled()
        broken = os.path.join(self.tmp.name, "broken.db")
        with open(broken, "wb") as stream:
            stream.write(b"not a database")
        failing_snapshot = health.build_snapshot(dict(self.env, LIVELENS_DB=broken))
        self.assertEqual(self.component(failing_snapshot, "silver")["status"], health.RED)
        self.assertEqual(failing_snapshot["overall"]["status"], health.RED)
        self.acknowledge()
        recovered = health.build_snapshot(self.env)
        self.assertEqual(self.component(recovered, "silver")["status"], health.GREEN)
        self.assertEqual(self.component(recovered, "source:wikimedia.recentchange")["status"], health.GREEN)
        self.assertNotEqual(recovered["overall"]["status"], health.RED)

    def test_stale_and_unknown_never_read_green(self):
        self.controlled()
        self.acknowledge(datetime.now(timezone.utc) - timedelta(hours=2))
        stale = self.component(health.build_snapshot(self.env), "source:wikimedia.recentchange")
        self.assertEqual(stale["status"], health.GREY)
        self.assertIn("stale", stale["check"]["reason"])
        unknown = self.component(health.build_snapshot({}), "silver")
        self.assertEqual(unknown["status"], health.GREY)
        self.assertEqual(unknown["check"]["result"], "unknown")
        self.assertIsNone(unknown["observed_at"])
        self.assertEqual(self.component(health.build_snapshot({}), "schema_registry")["status"], health.GREY)

    def test_one_source_outage_does_not_mark_another_source_failed(self):
        poll_db = os.path.join(self.tmp.name, "poll.db")
        from livelens import bounded_sources
        import time
        state = bounded_sources.PollState(poll_db)
        state.claim("https://earthquake.usgs.gov/feed", time.time())
        with state.db:
            state.db.execute("UPDATE polls SET stage='idle'")
        state.close()
        env = dict(self.env, LIVELENS_USGS_POLL_DB=poll_db)
        self.controlled()
        with patch.object(health, "probe_source_wikimedia", lambda env: failing("stream ended")):
            snapshot = health.build_snapshot(env)
        wikipedia = self.component(snapshot, "source:wikimedia.recentchange")
        usgs = self.component(snapshot, "source:usgs.earthquake.summary")
        self.assertEqual(wikipedia["status"], health.RED)
        self.assertEqual(usgs["status"], health.GREEN)
        self.assertGreater(usgs["metrics"]["attempts"], 0)
        self.assertNotIn("source:wikimedia.recentchange", usgs["dependency_impact"]["affected"])
        self.assertEqual(usgs["check"]["result"], "pass")

    def test_replay_without_recorded_snapshot_is_grey(self):
        with patch.object(health, "probe_broker", side_effect=AssertionError("no probing in replay")):
            snapshot = health.build_snapshot(dict(self.env, LIVELENS_DATA_MODE="replay"))
        self.assertEqual(snapshot["mode"], "replay")
        self.assertEqual(snapshot["overall"]["status"], health.GREY)
        self.assertTrue(all(component["status"] == health.GREY for component in snapshot["components"]))
        self.assertEqual(snapshot["replay"]["recorded"], False)
        self.assertIn("no recorded health snapshot", snapshot["replay"]["reason"])

    def test_replay_uses_recorded_statuses_only(self):
        self.controlled()
        recorded = health.build_snapshot(self.env)
        path = os.path.join(self.tmp.name, "health.json")
        with open(path, "w", encoding="utf-8") as stream:
            json.dump(recorded, stream)
        with patch.object(health, "probe_broker", side_effect=AssertionError("no probing in replay")), \
             patch.object(health, "probe_silver", side_effect=AssertionError("no probing in replay")):
            snapshot = health.build_snapshot(dict(self.env, LIVELENS_DATA_MODE="replay",
                                                 LIVELENS_HEALTH_SNAPSHOT=path))
        self.assertEqual(snapshot["mode"], "replay")
        self.assertTrue(snapshot["replay"]["recorded"])
        self.assertTrue(all(component["basis"] == "recorded" for component in snapshot["components"]))
        self.assertEqual({component["id"]: component["status"] for component in snapshot["components"]},
                         {component["id"]: component["status"] for component in recorded["components"]})
        self.assertNotIn("dashboard", {component["id"] for component in recorded["components"]} - {
            component["id"] for component in snapshot["components"]})

    def test_replay_reports_recorded_statuses_without_repropagating(self):
        self.controlled()
        recorded = health.build_snapshot(self.env)
        for component in recorded["components"]:
            if component["id"] == "source:wikimedia.recentchange":
                component["status"] = health.RED
                component["check"] = {"result": "fail", "reason": "recorded failure"}
            if component["id"] == "bronze":
                component["status"] = health.GREEN
                component["dependency_impact"] = {"affected": [], "reason": None}
        path = os.path.join(self.tmp.name, "recorded.json")
        with open(path, "w", encoding="utf-8") as stream:
            json.dump(recorded, stream)
        with patch.object(health, "probe_broker", side_effect=AssertionError("no probing in replay")):
            snapshot = health.build_snapshot(dict(self.env, LIVELENS_DATA_MODE="replay",
                                                 LIVELENS_HEALTH_SNAPSHOT=path))
        bronze = self.component(snapshot, "bronze")
        self.assertEqual(bronze["status"], health.GREEN)
        self.assertEqual(bronze["dependency_impact"], {"affected": [], "reason": None})
        self.assertEqual(self.component(snapshot, "source:wikimedia.recentchange")["status"], health.RED)
        self.assertEqual(snapshot["overall"]["status"], health.RED)
        self.assertIn("not recomputed", snapshot["limits"]["replay_rule"])

    def test_api_budget_metrics_are_measured_not_invented(self):
        from livelens.api_limits import RequestBudget
        budget = RequestBudget(capacity=4, refill_per_second=0, clock=lambda: 0)
        for _ in range(4):
            self.assertIsNone(budget.acquire())
        check = health.probe_api(self.env, budget)
        self.assertEqual(check["result"], "pass")
        self.assertEqual(check["metrics"]["remaining"], 0)
        self.assertEqual(check["data"], "degraded")
        self.assertEqual(budget.snapshot()["remaining"], 0)
        fresh = health.probe_api(self.env, RequestBudget(capacity=4, refill_per_second=0, clock=lambda: 0))
        self.assertEqual(fresh["data"], "fresh")
        self.assertEqual(fresh["metrics"]["remaining"], 4)
        without_budget = health.probe_api(self.env, None)
        self.assertEqual(without_budget["result"], "pass")
        self.assertNotIn("remaining", without_budget["metrics"])

    def test_api_endpoint_serves_the_snapshot(self):
        with clean_env({"LIVELENS_DB": self.db, "LIVELENS_SOURCE_DB": self.source_db}):
            os.environ.pop("LIVELENS_KAFKA_BOOTSTRAP", None)
            response = TestClient(api.app).get("/health/snapshot")
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload["schema"], health.SCHEMA)
        self.assertEqual(self.component(payload, "kafka")["status"], health.GREY)


if __name__ == "__main__":
    unittest.main()
