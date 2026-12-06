import copy
import http.client
import json
import os
import signal
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))
from livelens import demo_replay
from livelens import anomaly
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "scripts"))
from serve_demo_replay import BoundedHTTPServer, make_handler


class DemoReplayTests(unittest.TestCase):
    def setUp(self):
        self.kwargs = {
            "recorded_at": "2026-12-06T01:00:00.000Z",
            "input_count": 3, "unique_count": 2,
            "input_sha256": "a" * 64, "projection_sha256": "b" * 64,
            "windows": [{"minute": "2026-12-06T00:59:00Z", "count": 2}],
        }

    def test_deterministic_allowlisted_artifacts_and_honest_integrity(self):
        first = demo_replay.artifacts(**self.kwargs)
        self.assertEqual(first, demo_replay.artifacts(**copy.deepcopy(self.kwargs)))
        result = demo_replay.verify(first)
        self.assertEqual(result["mode"], "DEMO_REPLAY")
        self.assertEqual(result["source_authentication"], "not provided")
        demo = json.loads(first["demo.json"])
        self.assertIn("NOT LIVE", demo["banner"])
        self.assertEqual(demo["source_status"], "historical_not_live")
        self.assertEqual(demo["freshness_basis"], "recording time; not current live freshness")
        self.assertIn("pipeline_run_sha256", demo)
        self.assertEqual(demo["analysis"]["method"], "rolling_mad_observed_windows")
        self.assertIn("uncalibrated", demo["analysis"]["calibration"])
        self.assertNotIn("payload", first["demo.json"].decode())

    def test_recorded_public_artifact_rebuild_is_byte_identical(self):
        directory = Path(__file__).resolve().parent.parent / "evidence" / "demo_replay_usgs_verified_2026-12-06"
        files = {name: (directory / name).read_bytes() for name in ("pipeline_run.json", "demo.json", "manifest.json")}
        run = json.loads(files["pipeline_run.json"])
        rebuilt = demo_replay.artifacts(recorded_at=run["recorded_at"], input_count=run["input_observations"],
                                        unique_count=run["unique_observations"], input_sha256=run["input_sha256"],
                                        projection_sha256=run["projection_sha256"], windows=run["windows"])
        self.assertEqual(files, rebuilt)
        self.assertEqual(demo_replay.verify(files)["integrity"], "valid")
        with patch.object(anomaly, "THRESHOLD", 999):
            self.assertEqual(files, demo_replay.artifacts(
                recorded_at=run["recorded_at"], input_count=run["input_observations"],
                unique_count=run["unique_observations"], input_sha256=run["input_sha256"],
                projection_sha256=run["projection_sha256"], windows=run["windows"]))
        def keys(value):
            if isinstance(value, dict):
                return set(value) | set().union(*(keys(item) for item in value.values()))
            if isinstance(value, list):
                return set().union(*(keys(item) for item in value))
            return set()
        all_keys = set().union(*(keys(json.loads(content)) for content in files.values()))
        self.assertFalse(all_keys.intersection({"event_id", "entity_id", "user", "title", "comment",
                                                "geometry", "coordinates", "payload", "path", "place",
                                                "latitude", "longitude", "depth", "host", "filename"}))

    def test_tamper_and_unknown_fields_fail_closed(self):
        files = demo_replay.artifacts(**self.kwargs)
        for name in files:
            bad = dict(files)
            bad[name] = bad[name] + b" "
            with self.subTest(name=name), self.assertRaises(ValueError):
                demo_replay.verify(bad)
        bad = dict(files)
        demo = json.loads(bad["demo.json"])
        demo["editor"] = "not allowed"
        bad["demo.json"] = json.dumps(demo).encode()
        with self.assertRaises(ValueError):
            demo_replay.verify(bad)

    def test_input_limits_and_source_payload_are_rejected(self):
        bad = dict(self.kwargs, windows=[{"minute": "2026-12-06T00:59:00Z", "count": 2, "title": "not allowed"}])
        with self.assertRaises(ValueError):
            demo_replay.artifacts(**bad)
        with self.assertRaises(ValueError):
            demo_replay.artifacts(**dict(self.kwargs, input_count=0))
        with self.assertRaises(ValueError):
            demo_replay.artifacts(**dict(self.kwargs, unique_count=3))

    def test_v1_archive_anomaly_algorithm_is_frozen(self):
        rows = [{"minute": f"2026-12-06T00:{index:02d}:00Z", "count": count}
                for index, count in enumerate([1, 2, 3, 2, 3, 100])]
        result = demo_replay._v1_anomalies(rows)
        self.assertEqual([row["status"] for row in result],
                         ["insufficient_baseline"] * 5 + ["scored"])
        self.assertTrue(result[-1]["is_anomaly"])
        with patch.object(anomaly, "THRESHOLD", 999):
            self.assertTrue(demo_replay._v1_anomalies(rows)[-1]["is_anomaly"])

    def test_static_server_verifies_bytes_and_rejects_tampering(self):
        files = demo_replay.artifacts(**self.kwargs)
        with tempfile.TemporaryDirectory() as tmp:
            for name, content in files.items():
                with open(os.path.join(tmp, name), "wb") as stream:
                    stream.write(content)
            env = dict(os.environ, PYTHONPATH=os.path.join(os.path.dirname(__file__), "..", "src"))
            script = os.path.join(os.path.dirname(__file__), "..", "scripts", "verify_demo_replay.py")
            command = [sys.executable, script, "--directory", tmp, "--serve-check"]
            first = subprocess.run(command, env=env, capture_output=True, text=True, timeout=20, check=True)
            self.assertIn("integrity=valid", first.stdout)
            self.assertIn("source_authentication=not_provided", first.stdout)
            with open(os.path.join(tmp, "demo.json"), "ab") as stream:
                stream.write(b" ")
            second = subprocess.run(command, env=env, capture_output=True, text=True, timeout=20)
            self.assertNotEqual(second.returncode, 0)
            server = os.path.join(os.path.dirname(__file__), "..", "scripts", "serve_demo_replay.py")
            refused = subprocess.run([sys.executable, server, "--directory", tmp, "--port", "0"],
                                     env=env, capture_output=True, text=True, timeout=20)
            self.assertNotEqual(refused.returncode, 0)

    def test_unpublished_server_answers_404_instead_of_refusing_to_start(self):
        with tempfile.TemporaryDirectory() as tmp:
            env = dict(os.environ, PYTHONPATH=os.path.join(os.path.dirname(__file__), "..", "src"))
            script = os.path.join(os.path.dirname(__file__), "..", "scripts", "serve_demo_replay.py")
            parser_only = [sys.executable, script, "--directory", tmp, "--port", "0"]
            refused = subprocess.run(parser_only, env=env, capture_output=True, text=True, timeout=20)
            self.assertNotEqual(refused.returncode, 0)
            process = subprocess.Popen(
                [sys.executable, script, "--directory", tmp, "--port", "0", "--allow-unpublished"],
                env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                start_new_session=True)
            try:
                time.sleep(.5)
                self.assertIsNone(process.poll(), "server should stay up with no artifacts")
            finally:
                os.killpg(process.pid, signal.SIGTERM)
                process.wait(timeout=10)

    def test_static_server_burst_limit(self):
        files = demo_replay.artifacts(**self.kwargs)
        server = BoundedHTTPServer(("127.0.0.1", 0), make_handler(files, clock=lambda: 0.0))
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            for index in range(121):
                connection = http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=2)
                connection.request("GET", "/demo.json")
                response = connection.getresponse()
                response.read()
                self.assertEqual(response.status, 200 if index < 120 else 429)
                if index == 120:
                    self.assertEqual(response.getheader("Retry-After"), "1")
                connection.close()
        finally:
            server.shutdown()
            server.server_close()
            thread.join(timeout=5)
