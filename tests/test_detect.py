import copy
import os
import random
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from livelens.detect.audit import AuditLog                                   # noqa: E402
from livelens.detect.calibration import IsotonicCalibrator, ece              # noqa: E402
from livelens.detect.tracker import ModeTracker                              # noqa: E402
from livelens.detect.transport import Transport, TransportObservation, detect_transport  # noqa: E402
from livelens.detect.workload import (BATCH, MICRO_BATCH, STREAMING, UNKNOWN,  # noqa: E402
                                      WorkloadDetector)
from livelens.eval import fixtures as fx                                     # noqa: E402
from livelens.eval.fixtures import build_suite                               # noqa: E402


def run(arrivals, end, eof=False, tick=5.0):
    tr = ModeTracker("t")
    i, T = 0, tick
    while T <= end:
        while i < len(arrivals) and arrivals[i] <= T:
            tr.observe(arrivals[i]); i += 1
        if eof and i == len(arrivals):
            tr.observe_eof()
        tr.tick(T); T += tick
    return tr


class TransportTests(unittest.TestCase):
    def test_kinds(self):
        self.assertEqual(detect_transport(TransportObservation(content_type="text/event-stream; charset=utf-8")).transport, Transport.SSE)
        self.assertEqual(detect_transport(TransportObservation(upgrade_header="WebSocket")).transport, Transport.WEBSOCKET)
        self.assertEqual(detect_transport(TransportObservation(poll_interval_s=60, connection_held_open=False)).transport, Transport.HTTP_POLL)
        self.assertEqual(detect_transport(TransportObservation(is_file=True, file_growing=True)).transport, Transport.FILE_TAIL)
        self.assertEqual(detect_transport(TransportObservation(is_file=True, file_growing=False)).transport, Transport.FILE_STATIC)
        self.assertEqual(detect_transport(TransportObservation(is_file=True)).transport, Transport.UNKNOWN)
        self.assertEqual(detect_transport(TransportObservation()).transport, Transport.UNKNOWN)

    def test_workload_api_has_no_transport_or_identity_input(self):
        import inspect
        params = set(inspect.signature(WorkloadDetector.observe).parameters) - {"self"}
        self.assertEqual(params, {"t"})
        self.assertEqual(set(inspect.signature(WorkloadDetector.evaluate).parameters) - {"self"}, {"now"})


class WorkloadTests(unittest.TestCase):
    def test_poisson_stream(self):
        arr = fx.poisson(random.Random(1), 10, 120)
        self.assertEqual(run(arr, 120).effective_label, STREAMING)

    def test_micro_batch(self):
        arr = fx.batches(random.Random(2), 10, 50, 0.1, 0.05, 20)
        self.assertEqual(run(arr, arr[-1] + 1).effective_label, MICRO_BATCH)

    def test_bounded_eof_is_batch_immediately(self):
        arr = sorted(random.Random(3).uniform(0, 3) for _ in range(500))
        tr = run(arr, 10, eof=True)
        self.assertEqual(tr.effective_label, BATCH)

    def test_too_few_events_unknown(self):
        arr = [1.0, 2.0, 3.0, 4.0, 5.0]
        self.assertEqual(run(arr, 30).effective_label, UNKNOWN)

    def test_idle_after_stream_becomes_unknown(self):
        arr = fx.poisson(random.Random(4), 10, 100)
        self.assertEqual(run(arr, 100).effective_label, STREAMING)
        self.assertEqual(run(arr, 100 + 600).effective_label, UNKNOWN)

    def test_evaluate_is_idempotent_and_does_not_consume(self):
        d = WorkloadDetector()
        for t in fx.poisson(random.Random(5), 5, 60):
            d.observe(t)
        n = d.count
        a, b = d.evaluate(61.0), d.evaluate(61.0)
        self.assertEqual((a.label, a.raw_confidence, a.features), (b.label, b.raw_confidence, b.features))
        self.assertEqual(d.count, n)

    def test_out_of_order_arrivals_are_clamped_not_dropped(self):
        d = WorkloadDetector()
        for t in [1.0, 2.0, 1.5, 3.0]:
            d.observe(t)
        self.assertEqual(d.count, 4)
        self.assertEqual(d.clamped, 1)

    def test_deterministic(self):
        a = run(fx.mmpp(random.Random(9), 2, 8, 10, 300), 300)
        b = run(fx.mmpp(random.Random(9), 2, 8, 10, 300), 300)
        self.assertEqual(a.effective_label, b.effective_label)
        self.assertEqual(a.audit.head, b.audit.head)


class TrackerAuditTests(unittest.TestCase):
    def test_hysteresis_needs_consecutive_ticks(self):
        tr = ModeTracker("s", confirm_ticks=3)
        for t in fx.poisson(random.Random(6), 10, 60):
            tr.observe(t)
        tr.tick(61.0); self.assertEqual(tr.snapshot(61.0).auto_label, UNKNOWN)
        tr.tick(66.0); self.assertEqual(tr.snapshot(66.0).auto_label, UNKNOWN)
        tr.tick(71.0); self.assertEqual(tr.snapshot(71.0).auto_label, STREAMING)

    def test_override_precedence_audit_and_clear(self):
        arr = fx.poisson(random.Random(7), 10, 120)
        tr = run(arr, 120)
        self.assertEqual(tr.effective_label, STREAMING)
        tr.set_override(BATCH, "geetesh", "known nightly export", 121.0)
        self.assertEqual(tr.effective_label, BATCH)
        self.assertEqual(tr.snapshot(121.0).auto_label, STREAMING)
        tr.clear_override("geetesh", "export finished", 130.0)
        self.assertEqual(tr.effective_label, STREAMING)
        kinds = [r["kind"] for r in tr.audit.records]
        self.assertIn("OVERRIDE_SET", kinds); self.assertIn("OVERRIDE_CLEARED", kinds)
        ok, msg = AuditLog.verify(tr.audit.records)
        self.assertTrue(ok, msg)

    def test_override_requires_actor_reason_and_valid_label(self):
        tr = ModeTracker("s")
        with self.assertRaises(ValueError): tr.set_override("NOPE", "a", "r", 0)
        with self.assertRaises(ValueError): tr.set_override(BATCH, "", "r", 0)
        with self.assertRaises(ValueError): tr.set_override(BATCH, "a", " ", 0)
        with self.assertRaises(ValueError): tr.clear_override("a", "r", 0)

    def test_auto_transitions_during_override_are_logged_as_shadowed(self):
        tr = ModeTracker("s")
        tr.set_override(BATCH, "a", "manual", 0.0)
        for t in fx.poisson(random.Random(8), 10, 100):
            tr.observe(t)
        for T in (101.0, 106.0, 111.0):
            tr.tick(T)
        self.assertEqual(tr.effective_label, BATCH)
        auto = [r for r in tr.audit.records if r["kind"] == "AUTO_TRANSITION"]
        self.assertTrue(auto and all(r["shadowed_by_override"] for r in auto))

    def test_audit_tamper_detected(self):
        log = AuditLog()
        for i in range(5):
            log.append(kind="X", ts=float(i), actor="a")
        recs = copy.deepcopy(log.records)
        self.assertTrue(AuditLog.verify(recs)[0])
        recs[2]["actor"] = "mallory"
        self.assertFalse(AuditLog.verify(recs)[0])
        del recs[2]
        self.assertFalse(AuditLog.verify(recs)[0])

    def test_audit_file_roundtrip(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "a.jsonl")
            log = AuditLog(p)
            for i in range(3):
                log.append(kind="X", ts=float(i))
            self.assertTrue(AuditLog.verify(AuditLog.load(p))[0])

    def test_tracker_counts_every_event_across_label_changes(self):
        seg1 = fx.poisson(random.Random(10), 10, 120)
        seg2 = fx.batches(random.Random(11), 5, 50, 0.05, 0.05, 60, t0=120)
        arr = seg1 + seg2
        tr = run(arr, arr[-1] + 10)  # tick past the last arrival so every event is fed
        self.assertEqual(tr.detector.count, len(arr))  # classification never drops or repeats input


class CalibrationTests(unittest.TestCase):
    def test_isotonic_is_monotone_and_bounded(self):
        rng = random.Random(0)
        pairs = [(c := rng.random(), rng.random() < c) for _ in range(500)]
        cal = IsotonicCalibrator.fit(pairs)
        vals = [v for _, v in cal.blocks]
        self.assertEqual(vals, sorted(vals))
        self.assertTrue(all(0.0 <= v <= 1.0 for v in vals))
        self.assertLessEqual(ece([(cal.apply(c), ok) for c, ok in pairs]), ece(pairs) + 1e-9)


class FixtureTests(unittest.TestCase):
    def test_suites_deterministic(self):
        a = [t.digest() for t in build_suite("dev")]
        b = [t.digest() for t in build_suite("dev")]
        self.assertEqual(a, b)

    def test_dev_and_heldout_are_disjoint(self):
        dev, held = build_suite("dev"), build_suite("heldout")
        self.assertFalse({t.seed for t in dev} & {t.seed for t in held})
        self.assertFalse({t.digest() for t in dev} & {t.digest() for t in held})

    def test_categories_cover_required_scenarios(self):
        cats = {t.category for t in build_suite("heldout")}
        required = {"stream_bursty", "irregular_polling", "idle_stream", "growing_file_stream",
                    "growing_file_chunks", "stream_delayed_arrival", "runtime_change", "finite_file_eof",
                    "ambiguous_slow_regular", "too_few_events", "irregular_bursts"}
        self.assertTrue(required <= cats, required - cats)


if __name__ == "__main__":
    unittest.main()
