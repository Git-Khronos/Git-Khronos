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

    def with_seed(self, path, seed):
        data = json.loads(path.read_text())
        for row in data["performance"]:
            row["restoreObservationPhases"] = {"seedPersistedTabsMs": seed}
        path.write_text(json.dumps(data))
        return path

    def test_separates_harness_seeding_from_startup_observation(self):
        baseline = self.with_seed(self.report("before.json", value=900), 600)
        candidate = self.with_seed(self.report("after.json", value=400), 100)
        for fixture in COMPARE([baseline], [candidate])["fixtures"]:
            self.assertEqual(fixture["metrics"]["firstGraphMs"]["delta"], -500)
            self.assertEqual(fixture["metrics"]["seedPersistedTabsMs"]["delta"], -500)
            self.assertEqual(fixture["metrics"]["graphAfterSeedMs"]["delta"], 0)
            self.assertEqual(fixture["metrics"]["lineTotalsAfterSeedMs"]["candidate"]["median"], 300)

    def test_omits_normalized_timings_when_even_one_receipt_is_legacy(self):
        legacy = self.report("legacy.json")
        before = self.with_seed(self.report("before.json"), 10)
        after = self.with_seed(self.report("after.json"), 5)
        for fixture in COMPARE([before, legacy], [after])["fixtures"]:
            self.assertNotIn("graphAfterSeedMs", fixture["metrics"])
            self.assertIn("firstGraphMs", fixture["metrics"])

    def test_compares_only_timely_graph_observations(self):
        def observed(path, dom, late=False):
            data = json.loads(path.read_text())
            for row in data["performance"]:
                row["restoreObservationPhases"] = {
                    "seedPersistedTabsMs": 5,
                    "rendererGraphObservation": {
                        "graphDomMs": dom, "graphPresentAtInstall": late, "observerInstalledMs": 7,
                    },
                }
            path.write_text(json.dumps(data))
            return path

        baseline = observed(self.report("before.json"), 45)
        candidate = observed(self.report("after.json"), 37)
        late = observed(self.report("late.json"), 35, late=True)
        for fixture in COMPARE([baseline], [candidate])["fixtures"]:
            self.assertEqual(fixture["metrics"]["rendererGraphDomMs"]["delta"], -8)
        for fixture in COMPARE([baseline], [candidate, late])["fixtures"]:
            self.assertNotIn("rendererGraphDomMs", fixture["metrics"])
        with self.assertRaisesRegex(ValueError, "precedes observer installation"):
            COMPARE([baseline], [observed(self.report("invalid.json"), 6)])

    def test_reports_mount_intervals_only_when_both_endpoints_were_observed(self):
        def add_phases(path, shell_late=False, viewport=35):
            data = json.loads(path.read_text())
            for row in data["performance"]:
                row["restoreObservationPhases"] = {
                    "seedPersistedTabsMs": 5,
                    "rendererGraphObservation": {
                        "graphDomMs": 45, "graphPresentAtInstall": False, "observerInstalledMs": 7,
                        "historyPanelDomMs": 20, "historyPanelPresentAtInstall": shell_late,
                        "graphViewportDomMs": viewport, "graphViewportPresentAtInstall": False,
                    },
                }
            path.write_text(json.dumps(data))
            return path

        baseline = add_phases(self.report("mount-before.json"))
        after = add_phases(self.report("mount-after.json"), viewport=30)
        metrics = COMPARE([baseline], [after])["fixtures"][0]["metrics"]
        self.assertEqual(metrics["rendererHistoryPanelToGraphViewportMs"]["delta"], -5)
        self.assertEqual(metrics["rendererGraphViewportToFirstRowMs"]["delta"], 5)
        late = add_phases(self.report("mount-late.json"), shell_late=True)
        metrics = COMPARE([baseline], [late])["fixtures"][0]["metrics"]
        self.assertNotIn("rendererHistoryPanelToGraphViewportMs", metrics)
        self.assertIn("rendererGraphViewportToFirstRowMs", metrics)
        with self.assertRaisesRegex(ValueError, "outside the first-row interval"):
            COMPARE([baseline], [add_phases(self.report("mount-invalid.json"), viewport=46)])

    def test_graph_code_readiness_is_distinct_from_viewport_insertion(self):
        observe = API["graph_observation"]

        def graph(start=2, ready=8, viewport=20):
            return {"rendererGraphObservation": {
                "observerInstalledMs": 4, "graphPresentAtInstall": False, "graphDomMs": 25,
                "graphViewportDomMs": viewport, "graphViewportPresentAtInstall": False,
                "marks": [{"phase": "graph-module-start", "ms": start}, {"phase": "graph-module-ready", "ms": ready}],
            }}

        metrics = observe(graph())
        self.assertEqual(metrics["rendererGraphModuleLoadMs"], 6)
        self.assertEqual(metrics["rendererGraphModuleReadyToViewportMs"], 12)
        self.assertNotIn("rendererGraphModuleReadyToViewportMs", observe(graph(ready=21)))
        with self.assertRaisesRegex(ValueError, "invalid timing"):
            observe(graph(ready=1))
        repeated = graph()
        repeated["rendererGraphObservation"]["marks"].append({"phase": "graph-module-ready", "ms": 9})
        with self.assertRaisesRegex(ValueError, "duplicate graph module"):
            observe(repeated)

    def test_status_intervals_do_not_depend_on_a_timely_graph_observer_or_timer_causality(self):
        observation = {
            "observerInstalledMs": 100, "graphPresentAtInstall": True,
            "fileListDomMs": 700, "fileListPresentAtInstall": False,
            "firstFileRowDomMs": 730, "firstFileRowPresentAtInstall": False,
            "marks": [{"phase": "status-" + phase, "ms": ms} for phase, ms in [
                ("timer-scheduled", 96), ("refresh-begin", 220), ("ipc-dispatch", 225),
                ("ipc-ready", 380), ("timer-fired", 500), ("snapshot-published", 387), ("file-window-start", 700), ("file-window-ready", 704),
            ]],
        }
        observe = API["graph_observation"]
        phases = {"rendererGraphObservation": observation}
        metrics = observe(phases)
        self.assertEqual(metrics["rendererStatusTimerMs"], 404)
        self.assertEqual(metrics["rendererStatusRefreshToIpcMs"], 5)
        self.assertEqual(metrics["rendererStatusIpcMs"], 155)
        self.assertEqual(metrics["rendererStatusReplyToFileListDomMs"], 320)
        self.assertEqual(metrics["rendererFirstFileRowDomMs"], 730)
        self.assertEqual(metrics["rendererStatusReplyToPublishMs"], 7)
        self.assertEqual(metrics["rendererStatusPublishToFirstFileRowDomMs"], 343)
        self.assertEqual(metrics["rendererStatusPublishToFileWindowMs"], 313)
        self.assertEqual(metrics["rendererFileWindowComputeMs"], 4)
        self.assertEqual(metrics["rendererFileWindowReadyToFirstFileRowDomMs"], 26)
        observation["firstFileRowPresentAtInstall"] = True
        self.assertNotIn("rendererStatusPublishToFirstFileRowDomMs", observe(phases))
        self.assertNotIn("rendererGraphDomMs", metrics)
        observation["fileListPresentAtInstall"] = True
        self.assertNotIn("rendererStatusReplyToFileListDomMs", observe(phases))
        observation["marks"] = observation["marks"][:3]
        self.assertNotIn("rendererStatusTimerMs", observe(phases))
        self.assertNotIn("rendererStatusIpcMs", observe(phases))
        observation["marks"].append({"phase": "status-ipc-ready", "ms": 221})
        with self.assertRaisesRegex(ValueError, "invalid timing"):
            observe(phases)
        observation["marks"].append({"phase": "status-ipc-ready", "ms": 450})
        with self.assertRaisesRegex(ValueError, "duplicate status"):
            observe(phases)

    def test_working_list_and_recaps_dom_observations_do_not_require_graph_order(self):
        observation = {"observerInstalledMs": 8, "graphPresentAtInstall": False, "graphDomMs": 45,
                       "fileListDomMs": 29, "fileListPresentAtInstall": False,
                       "lineRecapsDomMs": 63, "lineRecapsPresentAtInstall": False}
        observe = API["graph_observation"]
        phases = {"rendererGraphObservation": observation}
        metrics = observe(phases)
        self.assertEqual(metrics["rendererFileListDomMs"], 29)
        self.assertEqual(metrics["rendererLineRecapsDomMs"], 63)
        observation.update(fileListDomMs=8, fileListPresentAtInstall=True)
        self.assertNotIn("rendererFileListDomMs", observe(phases))
        observation.update(graphPresentAtInstall=True)
        self.assertNotIn("rendererGraphDomMs", observe(phases))
        self.assertEqual(observe(phases)["rendererLineRecapsDomMs"], 63)
        observation.update(lineRecapsDomMs=7)
        with self.assertRaisesRegex(ValueError, "precedes observer"):
            observe(phases)

    def test_impossible_seed_does_not_create_a_negative_startup_measurement(self):
        wrong = self.with_seed(self.report("wrong.json"), 51)
        with self.assertRaisesRegex(ValueError, "invalid timing"):
            COMPARE([self.report("before.json")], [wrong])

    def test_refuses_incomplete_or_incompatible_evidence(self):
        first = self.report("before.json")
        bad_reports = [
            ({"passed": False}, "passed"),
            ({"expectedPackageSha256": "b" * 64}, "checksum"),
            ({"performanceContext": {"display": "existing-session"}}, "same platform"),
            ({"performance": []}, "required fixture"),
            ({"startupGitTrace": "startup-git-trace.jsonl"}, "diagnostic context"),
        ]
        for index, (changes, error) in enumerate(bad_reports):
            with self.subTest(changes=changes), self.assertRaisesRegex(ValueError, error):
                COMPARE([first], [self.report(f"bad{index}.json", **changes)])
        with self.assertRaisesRegex(ValueError, "distinct receipts"):
            COMPARE([first], [first])
        with self.assertRaisesRegex(ValueError, "invalid timing"):
            COMPARE([first], [self.report("nan.json", value=float("nan"))])


    def test_dirty_file_workloads_cannot_mix_in_a_comparison(self):
        default = self.report("default.json")
        dirty = self.report("dirty.json", "b" * 64,
                            performanceContext={"display": "private-xvfb", "dirtyFiles": 1000})
        with self.assertRaisesRegex(ValueError, "diagnostic context"):
            COMPARE([default], [dirty])

    def test_fixture_order_is_part_of_the_performance_context(self):
        cold_small = self.report("small-first.json", performanceContext={"fixtureOrder": [20_000, 100_000]})
        cold_large = self.report("large-first.json", performanceContext={"fixtureOrder": [100_000, 20_000]})
        with self.assertRaisesRegex(ValueError, "fixture order does not match"):
            COMPARE([cold_small], [cold_large])
        data = json.loads(cold_large.read_text())
        data["performance"].reverse()
        cold_large.write_text(json.dumps(data))
        with self.assertRaisesRegex(ValueError, "diagnostic context"):
            COMPARE([cold_small], [cold_large])

    def test_private_display_dimensions_must_match(self):
        def on_display(name, width, height):
            return self.report(name, performanceContext={
                "display": "private-xvfb", "headlessDisplaySizePx": [width, height],
            })

        before = on_display("landscape.json", 1920, 1080)
        after = on_display("landscape-repeat.json", 1920, 1080)
        self.assertEqual(COMPARE([before], [after])["candidateSamples"], 1)
        with self.assertRaisesRegex(ValueError, "display or diagnostic context"):
            COMPARE([before], [on_display("portrait.json", 1600, 2000)])
        with self.assertRaisesRegex(ValueError, "display or diagnostic context"):
            COMPARE([before], [self.report("old-unqualified-display.json")])

    @unittest.skipUnless(hasattr(os, "mkfifo"), "requires a platform with FIFOs")
    def test_fifo_cannot_stall_comparison(self):
        fifo = self.root / "receipt.json"
        os.mkfifo(fifo)
        with self.assertRaisesRegex(ValueError, "regular file"):
            COMPARE([self.report("before.json")], [fifo])
