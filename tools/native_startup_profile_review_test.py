import copy
import unittest

from native_startup_profile_review import classify, review


PACKAGE = "1" * 64
WEBKIT = "2" * 40
LIBRARY = "/usr/lib/x86_64-linux-gnu/libwebkit2gtk-4.1.so.0.21.10"
ORIGIN = 100_000
OFFSET = 10_000


def profile_sample(ms, stack=None, tid=88):
    header = f"WebKitWebProces {tid} {(OFFSET + ms) / 1000:.9f}: 20408163 cpu-clock:u:"
    return header + (f"\n\t7b6e92dac377 {stack}+0x87 ({LIBRARY})" if stack else "")


def fixture():
    row = {
        "appPid": 80,
        "backend": "GdkWaylandDisplay",
        "commits": 100000,
        "renderer": {
            "timeOrigin": ORIGIN,
            "firstFileRowPresentAtInstall": False,
            "firstFileRowDomMs": 300,
            "firstFileRowAnimationFrameMs": 2400,
        },
        "statusIpcTimings": {"nativeReadyOnRendererClockMs": 100, "nativeReadyToRendererMs": 150},
    }
    task = {"pid": 88, "tid": 88, "comm": "WebKitWebProces", "startTicks": 33}
    points = []
    for t in (0, 130, 170, 260, 310, 1500, 2000, 2410):
        points.append({
            "monotonicNs": (OFFSET + t) * 1_000_000,
            "epochMs": ORIGIN + t,
            "tasks": [dict(task, runtimeNs=t * 900_000)],
        })
    report = {"packageSha256": PACKAGE, "passed": True, "installedExecutable": False, "startupMilestones": [row]}
    cpu = {"rootPid": 80, "error": None, "samples": points}
    # Boundary samples belong to the next half-open phase, never both.
    perf = "\n\n".join([
        profile_sample(99, "CSSFilterRenderer::apply"),
        profile_sample(100, "SomeOtherWork"),
        profile_sample(131),
        profile_sample(250, "SomeOtherWork"),
        profile_sample(300, "WebCore::CSSFilterRenderer::apply"),
        profile_sample(1700, "WebCore::CSSFilterRenderer::apply"),
        profile_sample(2400, "WebCore::CSSFilterRenderer::apply"),
    ])
    build_ids = WEBKIT + " " + LIBRARY
    return report, cpu, perf, build_ids, PACKAGE, WEBKIT


class StartupProfileReviewTest(unittest.TestCase):
    def assert_counts(self, interval, expected):
        self.assertEqual(tuple(interval[k] for k in ("preDebuggerSamples", "preDebuggerStacks",
                                                     "preDebuggerCssFilterStacks")), expected)

    def test_fast_native_delivery_does_not_hide_late_filter_paint(self):
        result = review(*fixture())
        self.assertTrue(result["diagnosticOnly"])
        self.assertFalse(result["debuggerRequested"])
        intervals = result["intervals"]
        self.assert_counts(intervals["nativeReadyToRendererContinuation"], (2, 1, 0))
        self.assert_counts(intervals["rendererContinuationToFileDom"], (1, 1, 0))
        late = intervals["fileDomToFirstFileFrameCallback"]
        self.assertEqual(late["durationMs"], 2100)
        self.assert_counts(late, (2, 2, 2))
        self.assertEqual(late["preDebuggerCpuObserved"], {"durationMs": 1690.0, "cpuMs": 1521.0})

    def test_receipt_only_classifier_selects_late_or_early_stalls(self):
        report, *_ = fixture()
        result = classify(report, PACKAGE)
        self.assertTrue(result["inspectThisProfile"])
        self.assertEqual(result["slowIntervals"], ["fileDomToFirstFileFrameCallback"])
        row = report["startupMilestones"][0]
        row["statusIpcTimings"]["nativeReadyToRendererMs"] = 1100
        row["renderer"]["firstFileRowDomMs"] = 1350
        row["renderer"]["firstFileRowAnimationFrameMs"] = 1400
        self.assertEqual(classify(report, PACKAGE)["slowIntervals"], ["nativeReadyToRendererContinuation"])
        row["statusIpcTimings"]["nativeReadyToRendererMs"] = 975
        self.assertFalse(classify(report, PACKAGE)["inspectThisProfile"])

    def test_debugger_request_truncates_counts_and_cpu_in_both_windows(self):
        for cutoff, expected_early, expected_late in (
            (131, (1, 1, 0), (0, 0, 0)), (1500, (2, 1, 0), (1, 1, 1)),
        ):
            with self.subTest(cutoff=cutoff):
                attach = {
                    "thread": {"pid": 88, "tid": 88, "startTicks": 33},
                    "nativeReadyEpochMs": ORIGIN + 100,
                    "gdbRequestedEpochMs": ORIGIN + cutoff,
                    "gdbRequestedMonotonicNs": (OFFSET + cutoff) * 1_000_000,
                }
                result = review(*fixture(), attach=attach)
                self.assertTrue(result["debuggerRequested"])
                intervals = result["intervals"]
                self.assert_counts(intervals["nativeReadyToRendererContinuation"], expected_early)
                late = intervals["fileDomToFirstFileFrameCallback"]
                self.assert_counts(late, expected_late)
                self.assertIsNone(late["preDebuggerCpuObserved"])
                attach["nativeReadyEpochMs"] += 12
                with self.assertRaisesRegex(ValueError, "does not belong"):
                    review(*fixture(), attach=attach)

    def test_rejects_mixed_profile_identity(self):
        for field, value, message in (
            (3, "9" * 40 + " " + LIBRARY, "WebKit build ID"),
            (4, "9" * 64, "package SHA-256"),
            (2, profile_sample(110, tid=81), "owned WebKit main thread"),
        ):
            args = list(fixture())
            args[field] = value
            with self.subTest(mismatch=message), self.assertRaisesRegex(ValueError, message):
                review(*args)

    def test_rejects_x11_missing_dom_and_reused_pid(self):
        args = fixture()
        row = args[0]["startupMilestones"][0]
        row["backend"] = "GdkX11Display"
        with self.assertRaisesRegex(ValueError, "Wayland"):
            review(*args)
        row["backend"] = "GdkWaylandDisplay"
        row["renderer"]["firstFileRowPresentAtInstall"] = True
        with self.assertRaisesRegex(ValueError, "DOM was not observed"):
            review(*args)
        row["renderer"]["firstFileRowPresentAtInstall"] = False
        args[1]["samples"][-1]["tasks"][0]["startTicks"] = 34
        with self.assertRaisesRegex(ValueError, "stable, owned"):
            review(*args)

    def test_rejects_clock_step_and_classifier_does_not_guess_at_late_dom(self):
        args = list(fixture())
        changed = copy.deepcopy(args[1])
        changed["samples"][-1]["epochMs"] += 9
        args[1] = changed
        with self.assertRaisesRegex(ValueError, "Cannot align"):
            review(*args)
        args = fixture()
        args[0]["startupMilestones"][0]["renderer"]["firstFileRowDomMs"] = 200
        with self.assertRaisesRegex(ValueError, "out-of-order"):
            review(*args)


if __name__ == "__main__":
    unittest.main()
