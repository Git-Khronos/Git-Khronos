"""Offline behavior checks for the AppImage library attribution step."""

import base64
import copy
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile
import unittest
from unittest.mock import patch


spec = importlib.util.spec_from_file_location("audit", Path(__file__).with_name("reconcile-appimage-libraries.py"))
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)
sha = lambda data: hashlib.sha256(data).hexdigest()


@unittest.skipUnless(shutil.which("minisign"), "requires Minisign for disposable signature fixtures")
class SignedSetTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.key = root / "test.key"
        self.public = root / "test.pub"
        subprocess.run(["minisign", "-G", "-W", "-p", self.public, "-s", self.key],
                       check=True, stdout=subprocess.DEVNULL)
        self.directory = root / "owned fixture"
        self.directory.mkdir()
        self.name = "Git Khronos_1.2.3_amd64.AppImage"
        self.files = {self.name + suffix: content for suffix, content in [
            ("", b"fixture application"), (".cdx.json", b"inventory"),
            (".asset-notices.json", b"receipt"), (".libraries.cdx.json", b"libraries"),
            (".source.cdx.json", b"source"), (".coverage.json", b"coverage"),
            (".native.cdx.json", b"native"),
        ]}
        for name, data in self.files.items():
            (self.directory / name).write_bytes(data)
        (self.directory / self.name).chmod(0o700)
        self.manifest = self.directory / "SHA256SUMS"
        self.sign()

    def sign(self, extra=""):
        self.manifest.with_suffix(".minisig").unlink(missing_ok=True)
        self.manifest.write_text("".join(f"{sha(data)}  {name}\n" for name, data in self.files.items()) + extra)
        subprocess.run(["minisign", "-S", "-W", "-s", self.key, "-m", self.manifest], check=True)

    def check(self):
        return audit.verify_signed_set("v1.2.3", self.directory, self.public, "owned mirror")

    def test_builder_replays_before_producing_exact_manifest_without_signature(self):
        expected = self.manifest.read_bytes()
        self.manifest.unlink()

        def prepare():
            return audit.prepare_manifest("v1.2.3", self.directory, "owned mirror")

        with patch.object(audit, "verify_native_inventory") as verify, patch.object(audit, "library_inventory", self.replay):
            with self.assertRaisesRegex(ValueError, "only the seven"):
                prepare()  # stale signature
            verify.assert_not_called()
            self.manifest.with_suffix(".minisig").unlink()
            self.assertEqual(prepare(), expected)
            verify.assert_called_once()
            verify.side_effect = ValueError("native mismatch")
            with self.assertRaisesRegex(ValueError, "native mismatch"):
                prepare()
            verify.side_effect = None
            (self.directory / (self.name + ".libraries.cdx.json")).write_bytes(b"wrong")
            with self.assertRaisesRegex(ValueError, "differs from offline replay"):
                prepare()
            self.assertFalse(self.manifest.exists())

    def test_publisher_signs_only_reviewed_replayed_bytes_and_never_replaces(self):
        digest = sha(self.manifest.read_bytes())
        output = self.manifest.with_suffix(".minisig")
        signature = output.read_bytes()
        output.unlink()
        pins = self.directory.parent / "linux"
        publisher = pins.parent / "debian"
        publisher.mkdir()
        (publisher / "updater-publisher.key.pub").write_bytes(base64.b64encode(self.public.read_bytes()))

        def sign(pin=digest):
            audit.sign_manifest("v1.2.3", self.directory, "owned mirror", pin)

        with patch.object(audit, "PINS", pins), patch.object(audit, "verify_native_inventory") as verify, \
                patch.object(audit, "library_inventory", self.replay), patch.object(audit, "sign_with_tauri") as signer:
            with self.assertRaisesRegex(ValueError, "reviewed SHA-256"):
                sign("0" * 64)
            verify.assert_not_called()
            verify.side_effect = ValueError("native mismatch")
            with self.assertRaisesRegex(ValueError, "native mismatch"):
                sign()
            signer.assert_not_called()
            verify.side_effect = None
            signer.return_value = b"invalid"
            with self.assertRaises(subprocess.CalledProcessError):
                sign()
            self.assertFalse(output.exists())

            def change_input(tag, manifest):
                self.assertNotEqual(manifest, self.manifest)
                self.manifest.write_bytes(b"changed")
                return signature

            signer.side_effect = change_input
            original = self.manifest.read_bytes()
            with self.assertRaisesRegex(ValueError, "changed during signing"):
                sign()
            self.assertFalse(output.exists())
            self.manifest.write_bytes(original)
            signer.side_effect = None
            signer.return_value = signature
            sign()
            self.assertEqual(self.check()["manifestSha256"], digest)
            with self.assertRaisesRegex(ValueError, "Refusing to replace"):
                sign()

    def test_only_the_complete_authenticated_set_reaches_replay(self):
        with patch.object(audit, "library_inventory", self.replay), patch.object(audit, "verify_native_inventory") as verify:
            proof = self.check()
            verify.assert_called_once()
            image, digest, receipt = verify.call_args.args
            self.assertNotEqual(image.parent, self.directory)
            self.assertEqual((image.name, digest, receipt), (self.name, sha(b"fixture application"), sha(b"receipt")))
            self.assertEqual(proof["keyFileSha256"], sha(self.public.read_bytes()))
            self.assertEqual(proof["manifestSha256"], sha(self.manifest.read_bytes()))
            self.assertEqual(proof["files"], {key: sha(data) for key, data in self.files.items()})
            for name, content in self.files.items():
                (self.directory / name).write_bytes(b"other")
                with self.assertRaisesRegex(ValueError, "complete distribution set"):
                    self.check()
                (self.directory / name).write_bytes(content)
            self.sign("extra entry\n")
            with self.assertRaisesRegex(ValueError, "complete distribution set"):
                self.check()
            # A signed legacy manifest does not authorize adjacent native evidence.
            self.files = dict(list(self.files.items())[:4])
            self.sign()
            with self.assertRaisesRegex(ValueError, "complete distribution set"):
                self.check()
            verify.assert_called_once()

    def replay(self, image, digest, receipt, packages):
        self.assertNotEqual(image.parent, self.directory)
        self.assertEqual(image.name, self.name)
        self.assertEqual(digest, sha(image.read_bytes()))
        self.assertEqual(receipt, sha(b"receipt"))
        self.assertEqual(packages, "owned mirror")
        return b"libraries"

    def test_wrong_trust_anchor_or_tag_rejected(self):
        other = self.public.with_name("other.pub")
        subprocess.run(["minisign", "-G", "-W", "-p", other, "-s", other.with_suffix(".key")],
                       check=True, stdout=subprocess.DEVNULL)
        with self.assertRaises(subprocess.CalledProcessError):
            audit.verify_signed_set("v1.2.3", self.directory, other, "owned mirror")
        with self.assertRaisesRegex(ValueError, "stable AppImage version"):
            audit.verify_signed_set("v1.2.3/../", self.directory, self.public, "owned mirror")

    def test_authentication_and_replay_are_separate_gates(self):
        self.manifest.write_bytes(self.manifest.read_bytes() + b"\n")
        with self.assertRaises(subprocess.CalledProcessError):
            self.check()
        self.sign()
        with patch.object(audit, "verify_native_inventory", side_effect=ValueError("native mismatch")):
            with self.assertRaisesRegex(ValueError, "native mismatch"):
                self.check()
        with patch.object(audit, "verify_native_inventory"), patch.object(audit, "library_inventory", lambda *_: b"different"):
            with self.assertRaisesRegex(ValueError, "differs from offline replay"):
                self.check()
        image = self.directory / self.name
        image.chmod(0o600)
        with self.assertRaisesRegex(ValueError, "executable AppImage"):
            self.check()
        image.unlink()
        image.symlink_to(self.manifest)
        with self.assertRaises(OSError):
            self.check()


class RuntimeSourceTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)

    def recipe(self, name):
        first = hashlib.sha512(b"archive").hexdigest()
        second = hashlib.sha512(b"extra").hexdigest()
        data = f'sha512sums="\n{first}  source.gz\n{second}  {name}\n"\n'.encode()
        (self.root / "APKBUILD").write_bytes(data)
        return {"recipeSha256": sha(data)}

    def test_startup_notices_cover_terms_and_header_only(self):
        def archive(header, include_exception=True):
            stream = io.BytesIO()
            files = {"COPYING3": b"terms", "libgcc/crtstuff.c": header + b"int example;\n"}
            if include_exception:
                files["COPYING.RUNTIME"] = b"exception"
            with tarfile.open(fileobj=stream, mode="w:xz") as source:
                for name, content in files.items():
                    member = tarfile.TarInfo("gcc-14.2.0/" + name)
                    member.size = len(content)
                    source.addfile(member, io.BytesIO(content))
            return stream.getvalue()

        header = b"/* notice\n" + b"line\n" * 23 + b"*/\n"
        self.assertEqual(audit.gcc_notices(archive(header), "gcc-14.2.0"), {
            "AppImage-gcc-14.2.0-COPYING3.txt": sha(b"terms"),
            "AppImage-gcc-14.2.0-COPYING.RUNTIME.txt": sha(b"exception"),
            "AppImage-gcc-14.2.0-crtstuff-LICENSE.txt": sha(header),
        })
        with self.assertRaisesRegex(ValueError, "Missing GCC"):
            audit.gcc_notices(archive(header, False), "gcc-14.2.0")
        with self.assertRaisesRegex(ValueError, "notice boundary"):
            audit.gcc_notices(archive(b"extra\n" + header), "gcc-14.2.0")

    def test_recipe_covers_archive_and_secondary_input(self):
        pin = self.recipe("extra.patch")
        extra = self.root / "extra.patch"
        with self.assertRaises(FileNotFoundError):
            audit.alpine_inputs(self.root, b"archive", pin)
        extra.write_bytes(b"extra")
        self.assertEqual(audit.alpine_inputs(self.root, b"archive", pin),
                         {"source.gz": sha(b"archive"), "extra.patch": sha(b"extra")})
        with self.assertRaisesRegex(ValueError, "source.gz"):
            audit.alpine_inputs(self.root, b"other", pin)
        extra.write_bytes(b"changed")
        with self.assertRaisesRegex(ValueError, "extra.patch"):
            audit.alpine_inputs(self.root, b"archive", pin)
        self.recipe("replacement.patch")
        with self.assertRaisesRegex(ValueError, "Unreviewed"):
            audit.alpine_inputs(self.root, b"archive", pin)

    def test_unsafe_or_duplicate_input_name(self):
        for name in ("../outside", "source.gz"):
            with self.assertRaisesRegex(ValueError, "Invalid Alpine"):
                audit.alpine_inputs(self.root, b"archive", self.recipe(name))

    def test_mount_patch_and_result_must_both_match(self):
        delta = b"--- old\n+++ new\n@@ -1 +1 @@\n-before\n+after\n"
        (self.root / "mount.c.diff").write_bytes(delta)
        pin = {"patchSha256": sha(delta), "originalSha256": sha(b"before\n"),
               "patchedSha256": sha(b"after\n")}
        audit.verify_mount_patch(self.root, b"before\n", pin)
        for key in pin:
            with self.assertRaises(ValueError):
                audit.verify_mount_patch(self.root, b"before\n", {**pin, key: sha(b"wrong")})

    def test_notice_substitution_in_reviewed_archive(self):
        pins = json.loads((audit.PINS / "appimage-launcher.json").read_text())["runtime"]["inputs"]
        with self.assertRaisesRegex(ValueError, "input list"):
            audit.runtime_sources(self.root, {**pins, "extra": {}})
        directory = self.root / "libfuse"
        directory.mkdir()
        path = directory / "source.tar"
        with tarfile.open(path, "w:gz") as archive:
            for name in ("LGPL2.txt", "LICENSE"):
                member = tarfile.TarInfo("fuse-" + pins["libfuse"]["version"] + "/" + name)
                member.size = 5
                archive.addfile(member, io.BytesIO(b"wrong"))
        pins["libfuse"]["sourceSha256"] = sha(path.read_bytes())
        with self.assertRaisesRegex(ValueError, "notice differs"):
            audit.runtime_sources(self.root, pins)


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
        self.manifest.with_suffix(".minisig").unlink(missing_ok=True)
        self.manifest.write_text(sha(archive.read_bytes()) + "  fixture.deb\n")
        self.inputs = audit.package_inputs(root, self.manifest)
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
        return audit.reconcile(copy.deepcopy(self.inventory), self.root, self.inputs, self.pin)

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
            audit.package_inputs(self.root, self.manifest)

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
