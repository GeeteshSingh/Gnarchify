import json
import os
import socket
import stat
import sys
import tempfile
import time
import unittest
from pathlib import Path

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))
from livelens import local_run


class ConfigTests(unittest.TestCase):
    def test_defaults_are_isolated_and_loopback(self):
        cfg = local_run.config_from_env({})
        self.assertEqual(cfg.project, "livelens-local")
        self.assertEqual(cfg.bootstrap, "127.0.0.1:9092")
        self.assertEqual(cfg.source, "none")
        self.assertEqual(cfg.data_mode, "unspecified")
        self.assertTrue(Path(cfg.root).is_absolute())

    def test_rejects_bad_project_port_bootstrap_and_topic(self):
        cases = [
            {"LIVELENS_PROJECT": "Bad/Case"},
            {"LIVELENS_PROJECT": "../escape"},
            {"LIVELENS_API_PORT": "0"},
            {"LIVELENS_API_PORT": "abc"},
            {"LIVELENS_KAFKA_PORT": "70000"},
            {"LIVELENS_API_PORT": "9192", "LIVELENS_KAFKA_PORT": "9192"},
            {"LIVELENS_BOOTSTRAP": "example.com:9092"},
            {"LIVELENS_BOOTSTRAP": "127.0.0.1:9999", "LIVELENS_KAFKA_PORT": "9192"},
            {"LIVELENS_TOPIC": "bad topic"},
            {"LIVELENS_SOURCE": "ftp"},
            {"LIVELENS_DATA_MODE": "production"},
            {"LIVELENS_LOCAL_ROOT": "relative/path"},
            {"LIVELENS_LOCAL_ROOT": "/"},
        ]
        for env in cases:
            with self.subTest(env=env), self.assertRaises(local_run.ConfigError):
                local_run.config_from_env(env)

    def test_dashboard_is_on_by_default_with_its_own_port(self):
        cfg = local_run.config_from_env({})
        self.assertTrue(cfg.dashboard)
        self.assertEqual(cfg.frontend_port, 5173)
        self.assertIn("dashboard", local_run.blank_status(cfg)["components"])
        self.assertEqual(local_run.describe(cfg)["dashboard_url"], "http://127.0.0.1:5173")
        self.assertEqual(local_run.dashboard_url(cfg), "http://127.0.0.1:5173")
        cfg = local_run.config_from_env({"LIVELENS_FRONTEND_PORT": "5199"})
        self.assertEqual(cfg.frontend_port, 5199)
        self.assertEqual(local_run.dashboard_url(cfg), "http://127.0.0.1:5199")
        self.assertEqual(cfg.child_env()["LIVELENS_FRONTEND_PORT"], "5199")

    def test_dashboard_can_be_disabled_and_cannot_share_a_port(self):
        cfg = local_run.config_from_env({"LIVELENS_DASHBOARD": "off"})
        self.assertFalse(cfg.dashboard)
        self.assertIsNone(local_run.describe(cfg)["dashboard_url"])
        self.assertIsNone(local_run.dashboard_url(cfg))
        with self.assertRaises(local_run.ConfigError):
            local_run.config_from_env({"LIVELENS_DASHBOARD": "sometimes"})
        with self.assertRaises(local_run.ConfigError):
            local_run.config_from_env({"LIVELENS_FRONTEND_PORT": "8000", "LIVELENS_API_PORT": "8000"})

    def test_state_json_always_carries_dashboard_url(self):
        """A headless run states dashboard_url: null instead of leaving the field absent."""
        on = local_run.blank_status(local_run.config_from_env({}))
        self.assertEqual(on["dashboard_url"], "http://127.0.0.1:5173")
        off = local_run.blank_status(local_run.config_from_env({"LIVELENS_DASHBOARD": "off"}))
        self.assertIn("dashboard_url", off)
        self.assertIsNone(off["dashboard_url"])
        self.assertEqual(off["components"]["dashboard"]["state"], "pending")
        for status in (on, off):
            with tempfile.TemporaryDirectory() as tmp:
                path = Path(tmp) / "runtime.json"
                local_run.write_status(path, status)
                written = json.loads(path.read_text())
                self.assertIn("dashboard_url", written)
                self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)

    def test_replay_artifacts_default_to_the_committed_verified_set(self):
        cfg = local_run.config_from_env({})
        self.assertTrue(cfg.replay_artifacts.is_absolute())
        self.assertTrue(local_run.replay_artifacts_published(cfg))
        described = local_run.describe(cfg)
        self.assertTrue(described["replay_artifacts_published"])
        self.assertEqual(described["replay_artifacts"], str(cfg.replay_artifacts))
        with tempfile.TemporaryDirectory() as tmp:
            missing = local_run.config_from_env({"LIVELENS_REPLAY_ARTIFACTS": tmp})
            self.assertFalse(local_run.replay_artifacts_published(missing))
            self.assertFalse(local_run.blank_status(missing)["replay_artifacts_published"])
        with self.assertRaises(local_run.ConfigError):
            local_run.config_from_env({"LIVELENS_REPLAY_ARTIFACTS": "relative/artifacts"})

    def test_replay_data_mode_is_accepted(self):
        config = local_run.config_from_env({"LIVELENS_DATA_MODE": "replay", "LIVELENS_PROJECT": "replay-run"})
        self.assertEqual(config.data_mode, "replay")
        self.assertEqual(local_run.describe(config)["data_mode"], "replay")
        self.assertEqual(local_run.blank_status(config)["components"]["source"],
                         {"state": "pending", "pid": None})

    def test_wikimedia_source_requires_single_line_user_agent(self):
        with self.assertRaises(local_run.ConfigError):
            local_run.config_from_env({"LIVELENS_SOURCE": "wikimedia"})
        with self.assertRaises(local_run.ConfigError):
            local_run.config_from_env({"LIVELENS_SOURCE": "wikimedia", "LIVELENS_USER_AGENT": "a\r\nb"})
        cfg = local_run.config_from_env({"LIVELENS_SOURCE": "wikimedia", "LIVELENS_USER_AGENT": "LiveLensBot/0.1 (synthetic)"})
        self.assertEqual(cfg.child_env()["LIVELENS_USER_AGENT"], "LiveLensBot/0.1 (synthetic)")

    def test_supervisor_sets_an_override_store_under_the_state_root(self):
        from livelens import overrides
        config = local_run.config_from_env({"LIVELENS_PROJECT": "override-run",
                                           "LIVELENS_LOCAL_ROOT": os.path.join(tempfile.mkdtemp(), "state")})
        env = config.child_env()
        path = env["LIVELENS_OVERRIDE_DB"]
        self.assertTrue(os.path.isabs(path))
        self.assertEqual(path, str(config.root / "overrides.sqlite3"))
        log = overrides.open_log(env)
        self.assertIsNotNone(log)
        try:
            log.append("upload.csv", "operator", "supervisor default check", "UNKNOWN", "STREAMING")
            state = log.read("upload.csv")
        finally:
            log.close()
        self.assertEqual(state["current"]["label"], "STREAMING")
        self.assertTrue(state["chain_valid"])
        self.assertEqual(oct(os.stat(path).st_mode)[-3:], "600")

    def test_compose_command_namespaces_project_and_volumes(self):
        cfg = local_run.config_from_env({"LIVELENS_PROJECT": "gnar-check", "LIVELENS_KAFKA_PORT": "9192"})
        command = local_run.compose_command(cfg, "up", "-d", "kafka")
        self.assertEqual(command[:4], ["docker", "compose", "-p", "gnar-check"])
        self.assertTrue(any(item.endswith("docker-compose.local.yml") for item in command))
        env = local_run.compose_env(cfg)
        self.assertEqual(env["LIVELENS_KAFKA_CONTAINER"], "gnar-check-kafka")
        self.assertEqual(env["LIVELENS_KAFKA_VOLUME"], "gnar-check-kafka-data")
        self.assertEqual(env["LIVELENS_KAFKA_PORT"], "9192")

    def test_status_is_private_and_secret_free(self):
        with tempfile.TemporaryDirectory() as tmp:
            cfg = local_run.config_from_env({"LIVELENS_PROJECT": "status-check", "LIVELENS_LOCAL_ROOT": tmp,
                                             "LIVELENS_SOURCE": "wikimedia",
                                             "LIVELENS_USER_AGENT": "LiveLensBot/0.1 (secret-contact)"})
            status = local_run.blank_status(cfg)
            status["last_error"] = "x" * 5000
            local_run.write_status(cfg.runtime_file, status)
            mode = stat.S_IMODE(cfg.runtime_file.stat().st_mode)
            self.assertEqual(mode, 0o600)
            text = cfg.runtime_file.read_text()
            self.assertNotIn("secret-contact", text)
            self.assertNotIn("secret-contact", json.dumps(local_run.describe(cfg)))
            self.assertLessEqual(len(json.loads(text)["last_error"]), local_run.MAX_ERROR)
            self.assertFalse(json.loads(text)["secrets_included"])

    def test_port_probe_detects_busy_port(self):
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            sock.listen(1)
            port = sock.getsockname()[1]
            self.assertFalse(local_run.port_available(port))
        deadline = time.monotonic() + 5
        while not local_run.port_available(port) and time.monotonic() < deadline:
            time.sleep(0.05)
        self.assertTrue(local_run.port_available(port), "port was not released after close")
