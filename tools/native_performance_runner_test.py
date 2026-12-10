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
