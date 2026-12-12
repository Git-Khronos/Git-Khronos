from pathlib import Path
import os
import shutil
import subprocess
import sys
import tempfile
import unittest

from compare_deb_reproducibility import compare, compressed_members, manifest


@unittest.skipUnless(shutil.which("dpkg-deb") and shutil.which("readelf") and sys.platform.startswith("linux"),
                     "requires the Linux Debian/ELF test tools")
class ComparisonTests(unittest.TestCase):
    def package(self, root, label, content="example", mtime=100):
        directory = root / label
        control = directory / "DEBIAN"
        control.mkdir(parents=True)
        control.joinpath("control").write_text(
            "Package: owned-repro-test\nVersion: 1.0\nArchitecture: all\n"
            "Maintainer: Owned Fixture <test@example.test>\nDescription: Owned archive test\n"
        )
        binary = directory / "usr/bin/git-khronos"
        binary.parent.mkdir(parents=True)
        shutil.copyfile(Path(sys.executable).resolve(), binary)
        binary.chmod(0o755)
        data = directory / "usr/share/owned-fixture.txt"
        data.parent.mkdir(parents=True, exist_ok=True)
        data.write_text(content)
        for path in directory.rglob("*"):
            timestamp = mtime if path == data else 100
            os.utime(path, (timestamp, timestamp))
        os.utime(directory, (100, 100))
        output = root / f"{label}.deb"
        subprocess.run(["dpkg-deb", "--root-owner-group", "-Zxz", "--build", directory, output],
                       env=dict(os.environ, SOURCE_DATE_EPOCH="200"), check=True, stdout=subprocess.DEVNULL)
        return manifest(output)

    def test_equal_archives_and_explicit_tar_timestamp_difference(self):
        with tempfile.TemporaryDirectory() as path:
            root = Path(path)
            a = self.package(root, "first")
            b = self.package(root, "second")
            identical = compare(a, b)
            self.assertTrue(identical["archivesIdentical"])
            self.assertTrue(identical["elfIdentical"])
            self.assertEqual(identical["data"]["entries"], {})
            c = self.package(root, "third", mtime=130)
            different = compare(a, c)
            self.assertFalse(different["archivesIdentical"])
            self.assertTrue(different["elfIdentical"])
            self.assertEqual(different["data"]["entries"], {
                "usr/share/owned-fixture.txt": {"mtime": [100, 130]}
            })
            self.assertEqual(different["control"]["entries"], {})

    def test_changed_payload_is_not_mislabeled_as_timestamp_difference(self):
        with tempfile.TemporaryDirectory() as path:
            root = Path(path)
            a = self.package(root, "first")
            b = self.package(root, "second", content="changed")
            changed = compare(a, b)
            self.assertIn("sha256", changed["data"]["entries"]["usr/share/owned-fixture.txt"])
            self.assertNotIn("mtime", changed["data"]["entries"]["usr/share/owned-fixture.txt"])

    def test_rejects_truncated_ar_structure(self):
        with tempfile.TemporaryDirectory() as path:
            file = Path(path) / "malformed.deb"
            file.write_bytes(b"!<arch>\ntruncated")
            with self.assertRaisesRegex(ValueError, "Invalid Debian ar member header"):
                compressed_members(file)


if __name__ == "__main__":
    unittest.main()
