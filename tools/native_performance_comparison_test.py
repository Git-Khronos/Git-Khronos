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

    def budget_runs(self, folder, count=10, *, graph=111):
        result = {"baseline": [], "candidate": []}
        for index in range(count * 2):
            side = ("baseline", "candidate", "candidate", "baseline")[index % 4]
            candidate = side == "candidate"
            parent = self.root / folder / f"{index+1:02d}-{side}" / "large-repo-performance-test"
            parent.mkdir(parents=True)
            commits = {"commits": 32, "distinct": 32, "placeholders": 0, "current": 1}
            renderer = {"graphFrameViewport": [1632, 918, 1], "firstFileRowFrameViewport": [1632, 918, 1],
                        "graphFrameRows": commits, "graphViewportFrameRows": commits}
            rows = [{"commits": size, "windowMappedMs": 50, "firstGraphFrameMs": graph if candidate else 100,
                     "firstFileFrameMs": 650, "backend": "GdkX11Display", "renderer": renderer}
                    for size in (20000, 100000)]
            result[side].append(self.report(
                parent / "report.json", digest="b" * 64 if candidate else "a" * 64, performance=[],
                installedExecutable=False, startupMilestones=rows, startupGitTrace="trace.jsonl",
                sessionBus={"private": True}, performanceContext={
                    "startupOnly": True, "coldProcessRestore": True, "fixtureOrder": [20000, 100000],
                    "display": "private-xvfb", "backend": "x11", "earlyStatusExperimentRequested": False}))
        return result

    def test_budget_boundaries_and_tail(self):
        measure = API["budget_metrics"]
        self.assertFalse(measure([100]*10, [105]*10)["review"])
        self.assertTrue(measure([100]*10, [110]*10)["review"])
        self.assertEqual(measure([100]*10, [110]*10)["breaches"], [])
        self.assertEqual(measure([100]*10, [111]*10)["breaches"], ["median"])
        self.assertEqual(measure([100]*30, [100]*28 + [115]*2)["breaches"], [])
        self.assertEqual(measure([100]*30, [100]*28 + [116]*2)["breaches"], ["p95"])
        self.assertEqual(measure([100]*3, [99, 100, 101])["pairedWins"], 1)

    def test_budget_separates_original_goal_and_blocks_repeated_breach(self):
        first = self.budget_runs("a")
        result = COMPARE(**first, startup_budget=True)
        self.assertFalse(result["startupBudget"]["allMediansUnderTarget"])
        self.assertTrue(result["startupBudget"]["review"])
        with self.assertRaisesRegex(ValueError, "independent"):
            API["confirm_budget"](result, **first, root=self.root / "a")
        self.budget_runs("b")
        API["confirm_budget"](result, **first, root=self.root / "b")
        self.assertEqual(len(result["startupBudget"]["confirmedRegressions"]), 2)

    def test_budget_rejects_reordered_runs_and_partial_graph(self):
        pair = self.budget_runs("runs", 3, graph=100)
        self.assertFalse(COMPARE(**pair, startup_budget=True)["startupBudget"]["review"])
        with self.assertRaisesRegex(ValueError, "runner order"):
            COMPARE(pair["baseline"][::-1], pair["candidate"], startup_budget=True)
        path = pair["candidate"][0]
        data = json.loads(path.read_text())
        data["startupMilestones"][1]["renderer"]["graphFrameRows"]["current"] = 0
        path.write_text(json.dumps(data))
        with self.assertRaisesRegex(ValueError, "Incomplete"):
            COMPARE(**pair, startup_budget=True)

    def test_restored_startup_uses_each_fixture_and_rejects_missing_frame(self):
        def receipt(name, ms, order=(20000, 100000)):
            rows = [{"commits": count, "windowMappedMs": 10, "firstGraphFrameMs": ms,
                     "firstFileFrameMs": ms + 100} for count in order]
            return self.report(name, performance=[], startupGitTrace="trace.jsonl", startupMilestones=rows,
                               performanceContext={"startupOnly": True, "coldProcessRestore": True,
                                                   "fixtureOrder": list(order)})
        first, second = receipt("a", 220), receipt("b", 200)
        result = COMPARE([first], [second])
        self.assertEqual([row["commits"] for row in result["fixtures"]], [20000, 100000])
        self.assertEqual(result["fixtures"][1]["metrics"]["firstFileFrameMs"]["delta"], -20)
        with self.assertRaisesRegex(ValueError, "fixture"):
            COMPARE([first], [receipt("incomplete", 200, (100000,))])
        data = json.loads(second.read_text())
        del data["startupMilestones"][1]["firstFileFrameMs"]
        second.write_text(json.dumps(data))
        with self.assertRaisesRegex(ValueError, "timing"):
            COMPARE([first], [second])

    def early_status_cohorts(self, *, same_archive=False, dirty_files=1000, largest_first=False):
        cohorts = {"baseline": [], "candidate": []}
        for index, side in enumerate(("baseline", "candidate", "candidate", "baseline") * 15, 1):
            candidate = side == "candidate"
            sample = len(cohorts[side])
            parent = self.root / f"{index:02d}-{side}" / "large-repo-performance-test"
            parent.mkdir(parents=True)
            counts = [100_000, 20_000] if largest_first else [20_000, 100_000]
            rows, trace = [], []
            for count in counts:
                rows.append({
                    "commits": count, "backend": "GdkWaylandDisplay", "windowMappedMs": 50,
                    "firstGraphFrameMs": (105 if candidate else 100) if sample < 29 else 200,
                    "firstFileFrameMs": (150 if candidate else 200) if sample < 29 else 300,
                    "renderer": {"graphFrameViewport": [1200, 900, 1], "firstFileRowFrameViewport": [1200, 900, 1]},
                })
                anchor, status = API["STARTUP_ANCHOR"], API["STARTUP_STATUS"]
                for command in [anchor, status, anchor] if candidate else [status]:
                    argv = ["git", "-C", f"/fixture/history-{count}", *command]
                    sid = str(len(trace))
                    trace.append(json.dumps({"event": "start", "argv": argv, "sid": sid}))
                    trace.append(json.dumps({"event": "exit", "code": 0, "sid": sid}))
            (parent / "startup-git-trace.jsonl").write_text("\n".join(trace))
            cohorts[side].append(self.report(
                parent / "report.json", digest=("b" if candidate and not same_archive else "a") * 64, performance=[],
                platform="Linux-fixture-microsoft-WSL2", startupMilestones=rows, installedExecutable=False,
                sessionBus={"private": True}, startupGitTrace="startup-git-trace.jsonl",
                performanceContext={"startupOnly": True, "coldProcessRestore": True, "fixtureOrder": counts, "dirtyFiles": dirty_files,
                                    "display": "existing-session", "backend": "wayland",
                                    "earlyStatusExperimentRequested": candidate or not same_archive},
            ))
        return cohorts

    def test_wslg_gate_rejects_matching_but_light_workloads(self):
        with self.assertRaisesRegex(ValueError, "1000 dirty files"):
            COMPARE(**self.early_status_cohorts(dirty_files=2), qualify_early_status_wslg=True)

    def test_wslg_gate_rejects_matching_but_reversed_workloads(self):
        with self.assertRaisesRegex(ValueError, "20k then 100k"):
            COMPARE(**self.early_status_cohorts(largest_first=True), qualify_early_status_wslg=True)

    def test_wslg_gates_use_nearest_rank_unrounded_p95_for_both_fixtures(self):
        cohorts = self.early_status_cohorts()
        result = COMPARE(**cohorts, qualify_early_status_wslg=True)
        self.assertTrue(result["qualification"]["passed"])
        receipt = cohorts["candidate"][28]
        data = json.loads(receipt.read_text())
        data["startupMilestones"][1]["firstFileFrameMs"] += .001
        data["startupMilestones"][0]["firstGraphFrameMs"] += .001
        receipt.write_text(json.dumps(data))
        result = COMPARE(**cohorts, qualify_early_status_wslg=True)
        first, second = [fixture["metrics"] for fixture in result["fixtures"]]
        self.assertEqual(second["firstFileFrameMs"]["candidate"]["p95"], 150)
        self.assertFalse(first["firstGraphFrameMs"]["p95Gate"]["passed"])
        self.assertFalse(second["firstFileFrameMs"]["p95Gate"]["passed"])
        self.assertFalse(result["qualification"]["passed"])

    def test_wslg_rejects_insufficient_samples_and_unverified_backend_or_trace(self):
        cohorts = self.early_status_cohorts()
        with self.assertRaisesRegex(ValueError, "balanced"):
            COMPARE(cohorts["baseline"][:-1], cohorts["candidate"], qualify_early_status_wslg=True)
        receipt = cohorts["candidate"][0]
        data = json.loads(receipt.read_text())
        data["performanceContext"]["display"] = "private-xvfb"
        receipt.write_text(json.dumps(data))
        with self.assertRaisesRegex(ValueError, "WSLg Wayland startup receipt"):
            COMPARE(**cohorts, qualify_early_status_wslg=True)
        data["performanceContext"]["display"] = "existing-session"
        for field, value, message in (
            ("backend", "GdkX11Display", "observed GTK Wayland"),
            ("renderer", {"graphFrameViewport": [1200, 900, 2], "firstFileRowFrameViewport": [1200, 900, 2]},
             "viewport or scale changed"),
        ):
            row = data["startupMilestones"][0]
            original = row[field]
            row[field] = value
            receipt.write_text(json.dumps(data))
            with self.assertRaisesRegex(ValueError, message):
                COMPARE(**cohorts, qualify_early_status_wslg=True)
            row[field] = original
        receipt.write_text(json.dumps(data))
        trace = receipt.with_name("startup-git-trace.jsonl")
        # A stray anchor in a different fixture cannot attest the first read.
        trace.write_text("\n".join(trace.read_text().splitlines()[:6]))
        with self.assertRaisesRegex(ValueError, "bracket the first status"):
            COMPARE(**cohorts, qualify_early_status_wslg=True)

    def test_same_archive_wslg_measures_p95_without_claiming_qualification(self):
        cohorts = self.early_status_cohorts(same_archive=True)
        result = COMPARE(**cohorts, compare_early_status_wslg=True)
        self.assertEqual(result["comparisonAxis"], "GIT_KHRONOS_EXPERIMENT_EARLY_STATUS")
        self.assertEqual(result["baselineSha256"], result["candidateSha256"])
        self.assertNotIn("qualification", result)
        self.assertEqual([row["commits"] for row in result["fixtures"]], [20000, 100000])
        for row in result["fixtures"]:
            metric = row["metrics"]["firstFileFrameMs"]
            self.assertEqual(metric["baseline"]["p95"], 200)
            self.assertEqual(metric["candidate"]["p95"], 150)
            self.assertNotIn("p95Gate", metric)
        with self.assertRaisesRegex(ValueError, "separate modes"):
            COMPARE(**cohorts, qualify_early_status_wslg=True, compare_early_status_wslg=True)
        with self.assertRaisesRegex(ValueError, "experiment requested"):
            COMPARE(**cohorts, qualify_early_status_wslg=True)

    def test_same_archive_wslg_rejects_mixed_modes_checksums_and_context(self):
        cohorts = self.early_status_cohorts(same_archive=True)
        with self.assertRaisesRegex(ValueError, "balanced"):
            COMPARE(cohorts["baseline"][:28], cohorts["candidate"][:28], compare_early_status_wslg=True)
        receipt = cohorts["baseline"][0]
        original = receipt.read_text()
        data = json.loads(original)
        data["performanceContext"]["earlyStatusExperimentRequested"] = True
        receipt.write_text(json.dumps(data))
        with self.assertRaisesRegex(ValueError, "experiment not requested"):
            COMPARE(**cohorts, compare_early_status_wslg=True)
        receipt.write_text(original)

        def verify_candidate_rewrite(change, message):
            for path in cohorts["candidate"]:
                data = json.loads(path.read_text())
                change(data)
                path.write_text(json.dumps(data))
            with self.assertRaisesRegex(ValueError, message):
                COMPARE(**cohorts, compare_early_status_wslg=True)

        verify_candidate_rewrite(
            lambda data: data["performanceContext"].update(webkitCompositingDisabled="1"),
            "same platform, Git, display or diagnostic context",
        )
        verify_candidate_rewrite(
            lambda data: data.update(packageSha256="b" * 64, expectedPackageSha256="b" * 64),
            "same package checksum",
        )

    def test_same_archive_wslg_requires_native_trace_to_match_each_requested_mode(self):
        cohorts = self.early_status_cohorts(same_archive=True)
        trace = "startup-git-trace.jsonl"
        baseline = cohorts["baseline"][0].with_name(trace)
        candidate = cohorts["candidate"][0].with_name(trace)
        unanchored, anchored = baseline.read_text(), candidate.read_text()
        baseline.write_text(anchored)
        with self.assertRaisesRegex(ValueError, "unexpectedly used a checkout anchor"):
            COMPARE(**cohorts, compare_early_status_wslg=True)
        baseline.write_text(unanchored)
        candidate.write_text(unanchored)
        with self.assertRaisesRegex(ValueError, "bracket the first status"):
            COMPARE(**cohorts, compare_early_status_wslg=True)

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

    def test_compares_stage_feedback_when_only_the_confirmed_result_was_visible(self):
        def stage(path, feedback, progress, result):
            data = json.loads(path.read_text())
            for row in data["performance"]:
                row["interactions"] = {"stage": {
                    "feedbackFromEventMs": feedback,
                    "progressDomMs": progress,
                    "confirmedResultDomMs": result,
                }}
            path.write_text(json.dumps(data))
            return path

        before = stage(self.report("stage-before.json"), 65, 60, 120)
        after = stage(self.report("stage-after.json", "b" * 64), 35, None, 30)
        metrics = COMPARE([before], [after])["fixtures"][0]["metrics"]
        self.assertEqual(metrics["stageFeedbackFromEventMs"]["delta"], -30)
        self.assertEqual(metrics["stageConfirmedResultDomMs"]["delta"], -90)
        self.assertNotIn("stageProgressDomMs", metrics)

    def test_preview_requires_matching_destinations_and_measured_reply_before_highlight(self):
        suite = "commit-preview-performance"
        fixture = {"commit": "b" * 40, "firstFile": {"path": "first.ts", "clickToReplyMs": 2, "clickToHighlightMs": 5},
                   "nextFile": {"path": "second.ts", "clickToReplyMs": 1, "clickToHighlightMs": 2}}
        def report(name):
            return self.report(name, suite=suite, commitPreviewPerformance=fixture)
        baseline = report("a")
        self.assertEqual(COMPARE([baseline], [report("b")], interaction_suite=suite)["fixtures"][0]
                         ["metrics"]["firstFileReplyToHighlightMs"]["baseline"]["median"], 3)
        fixture["nextFile"]["path"] = "first.ts"
        with self.assertRaisesRegex(ValueError, "second.ts"):
            COMPARE([baseline], [report("c")], interaction_suite=suite)
        fixture["nextFile"].update(path="second.ts", clickToReplyMs=3)
        with self.assertRaisesRegex(ValueError, "invalid timing"):
            COMPARE([baseline], [report("d")], interaction_suite=suite)

    def test_preview_text_must_be_observed_between_reply_and_highlight(self):
        suite = "commit-preview-performance"
        def preview(name, text):
            row = {"clickToReplyMs": 2, "clickToTextMs": text, "clickToHighlightMs": 7}
            return self.report(name, suite=suite, performanceContext={"probeVersion": 2},
                commitPreviewPerformance={"commit": "a" * 40, "firstFile": row | {"path": "first.ts"},
                                          "nextFile": row | {"path": "second.ts"}})
        baseline = preview("a", 7)
        metrics = COMPARE([baseline], [preview("b", 4)], interaction_suite=suite)["fixtures"][0]["metrics"]
        self.assertEqual(metrics["firstFileClickToTextMs"]["delta"], -3)
        for invalid in (None, 1, 8):
            with self.subTest(text=invalid), self.assertRaises(ValueError):
                COMPARE([baseline], [preview("c", invalid)], interaction_suite=suite)

    def test_fresh_launch_requires_owned_process_and_ordered_readiness(self):
        suite = "cold-start-performance"
        sample = {"appPid": 42, "profile": "fresh-empty", "launchToSessionMs": 20, "launchToOpenActionMs": 65}
        def launch(name, **overrides):
            return self.report(name, suite=suite, coldStartPerformance=sample | overrides)
        baseline = launch("a")
        metrics = COMPARE([baseline], [launch("b")], interaction_suite=suite)["fixtures"][0]["metrics"]
        self.assertEqual(metrics["sessionToOpenActionMs"]["baseline"]["median"], 45)
        for overrides in ({"appPid": None}, {"profile": "restored"}, {"launchToOpenActionMs": 10}):
            with self.subTest(overrides=overrides), self.assertRaises(ValueError):
                COMPARE([baseline], [launch("c", **overrides)], interaction_suite=suite)

    def test_wrapped_diff_requires_both_events_and_matching_fixture(self):
        suite = "wrapped-diff-performance"
        sample = {"patchBytes": 1000, "resizeToVerifiedFrameMs": 10, "pageDownToVerifiedFrameMs": 35}
        def wrapped(name, **overrides):
            return self.report(name, suite=suite, wrappedDiffPerformance=sample | overrides)
        baseline = wrapped("a")
        metrics = COMPARE([baseline], [wrapped("b", pageDownToVerifiedFrameMs=30)],
                          interaction_suite=suite)["fixtures"][0]["metrics"]
        self.assertEqual(metrics["pageDownToVerifiedFrameMs"]["delta"], -5)
        for overrides in ({"patchBytes": 1001}, {"pageDownToVerifiedFrameMs": None}):
            with self.subTest(overrides=overrides), self.assertRaises(ValueError):
                COMPARE([baseline], [wrapped("c", **overrides)], interaction_suite=suite)

    def test_workspace_switch_keeps_first_feedback_and_destination_history_separate(self):
        before = self.report("switch-before.json")
        after = self.report("switch-after.json", "b" * 64)
        for path, ready in ((before, 250), (after, 190)):
            data = json.loads(path.read_text())
            for row in data["performance"]:
                row["interactions"] = {
                    "switchWorkspaceUncached": {"feedbackFromEventMs": 40, "confirmedResultDomMs": ready},
                    "switchWorkspaceCached": {"feedbackFromEventMs": 30, "confirmedResultDomMs": 45},
                    "switchToHistoryTab": {"feedbackFromEventMs": 20, "confirmedResultDomMs": 40},
                }
            path.write_text(json.dumps(data))
        metrics = COMPARE([before], [after])["fixtures"][0]["metrics"]
        self.assertEqual(metrics["switchWorkspaceUncachedFeedbackFromEventMs"]["delta"], 0)
        self.assertEqual(metrics["switchWorkspaceUncachedConfirmedResultDomMs"]["delta"], -60)
        self.assertEqual(metrics["switchWorkspaceCachedConfirmedResultDomMs"]["delta"], 0)
        self.assertEqual(metrics["switchToHistoryTabConfirmedResultDomMs"]["delta"], 0)

    def test_large_diff_keeps_open_first_input_and_steady_scroll_separate(self):
        def diff(name, digest, frame, patch=252_127):
            jump = {"delivery": 5, "nextFrame": frame}
            return self.report(name, digest, suite="large-diff-performance", largeDiffPerformance={
                "patchBytes": patch,
                "openMs": {"row": 8, "nextFrame": frame, "worktreeToFrame": frame + 20},
                "firstPageDownMs": {"scrollEvent": 4, "nextFrame": frame},
                "scrollMs": dict.fromkeys(("hunk", "inline", "split"), jump),
                "steadyScrollMs": [jump] * 6,
            })

        baseline = [diff(f"before{i}.json", "a" * 64, 100 + i) for i in range(30)]
        candidate = [diff(f"after{i}.json", "b" * 64, 30 + i) for i in range(30)]
        result = COMPARE(baseline, candidate, large_diff=True)
        case = result["fixtures"][0]
        self.assertEqual(case["patchBytes"], 252_127)
        self.assertEqual(case["metrics"]["openNextFrameCallbackMs"]["baseline"]["p95"], 128)
        self.assertEqual(case["metrics"]["worktreeEntryToDiffFrameCallbackMs"]["baseline"]["p95"], 148)
        self.assertEqual(case["metrics"]["firstPageDownNextFrameCallbackMs"]["candidate"]["p95"], 58)
        self.assertEqual(case["metrics"]["steadyScrollRunMedianFrameCallbackMs"]["delta"], -70)
        self.assertNotIn("p95", COMPARE(baseline[:10], candidate[:10], large_diff=True)
                         ["fixtures"][0]["metrics"]["openNextFrameCallbackMs"]["candidate"])
        wrong = diff("wrong.json", "b" * 64, 30, patch=500)
        with self.assertRaisesRegex(ValueError, "same fixture"):
            COMPARE(baseline, [wrong], large_diff=True)

    def test_graphics_comparison_allows_only_one_environment_axis_for_one_package(self):
        unchanged = {"display": "private-xvfb", "backend": "x11", "webkitCompositingDisabled": None}
        changed = unchanged | {"webkitCompositingDisabled": "1"}
        before = self.report("composited.json", performanceContext=unchanged)
        after = self.report("non-composited.json", performanceContext=changed)
        with self.assertRaisesRegex(ValueError, "same platform"):
            COMPARE([before], [after])
        result = COMPARE([before], [after], graphics_compatibility=True)
        self.assertEqual(result["comparisonAxis"], "WEBKIT_DISABLE_COMPOSITING_MODE")
        wrong_backend = self.report("wrong-backend.json", performanceContext=changed | {"backend": "wayland"})
        with self.assertRaisesRegex(ValueError, "same platform"):
            COMPARE([before], [wrong_backend], graphics_compatibility=True)
        warm = self.report("warm.json", performanceContext=changed | {"mesaShaderCacheDirectorySha256": "c" * 64})
        with self.assertRaisesRegex(ValueError, "same platform"):
            COMPARE([before], [warm], graphics_compatibility=True)
        wrong_package = self.report("wrong-package.json", digest="b" * 64, performanceContext=changed)
        with self.assertRaisesRegex(ValueError, "one package"):
            COMPARE([before], [wrong_package], graphics_compatibility=True)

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

    def test_cold_process_metrics_exclude_seed_and_prelaunch_teardown(self):
        def cold(path, preparation):
            data = json.loads(path.read_text())
            for row in data["performance"]:
                row["restoreObservationPhases"] = {
                    "seedPersistedTabsMs": 50, "relaunchPreparationMs": preparation,
                    "newProcessCommandMs": 100, "graphProbeMs": 20,
                }
            path.write_text(json.dumps(data))
            return path
        before = cold(self.report("before-cold.json", value=970), 800)
        after = cold(self.report("after-cold.json", value=370), 200)
        metrics = COMPARE([before], [after])["fixtures"][0]["metrics"]
        self.assertEqual(metrics["graphAfterProcessLaunchMs"]["baseline"]["median"], 120)
        self.assertEqual(metrics["graphAfterProcessLaunchMs"]["delta"], 0)
        self.assertEqual(metrics["relaunchPreparationMs"]["delta"], -600)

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

    def test_exposes_independent_startup_timer_and_frame_intervals(self):
        observation = {
            "observerInstalledMs": 5, "graphDomMs": 50, "graphPresentAtInstall": False,
            "graphAnimationFrameMs": 250, "graphTimerMs": 53,
            "firstFileRowDomMs": 300, "firstFileRowPresentAtInstall": False,
            "firstFileRowAnimationFrameMs": 312, "firstFileRowTimerMs": 302,
            "lineRecapsDomMs": 410, "lineRecapsPresentAtInstall": True,
            "lineRecapsAnimationFrameMs": 420,
        }
        metrics = API["graph_observation"]({"rendererGraphObservation": observation})
        self.assertEqual(metrics["rendererGraphDomToNextFrameCallbackMs"], 200)
        self.assertEqual(metrics["rendererGraphDomToNextTimerMs"], 3)
        self.assertEqual(metrics["rendererFirstFileRowDomToNextFrameCallbackMs"], 12)
        self.assertEqual(metrics["rendererFirstFileRowDomToNextTimerMs"], 2)
        self.assertNotIn("rendererLineRecapsNextFrameCallbackMs", metrics)
        observation["graphTimerMs"] = 40
        with self.assertRaisesRegex(ValueError, "invalid timing"):
            API["graph_observation"]({"rendererGraphObservation": observation})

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
                ("file-row-after-render", 729), ("file-row-next-frame", 743),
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
        self.assertEqual(metrics["rendererStatusPublishToAfterRenderMs"], 342)
        self.assertEqual(metrics["rendererFileWindowToAfterRenderMs"], 25)
        self.assertEqual(metrics["rendererAfterRenderToNextFrameCallbackMs"], 14)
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

    def test_compares_activation_to_status_across_dispatch_paths(self):
        def observe(path, dispatch, publish, graph, trigger):
            data = json.loads(path.read_text())
            for row in data["performance"]:
                row["restoreObservationPhases"] = {
                    "seedPersistedTabsMs": 10,
                    "rendererGraphObservation": {
                        "observerInstalledMs": 20, "graphPresentAtInstall": False, "graphDomMs": graph,
                        "marks": [
                            {"phase": "repository-active", "ms": 50},
                            {"phase": "status-timer-scheduled", "ms": 50},
                            {"phase": trigger, "ms": dispatch - 2},
                            {"phase": "status-ipc-dispatch", "ms": dispatch},
                            {"phase": "status-snapshot-published", "ms": publish},
                        ],
                    },
                }
            path.write_text(json.dumps(data))
            return path
        before = observe(self.report("timer.json"), 175, 230, 90, "status-timer-fired")
        after = observe(self.report("overlap.json", digest="b" * 64), 55, 185, 95, "status-restore-dispatch")
        metrics = COMPARE([before], [after])["fixtures"][0]["metrics"]
        self.assertEqual(metrics["rendererActivationToStatusDispatchMs"]["delta"], -120)
        self.assertEqual(metrics["rendererActivationToStatusPublishMs"]["delta"], -45)
        self.assertEqual(metrics["rendererActivationToGraphDomMs"]["delta"], 5)
        self.assertNotIn("rendererStatusTimerMs", metrics)

    def test_working_list_and_recaps_dom_observations_do_not_require_graph_order(self):
        observation = {"observerInstalledMs": 8, "graphPresentAtInstall": False, "graphDomMs": 45,
                       "fileListDomMs": 29, "fileListPresentAtInstall": False,
                       "lineRecapsDomMs": 63, "lineRecapsPresentAtInstall": False}
        observe = API["graph_observation"]
        phases = {"rendererGraphObservation": observation}
        metrics = observe(phases)
        self.assertEqual(metrics["rendererFileListDomMs"], 29)
        self.assertEqual(metrics["rendererLineRecapsDomMs"], 63)
        self.assertEqual(metrics["rendererWaitAfterGraphForFileListDomMs"], 0)
        self.assertEqual(metrics["rendererWaitAfterGraphForLineRecapsDomMs"], 18)
        observation.update(fileListDomMs=8, fileListPresentAtInstall=True)
        self.assertNotIn("rendererFileListDomMs", observe(phases))
        self.assertNotIn("rendererWaitAfterGraphForFileListDomMs", observe(phases))
        observation.update(graphPresentAtInstall=True)
        self.assertNotIn("rendererGraphDomMs", observe(phases))
        self.assertNotIn("rendererWaitAfterGraphForLineRecapsDomMs", observe(phases))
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
