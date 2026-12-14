"""Offline behavior checks for the AppImage library attribution step."""

import copy
import hashlib
import json
from pathlib import Path
import runpy
import subprocess
import tempfile
import unittest


audit = runpy.run_path(str(Path(__file__).with_name("reconcile-appimage-libraries.py")))
sha = lambda data: hashlib.sha256(data).hexdigest()


class LibraryTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = root = Path(tmp.name)
        self.source = "usr/lib/libfixture.so"
        self.notice = "usr/share/doc/fixture/copyright"
        for path in (self.source, self.notice, "DEBIAN/control"):
            (root / "pkg" / path).parent.mkdir(parents=True, exist_ok=True)
        (root / "pkg/DEBIAN/control").write_text(
            "Package: fixture\nVersion: 1\nArchitecture: amd64\n"
            "Maintainer: Test <test@example.invalid>\nDescription: owned fixture\n"
        )
        (root / "pkg" / self.notice).write_bytes(b"fixture terms")
        lib = root / "pkg" / self.source
        subprocess.run(["cc", "-shared", "-nostdlib", "-Wl,--build-id", "-x", "c", "-", "-o", lib],
                       input=b"int fixture(void) { return 73; }", check=True)
        self.original = lib.read_bytes()
        archive = root / "fixture.deb"
        subprocess.run(["dpkg-deb", "-b", root / "pkg", archive], check=True, stdout=subprocess.DEVNULL)
        self.manifest = root / "archives.sha256"
        self.manifest.write_text(sha(archive.read_bytes()) + "  fixture.deb\n")
        self.inputs = audit["package_inputs"](root, self.manifest)
        self.path = root / self.source
        self.path.parent.mkdir(parents=True)
        self.path.write_bytes(self.original + b"packaging data")
        notices = sha(b"fixture terms")
        self.inventory = {"components": [
            {"name": self.source, "hashes": [{"content": sha(self.path.read_bytes())}]},
            {"name": self.notice, "bom-ref": "notice", "hashes": [{"content": notices}]},
        ]}
        build_id, = self.inputs[0]
        rows = [[self.source, sha(self.path.read_bytes()), "fixture", "1",
                 self.source, sha(self.original), build_id, notices]]
        self.pin = sha(json.dumps(rows, separators=(",", ":")).encode())

    def check(self):
        return audit["reconcile"](copy.deepcopy(self.inventory), self.root, self.inputs, self.pin)

    def test_source_and_notice_are_tied_to_exact_packaged_bytes(self):
        component = self.check()["components"][0]
        values = {p["name"]: p["value"] for p in component["properties"]}
        self.assertEqual(values["gk:deb:copyright"], "notice")
        self.assertEqual(values["gk:deb:source-sha256"], sha(self.original))
        self.assertNotEqual(values["gk:deb:source-sha256"], component["hashes"][0]["content"])
        self.inventory["components"][1]["hashes"][0]["content"] = sha(b"other terms")
        with self.assertRaisesRegex(ValueError, "Unmatched library notice"):
            self.check()
        (self.root / "fixture.deb").write_bytes(b"different package")
        with self.assertRaisesRegex(ValueError, "Unreviewed package bytes"):
            audit["package_inputs"](self.root, self.manifest)

    def test_build_id_alone_cannot_cover_code_or_metadata_changes(self):
        import struct
        header = self.original
        start = struct.unpack_from("<Q", header, 32)[0]
        width, count = struct.unpack_from("<HH", header, 54)
        entries = [struct.unpack_from("<IIQ", header, start + i * width) for i in range(count)]
        code = next(offset for kind, flags, offset in entries if kind == 1 and flags & 1)
        for offset, error in [(code, "Executable segments differ"), (-1, "Different AppImage library inventory")]:
            with self.subTest(offset=offset):
                data = bytearray(header + b"packaging data")
                data[offset] ^= 1
                self.path.write_bytes(data)
                self.inventory["components"][0]["hashes"][0]["content"] = sha(data)
                with self.assertRaisesRegex(ValueError, error):
                    self.check()


if __name__ == "__main__":
    unittest.main()
