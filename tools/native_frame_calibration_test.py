import unittest

from native_frame_calibration import align_clock, match_edges, pixel_transitions, TRANSITIONS


class FrameCalibrationTests(unittest.TestCase):
    def test_alignment_intersects_send_receive_windows_with_quantization(self):
        self.assertEqual(align_clock([[100, 0, 140], [110, 0, 170]], allowance=0), (110, 140))
        self.assertEqual(align_clock([[100, 0, 140], [110, 0, 170]], allowance=10), (100, 150))
        with self.assertRaisesRegex(ValueError, "no intersection"):
            align_clock([[100, 0, 140], [150, 0, 180]], allowance=0)

    def test_brackets_use_request_start_and_response_end(self):
        samples = [
            {"begin_ns": 10, "end_ns": 12, "state": 0},
            {"begin_ns": 16, "end_ns": 19, "state": 0},
            {"begin_ns": 22, "end_ns": 25, "state": 1},
        ]
        self.assertEqual(pixel_transitions(samples), [{"state": 1, "earliestNs": 16, "latestNs": 25}])
        samples[1]["state"] = -1
        with self.assertRaisesRegex(ValueError, "unreadable"):
            pixel_transitions(samples)

    def test_missing_transition_and_impossible_causality_are_refused(self):
        samples = [
            {"begin_ns": i * 10_000_000, "end_ns": i * 10_000_000 + 5, "state": i % 2}
            for i in range(TRANSITIONS + 1)
        ]
        callbacks = {"transitions": [{"state": i % 2, "now": i * 10 - 5} for i in range(1, TRANSITIONS + 1)]}
        self.assertEqual(len(match_edges(callbacks, samples, (0, 0))), TRANSITIONS)
        with self.assertRaisesRegex(ValueError, "unmatched"):
            match_edges(callbacks, samples[:-1], (0, 0))
        with self.assertRaisesRegex(ValueError, "predates"):
            match_edges(callbacks, samples, (20_000_000, 20_000_000))


if __name__ == "__main__":
    unittest.main()
