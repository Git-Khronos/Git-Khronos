import hashlib
import json
from pathlib import Path
import runpy
import shutil
import subprocess
import sys
import tempfile
import unittest

TOOL = Path(__file__).with_name("replay-native-performance.py")
API = runpy.run_path(str(Path(__file__).with_name("compare-native-performance.py")))
REPLAY = runpy.run_path(str(TOOL))


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


class NativePerformanceReplayTest(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.root = Path(scratch.name)
        self.evidence = self.root / "evidence"
        self.evidence.mkdir()

    def write(self, name, data):
        file = self.evidence / name
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(data if isinstance(data, str) else json.dumps(data))
        return file

    def cli(self, *args, root=None):
        return subprocess.run([sys.executable, TOOL, "--root", root or self.evidence, *args],
                              capture_output=True, text=True, timeout=30)

    def verify(self, manifest, sha, root=None):
        return self.cli("verify", "--manifest", manifest, "--expect-manifest-sha256", sha, root=root)

    def fixture(self):
        if not shutil.which("dpkg-deb"):
            self.fail("dpkg-deb is required to exercise exact archives")
        self.write("harness", "a" * 40 + "\n")
        plan = {"version": 1, "mode": "standard", "comparison": "kept.json", "harnessCommit": "harness"}
        for idx, side in enumerate(("baseline", "candidate"), 1):
            build = self.root / f"{side}-build"
            metadata = build / "DEBIAN"
            metadata.mkdir(parents=True)
            (metadata / "control").write_text("Package: git-khronos\nArchitecture: amd64\nVersion: 0.1.0\nMaintainer: Owned Fixture <test@example.test>\nDescription: Owned fixture\n")
            binary = build / "usr/bin/git-khronos"
            binary.parent.mkdir(parents=True)
            binary.write_bytes(b"\x7fELF" + f"Owned executable {idx}\n".encode())
            binary.chmod(0o755)
            archive = self.evidence / f"{side}.deb"
            subprocess.run(["dpkg-deb", "--build", build, archive], check=True, capture_output=True)
            sha = digest(archive)
            self.write(f"{side}-receipt.json", {"outputs": {"package": {"path": "/retired/path", "sha256": sha,
                                                                        "bytes": str(archive.stat().st_size)}}})
            self.write(f"{side}-source", "b" * 40)
            self.write(f"{side}.patch", f"owned source patch {idx}\n")
            rows = [
                dict.fromkeys(API["METRICS"], 10 * idx)
                | {"commits": count, "branches": branches, "linkedWorktrees": worktrees, "graphScrollFrameMs": [10] * 6}
                for count, branches, worktrees in sorted(API["FIXTURES"])
            ]
            report_rel = f"{side}/report.json"
            self.write(report_rel, {"passed": True, "suite": "large-repo-performance", "packageSha256": sha,
                                    "expectedPackageSha256": sha, "installedExecutable": False, "executableSha256": digest(binary),
                                    "platform": "owned", "linuxDistribution": {"id": "owned"}, "git": "owned",
                                    "performanceContext": {"display": "private-xvfb"}, "performance": rows})
            plan[side] = {"archive": f"{side}.deb", "buildReceipt": f"{side}-receipt.json", "sourceCommit": f"{side}-source",
                          "sourcePatch": f"{side}.patch", "reports": [report_rel]}
        result = API["compare"](*[[self.evidence / plan[side]["reports"][0]] for side in ("baseline", "candidate")])
        self.write("kept.json", result)
        return self.write("plan.json", plan), result

    def seal(self, plan):
        file = self.root / "manifest.json"
        result = self.cli("seal", "--plan", plan, "--output", file)
        self.assertEqual(result.returncode, 0, result.stderr)
        return file

    def test_exact_package_receipts_replay_after_moving_the_evidence_directory(self):
        plan, expected = self.fixture()
        manifest = self.seal(plan)
        moved = self.root / "relocated"
        self.evidence.rename(moved)
        result = self.verify(manifest, digest(manifest), moved)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout)["comparison"], expected)

    def test_manifest_digest_missing_patch_and_changed_report_are_refused(self):
        plan, _ = self.fixture()
        manifest = self.seal(plan)
        sha = digest(manifest)
        result = self.verify(manifest, "0" * 64)
        self.assertRegex(result.stderr, "does not match the reviewed")
        report = self.evidence / "candidate/report.json"
        original = report.read_bytes()
        report.write_bytes(original + b"\n")
        result = self.verify(manifest, sha)
        self.assertRegex(result.stderr, "digest or length changed")
        report.write_bytes(original)
        (self.evidence / "baseline.patch").unlink()
        result = self.verify(manifest, sha)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("baseline.patch", result.stderr)

    def test_staged_inputs_refuse_escape_and_symlinked_parent(self):
        plan, _ = self.fixture()
        descriptor = json.loads(plan.read_text())
        descriptor["baseline"]["sourcePatch"] = "../outside"
        plan.write_text(json.dumps(descriptor))
        result = self.cli("seal", "--plan", plan, "--output", self.root / "manifest.json")
        self.assertIn("escapes", result.stderr)
        self.assertNotEqual(result.returncode, 0)
        with self.assertRaisesRegex(ValueError, "Duplicate"):
            REPLAY["strictly_json"](b'{"version":1,"version":2}')
        moved = self.root / "outside"
        (self.evidence / "candidate").rename(moved)
        (self.evidence / "candidate").symlink_to(moved, target_is_directory=True)
        descriptor["baseline"]["sourcePatch"] = "baseline.patch"
        plan.write_text(json.dumps(descriptor))
        result = self.cli("seal", "--plan", plan, "--output", self.root / "manifest.json")
        self.assertNotEqual(result.returncode, 0, result.stdout)
        self.assertIn("candidate", result.stderr)

    def test_seal_refuses_receipt_executable_mismatch_and_changed_verdict(self):
        plan, _ = self.fixture()
        report = self.evidence / "baseline/report.json"
        original = report.read_text()
        change = json.loads(original)
        change["executableSha256"] = "a" * 64
        report.write_text(json.dumps(change))
        result = self.cli("seal", "--plan", plan, "--output", self.root / "manifest.json")
        self.assertIn("exact extracted package", result.stderr)
        self.assertNotEqual(result.returncode, 0)
        report.write_text(original)
        comparison = self.evidence / "kept.json"
        value = json.loads(comparison.read_text())
        value["candidateSamples"] = 2
        comparison.write_text(json.dumps(value))
        result = self.cli("seal", "--plan", plan, "--output", self.root / "manifest.json")
        self.assertIn("differs from the retained verdict", result.stderr)
        self.assertNotEqual(result.returncode, 0)


if __name__ == "__main__":
    unittest.main()
