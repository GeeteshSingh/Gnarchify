"""V1-09: real captures, labels and the frozen scoring path stay honest.

These tests guard the properties the evidence claims:

- the detector config hash is still the frozen one, so the recorded scores belong
  to ``b8fb072880a5cc1c`` and not to a moved threshold;
- every capture file matches the digest in its manifest and in the label file;
- every labelled window is in the label vocabulary and the sources cover at
  least three windows each (AC-V1-06);
- the capture tool refuses to contact a provider without an approved agent;
- window slicing rebases arrivals into ``[0, eval_time]`` without inventing any.
"""
from __future__ import annotations

import hashlib
import importlib.util
import json
import os
import subprocess
import sys
import tempfile
import unittest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(ROOT, "src"))

from livelens.detect.workload import DetectorConfig  # noqa: E402
from livelens.eval.runner import config_hash       # noqa: E402

FROZEN_HASH = "b8fb072880a5cc1c"
LABELS = os.path.join(ROOT, "tests", "fixtures", "real", "real_feed_labels_2026-12-06.json")


def _module(name: str, rel: str):
    spec = importlib.util.spec_from_file_location(name, os.path.join(ROOT, rel))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


class FrozenDetectorTest(unittest.TestCase):
    def test_frozen_config_hash_unchanged(self):
        self.assertEqual(config_hash(DetectorConfig(), 5.0, 3), FROZEN_HASH)


class RealLabelsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with open(LABELS, "r", encoding="utf-8") as fh:
            cls.doc = json.load(fh)

    def test_rule_digest_matches_labelled_rule(self):
        rule = os.path.join(ROOT, "docs", "DETECTOR_LABELLING_RULE.md")
        self.assertEqual(self.doc["rule_sha256"], _sha256(rule))

    def test_captures_exist_and_digests_match(self):
        for cap in self.doc["captures"]:
            path = os.path.join(ROOT, cap["capture"])
            man_path = os.path.join(ROOT, cap["manifest"])
            self.assertTrue(os.path.exists(path), path)
            with open(man_path, "r", encoding="utf-8") as fh:
                man = json.load(fh)
            digest = _sha256(path)
            self.assertEqual(digest, cap["sha256"])
            self.assertEqual(digest, man["sha256"])
            self.assertGreater((man.get("counts") or {}).get("events", 0), 0, man_path)

    def test_each_source_has_at_least_three_windows(self):
        counts = {}
        for cap in self.doc["captures"]:
            counts[cap["source_type"]] = counts.get(cap["source_type"], 0) + len(cap["windows"])
        for source, n in counts.items():
            self.assertGreaterEqual(n, 3, source)

    def test_window_labels_and_spans(self):
        allowed = {"STREAMING", "MICRO_BATCH", "BATCH", "UNKNOWN"}
        ids = set()
        for cap in self.doc["captures"]:
            for w in cap["windows"]:
                self.assertIn(w["label"], allowed)
                self.assertTrue(set(w.get("lenient") or [w["label"]]) <= allowed)
                self.assertIn(w["label"], w.get("lenient") or [w["label"]])
                self.assertLess(w["start_s"], w["end_s"])
                if not w.get("eof"):
                    self.assertGreaterEqual(w["end_s"] - w["start_s"], 120.0,
                                            "a non-EOF window shorter than 120 s cannot satisfy R1")
                self.assertNotIn(w["id"], ids)
                ids.add(w["id"])


class CaptureAgentPolicyTest(unittest.TestCase):
    def _run(self, env_ua):
        env = {k: v for k, v in os.environ.items() if k != "LIVELLENS_USER_AGENT"}
        if env_ua is not None:
            env["LIVELLENS_USER_AGENT"] = env_ua
        return subprocess.run(
            [sys.executable, os.path.join(ROOT, "scripts", "capture_real_feeds.py"),
             "wikimedia", "--seconds", "1", "--out", tempfile.mkdtemp()],
            env=env, capture_output=True, text=True, timeout=30)

    def test_refuses_without_agent(self):
        r = self._run(None)
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("LIVELLENS_USER_AGENT", r.stderr)

    def test_refuses_placeholder_contact(self):
        r = self._run("LiveLens/0.1 (research; contact: someone@example.invalid)")
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("placeholder", r.stderr)

    def test_accepts_url_contact(self):
        mod = _module("capture_real_feeds", os.path.join("scripts", "capture_real_feeds.py"))
        from unittest import mock
        with mock.patch.dict(os.environ, {"LIVELLENS_USER_AGENT":
                                          "LiveLens/0.1 (+https://github.com/GeeteshSingh/Gnarchify)"}):
            self.assertIn("LiveLens/", mod.approved_user_agent())


class DescribeCaptureTest(unittest.TestCase):
    def test_sees_a_poll_schedule(self):
        mod = _module("describe_capture", os.path.join("scripts", "describe_capture.py"))
        arrivals = sorted(p * 60.0 + k * 0.00005 for p in range(8) for k in range(12))
        out = mod.summarize(arrivals)
        self.assertEqual(out["arrivals"], 96)
        self.assertEqual(out["x10"]["bursts"], 8)
        self.assertAlmostEqual(out["x10"]["period_median_s"], 60.0, places=6)
        self.assertLess(out["x10"]["duty"], 0.01)


class WindowSlicingTest(unittest.TestCase):
    def test_build_traces_rebases_without_inventing_arrivals(self):
        mod = _module("evaluate_real_feeds", os.path.join("scripts", "evaluate_real_feeds.py"))
        doc = {
            "rule_sha256": _sha256(os.path.join(ROOT, "docs", "DETECTOR_LABELLING_RULE.md")),
            "captures": [],
        }
        with tempfile.TemporaryDirectory() as td:
            cap = os.path.join(td, "cap.jsonl")
            with open(cap, "w", encoding="utf-8") as fh:
                for t in (0.0, 10.0, 130.0, 140.0, 300.0):
                    fh.write(json.dumps({"a": t}) + "\n")
            man = {"sha256": _sha256(cap), "source_id": "x", "transport": "SSE",
                   "counts": {"events": 5}, "size_bytes": os.path.getsize(cap)}
            mpath = os.path.join(td, "cap.manifest.json")
            with open(mpath, "w", encoding="utf-8") as fh:
                json.dump(man, fh)
            doc["captures"].append({
                "capture": cap, "manifest": mpath, "sha256": man["sha256"],
                "source_type": "test", "windows": [
                    {"id": "w1", "start_s": 120.0, "end_s": 300.0, "label": "STREAMING"}]})
            # build_traces resolves paths against ROOT, so make them absolute
            traces, prov, integrity = mod.build_traces(doc)
        self.assertEqual(len(traces), 1)
        self.assertEqual(traces[0].arrivals, [10.0, 20.0])
        self.assertTrue(all(0.0 <= a <= traces[0].eval_time for a in traces[0].arrivals))
        self.assertTrue(integrity[0]["ok"])


if __name__ == "__main__":
    unittest.main()
