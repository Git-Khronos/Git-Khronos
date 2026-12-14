"""Builder-only comparison of the reviewed Linux Cargo sources. Never extract archives."""

import hashlib
import io
import json
from pathlib import Path
import stat
import sys
import tarfile
import tomllib


REGISTRY = "registry+https://github.com/rust-lang/crates.io-index"


def regular(path, size=None):
    info = path.lstat()
    if not stat.S_ISREG(info.st_mode) or (size is not None and info.st_size != size):
        raise ValueError(f"Unexpected source file type or size: {path.name}")
    return path.read_bytes()


def compare_tree(root, data):
    if not stat.S_ISDIR(root.lstat().st_mode):
        raise ValueError("Expected unpacked Cargo directory")
    actual = set()
    pending = [root]
    while pending:
        for path in pending.pop().iterdir():
            mode = path.lstat().st_mode
            if stat.S_ISDIR(mode):
                pending.append(path)
            elif not stat.S_ISREG(mode):
                raise ValueError("Unexpected entry in unpacked Cargo sources")
            elif path != root / ".cargo-ok":
                actual.add(path)
    count = len(actual)
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as archive:
        for member in archive:
            path = root.parent / member.name
            if not member.isfile() or path not in actual:
                raise ValueError(f"Missing or unexpected archive member in {root.name}")
            actual.remove(path)
            if regular(path, member.size) != archive.extractfile(member).read():
                raise ValueError(f"Unpacked file differs from reviewed source: {member.name}")
    if actual:
        raise ValueError(f"Extra unpacked source file in {root.name}")
    return count


def verify(request):
    locked = {(p["name"], p["version"]): p["checksum"]
              for p in tomllib.loads(Path("Cargo.lock").read_text(encoding="utf-8"))["package"]
              if p.get("source") == REGISTRY}
    rows = []
    for name, version, _ in request["packages"]:
        rows.append(json.dumps([name, version, locked[name, version]], separators=(",", ":")))
    digest = hashlib.sha256(("\n".join(sorted(rows)) + "\n").encode()).hexdigest()
    if digest != request["pin"]:
        raise ValueError("Cargo.lock differs from reviewed registry source identities")

    count = 0
    for name, version, manifest in request["packages"]:
        root = Path(manifest).parent
        if (not root.is_absolute() or root.name != f"{name}-{version}"
                or root.parent.parent.name != "src" or Path(manifest).name != "Cargo.toml"):
            raise ValueError("Expected the builder's Cargo registry layout")
        archive = root.parents[2] / "cache" / root.parent.name / (root.name + ".crate")
        data = regular(archive)
        if hashlib.sha256(data).hexdigest() != locked[name, version]:
            raise ValueError(f"Archive differs from reviewed source: {root.name}")
        count += compare_tree(root, data)
    return {"archives": len(rows), "files": count, "sha256": digest}


if __name__ == "__main__":
    print(json.dumps(verify(json.load(sys.stdin))))
