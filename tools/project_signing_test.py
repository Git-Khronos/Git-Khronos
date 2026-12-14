"""Detached checksum signatures use disposable keys and non-executable fixtures."""

import base64
import hashlib
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import project_signing as project


@unittest.skipUnless(shutil.which("minisign"), "requires Minisign")
class ProjectSigningTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.key = self.root / "fixture.key"
        self.pin = self.root / "publisher.pub"
        self.new_pin(self.key)
        pin = patch.object(project, "PUBLISHER", self.pin)
        pin.start()
        self.addCleanup(pin.stop)
        self.windows = self.root / "Git Khronos_1.2.3_x64-setup.exe"
        self.mac = self.root / "Git Khronos_1.2.3_aarch64.dmg"
        self.windows.write_bytes(b"MZfixture")
        self.mac.write_bytes(b"fixturekoly" + bytes(508))

    def new_pin(self, key):
        public = key.with_suffix(".pub")
        subprocess.run(["minisign", "-G", "-W", "-s", key, "-p", public],
                       check=True, stdout=subprocess.DEVNULL)
        self.pin.write_bytes(base64.b64encode(public.read_bytes()))

    def sign(self, tag, manifest):
        self.assertEqual(tag, "v1.2.3")
        signature = manifest.with_suffix(".fixture")
        subprocess.run(["minisign", "-S", "-W", "-s", self.key, "-m", manifest, "-x", signature], check=True)
        return signature.read_bytes()

    def test_only_exact_package_and_name_verify(self):
        intel = self.root / "Git Khronos_1.2.3_x64.dmg"
        intel.write_bytes(self.mac.read_bytes())
        for platform, path in [("windows", self.windows), ("macos", self.mac), ("macos", intel)]:
            data = path.read_bytes()
            digest = hashlib.sha256(data).hexdigest()
            with patch.object(project, "sign_with_tauri", self.sign):
                project.package_signature(platform, path, digest)
            self.assertEqual(path.read_bytes(), data)
            project.package_signature(platform, path)
            with self.assertRaisesRegex(ValueError, "replace"):
                project.package_signature(platform, path, digest)
            path.write_bytes(b"changed" + data if platform == "macos" else data + b"changed")
            with self.assertRaises(subprocess.CalledProcessError):
                project.package_signature(platform, path)
            path.write_bytes(data)
        # Identical fixture bytes cannot reuse another architecture's signature.
        shutil.copyfile(str(intel) + ".sha256.minisig", str(self.mac) + ".sha256.minisig")
        with self.assertRaises(subprocess.CalledProcessError):
            project.package_signature("macos", self.mac)
        self.new_pin(self.root / "other.key")
        with self.assertRaises(subprocess.CalledProcessError):
            project.package_signature("windows", self.windows)

    def test_wrong_inputs_never_reach_signer(self):
        link = self.root / "Git Khronos_1.2.4_x64-setup.exe"
        link.symlink_to(self.windows)
        digest = hashlib.sha256(self.windows.read_bytes()).hexdigest()
        with patch.object(project, "sign_with_tauri") as signer:
            for platform, path, pin in [("windows", self.mac, digest), ("macos", self.windows, digest),
                                        ("windows", link, digest), ("windows", self.windows, "0" * 64)]:
                with self.assertRaises((ValueError, OSError)):
                    project.package_signature(platform, path, pin)
            self.mac.write_bytes(bytes(512))
            with self.assertRaisesRegex(ValueError, "disk image"):
                project.package_signature("macos", self.mac, hashlib.sha256(bytes(512)).hexdigest())
            signer.assert_not_called()

    def test_change_during_prompt_leaves_no_signature(self):
        def change(tag, manifest):
            self.windows.write_bytes(b"MZother")
            return self.sign(tag, manifest)

        digest = hashlib.sha256(self.windows.read_bytes()).hexdigest()
        with patch.object(project, "sign_with_tauri", change), self.assertRaisesRegex(ValueError, "changed"):
            project.package_signature("windows", self.windows, digest)
        self.assertFalse(Path(str(self.windows) + ".sha256.minisig").exists())


if __name__ == "__main__":
    unittest.main()
