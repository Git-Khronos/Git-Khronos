"""The paired native runner never accepts an unpinned or partial comparison."""
from contextlib import redirect_stderr, redirect_stdout
import importlib.util
from io import StringIO
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch


spec = importlib.util.spec_from_file_location(
    "native_performance_runner", Path(__file__).with_name("run-native-performance-comparison.py"),
)
runner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runner)


class NativePerformanceRunnerTest(unittest.TestCase):
    def exercise(self, root, run, compare, *, baseline_sha="a" * 64, suffix="result", options=()):
        for side in ("baseline", "candidate"):
            (root / f"{side}.deb").touch()
        with patch.object(runner.sys, "argv", [
            "runner",
            "--baseline-package", str(root / "baseline.deb"), "--baseline-sha256", baseline_sha,
            "--candidate-package", str(root / "candidate.deb"), "--candidate-sha256", "b" * 64,
            "--output", str(root / suffix), *options,
        ]), patch.object(runner.subprocess, "run", side_effect=run) as calls, \
             patch.object(runner.subprocess, "check_output", return_value=compare) as comparison, \
             redirect_stdout(StringIO()), redirect_stderr(StringIO()):
            runner.main()
        return calls, comparison

    def test_startup_screen_retains_three_alternating_pairs(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)

            def emit(command, **kwargs):
                self.assertIn("--startup-only", command)
                self.assertIn("--diagnose-startup", command)
                path = Path(command[command.index("--output") + 1]) / "large-repo-performance-test"
                path.mkdir()
                (path / "report.json").write_text("{}")

            calls, compare = self.exercise(root, emit, "{}", options=(
                "--startup-budget", "xvfb", "--samples-per-variant", "3"))
            self.assertEqual([Path(c.args[0][c.args[0].index("--package") + 1]).stem
                              for c in calls.call_args_list],
                             ["baseline", "candidate", "candidate", "baseline", "baseline", "candidate"])
            self.assertIn("--startup-budget", compare.call_args.args[0])

    def test_interleaves_both_packages_and_keeps_distinct_reviewed_receipts(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)

            def emit(command, *, cwd, stdout, stderr, check):
                self.assertEqual(command[:4], ["pnpm", "nx", "run", "desktop:native-large-repo-performance"])
                self.assertEqual(cwd, runner.ROOT)
                self.assertTrue(check)
                path = Path(command[command.index("--output") + 1])
                artifact = path / "large-repo-performance-test"
                artifact.mkdir()
                (artifact / "report.json").write_text("{}")
                stdout.write("owned test process\n")

            calls, comparison = self.exercise(root, emit, '{"verified":true}\n')
            commands = [call.args[0] for call in calls.call_args_list]
            self.assertEqual([Path(command[command.index("--package") + 1]).stem for command in commands],
                             ["baseline", "candidate", "candidate", "baseline"])
            self.assertEqual([command[command.index("--expect-package-sha256") + 1] for command in commands],
                             ["a" * 64, "b" * 64, "b" * 64, "a" * 64])
            compare_command = comparison.call_args.args[0]
            self.assertEqual([Path(path).parents[1].name for path in compare_command[3:5]], ["01-baseline", "04-baseline"])
            self.assertEqual([Path(path).parents[1].name for path in compare_command[6:]], ["02-candidate", "03-candidate"])
            self.assertEqual((root / "result/comparison.json").read_text(), '{"verified":true}\n')

    def test_candidate_first_startup_diagnostic_keeps_cohort_labels(self):
        with TemporaryDirectory() as directory:
            def emit(command, **kwargs):
                self.assertIn("--startup-only", command)
                self.assertIn("--performance-cold-process", command)
                self.assertIn("--diagnose-startup", command)
                self.assertIn("--performance-largest-first", command)
                self.assertEqual(command[command.index("--headless-display-size") + 1], "1600x2000")
                self.assertEqual(command[command.index("--performance-dirty-files") + 1], "1000")
                path = Path(command[command.index("--output") + 1]) / "large-repo-performance-test"
                path.mkdir()
                (path / "report.json").write_text("{}")

            _, compare = self.exercise(Path(directory), emit, "{}",
                                       options=("--candidate-first", "--startup-only", "--performance-largest-first",
                                                "--headless-display-size", "1600x2000", "--performance-dirty-files", "1000"))
            command = compare.call_args.args[0]
            self.assertEqual([Path(path).parents[1].name for path in command[3:5]], ["02-baseline", "03-baseline"])
            self.assertEqual([Path(path).parents[1].name for path in command[6:]], ["01-candidate", "04-candidate"])

    def test_large_diff_runs_balanced_rounds_with_trusted_first_input(self):
        with TemporaryDirectory() as directory:
            def emit(command, **kwargs):
                self.assertIn("desktop:native-large-diff-performance", command)
                self.assertIn("--performance-diff-first-input", command)
                self.assertIn("--performance-diff-settled-entry", command)
                path = Path(command[command.index("--output") + 1]) / "large-diff-performance-test"
                path.mkdir()
                (path / "report.json").write_text("{}")

            calls, comparison = self.exercise(Path(directory), emit, "{}",
                options=("--suite", "large-diff-performance", "--samples-per-variant", "10",
                         "--performance-diff-settled-entry"))
            self.assertEqual(calls.call_count, 20)
            command = comparison.call_args.args[0]
            self.assertIn("--large-diff", command)
            self.assertEqual(command.index("--candidate") - command.index("--baseline"), 11)

    def test_graphics_comparison_clears_ambient_override_in_control_only(self):
        with TemporaryDirectory() as directory, patch.dict(runner.os.environ, {"WEBKIT_DISABLE_COMPOSITING_MODE": "old"}):
            actual = []

            def emit(command, **kwargs):
                actual.append(kwargs["env"].get("WEBKIT_DISABLE_COMPOSITING_MODE"))
                path = Path(command[command.index("--output") + 1]) / "large-repo-performance-test"
                path.mkdir()
                (path / "report.json").write_text("{}")

            _, compare = self.exercise(Path(directory), emit, "{}", baseline_sha="b" * 64,
                                       options=("--compare-graphics-compatibility",))
            self.assertEqual(actual, [None, "1", "1", None])
            self.assertIn("--compare-graphics-compatibility", compare.call_args.args[0])

    def test_wslg_uses_only_explicit_wayland_session_and_retains_failed_gate(self):
        display = "/mnt/wslg/owned-test/wayland-0"
        with TemporaryDirectory() as directory, \
             patch.object(runner.platform, "release", return_value="fixture-microsoft-WSL2"), \
             patch.object(Path, "is_socket", return_value=True), \
             patch.object(Path, "resolve", autospec=True, side_effect=lambda path, **kwargs: path), \
             patch.dict(runner.os.environ, {"DISPLAY": ":0", "WAYLAND_DISPLAY": "shared", "WAYLAND_SOCKET": "5"}):
            root = Path(directory)
            sides = []

            def emit(command, **kwargs):
                self.assertEqual(command[1:4], [str(runner.ROOT / "tools/native_acceptance.py"),
                                               "--suite", "large-repo-performance"])
                self.assertTrue({"--startup-only", "--diagnose-startup",
                                 "--performance-cold-process"} <= set(command))
                self.assertNotIn("--headless", command)
                self.assertEqual(kwargs["env"]["GDK_BACKEND"], "wayland")
                self.assertEqual(kwargs["env"]["WAYLAND_DISPLAY"], display)
                self.assertEqual(kwargs["env"]["GIT_KHRONOS_EXPERIMENT_EARLY_STATUS"], "1")
                self.assertNotIn("DISPLAY", kwargs["env"])
                self.assertNotIn("WAYLAND_SOCKET", kwargs["env"])
                output = Path(command[command.index("--output") + 1])
                sides.append(output.name.split("-")[1])
                artifact = output / "large-repo-performance-test"
                artifact.mkdir()
                (artifact / "report.json").write_text("{}")

            result = '{"qualification":{"passed":false}}\n'
            with self.assertRaises(SystemExit) as exit:
                self.exercise(root, emit, result, options=("--qualify-early-status-wslg", display,
                                                            "--samples-per-variant", "30", "--performance-dirty-files", "1000"))
            self.assertEqual(exit.exception.code, 3)
            self.assertEqual(sides, ["baseline", "candidate", "candidate", "baseline"] * 15)
            self.assertEqual((root / "result/comparison.json").read_text(), result)

    def test_wslg_refuses_to_launch_with_too_few_samples_or_implicit_display(self):
        with TemporaryDirectory() as directory, \
             patch.object(runner.platform, "release", return_value="fixture-microsoft-WSL2"), \
             patch.dict(runner.os.environ, {"WAYLAND_DISPLAY": "shared"}):
            root = Path(directory)
            for value, options, code in (
                ("/mnt/wslg/owned-test/wayland-0", (), 2),
                ("/mnt/wslg/owned-test/wayland-0", ("--samples-per-variant", "30"), 2),
                ("/mnt/wslg/owned-test/wayland-0", ("--samples-per-variant", "30", "--performance-dirty-files", "2"), 2),
                ("/mnt/wslg/owned-test/wayland-0", ("--samples-per-variant", "30", "--performance-dirty-files", "1000",
                                                 "--performance-largest-first"), 2),
                ("wayland-0", ("--samples-per-variant", "30", "--performance-dirty-files", "1000"), 1),
            ):
                with self.assertRaises(SystemExit) as exit:
                    self.exercise(root, lambda *_args, **_kwargs: self.fail("unexpected launch"), "{}",
                                  options=("--qualify-early-status-wslg", value, *options))
                self.assertEqual(exit.exception.code, code)
                self.assertFalse((root / "result").exists())

    def test_wslg_same_archive_toggles_only_the_candidate_environment(self):
        display = "/mnt/wslg/owned-test/wayland-0"
        flag = "GIT_KHRONOS_EXPERIMENT_EARLY_STATUS"
        with TemporaryDirectory() as directory, \
             patch.object(runner.platform, "release", return_value="fixture-microsoft-WSL2"), \
             patch.object(Path, "is_socket", return_value=True), \
             patch.object(Path, "resolve", autospec=True, side_effect=lambda path, **kwargs: path), \
             patch.dict(runner.os.environ, {flag: "inherited", "DISPLAY": ":0"}):
            root = Path(directory)
            samples = []

            def emit(command, **kwargs):
                output = Path(command[command.index("--output") + 1])
                self.assertEqual(command[command.index("--expect-package-sha256") + 1], "b" * 64)
                self.assertTrue({"--startup-only", "--diagnose-startup",
                                 "--performance-cold-process"} <= set(command))
                samples.append((output.name.split("-")[1], kwargs["env"]))
                artifact = output / "large-repo-performance-test"
                artifact.mkdir()
                (artifact / "report.json").write_text("{}")

            _, compare = self.exercise(root, emit, '{"comparisonAxis":"GIT_KHRONOS_EXPERIMENT_EARLY_STATUS"}',
                                      baseline_sha="b" * 64, options=("--compare-early-status-wslg", display,
                                                                     "--samples-per-variant", "30",
                                                                     "--candidate-first"))
            self.assertEqual([side for side, _ in samples], ["candidate", "baseline", "baseline", "candidate"] * 15)
            self.assertEqual([env.get(flag) for _, env in samples], ["1", None, None, "1"] * 15)
            self.assertTrue(all({k: v for k, v in env.items() if k != flag} == samples[1][1] for _, env in samples))
            self.assertEqual(samples[1][1]["WAYLAND_DISPLAY"], display)
            self.assertNotIn("DISPLAY", samples[1][1])
            self.assertIn("--compare-early-status-wslg", compare.call_args.args[0])
            self.assertNotIn("--qualify-early-status-wslg", compare.call_args.args[0])

    def test_wslg_same_archive_refuses_different_checksums(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            with self.assertRaises(SystemExit) as exit:
                self.exercise(root, lambda *_args, **_kwargs: self.fail("unexpected launch"), "{}",
                              options=("--compare-early-status-wslg", "/mnt/wslg/owned-test/wayland-0",
                                       "--samples-per-variant", "30"))
            self.assertEqual(exit.exception.code, 2)
            self.assertFalse((root / "result").exists())

    def test_failed_suite_retains_log_and_does_not_run_later_suites(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)

            def fail(command, **kwargs):
                kwargs["stdout"].write("owned failure\n")
                raise subprocess.CalledProcessError(1, command)

            with self.assertRaises(SystemExit) as exit:
                self.exercise(root, fail, "{}")
            self.assertEqual(exit.exception.code, 1)
            output = root / "result"
            self.assertEqual((output / "01-baseline/run.log").read_text(), "owned failure\n")
            self.assertEqual(sorted(p.name for p in output.iterdir()), ["01-baseline"])
