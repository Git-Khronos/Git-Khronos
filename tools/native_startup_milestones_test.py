import tempfile
import unittest
from pathlib import Path

from native_startup_milestones import dispatch_windows, milestones, restore_inventory


class StartupMilestonesTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.log = Path(directory.name) / "driver.log"
        self.log.write_text("GK_STARTUP_MAP 11 800000 8900000 GdkWaylandDisplay\n"
                            "GK_STARTUP_MAP 12 1200000 9200000 GdkWaylandDisplay\n")
        rows = {"commits": 32, "distinct": 32, "current": 1, "placeholders": 0}
        self.phases = {"restoredPid": 12, "launchStartedMonotonic": 1.0,
                       "rendererGraphObservation": {"timeOrigin": 9100, "graphPresentAtInstall": False,
                                                    "graphFrameViewport": [1632, 918, 1],
                                                    "graphViewportFrameRows": rows, "graphFrameRows": rows,
                                                    "firstFileRowPresentAtInstall": False,
                                                    "graphAnimationFrameMs": 300, "firstFileRowAnimationFrameMs": 470}}

    def test_incomplete_graph_at_either_callback_invalidates_restore(self):
        observation = self.phases["rendererGraphObservation"]
        rows = observation["graphFrameRows"]
        for key in ("graphViewportFrameRows", "graphFrameRows"):
            for bad in (None, rows | {"commits": 31, "distinct": 31}, rows | {"distinct": 31},
                        rows | {"current": 0}, rows | {"placeholders": 1}):
                with self.subTest(key=key, bad=bad), self.assertRaisesRegex(ValueError, key):
                    milestones(self.phases | {"rendererGraphObservation": observation | {key: bad}}, self.log)

    def test_scaled_display_needs_full_taller_window(self):
        observation = self.phases["rendererGraphObservation"]
        observation["graphFrameViewport"] = [1920, 1187, 1.2999999523162842]
        with self.assertRaisesRegex(ValueError, "at least 40"):
            milestones(self.phases, self.log)
        for key in ("graphViewportFrameRows", "graphFrameRows"):
            observation[key] = observation[key] | {"commits": 40, "distinct": 40}
        milestones(self.phases, self.log)

    def test_restore_inventory_checks_unique_emitted_asset_totals(self):
        report = {"assets": [{"path": "main.js", "bytes": 1}],
                  "workspaceStartup": {"additionalAssets": [{"path": "workspace.js", "bytes": 2}]},
                  "savedRestore": {"additionalAssets": [{"path": "graph.js", "bytes": 3}], "totalBytes": 6}}
        self.assertEqual(restore_inventory(report), {"main.js", "workspace.js", "graph.js"})
        report["savedRestore"]["totalBytes"] = 7
        with self.assertRaises(ValueError):
            restore_inventory(report)
        report["savedRestore"]["additionalAssets"].append({"path": "main.js", "bytes": 1})
        with self.assertRaises(ValueError):
            restore_inventory(report)

    def test_asset_probe_requires_exact_restore_requests_before_first_file_for_matching_pid(self):
        with self.assertRaisesRegex(ValueError, "incomplete asset trace"):
            milestones(self.phases, self.log, expected_assets={"main.js"})
        with self.log.open("a") as log:
            log.write("GK_STARTUP_ASSET 11 1234000 old.js\n"
                      "GK_STARTUP_ASSET 12 1234000 main.js\n"
                      "GK_STARTUP_ASSET 12 1240000 main.js\n"
                      "GK_STARTUP_ASSET 12 1570000 graph.js\n"
                      "GK_STARTUP_ASSET 12 1571000 late.js\n")
        self.assertNotIn("assetRequestStartMs", milestones(self.phases, self.log))
        row = milestones(self.phases, self.log, expected_assets={"main.js", "graph.js"})
        self.assertEqual(row["assetRequestStartMs"], {"main.js": 234, "graph.js": 570})
        with self.assertRaisesRegex(ValueError, "missing=.*other.js.*unexpected=.*graph.js"):
            milestones(self.phases, self.log, expected_assets={"main.js", "other.js"})

    def test_clocks_are_aligned_to_launch_for_only_the_new_pid(self):
        row = milestones(self.phases, self.log)
        self.assertEqual((row["windowMappedMs"], row["firstGraphFrameMs"], row["firstFileFrameMs"]),
                         (200, 400, 570))
        self.assertNotIn("repositoryOpenIpcTimings", row)

    def test_main_thread_cpu_is_opt_in_and_scoped_to_the_restored_pid(self):
        with self.log.open("a") as log:
            log.write("GK_STARTUP_CPU 11 700000 5000 20000\nGK_STARTUP_CPU 12 1050000 30250 154500\n")
        self.assertNotIn("mainThreadCpuAtMapMs", milestones(self.phases, self.log))
        row = milestones(self.phases | {"startupProcessCpu": {}}, self.log)
        self.assertEqual((row["gtkModuleInitMs"], row["mainThreadCpuAtGtkModuleInitMs"],
                          row["mainThreadCpuAtMapMs"]), (50, 30.25, 154.5))

    def test_missing_failed_duplicate_or_reversed_cpu_probes_are_not_evidence(self):
        base = self.log.read_text()
        valid = "GK_STARTUP_CPU 12 1050000 30250 154500\n"
        for record in ["", valid * 2, valid + valid.replace("30250", "-1"),
                       valid.replace("30250", "-1"), valid.replace("30250", "200000"),
                       valid.replace("1050000", "999999"), valid.replace("1050000", "1200001")]:
            with self.subTest(record=record), self.assertRaisesRegex(ValueError, "GTK main thread"):
                self.log.write_text(base + record)
                milestones(self.phases | {"startupProcessCpu": {}}, self.log)

    def test_absent_or_duplicate_window_map_is_not_a_measurement(self):
        for log in ["", self.log.read_text() * 2]:
            self.log.write_text(log)
            with self.assertRaisesRegex(ValueError, "one mapped"):
                milestones(self.phases, self.log)

    def test_missing_frame_or_late_observer_is_not_a_measurement(self):
        for delta in [{"graphPresentAtInstall": True}, {"firstFileRowAnimationFrameMs": None}]:
            phases = self.phases | {"rendererGraphObservation": self.phases["rendererGraphObservation"] | delta}
            with self.assertRaisesRegex(ValueError, "not observed"):
                milestones(phases, self.log)

    def test_status_ipc_correlates_only_events_within_renderer_marks(self):
        self.phases["rendererGraphObservation"]["marks"] = [
            {"phase": "status-ipc-dispatch", "ms": 250}, {"phase": "status-ipc-ready", "ms": 420},
        ]
        with self.log.open("a") as log:
            log.write("gk:startup:native-status command-start 9050000\n"
                      "gk:startup:native-status command-ready 9070000\n"
                      "gk:startup:native-status command-start 9360000\n"
                      "gk:startup:native-status command-ready 9390000\n")
        self.assertEqual(milestones(self.phases, self.log)["statusIpcTimings"], {
            "nativeReadyOnRendererClockMs": 290,
            "dispatchToNativeMs": 10,
            "nativeCommandMs": 30,
            "nativeReadyToRendererMs": 130,
        })
        with self.log.open("a") as log:
            log.write("gk:startup:native-status command-start 9430000\n")
        self.assertNotIn("statusIpcTimings", milestones(self.phases, self.log))

    def test_repository_open_matches_complete_markers_from_restored_pid(self):
        self.phases["rendererGraphObservation"]["marks"] = [
            {"phase": "repository-open-start", "ms": 120}, {"phase": "repository-open-ready", "ms": 250},
        ]
        with self.log.open("a") as log:
            log.write("gk:startup:native-open command-start 9200000 12\n"
                      "gk:startup:native-open worker-start 9202000 12\n"
                      "gk:startup:native-open worker-ready 9210000 12\n"
                      "gk:startup:native-open command-ready 9211000 12\n"
                      "gk:startup:native-open command-start 9230000 12\n"
                      "gk:startup:native-open worker-start 9240000 12\n"
                      "gk:startup:native-open command-start 9250000 11\n"
                      "gk:startup:native-status command-start 9260000\n"
                      "gk:startup:native-open worker-ready 9290000 12\n"
                      "gk:startup:native-open command-ready 9300000 12\n"
                      "gk:startup:native-open command-ready 9310000 11\n"
                      "gk:startup:native-open command-start 9370000 12\n")
        row = milestones(self.phases, self.log)
        self.assertNotIn("statusIpcTimings", row)
        self.assertEqual(row["repositoryOpenIpcTimings"], {
            "nativeStartOnRendererClockMs": 130,
            "nativeReadyOnRendererClockMs": 200,
            "dispatchToNativeMs": 10,
            "nativeCommandMs": 70,
            "nativeWorkerQueueMs": 10,
            "nativeWorkerMs": 50,
            "nativeJoinToReadyMs": 10,
            "nativeReadyToRendererMs": 50,
            "clockEdgeAdjustmentMs": 0,
        })

    def test_repository_open_tolerates_coarse_renderer_clock_edges(self):
        self.phases["rendererGraphObservation"]["marks"] = [
            {"phase": "repository-open-start", "ms": 620}, {"phase": "repository-open-ready", "ms": 694},
        ]
        initial = self.log.read_text()
        for start_epoch, expected_adjustment in [(9722000, 0.317), (9719500, 0.817)]:
            with self.subTest(start_epoch=start_epoch):
                self.log.write_text(initial +
                                    f"gk:startup:native-open command-start {start_epoch} 12\n"
                                    "gk:startup:native-open worker-start 9730000 12\n"
                                    "gk:startup:native-open worker-ready 9794000 12\n"
                                    "gk:startup:native-open command-ready 9794317 12\n")
                result = milestones(self.phases, self.log)["repositoryOpenIpcTimings"]
                start = start_epoch / 1000 - 9100
                self.assertAlmostEqual(result["nativeStartOnRendererClockMs"], start)
                self.assertAlmostEqual(result["nativeReadyOnRendererClockMs"], 694.317)
                self.assertAlmostEqual(result["dispatchToNativeMs"], max(0, start - 620))
                self.assertAlmostEqual(result["nativeCommandMs"], 694.317 - start)
                self.assertAlmostEqual(result["nativeWorkerQueueMs"], 630 - start)
                self.assertAlmostEqual(result["nativeWorkerMs"], 64)
                self.assertAlmostEqual(result["nativeJoinToReadyMs"], 0.317)
                self.assertEqual(result["nativeReadyToRendererMs"], 0)
                self.assertAlmostEqual(result["clockEdgeAdjustmentMs"], expected_adjustment)
                self.assertAlmostEqual(result["dispatchToNativeMs"] + result["nativeCommandMs"]
                                       + result["nativeReadyToRendererMs"], 74 + expected_adjustment)

    def test_repository_open_rejects_missing_reversed_or_ambiguous_markers(self):
        self.phases["rendererGraphObservation"]["marks"] = [
            {"phase": "repository-open-start", "ms": 120}, {"phase": "repository-open-ready", "ms": 250},
        ]
        initial = self.log.read_text()
        e1 = "gk:startup:native-open command-start 9230000 12\n"
        e2 = "gk:startup:native-open worker-start 9240000 12\n"
        e3 = "gk:startup:native-open worker-ready 9290000 12\n"
        e4 = "gk:startup:native-open command-ready 9300000 12\n"
        for label, log in {
            "no native markers": "",
            "no worker finish": e1 + e2 + e4,
            "unrelated pid only": (e1 + e2 + e3 + e4).replace(" 12\n", " 11\n"),
            "interleaved process": e1 + e2 + e3 + e4.replace(" 12\n", " 11\n"),
            "late native finish": e1 + e2 + e3 + e4.replace("9300000", "9352001"),
            "early native start": e1.replace("9230000", "9217999") + e2 + e3 + e4,
            "ambiguous edge": e1 + e2 + e3 + e4 + e4.replace("9300000", "9351000"),
            "reversed lines": e1 + e3 + e2 + e4,
            "reversed clocks": e1 + e2 + e3.replace("9290000", "9235000") + e4,
            "overlapping command": e1.replace("9230000", "9200000") + e1 + e2 + e3 + e4,
            "duplicate command": (e1 + e2 + e3 + e4) * 2,
        }.items():
            with self.subTest(label=label):
                self.log.write_text(initial + log)
                self.assertNotIn("repositoryOpenIpcTimings", milestones(self.phases, self.log))

    def test_repository_open_rejects_ambiguous_renderer_marks(self):
        start = {"phase": "repository-open-start", "ms": 120}
        ready = {"phase": "repository-open-ready", "ms": 250}
        with self.log.open("a") as log:
            log.write("gk:startup:native-open command-start 9230000 12\n"
                      "gk:startup:native-open worker-start 9240000 12\n"
                      "gk:startup:native-open worker-ready 9290000 12\n"
                      "gk:startup:native-open command-ready 9300000 12\n")
        for marks in ([start], [ready, start], [start, start, ready], [start, ready | {"ms": 110}]):
            with self.subTest(marks=marks):
                self.phases["rendererGraphObservation"]["marks"] = marks
                self.assertNotIn("repositoryOpenIpcTimings", milestones(self.phases, self.log))

    def test_dom_cost_windows_clip_and_union_overlapping_reads(self):
        observation = {"marks": [{"phase": "repository-active", "ms": 100},
                                 {"phase": "status-ipc-dispatch", "ms": 195},
                                 {"phase": "status-ipc-ready", "ms": 250}],
                       "graphPresentAtInstall": False, "graphDomMs": 150, "graphAnimationFrameMs": 200}
        costs = {"installedMs": 50, "recordedMs": 300,
                 "timerDispatch": {"lastTickMs": 240, "gaps": [{"start": 60, "end": 160}]},
                 "slow": [{"started": 95, "elapsed": 20}, {"started": 105, "elapsed": 50}]}
        result = dispatch_windows(observation, costs, {"nativeReadyOnRendererClockMs": 220})
        self.assertEqual(result["activationToGraphDom"], {"elapsedMs": 50, "recordedSlowReadOverlapMs": 50,
                                                         "recordedLongTimerGapOverlapMs": 50})
        self.assertEqual(result["graphDomToFrameCallback"]["recordedLongTimerGapOverlapMs"], 10)
        self.assertEqual(result["graphDomToFrameCallback"]["recordedSlowReadOverlapMs"], 5)
        self.assertNotIn("graphFrameCallbackToStatusDispatch", result)
        self.assertNotIn("recordedLongTimerGapOverlapMs", result["statusDispatchToReply"])
        self.assertEqual(result["nativeStatusReadyToRenderer"]["elapsedMs"], 30)
        self.assertEqual(dispatch_windows(observation, costs | {"installedMs": 260}), {})
        self.assertEqual(dispatch_windows(observation, {}), {})
        self.assertNotIn("activationToGraphDom", dispatch_windows(observation | {"graphPresentAtInstall": True}, costs))
