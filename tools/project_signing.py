"""Offline project signatures only; not Authenticode, Developer ID or notarization."""

import argparse
import base64
import getpass
import hashlib
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import tempfile
import warnings


PUBLISHER = Path(__file__).resolve().parents[1] / "packaging/debian/updater-publisher.key.pub"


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
        raise ValueError("Tauri could not sign the checksum manifest")
    return base64.b64decode(manifest.with_suffix(".sig").read_bytes().strip(), validate=True)


def verify_minisign(public, manifest, signature):
    subprocess.run(["minisign", "-V", "-H", "-q", "-p", public, "-m", manifest, "-x", signature],
                   check=True, timeout=30)


# Bind product, platform, version and architecture through the canonical filename.
SUFFIXES = {"windows": r"x64-setup\.exe", "macos": r"(?:x64|aarch64)\.dmg"}
VERSION = r"(?:0|[1-9][0-9]*)(?:\.(?:0|[1-9][0-9]*)){2}"


def package_signature(platform, package, reviewed=None):
    """Sign only a reconstructed checksum line, never installer bytes as an updater."""
    match = re.fullmatch(rf"Git Khronos_({VERSION})_{SUFFIXES[platform]}", package.name)
    if not match:
        raise ValueError(f"Expected a stable Git Khronos {platform} package filename")
    output = package.with_name(package.name + ".sha256.minisig")
    signing = reviewed is not None
    if signing:
        if not re.fullmatch("[a-f0-9]{64}", reviewed):
            raise ValueError("Expected the independently reviewed package SHA-256")
        if output.exists() or output.is_symlink():
            raise ValueError("Refusing to replace an existing signature")
    # Keep signing scratch on the destination filesystem for atomic publication.
    # Verification works from read-only media.
    with tempfile.TemporaryDirectory(dir=package.parent if signing else None) as scratch:
        root = Path(scratch)
        candidate = root / package.name
        digest = snapshot(package, candidate, 512 * 1024**2)
        if signing and digest != reviewed:
            raise ValueError("Package differs from the reviewed SHA-256")
        # Reject obvious file mix-ups, not a substitute for native package review.
        with candidate.open("rb") as stream:
            if platform == "windows":
                if stream.read(2) != b"MZ":
                    raise ValueError("Expected a Windows executable")
            else:
                stream.seek(-512, os.SEEK_END)
                if stream.read(4) != b"koly":
                    raise ValueError("Expected a macOS disk image")
        public = root / "publisher.pub"
        public.write_bytes(base64.b64decode(PUBLISHER.read_bytes().strip(), validate=True))
        manifest = root / "SHA256SUMS"
        expected = f"{digest}  {package.name}\n".encode()
        manifest.write_bytes(expected)
        signature = root / "signature"
        if signing:
            print(f"Signing project checksum: {expected.decode().strip()}", file=sys.stderr, flush=True)
            signature.write_bytes(sign_with_tauri("v" + match[1], manifest))
        else:
            snapshot(output, signature, 4096)
        verify_minisign(public, manifest, signature)
        if manifest.read_bytes() != expected:
            raise ValueError("Checksum manifest changed during verification")
        if signing:
            candidate.unlink()
            if snapshot(package, candidate, 512 * 1024**2) != digest:
                raise ValueError("Package changed during signing")
            os.link(signature, output)
            print(f"Public project signature: {output}")
        else:
            print(f"Verified project checksum: {expected.decode().strip()}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("sign", "verify"))
    parser.add_argument("platform", choices=SUFFIXES)
    parser.add_argument("package", type=Path, nargs="?")
    parser.add_argument("reviewed_sha256", nargs="?")
    args = parser.parse_args()
    if args.action == "verify" and (not args.package or args.reviewed_sha256 is not None):
        parser.error("Use task verify -- PLATFORM PACKAGE")
    if not args.package and not sys.stdin.isatty():
        parser.error("Provide the package path and reviewed SHA-256 or run interactively")
    package = args.package or Path(input("Reviewed package path (no quotes): ").strip()).expanduser()
    reviewed = args.reviewed_sha256
    if args.action == "sign" and reviewed is None:
        if not sys.stdin.isatty():
            parser.error("An independently reviewed SHA-256 is required")
        reviewed = input("Approved SHA-256 from the independent build record: ").strip()
    try:
        package_signature(args.platform, package, reviewed)
    except (ValueError, OSError, subprocess.SubprocessError) as error:
        parser.exit(1, f"Project {args.action} failed: {error}\n")


if __name__ == "__main__":
    main()
