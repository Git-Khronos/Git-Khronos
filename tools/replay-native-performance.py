#!/usr/bin/env python3
"""Seal or dry-run a portable, checksum-pinned native performance evidence set."""
import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import stat
import subprocess
import sys
import tarfile
import tempfile

MIB = 1024 * 1024
MAX_ARCHIVE = 128 * MIB
MAX_REPORT = 16 * MIB
MAX_TRACE = 8 * MIB
MAX_META = 8 * MIB
SHA = re.compile(r"[a-f0-9]{64}\Z")
COMMIT = re.compile(r"(?:[a-f0-9]{40}|[a-f0-9]{64})\Z")
MODE_ARGS = {
    "standard": (),
    "large-diff": ("--large-diff",),
    "graphics-compatibility": ("--compare-graphics-compatibility",),
    "early-status-wslg": ("--qualify-early-status-wslg",),
    "same-archive-wslg": ("--compare-early-status-wslg",),
}
COMPARATOR = Path(__file__).with_name("compare-native-performance.py").resolve()


def fail(message):
    raise ValueError(message)


def object_fields(value, required, optional=()):
    if not isinstance(value, dict) or set(required) - value.keys() or value.keys() - set(required) - set(optional):
        fail("Unexpected evidence document fields")
    return value


def relative(value):
    if (not isinstance(value, str) or not value or len(value) > 1024
        or not all(32 <= ord(ch) < 127 for ch in value) or "\\" in value):
        fail("Expected a portable evidence path")
    path = PurePosixPath(value)
    if path.is_absolute() or path.as_posix() != value or not path.parts or ".." in path.parts:
        fail(f"Evidence path escapes its declared root or isn't canonical: {value}")
    return path


def clone_input(root, rel, destination, maximum):
    """Check all path components without following links; hash while snapshotting."""
    path = relative(rel)
    directory = os.open(root, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        for part in path.parts[:-1]:
            child = os.open(part, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=directory)
            os.close(directory)
            directory = child
        fd = os.open(path.name, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW, dir_fd=directory)
        with os.fdopen(fd, "rb") as source:
            meta = os.fstat(source.fileno())
            if not stat.S_ISREG(meta.st_mode) or meta.st_size > maximum:
                fail(f"Unexpected file type or size for {rel}")
            digest = hashlib.sha256()
            count = 0
            destination.parent.mkdir(parents=True, exist_ok=True)
            with destination.open("xb") as snapshot:
                while data := source.read(MIB):
                    count += len(data)
                    if count > maximum:
                        fail(f"Evidence file grew past its limit: {rel}")
                    digest.update(data)
                    snapshot.write(data)
            if count != meta.st_size:
                fail(f"Evidence file changed size during verification: {rel}")
            return {"sha256": digest.hexdigest(), "bytes": count}
    finally:
        os.close(directory)


def strictly_json(raw):
    def pairs(fields):
        result = {}
        for key, value in fields:
            if key in result:
                fail(f"Duplicate JSON field: {key}")
            result[key] = value
        return result

    def nonfinite(_value):
        fail("Non-finite JSON value")

    return json.loads(raw, object_pairs_hook=pairs, parse_constant=nonfinite)


def controller_json(path, expected=None):
    with path.open("rb") as source:
        raw = source.read(MAX_META + 1)
    if len(raw) > MAX_META:
        fail("Evidence manifest exceeds its limit")
    if expected is not None and hashlib.sha256(raw).hexdigest() != expected:
        fail("Evidence manifest does not match the reviewed SHA-256")
    return strictly_json(raw)


class ArchiveStream:
    def __init__(self, stream):
        self.stream = stream
        self.remaining = 512 * MIB

    def read(self, size=MIB):
        result = self.stream.read(min(size, self.remaining + 1))
        self.remaining -= len(result)
        if self.remaining < 0:
            fail("Decompressed Debian payload exceeds its limit")
        return result


def embedded_executable(archive):
    """Hash only the known regular ELF member, without extracting any path."""
    found = None
    with subprocess.Popen(["dpkg-deb", "--fsys-tarfile", str(archive)], stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL) as process:
        try:
            stream = ArchiveStream(process.stdout)
            with tarfile.open(fileobj=stream, mode="r|") as data:
                for entry in data:
                    if entry.name.removeprefix("./") != "usr/bin/git-khronos":
                        continue
                    if found is not None or not entry.isfile() or not 1 <= entry.size <= MAX_ARCHIVE:
                        fail("Missing, duplicate, or non-regular packaged executable")
                    with data.extractfile(entry) as source:
                        magic = source.read(4)
                        if magic != b"\x7fELF" or entry.mode & 0o111 == 0:
                            fail("Packaged Git Khronos member is not an executable ELF")
                        digest = hashlib.sha256(magic)
                        while chunk := source.read(MIB):
                            digest.update(chunk)
                        found = digest.hexdigest()
            while stream.read(MIB):
                pass
            if process.wait(timeout=45) or found is None:
                fail("Could not read the packaged executable")
        except BaseException:
            if process.poll() is None:
                process.kill()
            raise
    return found


def argv_for(plan):
    mode = plan["mode"]
    if mode == "interaction":
        if not isinstance(plan.get("interactionSuite"), str) or not re.fullmatch(r"[a-z0-9-]{1,60}", plan["interactionSuite"]):
            fail("Expected a valid interaction suite")
        return ("--interaction-suite=" + plan["interactionSuite"],)
    if "interactionSuite" in plan or not isinstance(mode, str) or mode not in MODE_ARGS:
        fail("Unknown comparison mode")
    return MODE_ARGS[mode]


def validate_and_replay(root, plan, comparator, expected=None):
    object_fields(plan, ("version", "mode", "comparison", "harnessCommit", "baseline", "candidate"), ("interactionSuite",))
    if type(plan["version"]) is not int or plan["version"] != 1:
        fail("Unsupported evidence manifest version")
    switches = argv_for(plan)
    with tempfile.TemporaryDirectory(prefix="gk-performance-replay-") as directory:
        tool = Path(directory) / "trusted-comparator.py"
        tool.write_bytes(comparator)
        snapshot = Path(directory) / "evidence"
        files = {}
        resolved_reports = {}
        archives = {}
        fixture_identity = {}

        def keep(value, limit):
            dest = snapshot.joinpath(*relative(value).parts)
            if value not in files:
                evidence = clone_input(root, value, dest, limit)
                if expected is not None and expected.get(value) != evidence:
                    fail(f"Evidence digest or length changed: {value}")
                files[value] = evidence
            elif files[value]["bytes"] > limit:
                fail(f"Evidence file exceeds required limit: {value}")
            return dest

        harness = keep(plan["harnessCommit"], 256).read_text(encoding="ascii").strip()
        if not COMMIT.fullmatch(harness):
            fail("Invalid retained harness commit")
        recorded = strictly_json(keep(plan["comparison"], MAX_META).read_bytes())
        for side in ("baseline", "candidate"):
            variant = object_fields(plan[side], ("archive", "buildReceipt", "sourceCommit", "sourcePatch", "reports"))
            reports = variant["reports"]
            if not isinstance(reports, list) or not 1 <= len(reports) <= 100:
                fail(f"Expected 1–100 evidence reports for {side}")
            archive = keep(variant["archive"], MAX_ARCHIVE)
            digest = files[variant["archive"]]["sha256"]
            receipt = strictly_json(keep(variant["buildReceipt"], MAX_META).read_bytes())
            output = receipt.get("outputs", {}).get("package", {})
            if output.get("sha256") != digest or str(output.get("bytes")) != str(files[variant["archive"]]["bytes"]):
                fail(f"{side} Debian package does not match its build receipt")
            source_commit = keep(variant["sourceCommit"], 256).read_text(encoding="ascii").strip()
            if not COMMIT.fullmatch(source_commit):
                fail(f"Invalid source commit for {side}")
            keep(variant["sourcePatch"], MAX_META)
            executable = embedded_executable(archive)
            archives[side] = {"packageSha256": digest, "executableSha256": executable, "sourceCommit": source_commit,
                              "sourcePatchSha256": files[variant["sourcePatch"]]["sha256"]}
            resolved_reports[side] = []
            for rel in reports:
                if relative(rel).name != "report.json":
                    fail("Each measurement must name its retained report.json")
                staged = keep(rel, MAX_REPORT)
                data = strictly_json(staged.read_bytes())
                if (data.get("packageSha256") != digest or data.get("expectedPackageSha256") != digest
                    or data.get("executableSha256") != executable or data.get("installedExecutable") is not False):
                    fail(f"Report does not identify this exact extracted package: {rel}")
                context = data.get("performanceContext", {})
                if not isinstance(context, dict):
                    fail(f"Missing comparison context: {rel}")
                identity = {key: context[key] for key in ("fixtureOrder", "dirtyFiles", "startupOnly", "coldProcessRestore") if key in context}
                if side in fixture_identity and fixture_identity[side] != identity:
                    fail(f"Inconsistent recorded fixture identity: {rel}")
                fixture_identity[side] = identity
                if data.get("startupGitTrace") is not None:
                    if data["startupGitTrace"] != "startup-git-trace.jsonl":
                        fail(f"Unexpected Trace2 receipt path: {rel}")
                    keep(relative(rel).with_name("startup-git-trace.jsonl").as_posix(), MAX_TRACE)
                resolved_reports[side].append(str(staged))
        if expected is not None and expected.keys() != files.keys():
            fail("Evidence manifest and actual comparison inputs do not match")
        result = subprocess.run(
            [sys.executable, "-I", str(tool), *switches, "--baseline", *resolved_reports["baseline"],
             "--candidate", *resolved_reports["candidate"]],
            capture_output=True, check=False, timeout=120,
        )
        if result.returncode:
            fail("Retained comparison refused: " + result.stderr.decode("utf-8", "replace").strip())
        actual = strictly_json(result.stdout)
        if actual != recorded:
            fail("Replayed comparison differs from the retained verdict or measurements")
        return files, {"harnessCommit": harness, "archives": archives, "fixtures": fixture_identity, "comparison": actual}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, required=True, help="directory containing all named evidence files")
    actions = parser.add_subparsers(dest="action", required=True)
    seal = actions.add_parser("seal", help="verify explicit retained inputs and create a digest manifest (never mutates inputs)")
    seal.add_argument("--plan", type=Path, required=True)
    seal.add_argument("--output", type=Path, required=True, help="new manifest file")
    verify = actions.add_parser("verify", help="dry-run a reviewed manifest; never launches Git Khronos")
    verify.add_argument("--manifest", type=Path, required=True)
    verify.add_argument("--expect-manifest-sha256", required=True)
    args = parser.parse_args()
    try:
        root = args.root.resolve(strict=True)
        if not root.is_dir():
            fail("Evidence root must be a directory")
        comparator = COMPARATOR.read_bytes()
        comparator_digest = hashlib.sha256(comparator).hexdigest()
        if args.action == "seal":
            plan = controller_json(args.plan)
            files, report = validate_and_replay(root, plan, comparator)
            payload = (json.dumps({"version": 1, "comparatorSha256": comparator_digest, "plan": plan, "files": files},
                                  indent=2, sort_keys=True) + "\n").encode()
            with args.output.open("xb") as stream:
                stream.write(payload)
            report["manifestSha256"] = hashlib.sha256(payload).hexdigest()
        else:
            if not SHA.fullmatch(args.expect_manifest_sha256):
                fail("Expected a 64-digit manifest SHA-256")
            manifest = object_fields(controller_json(args.manifest, args.expect_manifest_sha256),
                                     ("version", "comparatorSha256", "plan", "files"))
            if type(manifest["version"]) is not int or manifest["version"] != 1 or manifest["comparatorSha256"] != comparator_digest:
                fail("The trusted comparator differs; use the reviewed verifier revision")
            if not isinstance(manifest["files"], dict):
                fail("Expected a digest inventory")
            _, report = validate_and_replay(root, manifest["plan"], comparator, manifest["files"])
            report["manifestSha256"] = args.expect_manifest_sha256
        print(json.dumps({"evidenceVerified": True, **report}, indent=2))
    except (OSError, ValueError, TypeError, KeyError, AttributeError, tarfile.TarError, subprocess.SubprocessError) as error:
        parser.exit(2, f"Cannot replay retained performance evidence: {error}\n")


if __name__ == "__main__":
    main()
