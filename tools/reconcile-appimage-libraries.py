"""Offline Jammy library attribution after replaying the exact AppImage receipt."""

import hashlib
import io
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import tarfile
import tempfile


TOOLS = Path(__file__).resolve().parent
PINS = TOOLS.parent / "packaging/linux"
# Reviewed destination, patched bytes, package/version, source path/bytes,
# build ID and notice digest. Build IDs alone do not identify patched files.
REVIEWED = "32b3133625bcc33d010f689f65c660adfc673b8a9a29454e6417b284980a4467"


def sha(data):
    return hashlib.sha256(data).hexdigest()


def identity(data):
    # Compare executable LOAD segments, not only the .text section. Packaging
    # changes other bytes (including loader metadata). Never run the inputs.
    with tempfile.NamedTemporaryFile() as temp:
        temp.write(data)
        temp.flush()
        report = subprocess.check_output(
            ["readelf", "-lnW", temp.name], env={**os.environ, "LC_ALL": "C"}, text=True
        )
    ids = re.findall(r"Build ID: ([0-9a-f]+)", report)
    segments = []
    for line in report.splitlines():
        fields = line.split()
        if fields[:1] != ["LOAD"] or "E" not in "".join(fields[6:-1]):
            continue
        offset, address, _, size, memory = (int(value, 16) for value in fields[1:6])
        if not size or offset + size > len(data):
            raise ValueError("Invalid executable segment")
        segments.append((address, memory, "".join(fields[6:]), sha(data[offset:offset + size])))
    if len(ids) != 1 or not segments:
        raise ValueError("Missing or ambiguous ELF identity")
    return ids[0], segments


def package_inputs(directory, manifest):
    sources, notices, archives = {}, {}, {}
    for line in manifest.read_text().splitlines():
        digest, relative = line.split("  ")
        # Inspect the same bytes we hashed, not a second lookup in the mirror.
        with tempfile.NamedTemporaryFile() as archive:
            data = (directory / relative).read_bytes()
            if sha(data) != digest:
                raise ValueError(f"Unreviewed package bytes: {relative}")
            archive.write(data)
            archive.flush()
            package, version, arch = subprocess.check_output(
                ["dpkg-deb", "--show", r"--showformat=${Package}\t${Version}\t${Architecture}", archive.name],
                text=True,
            ).split("\t")
            payload = subprocess.check_output(["dpkg-deb", "--fsys-tarfile", archive.name])
        if arch != "amd64" or package in archives:
            raise ValueError(f"Unexpected package identity: {relative}")
        archives[package] = (version, digest, relative)
        doc = f"usr/share/doc/{package}"
        with tarfile.open(fileobj=io.BytesIO(payload)) as tar:
            for item in tar:
                path = item.name.removeprefix("./")
                if path == doc and item.issym() and package == "libatomic1" and item.linkname == "gcc-12-base":
                    notices[package] = ("gcc-12-base", None)
                if not item.isfile():
                    continue
                if path == doc + "/copyright":
                    notices[package] = (package, sha(tar.extractfile(item).read()))
                elif path.startswith(("lib/", "usr/lib/", "usr/libexec/")):
                    stream = tar.extractfile(item)
                    magic = stream.read(4)
                    if magic != b"\x7fELF":
                        continue
                    data = magic + stream.read()
                    build_id, segments = identity(data)
                    if build_id in sources:
                        raise ValueError(f"Ambiguous source build ID: {build_id}")
                    sources[build_id] = (package, path, sha(data), segments)
    return sources, notices, archives


def reconcile(inventory, root, inputs, reviewed=REVIEWED):
    sources, notices, archives = inputs
    files = {c["name"]: c for c in inventory["components"]}
    rows = []
    for path, component in sorted(files.items()):
        if not path.startswith("usr/lib/"):
            continue
        data = (root / path).read_bytes()
        if sha(data) != component["hashes"][0]["content"]:
            raise ValueError(f"Different library extraction: {path}")
        if not data.startswith(b"\x7fELF"):
            continue
        build_id, segments = identity(data)
        if build_id not in sources:
            raise ValueError(f"Unattributed ELF: {path}")
        package, source, original, expected = sources[build_id]
        if segments != expected:
            raise ValueError(f"Executable segments differ: {path}")
        version, digest, relative = archives[package]
        if package not in notices:
            raise ValueError(f"Missing package copyright: {package}")
        owner, _ = notices[package]
        if owner not in notices or not notices[owner][1]:
            raise ValueError(f"Missing linked copyright: {owner}")
        notice_sha = notices[owner][1]
        if owner != package and archives[owner][0] != version:
            raise ValueError("Mismatched linked notice version")
        notice = files.get(f"usr/share/doc/{package}/copyright")
        if not notice or notice["hashes"][0]["content"] != notice_sha:
            raise ValueError(f"Unmatched library notice: {package}")
        rows.append([path, sha(data), package, version, source, original, build_id, notice_sha])
        props = {"package": package, "architecture": "amd64", "version": version,
                 "source-path": source, "source-sha256": original, "archive-sha256": digest,
                 "archive-path": relative, "elf-build-id": build_id, "copyright": notice["bom-ref"]}
        if owner != package:
            props.update({"copyright-package": owner, "copyright-archive-sha256": archives[owner][1]})
        component["properties"] = [{"name": "gk:deb:" + k, "value": v} for k, v in props.items()]
    actual = sha(json.dumps(rows, separators=(",", ":")).encode())
    if not rows or actual != reviewed:
        raise ValueError(f"Different AppImage library inventory; review before updating: {actual}")
    return inventory


def library_inventory(image, digest, receipt, packages):
    inventory = json.loads(subprocess.check_output([
        "node", TOOLS / "qualify-appimage-notices.mjs", "replay", image, digest, receipt,
    ]))
    offset = json.loads((PINS / "appimage-launcher.json").read_text())["runtime"]["bytes"]
    with tempfile.TemporaryDirectory() as scratch, open(image, "rb") as file:
        check = hashlib.sha256()
        for block in iter(lambda: file.read(1024 * 1024), b""):
            check.update(block)
        if check.hexdigest() != digest:
            raise ValueError("AppImage changed after replay")
        root = Path(scratch) / "payload"
        subprocess.run(["unsquashfs", "-no-progress", "-no-xattrs", "-processors", "2",
                        "-o", str(offset), "-d", root, f"/proc/self/fd/{file.fileno()}", "usr/lib"],
                       stdout=subprocess.DEVNULL, check=True, pass_fds=(file.fileno(),))
        inputs = package_inputs(Path(packages), PINS / "appimage-library-archives.sha256")
        return (json.dumps(reconcile(inventory, root, inputs), indent=2) + "\n").encode()


def snapshot(source, target, limit, executable=False):
    """Hash and replay the same private copy, never a path from the manifest."""
    digest = hashlib.sha256()
    with os.fdopen(os.open(source, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW), "rb") as stream:
        info = os.fstat(stream.fileno())
        if not stat.S_ISREG(info.st_mode) or not 0 < info.st_size <= limit:
            raise ValueError(f"Expected a bounded regular file: {source.name}")
        if executable and not info.st_mode & 0o111:
            raise ValueError("Expected an executable AppImage")
        with target.open("xb") as copy:
            while block := stream.read(1024 * 1024):
                if copy.tell() + len(block) > info.st_size:
                    raise ValueError("File grew during verification")
                digest.update(block)
                copy.write(block)
            if copy.tell() != info.st_size:
                raise ValueError("File shrank during verification")
    if executable:
        target.chmod(0o700)
    return digest.hexdigest()


def verify_signed_set(tag, directory, public_key, packages):
    if not re.fullmatch(r"v(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}", tag, re.ASCII):
        raise ValueError("Expected a stable AppImage version tag")
    name = f"Git Khronos_{tag[1:]}_amd64.AppImage"
    source = Path(directory)
    with tempfile.TemporaryDirectory() as scratch:
        root = Path(scratch)
        manifest = root / "SHA256SUMS"
        signed = snapshot(source / manifest.name, manifest, 4096)
        snapshot(source / "SHA256SUMS.minisig", root / "signature", 4096)
        key_digest = snapshot(Path(public_key), root / "trusted.pub", 4096)
        subprocess.run(["minisign", "-V", "-H", "-q", "-p", root / "trusted.pub",
                        "-m", manifest, "-x", root / "signature"], check=True, timeout=30)
        # A signature over another product, version or subset is insufficient.
        # Reconstruct the entire manifest instead of accepting arbitrary paths.
        hashes = {}
        for suffix in ("", ".cdx.json", ".asset-notices.json", ".libraries.cdx.json"):
            file = name + suffix
            hashes[file] = snapshot(source / file, root / file, (512 if not suffix else 16) * 1024**2,
                                    executable=not suffix)
        expected = "".join(f"{digest}  {file}\n" for file, digest in hashes.items()).encode()
        if manifest.read_bytes() != expected:
            raise ValueError("Signed AppImage checksums do not match the complete distribution set")
        inventory = library_inventory(root / name, hashes[name], hashes[name + ".asset-notices.json"], packages)
        if inventory != (root / (name + ".libraries.cdx.json")).read_bytes():
            raise ValueError("Signed AppImage library inventory differs from offline replay")
        return {"tag": tag, "keyFileSha256": key_digest, "manifestSha256": signed, "files": hashes}


if __name__ == "__main__":
    if sys.argv[1:2] == ["--verify-signed-set"]:
        if len(sys.argv) != 6:
            raise SystemExit("Expected --verify-signed-set TAG DIRECTORY TRUSTED_PUBLIC_KEY UBUNTU_MIRROR_ROOT")
        print(json.dumps(verify_signed_set(*sys.argv[2:]), indent=2))
    else:
        if len(sys.argv) != 5:
            raise SystemExit("Expected IMAGE ARCHIVE_SHA256 RECEIPT_SHA256 UBUNTU_MIRROR_ROOT")
        sys.stdout.buffer.write(library_inventory(*sys.argv[1:]))
