"""Regression fixtures for the bounded CI upload, not for GitHub artifact transport."""

import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("stage_native_ci", Path(__file__).with_name("stage-native-ci-diagnostics.py"))
staging = importlib.util.module_from_spec(spec)
spec.loader.exec_module(staging)


class NativeCiDiagnosticsTest(unittest.TestCase):
    def test_only_allowlisted_files_are_staged_and_size_limits_hold(self):
        with tempfile.TemporaryDirectory() as root:
            root = Path(root)
            latest = root / "source" / "a-20"
            older = root / "source" / "z-19"
            latest.mkdir(parents=True)
            older.mkdir()
            (latest / "report.json").write_bytes(b"{}")
            (latest / "failure.png").write_bytes(b"x" * 129)
            (latest / "driver.log").write_bytes(b"head" + b"x" * 600 + b"tail")
            (latest / "fixture-data.txt").write_bytes(b"not eligible")
            (older / "report.json").write_bytes(b"{\"discarded\":true}")
            (latest / "desktop.png").symlink_to(older / "report.json")
            runtime = root / "runtime"
            runtime.mkdir()
            (runtime / "abi-runtime.json").write_bytes(b"{\"ok\":true}")
            (runtime / "removal.log").write_bytes(b"removed=true")
            with patch.multiple(staging, MAX_RUNS=1, MAX_TOTAL=256, MAX_TEXT=128, MAX_IMAGE=128):
                receipt = staging.stage(latest.parent, root / "upload", runtime)
            out = root / "upload"
            self.assertEqual(receipt["skippedRunDirectories"], 1)
            self.assertLessEqual(receipt["payloadBytes"], 256)
            self.assertTrue((out / "runtime" / "abi-runtime.json").is_file())
            self.assertEqual((out / "runtime" / "removal.log").read_bytes(), b"removed=true")
            self.assertEqual({relative.name for relative in (out / latest.name).iterdir()}, {"report.json", "driver.log.clipped.txt"})
            text = (out / latest.name / "driver.log.clipped.txt").read_bytes()
            self.assertLessEqual(len(text), 128)
            self.assertTrue(text.startswith(b"head") and text.endswith(b"tail"))
            self.assertIn(staging.TRUNCATION, text)
            self.assertEqual(json.loads((out / "diagnostics.json").read_text()), receipt)
            self.assertEqual(receipt["payloadBytes"], sum(path.stat().st_size for path in out.glob("*/*")))

    def test_does_not_claim_success_for_an_empty_result(self):
        with tempfile.TemporaryDirectory() as root:
            root = Path(root)
            source = root / "source"
            source.mkdir()
            with self.assertRaisesRegex(ValueError, "No native diagnostics"):
                staging.stage(source, root / "upload")


if __name__ == "__main__":
    unittest.main()
