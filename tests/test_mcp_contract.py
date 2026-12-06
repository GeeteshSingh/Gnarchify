import json
import os
import sqlite3
import sys
import tempfile
import threading
import time
import unittest
from contextlib import ExitStack

import uvicorn

from livelens import api, silver
from livelens.mcp import tools
from livelens.mcp.backends import ApiBackend
from livelens.mcp.server import serve
from support import clean_env

EXPECTED_TOOLS = {
    "get_pipeline_health", "get_source_classification", "get_consumer_lag",
    "get_data_quality_metrics", "get_recent_anomalies", "inspect_dead_letter_events",
    "get_pipeline_lineage", "get_recovery_history",
}

TOOL_ARGS = {
    "get_pipeline_health": {},
    "get_source_classification": {},
    "get_consumer_lag": {},
    "get_data_quality_metrics": {},
    "get_recent_anomalies": {},
    "inspect_dead_letter_events": {},
    "get_pipeline_lineage": {},
    "get_recovery_history": {},
}


def _seed(db_path, evidence_path):
    silver.Silver(db_path).close()
    conn = sqlite3.connect(db_path)
    with conn:
        conn.execute("INSERT INTO events VALUES (?,?,?,?,?,?,?)",
                     ("evt-1", "entity-1", "2026-12-07T02:00:00.000Z", "2026-12-07T02:00:01.000Z",
                      "a" * 64, "b" * 64, "wikimedia.recentchange"))
        conn.execute("INSERT INTO events VALUES (?,?,?,?,?,?,?)",
                     ("evt-2", "entity-2", "2026-12-07T02:01:00.000Z", "2026-12-07T02:01:01.000Z",
                      "c" * 64, "d" * 64, "wikimedia.recentchange"))
        conn.execute("INSERT INTO quarantine VALUES (?,?,?,?,?,?)",
                     ("livelens.quarantine.raw.v1", 0, 145, "wikimedia.recentchange",
                      "Q_SCHEMA_INVALID", "e" * 64))
        conn.execute("INSERT INTO consumer_health VALUES (1,0,0,NULL,NULL,NULL,?)",
                     ("2026-12-07T02:00:02.000Z",))
    conn.close()
    evidence = {
        "lag": {"basis": "recorded_lag_evidence", "group": "livelens-silver",
                "observed_at": "2026-12-07T02:30:00.000Z",
                "partitions": [{"topic": "livelens.bronze.raw.v1", "group": "livelens-silver",
                                "partition": 0, "committed_offset": 8800, "end_offset": 12000,
                                "lag": 3200, "observed_at": "2026-12-07T02:30:00.000Z"}]},
        "recovery": [{"scenario": "broker_restart", "started_at": "2026-12-07T02:10:00.000Z",
                      "recovered_at": "2026-12-07T02:10:12.500Z", "recovery_seconds": 12.5,
                      "evidence_id": "recovery:broker_restart@2026-12-07T02:10:00.000Z"}],
    }
    with open(evidence_path, "w", encoding="utf-8") as stream:
        json.dump(evidence, stream)


class McpContractTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.stack = ExitStack()
        cls.tmp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.tmp.cleanup)
        db_path = os.path.join(cls.tmp.name, "projection.db")
        evidence_path = os.path.join(cls.tmp.name, "v3_evidence.json")
        _seed(db_path, evidence_path)
        cls.stack.enter_context(clean_env({"LIVELENS_DB": db_path,
                                           "LIVELENS_V3_EVIDENCE": evidence_path,
                                           "LIVELENS_DATA_MODE": "live"}))
        cls.addClassCleanup(cls.stack.close)
        config = uvicorn.Config(api.app, host="127.0.0.1", port=0, log_level="error")
        cls.server = uvicorn.Server(config)
        cls.server.install_signal_handlers = lambda: None
        cls.thread = threading.Thread(target=cls.server.run, daemon=True)
        cls.thread.start()
        deadline = time.monotonic() + 10
        while not cls.server.started and time.monotonic() < deadline:
            time.sleep(0.02)
        if not cls.server.started:
            raise RuntimeError("uvicorn did not start")
        port = cls.server.servers[0].sockets[0].getsockname()[1]
        cls.backend = ApiBackend(f"http://127.0.0.1:{port}")
        cls.port = port

    @classmethod
    def tearDownClass(cls):
        cls.server.should_exit = True
        cls.thread.join(timeout=5)

    def test_tools_list_is_exactly_the_eight_spec_tools(self):
        listed = tools.tool_definitions()
        self.assertEqual({tool["name"] for tool in listed}, EXPECTED_TOOLS)
        self.assertEqual(len(listed), 8)
        for tool in listed:
            self.assertEqual(tool["inputSchema"]["type"], "object")
            self.assertFalse(tool["inputSchema"]["additionalProperties"])

    def test_every_tool_calls_the_running_api(self):
        for name in EXPECTED_TOOLS:
            with self.subTest(tool=name):
                result = tools.invoke(name, TOOL_ARGS[name], self.backend)
                self.assertTrue(result["read_only"])
                self.assertTrue(result["bounded"])
                self.assertTrue(result["evidence_id"].startswith("sha256:"))
                self.assertIsInstance(result["data"], dict)
                self.assertTrue(result["data"])

    def test_lag_and_recovery_use_configured_evidence(self):
        lag = tools.invoke("get_consumer_lag", {}, self.backend)["data"]
        self.assertTrue(lag["available"])
        self.assertEqual(lag["partitions"][0]["lag"], 3200)
        recovery = tools.invoke("get_recovery_history", {}, self.backend)["data"]
        self.assertTrue(recovery["available"])
        self.assertEqual(recovery["recoveries"][0]["scenario"], "broker_restart")

    def test_dead_letters_and_quality_read_the_projection(self):
        dlq = tools.invoke("inspect_dead_letter_events", {}, self.backend)["data"]
        self.assertEqual(dlq["entries"][0]["offset"], 145)
        self.assertEqual(dlq["entries"][0]["reason"], "Q_SCHEMA_INVALID")
        quality = tools.invoke("get_data_quality_metrics", {}, self.backend)["data"]
        self.assertEqual(quality["quarantined_total"], 1)
        self.assertEqual(quality["quarantine_reasons"]["Q_SCHEMA_INVALID"], 1)

    def test_invalid_arguments_produce_a_stable_error_code(self):
        with self.assertRaises(tools.ToolError) as caught:
            tools.invoke("inspect_dead_letter_events", {"limit": 99999}, self.backend)
        self.assertEqual(caught.exception.code, "invalid_argument")
        with self.assertRaises(tools.ToolError) as caught:
            tools.invoke("get_source_classification", {"source": "nope"}, self.backend)
        self.assertEqual(caught.exception.code, "invalid_argument")
        with self.assertRaises(tools.ToolError) as caught:
            tools.invoke("does_not_exist", {}, self.backend)
        self.assertEqual(caught.exception.code, "unknown_tool")

    def test_unreachable_api_is_a_reported_error_not_a_crash(self):
        dead = ApiBackend("http://127.0.0.1:1")
        with self.assertRaises(tools.ToolError) as caught:
            tools.invoke("get_pipeline_health", {}, dead)
        self.assertEqual(caught.exception.code, "api_unavailable")
        envelope = tools.error_result("get_pipeline_health", caught.exception)
        self.assertTrue(envelope["is_error"])
        self.assertEqual(envelope["error"]["code"], "api_unavailable")

    def test_non_loopback_api_base_is_refused(self):
        with self.assertRaises(tools.ToolError):
            ApiBackend("http://10.0.0.5:8000")

    def test_stdio_server_round_trip(self):
        import io
        stdin = io.StringIO(json.dumps({"jsonrpc": "2.0", "id": 1, "method": "tools/list"}) + "\n")
        stdout = io.StringIO()
        serve(self.backend, stdin=stdin, stdout=stdout, stderr=io.StringIO())
        response = json.loads(stdout.getvalue())
        self.assertEqual(len(response["result"]["tools"]), 8)


if __name__ == "__main__":
    unittest.main()
