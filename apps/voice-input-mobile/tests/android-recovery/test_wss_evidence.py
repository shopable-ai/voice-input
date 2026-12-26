import unittest

from telemetry import Event
from wss_evidence import align_rows, score_text, stage_summary


class WssEvidenceTest(unittest.TestCase):
    def test_missing_operation_leaves_the_later_capture_in_its_own_slot(self):
        rows = [{"id": "first"}, {"id": "third"}]
        events = {"first": [Event("first", "capture-requested", 12, 1)],
                  "third": [Event("third", "first", 32, 2)]}
        self.assertEqual(align_rows(rows, events, [10, 20, 30]), [rows[0], None, rows[1]])

    def test_capacity_report_keeps_failed_attempts_in_the_denominator(self):
        report = {"segments": [
            {"gestureStarted": True, "finalAccepted": True, "nonemptyFinal": True, "micReleaseToFinalAcceptedMs": 400},
            {"gestureStarted": True, "recoveryReason": "timeout"},
            {"gestureStarted": True, "recoveryReason": "timeout",
             "attempts": [{"relay": {"close": {"code": 1013}}}]},
            {},
        ]}
        stage_summary(report)
        self.assertEqual(report["outcomes"]["notStarted"], 1)
        self.assertEqual(report["outcomes"]["nonemptyFinal"], 1)
        self.assertEqual(report["budget"]["denominator"], 3)
        self.assertEqual(report["budget"]["timeoutOrOverload"], 2)
        self.assertFalse(report["budget"]["capacityValidated"])
        self.assertEqual(report["latency"]["micReleaseToFinalAcceptedMs"]["missing"], 3)

    def test_reference_scoring_reports_counts_without_copying_text(self):
        expected = "核对 WebSocket。"
        actual = "核对 websocket"
        result = score_text(expected, actual)
        self.assertFalse(result["exactUtf8Sha256Matches"])
        self.assertTrue(result["normalizedSha256Matches"])
        self.assertEqual(result["characterErrorRate"], 0)
        self.assertNotIn("WebSocket", repr(result))
