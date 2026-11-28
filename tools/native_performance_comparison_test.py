import json
import os
from pathlib import Path
import runpy
import tempfile
import unittest


API = runpy.run_path(str(Path(__file__).with_name("compare-native-performance.py")))
COMPARE = API["compare"]


class NativePerformanceComparisonTest(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.root = Path(scratch.name)

    def report(self, name, digest="a" * 64, value=50, **changes):
        measurements = []
        for count, branches, worktrees in sorted(API["FIXTURES"]):
            measurements.append(
                dict.fromkeys(API["METRICS"], value)
                | {"commits": count, "branches": branches, "linkedWorktrees": worktrees,
                   "graphScrollFrameMs": [value] * 6}
            )
        data = {
            "passed": True, "suite": "large-repo-performance", "packageSha256": digest,
            "expectedPackageSha256": digest, "platform": "fixture", "linuxDistribution": {"id": "fixture"},
            "git": "fixture", "performanceContext": {"display": "private-xvfb"}, "performance": measurements,
        } | changes
        path = self.root / name
        path.write_text(json.dumps(data))
        return path

    def test_reports_median_range_and_candidate_minus_baseline(self):
        first = self.report("before1.json", value=20)
        second = self.report("before2.json", value=40)
        third = self.report("after.json", "b" * 64, value=15)
        result = COMPARE([first, second], [third])
        self.assertEqual(result["unit"], "ms")
        self.assertEqual((result["baselineSamples"], result["candidateSamples"]), (2, 1))
        self.assertEqual(result["fixtures"][0]["metrics"]["firstScrollMs"], {
            "baseline": {"median": 30, "min": 20, "max": 40},
            "candidate": {"median": 15, "min": 15, "max": 15}, "delta": -15,
        })

    def test_refuses_incomplete_or_incompatible_evidence(self):
        first = self.report("before.json")
        bad_reports = [
            ({"passed": False}, "passed"),
            ({"expectedPackageSha256": "b" * 64}, "checksum"),
            ({"performanceContext": {"display": "existing-session"}}, "same platform"),
            ({"performance": []}, "required fixture"),
        ]
        for index, (changes, error) in enumerate(bad_reports):
            with self.subTest(changes=changes), self.assertRaisesRegex(ValueError, error):
                COMPARE([first], [self.report(f"bad{index}.json", **changes)])
        with self.assertRaisesRegex(ValueError, "distinct receipts"):
            COMPARE([first], [first])
        with self.assertRaisesRegex(ValueError, "invalid timing"):
            COMPARE([first], [self.report("nan.json", value=float("nan"))])


    @unittest.skipUnless(hasattr(os, "mkfifo"), "requires a platform with FIFOs")
    def test_fifo_cannot_stall_comparison(self):
        fifo = self.root / "receipt.json"
        os.mkfifo(fifo)
        with self.assertRaisesRegex(ValueError, "regular file"):
            COMPARE([self.report("before.json")], [fifo])
