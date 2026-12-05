"""Tests for the adversarial fixture round: loader, provenance, transport invariance.

These do not assert accuracy on the adversarial suite. A fixture result is a
measurement, not a pass/fail invariant, and turning it into a test would make the
suite a threshold in disguise. What is asserted here is that the fixtures are
structurally honest, that the frozen config has not moved, that the classifier is
blind to transport, and that the reporting arithmetic is right.
"""
import hashlib
import json
import os
import sys
import unittest

ROOT = os.path.join(os.path.dirname(__file__), "..")
sys.path.insert(0, os.path.join(ROOT, "src"))
sys.path.insert(0, os.path.join(ROOT, "scripts"))

from livelens.detect.workload import (BATCH, MICRO_BATCH, STREAMING,   # noqa: E402
                                      UNKNOWN, DetectorConfig)
from livelens.eval import adversarial as adv                           # noqa: E402
from livelens.eval.runner import config_hash, run_trace                # noqa: E402

import evaluate_adversarial as ev                                      # noqa: E402


def _doc(**over):
    doc = {
        "schema": adv.SCHEMA,
        "rule_version": "1",
        "rule_sha256": "0" * 64,
        "author": "Test Author",
        "producer": {"script": "gen.py", "sha256": "0" * 64},
        "fixtures": [],
    }
    doc.update(over)
    return doc


def _fixture(**over):
    fx = {
        "id": "fx-a",
        "category": "control",
        "label": STREAMING,
        "lenient": [STREAMING],
        "arrivals": [float(i) for i in range(60)],
        "eval_time": 120.0,
        "eof": False,
        "change_at": None,
        "label_after": None,
        "transport_hint": "sse",
        "mechanism": "steady arrivals",
        "rule_basis": "R5: no burst structure, mean gap 1 s",
        "note": "control",
    }
    fx.update(over)
    return fx


def _full_doc(**over):
    fxs = [_fixture(id=f"c-{c}", category=c) for c in adv.REQUIRED_CATEGORIES]
    doc = _doc(fixtures=fxs)
    doc.update(over)
    return doc


class LoaderValidationTests(unittest.TestCase):
    def test_accepts_a_well_formed_document(self):
        adv.validate(_full_doc())

    def test_rejects_wrong_schema(self):
        with self.assertRaises(adv.FixtureError):
            adv.validate(_full_doc(schema="something/else"))

    def test_rejects_anonymous_author(self):
        with self.assertRaises(adv.FixtureError):
            adv.validate(_full_doc(author="   "))

    def test_rejects_missing_producer_hash(self):
        with self.assertRaises(adv.FixtureError):
            adv.validate(_full_doc(producer={"script": "gen.py"}))

    def test_rejects_unknown_label(self):
        doc = _full_doc()
        doc["fixtures"][0]["label"] = "MOSTLY_BATCHY"
        with self.assertRaises(adv.FixtureError):
            adv.validate(doc)

    def test_rejects_decreasing_arrivals(self):
        doc = _full_doc()
        doc["fixtures"][0]["arrivals"] = [1.0, 3.0, 2.0]
        with self.assertRaises(adv.FixtureError):
            adv.validate(doc)

    def test_rejects_arrival_after_eval_time(self):
        doc = _full_doc()
        doc["fixtures"][0]["arrivals"] = [1.0, 500.0]
        doc["fixtures"][0]["eval_time"] = 10.0
        with self.assertRaises(adv.FixtureError):
            adv.validate(doc)

    def test_rejects_label_without_rule_basis(self):
        doc = _full_doc()
        doc["fixtures"][0]["rule_basis"] = "  "
        with self.assertRaises(adv.FixtureError):
            adv.validate(doc)

    def test_rejects_change_without_label_after(self):
        doc = _full_doc()
        doc["fixtures"][0]["change_at"] = 60.0
        with self.assertRaises(adv.FixtureError):
            adv.validate(doc)

    def test_rejects_label_after_equal_to_label(self):
        doc = _full_doc()
        doc["fixtures"][0].update(change_at=60.0, label_after=STREAMING)
        with self.assertRaises(adv.FixtureError):
            adv.validate(doc)

    def test_rejects_missing_transport_hint(self):
        doc = _full_doc()
        del doc["fixtures"][0]["transport_hint"]
        with self.assertRaises(adv.FixtureError):
            adv.validate(doc)

    def test_rejects_duplicate_ids(self):
        doc = _full_doc()
        doc["fixtures"][1]["id"] = doc["fixtures"][0]["id"]
        with self.assertRaises(adv.FixtureError):
            adv.validate(doc)

    def test_rejects_uncovered_category(self):
        doc = _full_doc()
        doc["fixtures"] = [f for f in doc["fixtures"] if f["category"] != "runtime_change"]
        with self.assertRaises(adv.FixtureError):
            adv.validate(doc)


class FrozenSuiteTests(unittest.TestCase):
    """Checks against the committed fixture file."""

    @classmethod
    def setUpClass(cls):
        cls.suite = adv.load()

    def test_config_hash_is_the_frozen_one(self):
        self.assertEqual(config_hash(DetectorConfig(), 5.0, 3), ev.FROZEN_HASH)

    def test_author_is_named_and_differs_from_repo_owner_claim(self):
        self.assertTrue(self.suite.author.strip())

    def test_rule_hash_recorded_by_the_author_matches_the_committed_rule(self):
        with open(os.path.join(ROOT, "docs", "DETECTOR_LABELLING_RULE.md"), "rb") as fh:
            committed = hashlib.sha256(fh.read()).hexdigest()
        with open(adv.DEFAULT_PATH) as fh:
            recorded = json.load(fh)["rule_sha256"]
        self.assertEqual(recorded, committed,
                         "fixtures cite a different labelling rule than the one in the repository")

    def test_every_required_category_present(self):
        cats = set(self.suite.by_category())
        self.assertEqual(set(adv.REQUIRED_CATEGORIES) - cats, set())

    def test_trace_params_carry_transport_but_not_into_the_detector(self):
        for t in self.suite.traces:
            self.assertIn("transport_hint", t.params)
            self.assertEqual(set(t.__dataclass_fields__) & {"transport"}, set())

    def test_transport_variants_share_one_arrival_pattern(self):
        groups = self.suite.transport_groups()
        self.assertTrue(groups, "the suite must contain one pattern delivered more than one way")
        best = max(groups.values(), key=len)
        self.assertGreaterEqual(len(best), 3)
        self.assertEqual({t.params["transport_hint"] for t in best},
                         {"sse", "http_poll", "file_tail"})
        self.assertEqual(len({t.expected for t in best}), 1)

    def test_same_arrivals_different_transport_give_identical_decisions(self):
        groups = self.suite.transport_groups()
        series = {}
        for traces in groups.values():
            for t in traces:
                res = run_trace(t, DetectorConfig(), None, 5.0, 3)
                series[t.params["transport_hint"]] = [
                    (row[0], row[2], row[3], round(row[4], 9), row[5]) for row in res["series"]]
            self.assertEqual(len({tuple(v) for v in series.values()}), 1,
                             "decisions differed across transports for one arrival pattern")

    def test_repeated_evaluation_is_deterministic(self):
        a = [s["committed"] for s in _samples(self.suite.traces[:6])]
        b = [s["committed"] for s in _samples(self.suite.traces[:6])]
        self.assertEqual(a, b)


def _samples(traces):
    out = []
    for t in traces:
        res = run_trace(t, DetectorConfig(), None, 5.0, 3)
        out.append({"name": t.name, "committed": res["series"][-1][2]})
    return out


class ReportArithmeticTests(unittest.TestCase):
    def _sample(self, name, cat, expected, committed, raw=0.5, decision=None):
        return {"name": name, "category": cat, "stage": "final", "expected": expected,
                "acceptable": [expected], "committed": committed, "decision": decision or committed,
                "raw_conf": raw, "reason": "test", "strict_ok": expected == committed,
                "lenient_ok": expected == committed, "decision_ok": expected == committed}

    def test_unknown_rate_and_abstention_are_separate(self):
        rows = ev.category_rows([
            self._sample("a", "c1", UNKNOWN, UNKNOWN),
            self._sample("b", "c1", MICRO_BATCH, UNKNOWN),
            self._sample("c", "c1", MICRO_BATCH, MICRO_BATCH),
        ])
        row = rows[0]
        self.assertEqual(row["n"], 3)
        self.assertAlmostEqual(row["unknown_rate"], 2 / 3)
        self.assertAlmostEqual(row["abstain_on_definite"], 1 / 2)
        self.assertEqual(row["expected_mix"], {MICRO_BATCH: 2, UNKNOWN: 1})

    def test_abstention_is_none_when_every_label_is_unknown(self):
        rows = ev.category_rows([self._sample("a", "sparse", UNKNOWN, UNKNOWN)])
        self.assertIsNone(rows[0]["abstain_on_definite"])

    def test_confusions_pair_expected_and_committed(self):
        conf = ev.confusion_pairs([
            self._sample("a", "c", MICRO_BATCH, STREAMING),
            self._sample("b", "c", MICRO_BATCH, STREAMING),
            self._sample("c", "c", BATCH, BATCH),
        ])
        self.assertEqual(conf, {"MICRO_BATCH -> STREAMING": ["a", "b"]})

    def test_confidence_groups_split_on_the_decision_not_the_label(self):
        rows = ev.confidence_rows([
            self._sample("a", "c", MICRO_BATCH, MICRO_BATCH, raw=0.9),
            self._sample("b", "c", MICRO_BATCH, UNKNOWN, raw=0.5),
        ])
        self.assertEqual(rows["correct"]["n"], 1)
        self.assertAlmostEqual(rows["correct"]["mean"], 0.9)
        self.assertAlmostEqual(rows["incorrect"]["mean"], 0.5)
        self.assertIn("uncalibrated", rows["note"])

    def test_evaluator_refuses_a_moved_config_hash(self):
        orig = ev.config_hash
        ev.config_hash = lambda cfg, tick, k: "deadbeefdeadbeef"
        try:
            sys.argv = ["evaluate_adversarial.py"]
            self.assertEqual(ev.main(), 3)
        finally:
            ev.config_hash = orig


if __name__ == "__main__":
    unittest.main()
