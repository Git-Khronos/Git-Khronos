"""Offline runtime source and Jammy library checks for the exact AppImage."""

import base64
import getpass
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
import warnings


TOOLS = Path(__file__).resolve().parent
PINS = TOOLS.parent / "packaging/linux"
# Reviewed destination, patched bytes, package/version, source path/bytes,
# build ID and notice digest. Build IDs alone do not identify patched files.
REVIEWED = "c006c187228cff3b670efe34d5d5768cb69217121339c89b5764d7df2afa8754"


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


def source_bytes(path, limit=32 * 1024**2):
    # Keep verification offline. Only inspect the bytes we hashed, never
    # unpack a source tree on disk or evaluate an upstream build recipe.
    with tempfile.TemporaryDirectory() as scratch:
        copy = Path(scratch) / "input"
        snapshot(path, copy, limit)
        return copy.read_bytes()


def alpine_inputs(directory, archive, pin):
    recipe = source_bytes(directory / "APKBUILD")
    if sha(recipe) != pin["recipeSha256"]:
        raise ValueError("Unreviewed Alpine recipe")
    text = recipe.decode()
    # Only the literal checksum block used by the pinned recipes.
    block, = re.findall(r'^sha512sums="\n([^"]+)^"$', text, re.M)
    rows = {}
    for line in block.splitlines():
        digest, name = line.split()
        if (not re.fullmatch(r"[a-zA-Z0-9_][a-zA-Z0-9_.+-]*", name) or name in rows
                or not re.fullmatch(r"[0-9a-f]{128}", digest)):
            raise ValueError("Invalid Alpine source record")
        data = archive if not rows else source_bytes(directory / name)
        if hashlib.sha512(data).hexdigest() != digest:
            raise ValueError(f"Alpine input differs from recipe: {name}")
        rows[name] = sha(data)
    if not rows:
        raise ValueError("Missing Alpine inputs")
    return rows


def verify_mount_patch(directory, original, pin):
    patch = source_bytes(directory / "mount.c.diff")
    if sha(patch) != pin["patchSha256"] or sha(original) != pin["originalSha256"]:
        raise ValueError("Unexpected libfuse input or patch")
    with tempfile.TemporaryDirectory() as scratch:
        source = Path(scratch) / "mount.c"
        source.write_bytes(original)
        result = subprocess.run(["patch", "--force", "--fuzz=0", "--output=patched", "mount.c"],
                                cwd=scratch, input=patch, capture_output=True, check=True,
                                env={**os.environ, "LC_ALL": "C"}, timeout=30)
        if (b"offset" in result.stdout or result.stderr
                or sha((source.parent / "patched").read_bytes()) != pin["patchedSha256"]):
            raise ValueError("Unexpected patched libfuse source")


def gcc_notices(data, stem):
    # One sequential pass over the already pinned 88 MiB xz archive.
    # Retain only license texts and the leading notice, not compiler code.
    files = {"COPYING3": "COPYING3", "COPYING.RUNTIME": "COPYING.RUNTIME",
             "libgcc/crtstuff.c": "crtstuff-LICENSE"}
    notices = {}
    with tarfile.open(fileobj=io.BytesIO(data), mode="r|xz") as archive:
        for member in archive:
            if not member.name.startswith(stem + "/"):
                continue
            name = member.name[len(stem) + 1:]
            if name not in files:
                continue
            if not member.isfile() or not 0 < member.size <= 1024**2:
                raise ValueError(f"Invalid GCC notice source: {name}")
            content = archive.extractfile(member).read()
            if name == "libgcc/crtstuff.c":
                content = b"".join(content.splitlines(keepends=True)[:25])
                if not content.endswith(b"*/\n"):
                    raise ValueError("Unexpected GCC startup notice boundary")
            notices[f"AppImage-{stem}-{files.pop(name)}.txt"] = sha(content)
            if not files:
                return notices
    raise ValueError("Missing GCC runtime notice source")


def runtime_sources(root, pins):
    """Reconcile the static source inputs with the runtime's notice pins."""
    members = {"libfuse": ("LGPL2.txt", "LICENSE"), "squashfuse": ("LICENSE",),
               "musl": ("COPYRIGHT",), "mimalloc": ("LICENSE",), "zlib": ("LICENSE",), "zstd": ("LICENSE",),
               "gcc": ()}
    if pins.keys() != members.keys():
        raise ValueError("Review changed AppImage static input list")
    properties = []
    for name, files in members.items():
        pin = pins[name]
        stem = ("fuse" if name == "libfuse" else name) + "-" + pin["version"]
        directory = root / name
        # GCC is the only archive larger than the normal input cap.
        data = source_bytes(directory / "source.tar", 92_306_460 if name == "gcc" else 32 * 1024**2)
        if sha(data) != pin["sourceSha256"]:
            raise ValueError(f"Unexpected runtime source: {name}")
        if name == "gcc":
            if gcc_notices(data, stem) != pin["notices"]:
                raise ValueError("Runtime notice differs from source: gcc")
        else:
            with tarfile.open(fileobj=io.BytesIO(data)) as archive:
                notices = {}
                for file in files:
                    member = archive.getmember(stem + "/" + file)
                    if not member.isfile():
                        raise ValueError(f"Expected regular notice: {file}")
                    notices[f"AppImage-{stem}-{file.removesuffix('.txt')}.txt"] = sha(archive.extractfile(member).read())
                if notices != pin["notices"]:
                    raise ValueError(f"Runtime notice differs from source: {name}")
                if name == "libfuse":
                    mount = archive.getmember(stem + "/lib/mount.c")
                    if not mount.isfile():
                        raise ValueError("Expected regular libfuse source")
                    verify_mount_patch(directory, archive.extractfile(mount).read(), pin)
        prefix = "gk:runtime:input:" + name + ":"
        if name == "libfuse":
            for key in ("patchSha256", "originalSha256", "patchedSha256"):
                properties.append({"name": prefix + key, "value": pin[key]})
        elif name != "squashfuse":
            records = alpine_inputs(directory, data, pin)
            properties.append({"name": prefix + "recipeSha256", "value": pin["recipeSha256"]})
            for file, digest in records.items():
                properties.append({"name": prefix + "source-file:" + file, "value": digest})
    return properties


def library_inventory(image, digest, receipt, packages):
    # Replay checks public launch bits inside a private extraction directory.
    # A publisher's restrictive umask must not mask the image's own permissions.
    inventory = json.loads(subprocess.check_output([
        "node", TOOLS / "qualify-appimage-notices.mjs", "replay", image, digest, receipt,
    ], umask=0o022))
    runtime = json.loads((PINS / "appimage-launcher.json").read_text())["runtime"]
    offset = runtime["bytes"]
    outer, = [c for c in inventory["components"] if c["bom-ref"] == "runtime"]
    outer["properties"].extend(runtime_sources(Path(packages) / "runtime", runtime["inputs"]))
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


def verify_native_inventory(image, digest, receipt):
    subprocess.run(["node", TOOLS / "appimage-native-inventory.mjs", image, digest, receipt],
                   check=True, timeout=180, umask=0o022)


def image_name(tag):
    if not re.fullmatch(r"v(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}", tag, re.ASCII):
        raise ValueError("Expected a stable AppImage version tag")
    return f"Git Khronos_{tag[1:]}_amd64.AppImage"


def snapshot_set(name, source, root):
    hashes = {}
    for suffix in ("", ".cdx.json", ".asset-notices.json", ".libraries.cdx.json",
                   ".source.cdx.json", ".coverage.json", ".native.cdx.json"):
        file = name + suffix
        hashes[file] = snapshot(source / file, root / file, (512 if not suffix else 16) * 1024**2,
                                executable=not suffix)
    expected = "".join(f"{digest}  {file}\n" for file, digest in hashes.items()).encode()
    return hashes, expected


def replay_set(name, root, hashes, packages):
    receipt = hashes[name + ".asset-notices.json"]
    verify_native_inventory(root / name, hashes[name], receipt)
    inventory = library_inventory(root / name, hashes[name], receipt, packages)
    if inventory != (root / (name + ".libraries.cdx.json")).read_bytes():
        raise ValueError("AppImage library inventory differs from offline replay")


def prepare_manifest(tag, directory, packages):
    """Builder only: replay trusted local outputs before requesting a signature."""
    name = image_name(tag)
    source = Path(directory)
    with tempfile.TemporaryDirectory() as scratch:
        root = Path(scratch)
        hashes, expected = snapshot_set(name, source, root)
        if {path.name for path in source.iterdir()} != set(hashes):
            raise ValueError("Expected only the seven unsigned AppImage files")
        replay_set(name, root, hashes, packages)
        return expected


def sign_with_tauri(tag, manifest):
    key = Path.home() / ".config/git-khronos-signing/git-khronos.key"
    if not sys.stdin.isatty() or key.is_symlink() or not key.is_file():
        raise ValueError("Use a terminal and the existing regular task signer:generate key")
    env = {k: v for k, v in os.environ.items() if not k.startswith("TAURI_SIGNING_PRIVATE_KEY")}
    env["TAURI_SIGNING_PRIVATE_KEY_PATH"] = str(key)
    with warnings.catch_warnings():
        warnings.simplefilter("error", getpass.GetPassWarning)
        env["TAURI_SIGNING_PRIVATE_KEY_PASSWORD"] = getpass.getpass("Signing key passphrase: ")
    result = subprocess.run(["pnpm", "exec", "tauri", "signer", "sign", "--app-version", tag[1:], manifest],
                            env=env, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if result.returncode:
        raise ValueError("Tauri could not sign the AppImage manifest")
    return base64.b64decode(manifest.with_suffix(".sig").read_bytes().strip(), validate=True)


def sign_manifest(tag, directory, packages, reviewed_digest):
    """Publisher only. Never sign a caller-provided list of arbitrary files."""
    name = image_name(tag)
    source = Path(directory).resolve(strict=True)
    output = source / "SHA256SUMS.minisig"
    if output.exists() or output.is_symlink():
        raise ValueError("Refusing to replace an existing signature")
    if not re.fullmatch("[a-f0-9]{64}", reviewed_digest):
        raise ValueError("Expected the independently reviewed manifest SHA-256")
    with tempfile.TemporaryDirectory(dir=source.parent) as scratch:
        root = Path(scratch)
        manifest = root / "SHA256SUMS"
        if snapshot(source / manifest.name, manifest, 4096) != reviewed_digest:
            raise ValueError("Manifest differs from the reviewed SHA-256")
        hashes, expected = snapshot_set(name, source, root)
        if manifest.read_bytes() != expected or {p.name for p in source.iterdir()} != {*hashes, manifest.name}:
            raise ValueError("Expected the exact seven reviewed files and SHA256SUMS")
        replay_set(name, root, hashes, packages)
        public = root / "publisher.pub"
        pin = PINS.parent / "debian/updater-publisher.key.pub"
        public.write_bytes(base64.b64decode(pin.read_bytes().strip(), validate=True))
        print(f"Signing AppImage {tag} SHA256SUMS: {reviewed_digest}", file=sys.stderr, flush=True)
        signature = root / output.name
        signature.write_bytes(sign_with_tauri(tag, manifest))
        subprocess.run(["minisign", "-V", "-H", "-q", "-p", public, "-m", manifest, "-x", signature],
                       check=True, timeout=30)
        if manifest.read_bytes() != expected:
            raise ValueError("Manifest changed during signing")
        with tempfile.TemporaryDirectory() as check:
            current, _ = snapshot_set(name, source, Path(check))
            if current != hashes or snapshot(source / manifest.name, Path(check) / manifest.name, 4096) != reviewed_digest:
                raise ValueError("AppImage files changed during signing")
        os.link(signature, output)
    print(f"Public signature: {output}")


def verify_signed_set(tag, directory, public_key, packages):
    name = image_name(tag)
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
        hashes, expected = snapshot_set(name, source, root)
        if manifest.read_bytes() != expected:
            raise ValueError("Signed AppImage checksums do not match the complete distribution set")
        replay_set(name, root, hashes, packages)
        return {"tag": tag, "keyFileSha256": key_digest, "manifestSha256": signed, "files": hashes}


if __name__ == "__main__":
    if sys.argv[1:2] == ["--sign-manifest"]:
        if len(sys.argv) != 6:
            raise SystemExit("Expected --sign-manifest TAG STAGING UBUNTU_MIRROR_ROOT REVIEWED_MANIFEST_SHA256")
        sign_manifest(*sys.argv[2:])
    elif sys.argv[1:2] == ["--prepare-manifest"]:
        if len(sys.argv) != 5:
            raise SystemExit("Expected --prepare-manifest TAG TRUSTED_BUILD_DIRECTORY UBUNTU_MIRROR_ROOT")
        sys.stdout.buffer.write(prepare_manifest(*sys.argv[2:]))
    elif sys.argv[1:2] == ["--verify-signed-set"]:
        if len(sys.argv) != 6:
            raise SystemExit("Expected --verify-signed-set TAG DIRECTORY TRUSTED_PUBLIC_KEY UBUNTU_MIRROR_ROOT")
        print(json.dumps(verify_signed_set(*sys.argv[2:]), indent=2))
    else:
        if len(sys.argv) != 5:
            raise SystemExit("Expected IMAGE ARCHIVE_SHA256 RECEIPT_SHA256 UBUNTU_MIRROR_ROOT")
        sys.stdout.buffer.write(library_inventory(*sys.argv[1:]))
