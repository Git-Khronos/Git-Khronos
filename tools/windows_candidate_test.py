"""Private handoff fixture. No live workflow, signing key or installer."""
import base64
import hashlib
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parent))
import windows_candidate as wc


class HandoffTests(unittest.TestCase):
    def setUp(self):
        self.source = "a" * 40
        self.job = dict(id=14, repository={"full_name": wc.REPO}, head_repository={"full_name": wc.REPO},
                        head_sha=self.source, head_branch="main", event="workflow_dispatch", run_attempt=1,
                        path=f".github/workflows/{wc.WORKFLOW}", status="completed", conclusion="success")
        self.artifact = dict(id=15, name="windows-review-14-1", expired=False, size_in_bytes=100,
                             digest="sha256:" + "f" * 64)

    def test_transient_read_retry_does_not_dispatch_twice(self):
        with patch.object(wc.time, "sleep") as pause, patch.object(wc, "run", side_effect=[
                subprocess.CalledProcessError(1, "gh"), subprocess.TimeoutExpired("gh", 120), b"ok"]) as read:
            self.assertEqual(wc.github_read("runs/14"), b"ok")
            self.assertEqual(pause.call_count, 2)
            self.assertTrue(all(call.args[:2] == ("gh", "api") for call in read.call_args_list))
        with patch.object(wc.time, "sleep"), patch.object(wc, "run", side_effect=subprocess.CalledProcessError(1, "gh")):
            with self.assertRaises(subprocess.CalledProcessError):
                wc.github_read("runs/14")

    def test_run_must_match_reviewed_main_and_pass(self):
        for key, value in [("head_sha", "b"*40), ("conclusion", "failure"), ("status", "queued"),
                           ("run_attempt", 2), ("head_branch", "dev"), ("event", "pull_request"),
                           ("path", "other.yml"), ("head_repository", {"full_name": "other/repo"})]:
            with patch.object(wc, "api", return_value={**self.job, key: value}), self.assertRaises(ValueError):
                wc.checked_run(14, self.source, False)

    def test_artifact_must_be_unique_fresh_and_pinned(self):
        for changes in [dict(expired=True), dict(digest=""), dict(name="windows-review-14-2"),
                        dict(size_in_bytes=wc.MAX_SIZE + 1)]:
            with patch.object(wc, "api", return_value=dict(total_count=1, artifacts=[{**self.artifact, **changes}])), \
                    self.assertRaises(ValueError):
                wc.artifact_info(14)
        with patch.object(wc, "api", return_value=dict(total_count=2)), self.assertRaises(ValueError):
            wc.artifact_info(14)

    def test_private_transfer_and_cache_replay(self):
        version = json.loads(Path("apps/desktop/src-tauri/tauri.conf.json").read_text())["version"]
        name = f"Git Khronos_{version}_x64-setup.exe"
        data = b"MZfixture"
        sha = hashlib.sha256(data).hexdigest()
        pins = json.loads(Path("packaging/windows/nsis-inputs.json").read_text())
        inputs = {path: "a"*64 for path in ["git-khronos.exe", "notices/LICENSE", "notices/THIRD_PARTY_NOTICES.md",
                                            "notices/rust-dependency-notices.json.gz",
                                            "notices/frontend-dependency-notices.txt.gz"]}
        files = {**inputs, **pins["helpers"], "uninstall.exe": "b"*64,
                 **{"notices/" + path: h for path, h in pins["notices"].items()}}
        record = dict(run="14", attempt="1", source=self.source, installer=name, sha256=sha.upper(),
                      inputs=inputs, files=files, applicationInputSha256=inputs["git-khronos.exe"])
        installed = dict(check="shortcut-open-selective-stage-uninstall-v1", installerSha256=sha.upper(),
                         executableSha256=inputs["git-khronos.exe"], launchReceiptSha256="B"*64)
        with tempfile.TemporaryDirectory() as test_dir:
            path = Path(test_dir) / "delivery.zip"
            for bad in (None, {}, dict(installed, check="welcome"), dict(installed, installerSha256="C"*64),
                        dict(installed, executableSha256="D"*64), dict(installed, launchReceiptSha256="")):
                with zipfile.ZipFile(path, "w") as archive:
                    archive.writestr("windows.cms", b"fixture")
                    archive.writestr("inspection.json", json.dumps(dict(record, installedWorkflow=bad) if bad else record))
                with self.assertRaisesRegex(ValueError, "Installed workflow"):
                    wc.inspect(path, {"digest": "sha256:" + wc.digest(path)}, self.source, 14, name)
        record["installedWorkflow"] = installed
        real_run = wc.run
        output = io.BytesIO()

        def mock_run(*args, **kwargs):
            if args[0] == "git":
                return self.source.encode() if args[1] == "rev-parse" else b""
            if args[:2] == ("gh", "workflow"):
                self.assertEqual(json.loads(kwargs["data"])["install_rehearsal"], "true")
                cert = base64.b64decode(json.loads(kwargs["data"])["delivery_certificate"])
                recipient = Path(tmp) / "recipient.pem"
                real_run("openssl", "x509", "-inform", "DER", "-out", recipient, data=cert)
                encrypted = real_run("openssl", "cms", "-encrypt", "-binary", "-aes-256-gcm", "-outform",
                                     "DER", recipient, data=data)
                with zipfile.ZipFile(output, "w") as archive:
                    archive.writestr("windows.cms", encrypted)
                    archive.writestr("inspection.json", json.dumps(record))
                self.artifact["digest"] = "sha256:" + hashlib.sha256(output.getvalue()).hexdigest()
                return f"https://github.com/{wc.REPO}/actions/runs/14".encode()
            if args[0] == "gh":
                if args[-1].endswith("/commits/main"):
                    return json.dumps({"sha": self.source}).encode()
                self.assertTrue(args[-1].endswith("/artifacts/15/zip"))
                return output.getvalue()
            return real_run(*args, **kwargs)

        def metadata(path):
            if path == "runs/14":
                return self.job
            self.assertEqual(path, "runs/14/artifacts")
            return dict(total_count=1, artifacts=[self.artifact])

        with tempfile.TemporaryDirectory() as tmp, patch.object(wc, "CACHE", Path(tmp)), \
                patch.object(wc, "api", metadata), patch.object(wc, "run", mock_run):
            package, expected = wc.candidate()
            self.assertEqual((package.name, package.read_bytes(), expected), (name, data, sha))
            self.assertEqual(list(Path(tmp).rglob("delivery.key")), [])
            self.assertEqual(wc.candidate(), (package, sha))
            package.write_bytes(b"changed")
            with self.assertRaisesRegex(ValueError, "inspected build"):
                wc.candidate()
            (package.parent / "delivery.zip").write_bytes(b"changed")
            with self.assertRaisesRegex(ValueError, "artifact checksum"):
                wc.candidate()


if __name__ == "__main__":
    unittest.main()
