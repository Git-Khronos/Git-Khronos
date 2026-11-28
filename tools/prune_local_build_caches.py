#!/usr/bin/env python3
"""Prune regenerable caches in old local Jammy qualification runs only."""
import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import time

CACHE_PATHS = (
    "cargo/registry", "home/.cache/pnpm", "home/.local/share/pnpm/store",
    "home/.npm/_cacache", "source/node_modules", "source/.angular/cache",
    "source/.nx/cache", "source/target/debug",
    *(f"source/target/release/{part}" for part in
      ("deps", "build", "incremental", ".fingerprint", "examples")),
)
# The old container builder provisioned pnpm and Node's compile cache under
# each run instead of sharing them. Require preserved package bytes before
# deleting these extra legacy caches, even when Cargo marked its cache.
LEGACY_CACHE_PATHS = (
    "node-tools/lib/node_modules/pnpm",
    "source/target/package-tmp/node-compile-cache",
)
DEBIAN_NAME = r"Git-Khronos_[A-Za-z0-9.+_~-]+\.deb"


def owned_directory(path):
    return (path.is_dir() and path.resolve() == path
            and path.stat().st_uid == os.getuid() and not path.is_mount())


def known_legacy_cache(path, name):
    if name != LEGACY_CACHE_PATHS[0]:
        return True
    try:
        package = path / "package.json"
        meta = package.lstat()
        if not stat.S_ISREG(meta.st_mode) or not 0 < meta.st_size <= 65536:
            return False
        record = json.loads(package.read_text())
        return record["name"] == "pnpm" and bool(re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", record["version"]))
    except (OSError, ValueError, KeyError, TypeError, RecursionError):
        return False


def verified_debian_archive(work, cutoff):
    """Recognize older jobs whose archived build omitted Cargo's cache tag."""
    artifacts = work / "artifacts"
    if not owned_directory(artifacts):
        return False
    def matches(name, digest, size=None):
        if not re.fullmatch(DEBIAN_NAME, name) or not re.fullmatch(r"[a-f0-9]{64}", digest):
            return False
        package = artifacts / name
        try:
            meta = package.lstat()
            if (not stat.S_ISREG(meta.st_mode) or not 0 < meta.st_size <= 128 * 1024**2
                    or meta.st_mtime > cutoff or (size is not None and size != str(meta.st_size))):
                return False
            with package.open("rb") as data:
                return hashlib.file_digest(data, "sha256").hexdigest() == digest
        except OSError:
            return False

    manifest = artifacts / "SHA256SUMS"
    try:
        meta = manifest.lstat()
        if stat.S_ISREG(meta.st_mode) and meta.st_size <= 16384 and meta.st_mtime <= cutoff:
            for line in manifest.read_text().splitlines():
                match = re.fullmatch(r"([a-f0-9]{64}) [ *](.+)", line)
                if match and matches(match[2], match[1]):
                    return True
    except (OSError, UnicodeError):
        pass

    # Older local containers left the package hash only in the build receipt.
    # Use its basename as an identifier, never follow the recorded build path.
    release = work / "source/target/release"
    if not owned_directory(release):
        return False
    receipt = release / ".git-khronos-package-build.v1.json"
    try:
        meta = receipt.lstat()
        if not stat.S_ISREG(meta.st_mode) or meta.st_size > 16384 or meta.st_mtime > cutoff:
            return False
        record = json.loads(receipt.read_text())
        checksum = record["checksum"]
        if record["version"] != 1 or not isinstance(checksum, str) or not checksum.startswith("ubuntu-jammy:"):
            return False
        package = record["outputs"]["package"]
        path, digest, size = package["path"], package["sha256"], package["bytes"]
        return all(isinstance(value, str) for value in (path, digest, size)) and matches(Path(path).name, digest, size)
    except (OSError, ValueError, TypeError, KeyError, RecursionError):
        return False


def package_mount_points():
    lines = Path("/proc/self/mountinfo").read_text().splitlines()
    points = []
    for line in lines:
        fields = line.split(" ")
        if len(fields) < 5 or not fields[4].startswith("/"):
            raise ValueError("invalid mount record")
        points.append(Path(re.sub(r"\\([0-7]{3})", lambda match: chr(int(match[1], 8)), fields[4])))
    if not points:
        raise ValueError("empty mount table")
    return points


def allocated_cache_bytes(path):
    result = subprocess.run(
        ["du", "-x", "--block-size=1", "--null", "--summarize", "--", str(path)],
        stdout=subprocess.PIPE, check=False,
    )
    size, separator, measured = result.stdout.removesuffix(b"\0").partition(b"\t")
    if result.returncode or not separator or not size.isdigit() or measured != os.fsencode(path):
        return None
    return int(size)


def prune(root, days, apply, explain=False, sizes=False):
    cutoff = time.time() - days * 86400
    try:
        mounts = package_mount_points()
    except (OSError, ValueError) as error:
        print(f"Cannot verify archive cache mount boundaries; no files changed: {error}")
        return 1
    review = root / "target/local-review"
    builders = review / "updater/jammy-builder"
    runs = []
    if owned_directory(review):
        runs.extend(review.glob("jammy-*"))
    if owned_directory(builders):
        runs.extend(builders.iterdir())
    failed = False
    count = 0
    measured_total = 0
    unmeasured = 0

    def retained(path, reason):
        if explain:
            print(f"Retained {path.relative_to(root)}: {reason}")

    for run in sorted(runs):
        work = run / "work"
        source = work / "source"
        if not owned_directory(source) or not (source / "Cargo.toml").is_file():
            continue
        target = source / "target"
        lock = target / ".git-khronos-linux-package.lock"
        # The packaging wrapper uses this same lock. Skip incomplete or
        # unfamiliar layouts rather than guessing what is disposable.
        if not owned_directory(target):
            continue
        try:
            if not stat.S_ISREG(lock.lstat().st_mode):
                retained(run, "package build lock is not a regular file")
                continue
            fd = os.open(lock, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        except FileNotFoundError:
            retained(run, "no package build lock; no verified cleanup layout")
            continue
        try:
            try:
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                retained(run, "package build lock is held")
                continue
            if max(run.stat().st_mtime, lock.stat().st_mtime) > cutoff:
                retained(run, f"run directory or build lock was updated within {days} day(s)")
                continue
            archive_verified = None
            marked_cache = (target / "CACHEDIR.TAG").is_file()
            source_old = source.stat().st_mtime <= cutoff
            if marked_cache and not source_old:
                retained(run, f"source was updated within {days} day(s); standard caches are excluded")
            if not marked_cache:
                archive_verified = verified_debian_archive(work, cutoff)
                if not archive_verified:
                    retained(run, "no cache tag or retained Debian archive with matching checksum and age")
                    continue
            for name in (*CACHE_PATHS, *LEGACY_CACHE_PATHS):
                path = work / name
                if not owned_directory(path) or path.stat().st_mtime > cutoff:
                    continue
                if any(mount.is_relative_to(path)
                       or (mount != root and mount.is_relative_to(root) and path.is_relative_to(mount))
                       for mount in mounts):
                    retained(path, "cache is on, or contains, a mount below the checkout")
                    continue
                if name in LEGACY_CACHE_PATHS:
                    if not known_legacy_cache(path, name):
                        continue
                    if archive_verified is None:
                        archive_verified = verified_debian_archive(work, cutoff)
                    if not archive_verified:
                        continue
                elif marked_cache and not source_old:
                    continue
                try:
                    annotation = ""
                    if sizes:
                        measured = allocated_cache_bytes(path)
                        if measured is None:
                            unmeasured += 1
                            annotation = " (size unavailable)"
                        else:
                            measured_total += measured
                            annotation = f" ({measured / 1024**2:.1f} MiB allocated)"
                    if apply:
                        shutil.rmtree(path)
                    print(("Removed " if apply else "Would remove ") + str(path.relative_to(root)) + annotation)
                    count += 1
                except OSError as error:
                    print(f"Could not remove {path.relative_to(root)}: {error.strerror}")
                    failed = True
        finally:
            os.close(fd)
    print(f"{count} cache directories {'removed' if apply else 'eligible (dry run)'}; release bundles and evidence are excluded.")
    if sizes:
        print(f"Measured eligible cache usage: {measured_total / 1024**2:.1f} MiB"
              f"{f'; {unmeasured} unmeasured' if unmeasured else ''}. Shared files may reclaim less space.")
    return int(failed)


def inventory(root, group=None):
    """Report allocated space; a large entry is not a deletion candidate."""
    review = root / "target/local-review"
    if not review.exists():
        print("No local review archive found.")
        return 0
    if not owned_directory(review):
        print("Local review archive is not an owned directory; inventory skipped.")
        return 1
    scope = review
    if group is not None:
        parts = group.split("/")
        if any(part in ("", ".", "..") for part in parts):
            print("Inventory group must be a relative archive path with no empty, dot, or parent segments.")
            return 1
        for part in parts:
            scope = scope / part
            if not owned_directory(scope):
                print(f"Inventory group is not an owned archive directory: {group!r}")
                return 1
    result = subprocess.run(
        ["du", "-x", "--block-size=1", "--null", "--max-depth=2", "--", str(scope)],
        stdout=subprocess.PIPE, check=False,
    )
    sizes = {}
    for record in result.stdout.split(b"\0"):
        size, separator, path = record.partition(b"\t")
        if separator:
            sizes[Path(os.fsdecode(path))] = int(size)

    def emit(path, size):
        print(f"{size / 1024**2:10.1f} MiB  {os.fspath(path.relative_to(root))!r}")

    if scope in sizes:
        emit(scope, sizes[scope])
    print("Largest archive groups (allocated space; not cleanup candidates):")
    groups = sorted(((size, path) for path, size in sizes.items() if path.parent == scope),
                    reverse=True)[:10]
    for size, path in groups:
        emit(path, size)
        children = [(child_size, child) for child, child_size in sizes.items() if child.parent == path]
        if children:
            largest_size, largest = max(children)
            print("    largest child:", end=" ")
            emit(largest, largest_size)
    if result.returncode:
        print("Inventory is incomplete; some paths could not be measured.")
    return int(bool(result.returncode))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true", help="remove caches instead of listing them")
    parser.add_argument("--older-days", type=int, default=7)
    parser.add_argument("--explain", action="store_true", help="explain why known archive runs are retained")
    parser.add_argument("--sizes", action="store_true", help="measure only eligible caches (dry run)")
    parser.add_argument("--inventory", action="store_true", help="report the largest archive groups without changing files")
    parser.add_argument("--group", help="limit inventory to a directory relative to target/local-review")
    args = parser.parse_args()
    if args.older_days < 1:
        parser.error("--older-days must be at least 1")
    root = Path(__file__).resolve().parent.parent
    if args.group is not None and not args.inventory:
        parser.error("--group requires --inventory")
    if args.sizes and (args.apply or args.inventory):
        parser.error("--sizes is for the cleanup preview, not --apply or --inventory")
    if args.inventory:
        if args.apply:
            parser.error("--inventory cannot be combined with --apply")
        raise SystemExit(inventory(root, args.group))
    raise SystemExit(prune(root, args.older_days, args.apply, args.explain, args.sizes))
