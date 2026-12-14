"""Read-only preflight, not a substitute for Gatekeeper or an installed launch."""
import argparse
import hashlib
import platform
import plistlib
import re
import subprocess
import sys
from pathlib import Path


def require(condition, message):
    if not condition:
        raise ValueError(message)


def digest(path):
    require(path.is_file() and not path.is_symlink(), "Expected a regular file")
    sha = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            sha.update(chunk)
    return sha.hexdigest()


def check_digest(path, expected):
    require(digest(path) == expected, "SHA-256 mismatch")


def signature(path, team, *, bundle):
    require(re.fullmatch(r"[A-Z0-9]{10}", team), "Invalid Team ID")
    requirement = f'anchor apple generic and certificate leaf[subject.OU] = "{team}"'
    flags = ["--deep"] if bundle else []
    subprocess.run(["/usr/bin/codesign", "--verify", "--strict", *flags,
                    "-R=" + requirement, path], check=True)
    details = subprocess.run(["/usr/bin/codesign", "-dv", "--verbose=4", path],
                             check=True, stderr=subprocess.PIPE, text=True).stderr
    lines = details.splitlines()
    require(f"TeamIdentifier={team}" in lines, "Team ID mismatch")
    leaf = next((line for line in lines if line.startswith("Authority=")), "")
    require(leaf.startswith("Authority=Developer ID Application: ") and
            leaf.endswith(f" ({team})"), "Expected Developer ID Application signer")
    print(leaf)
    return lines


def check_image(path, team, sha):
    require(path.suffix == ".dmg", "Expected a disk image")
    check_digest(path, sha)
    signature(path, team, bundle=False)
    subprocess.run(["/usr/bin/xcrun", "stapler", "validate", path], check=True)
    check_digest(path, sha)


def check_app(path, team, sha, version, identifier, architectures):
    require(path.suffix == ".app" and path.is_dir() and not path.is_symlink(),
            "Expected an application bundle")
    lines = signature(path, team, bundle=True)
    require(f"Identifier={identifier}" in lines, "Signing identifier mismatch")
    contents = path / "Contents"
    plist = contents / "Info.plist"
    binaries = contents / "MacOS"
    require(not any(p.is_symlink() for p in (contents, plist, binaries)),
            "Unexpected bundle symlink")
    with plist.open("rb") as stream:
        info = plistlib.load(stream)
    require(info["CFBundleIdentifier"] == identifier, "Bundle identifier mismatch")
    require(version and info["CFBundleShortVersionString"] == version, "Version mismatch")
    name = info["CFBundleExecutable"]
    require(name and Path(name).name == name and name != "..", "Invalid executable name")
    binary = binaries / name
    check_digest(binary, sha)
    actual = subprocess.check_output(["/usr/bin/lipo", "-archs", binary], text=True)
    require(sorted(actual.split()) == sorted(architectures), "Architecture mismatch")
    check_digest(binary, sha)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("kind", choices=("image", "app"))
    parser.add_argument("path", type=Path)
    parser.add_argument("--team", required=True)
    parser.add_argument("--sha256", required=True, help="Approved image or executable hash")
    parser.add_argument("--arch", choices=("arm64", "x86_64"), required=True)
    parser.add_argument("--version", help="Approved app version (required for app)")
    args = parser.parse_args()
    require(sys.platform == "darwin" and platform.machine() == args.arch,
            "Expected matching macOS process architecture")
    path = args.path.absolute()
    if args.kind == "image":
        require(args.version is None, "Version applies only to the installed app")
        check_image(path, args.team, args.sha256)
    else:
        require(args.version, "Missing application version")
        check_app(path, args.team, args.sha256, args.version,
                  "org.gitkhronos.desktop", [args.arch])
    print(f"{args.kind} identity verified: {args.arch} {args.team} {args.sha256}")
    print("Gatekeeper launch and checkout verification still required.")


if __name__ == "__main__":
    main()
