import tempfile
import unittest
from pathlib import Path

from native_startup_milestones import dispatch_windows, milestones


class StartupMilestonesTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.log = Path(directory.name) / "driver.log"
        self.log.write_text("GK_STARTUP_MAP 11 800000 8900000 GdkWaylandDisplay\n"
                            "GK_STARTUP_MAP 12 1200000 9200000 GdkWaylandDisplay\n")
        self.phases = {"restoredPid": 12, "launchStartedMonotonic": 1.0,
                       "rendererGraphObservation": {"timeOrigin": 9100, "graphPresentAtInstall": False,
                                                    "firstFileRowPresentAtInstall": False,
                                                    "graphAnimationFrameMs": 300, "firstFileRowAnimationFrameMs": 470}}

    def test_clocks_are_aligned_to_launch_for_only_the_new_pid(self):
        row = milestones(self.phases, self.log)
        self.assertEqual((row["windowMappedMs"], row["firstGraphFrameMs"], row["firstFileFrameMs"]),
                         (200, 400, 570))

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
