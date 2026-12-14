"""Native tool exercise against a pinned third-party fixture, never a release."""
import hashlib
import plistlib
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import check_macos_identity as identity


@unittest.skipUnless(sys.platform == "darwin", "requires native macOS tools")
class NativeIdentity(unittest.TestCase):
    def test_pinned_fixture(self):
        image = Path("cmake-4.2.3-macos-universal.dmg").absolute()
        sha = "d3ac47185cbad9e264d7afac18eb964139f90a641f8442189e64d1da388f120d"
        identity.check_digest(image, sha)
        mount = tempfile.mkdtemp()
        try:
            subprocess.run(["/usr/bin/hdiutil", "attach", "-readonly", "-nobrowse",
                            "-mountpoint", mount, image], check=True)
            try:
                self.check_fixture(image, sha, Path(mount) / "CMake.app")
            finally:
                subprocess.run(["/usr/bin/hdiutil", "detach", mount], check=True)
        finally:
            Path(mount).rmdir()

    def check_fixture(self, image, sha, app):
        # Only the fixture uses observed metadata. Real acceptance must
        # supply expected identities from an independent release record.
        details = subprocess.run(["/usr/bin/codesign", "-dv", "--verbose=4", app],
                                 check=True, stderr=subprocess.PIPE, text=True).stderr
        team = "W38PE5Y733"
        self.assertIn(f"TeamIdentifier={team}", details.splitlines())
        contents = app / "Contents"
        info = plistlib.loads((contents / "Info.plist").read_bytes())
        binary = contents / "MacOS" / info["CFBundleExecutable"]
        args = dict(path=app, team=team, sha=hashlib.sha256(binary.read_bytes()).hexdigest(),
                    version=info["CFBundleShortVersionString"], identifier=info["CFBundleIdentifier"],
                    architectures=["arm64", "x86_64"])
        identity.check_app(**args)
        for key, wrong in [("team", "0000000000"), ("sha", "0" * 64),
                           ("version", "0.0.0"), ("identifier", "org.gitkhronos.desktop"),
                           ("architectures", ["x86_64"])]:
            with self.subTest(key=key):
                with self.assertRaises((ValueError, subprocess.CalledProcessError)):
                    identity.check_app(**{**args, key: wrong})
        with self.assertRaisesRegex(ValueError, "SHA-256 mismatch"):
            identity.check_image(image, team, "0" * 64)
        # A valid signature on the enclosed app is not a signature on its DMG.
        with self.assertRaises(subprocess.CalledProcessError) as rejected:
            identity.check_image(image, team, sha)
        self.assertEqual(rejected.exception.cmd[0], "/usr/bin/codesign")

    def test_signed_image(self):
        image = Path("signed.dmg").absolute()
        sha = "28492c5535570020179150b2871b3c54abd032cbb8cdee2f1b3fa7c46cdba43e"
        identity.check_digest(image, sha)
        details = subprocess.run(["/usr/bin/codesign", "-dv", "--verbose=4", image],
                                 check=True, stderr=subprocess.PIPE, text=True).stderr
        team = re.search(r"^TeamIdentifier=(\w{10})$", details, re.M)[1]
        identity.check_image(image, team, sha)


if __name__ == "__main__":
    unittest.main()
