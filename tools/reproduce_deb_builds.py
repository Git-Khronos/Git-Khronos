#!/usr/bin/env python3
"""Build a committed revision twice with independent clean local caches."""

import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
import sys
import time

from compare_deb_reproducibility import compare, digest, manifest


def run(argv, cwd, environment, logfile):
    started = time.monotonic()
    with logfile.open("xb") as file:
        child = subprocess.Popen(
            list(map(str, argv)), cwd=cwd, env=environment, stdin=subprocess.DEVNULL,
            stdout=file, stderr=subprocess.STDOUT, start_new_session=True, umask=0o022,
        )
        try:
            code = child.wait()
        except BaseException:
            try:
                os.killpg(child.pid, signal.SIGTERM)
                child.wait(timeout=10)
            except subprocess.TimeoutExpired:
                os.killpg(child.pid, signal.SIGKILL)
                child.wait()
            except ProcessLookupError:
                pass
            raise
    if code != 0:
        raise RuntimeError(f"Exit {code} from {argv}; see {logfile}")
    return round(time.monotonic() - started, 3)


def saved_report(path, data):
    temporary = path.with_suffix(".incomplete")
    temporary.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    temporary.replace(path)


def tree_digest(directory):
    result = hashlib.sha256()
    for path in sorted(directory.rglob("*")):
        name = os.fsencode(path.relative_to(directory))
        if path.is_symlink():
            result.update(b"L" + name + b"\0" + os.fsencode(os.readlink(path)) + b"\0")
        elif path.is_file():
            result.update(b"F" + name + b"\0" + bytes.fromhex(digest(path)))
    return result.hexdigest()


def isolated_environment(root, rustup, epoch):
    values = {"PATH": os.environ["PATH"], "RUSTUP_HOME": str(rustup)}
    for variable, folder in {
        "HOME": "home", "CARGO_HOME": "cargo", "XDG_CACHE_HOME": "cache",
        "XDG_CONFIG_HOME": "config", "XDG_DATA_HOME": "data", "TMPDIR": "tmp",
        "CARGO_TARGET_DIR": "target", "CARGO_BUILD_BUILD_DIR": "target",
    }.items():
        values[variable] = str(root / folder)
        (root / folder).mkdir(exist_ok=True)
    values.update(
        LANG="C.UTF-8", LC_ALL="C.UTF-8", TZ="UTC", CI="true", NO_COLOR="1",
        NX_DAEMON="false", NX_NO_CLOUD="true", NX_DISABLE_REMOTE_CACHE="true",
        NX_TUI="false", CARGO_NET_OFFLINE="true", CARGO_BUILD_JOBS="4",
        NG_BUILD_MAX_WORKERS="2", GIT_CONFIG_GLOBAL=os.devnull,
        # Dependencies were installed and policy-checked before copying. Do
        # not have pnpm rewrite the declared sample inputs on each exec.
        npm_config_verify_deps_before_run="false",
        GIT_CONFIG_NOSYSTEM="1", NG_CLI_ANALYTICS="false",
    )
    if epoch is not None:
        values["SOURCE_DATE_EPOCH"] = str(epoch)
    return values


def build(root, label, archive, inputs, rustup, epoch):
    sample_root = root / label
    source = sample_root / "source"
    source.mkdir(parents=True)
    env = isolated_environment(sample_root, rustup, epoch)
    private_bin = sample_root / "bin"
    private_bin.mkdir()
    shutil.copy2(inputs / "pnpm-executable", private_bin / "pnpm")
    env["PATH"] = str(private_bin) + os.pathsep + env["PATH"]
    run(["tar", "-xf", archive], source, env, root / f"{label}-extract.log")
    cargo_registry = sample_root / "cargo" / "registry"
    cargo_registry.mkdir()
    run(["cp", "-a", "--reflink=auto", inputs / "cargo-cache", cargo_registry / "cache"],
        source, env, root / f"{label}-cargo-cache.log")
    run(["cp", "-a", "--reflink=auto", inputs / "cargo-index", cargo_registry / "index"],
        source, env, root / f"{label}-cargo-index.log")
    run(["cp", "-a", "--reflink=auto", inputs / "node_modules", source / "node_modules"],
        source, env, root / f"{label}-node-modules.log")
    package_command = ["task", "package:deb"]
    output = root / f"{label}-package.log"
    # No release target, previous Task state, installed app or compiler result
    # from another build is used. Cargo uses only the frozen registry inputs.
    duration = run(package_command, source, env, output)
    log = output.read_text(errors="replace")
    if "Verified Debian package:" not in log or "Recorded completed Debian package build receipt." not in log:
        raise ValueError("The package task did not build and verify a new Debian archive")
    receipt_path = sample_root / "target/release/.git-khronos-package-build.v1.json"
    receipt = json.loads(receipt_path.read_text())
    output_record = receipt["outputs"]["package"]
    package = Path(output_record["path"]).resolve(strict=True)
    if not package.is_relative_to(Path(env["CARGO_TARGET_DIR"])):
        raise ValueError("The receipt names a package outside this build target")
    sha = output_record["sha256"]
    if digest(package) != sha:
        raise ValueError("The built Debian package did not match its receipt")
    retained = root / f"{label}-{sha}.deb"
    shutil.copyfile(package, retained)
    if digest(retained) != sha:
        raise ValueError("The retained Debian package did not match its receipt")
    shutil.copyfile(receipt_path, root / f"{label}-build-receipt.json")
    return {"build": label, "package": retained.name, "sha256": sha,
            "taskChecksum": receipt["checksum"], "backendInput": receipt["backendInput"],
            "packageSeconds": duration, "environment": {k: v for k, v in env.items() if k != "PATH"}}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--commit", required=True, help="Full local source commit ID")
    parser.add_argument("--output", required=True, type=Path, help="New evidence directory")
    parser.add_argument("--cargo-home", type=Path, default=Path(os.environ.get("CARGO_HOME", Path.home() / ".cargo")))
    parser.add_argument("--dependency-workspace", required=True, type=Path,
                        help="Checkout with a prepared, policy-checked pinned pnpm install")
    parser.add_argument("--pnpm-executable", required=True, type=Path,
                        help="Real pinned pnpm binary, not a package-manager launcher")
    parser.add_argument("--rustup-home", type=Path, default=Path(os.environ.get("RUSTUP_HOME", Path.home() / ".rustup")))
    parser.add_argument("--source-date-epoch", type=int)
    args = parser.parse_args()
    repository = Path(subprocess.check_output(["git", "rev-parse", "--show-toplevel"], text=True).strip())
    commit = subprocess.check_output(["git", "rev-parse", "--verify", f"{args.commit}^{{commit}}"], cwd=repository, text=True).strip()
    if commit != args.commit:
        raise ValueError("Use the full local commit ID")
    root = args.output.resolve()
    root.mkdir(mode=0o700)
    rustup = args.rustup_home.resolve(strict=True)
    report_path = root / "report.json"
    report = {"schema": 1, "commit": commit, "status": "running", "builds": [],
              "startUtc": datetime.now(timezone.utc).isoformat(),
              "sourceDateEpoch": args.source_date_epoch, "argv": sys.argv}
    saved_report(report_path, report)
    try:
        if shutil.disk_usage(root).free < 32 * 1024**3:
            raise ValueError("At least 32 GiB of free space is required for separate clean builds")
        archive = root / "source.tar"
        with archive.open("xb") as file:
            subprocess.run(["git", "archive", "--format=tar", commit], cwd=repository, stdout=file, check=True)
        for driver in (__file__, Path(__file__).with_name("compare_deb_reproducibility.py")):
            shutil.copyfile(driver, root / Path(driver).name)
        report["sourceArchiveSha256"] = digest(archive)
        inputs = root / "inputs"
        inputs.mkdir()
        sources = {
            "cargo-cache": args.cargo_home / "registry/cache",
            "cargo-index": args.cargo_home / "registry/index",
        }
        for name, source in sources.items():
            seed = source.resolve(strict=True)
            if any(path.is_symlink() for path in seed.rglob("*")):
                raise ValueError(f"Unexpected symlink in dependency input: {seed}")
            subprocess.run(["cp", "-a", "--reflink=auto", seed, inputs / name], check=True)
        prepared = args.dependency_workspace.resolve(strict=True)
        for name in ["pnpm-lock.yaml", "pnpm-workspace.yaml", "package.json"]:
            expected = subprocess.check_output(["git", "show", f"{commit}:{name}"], cwd=repository)
            if expected != (prepared / name).read_bytes():
                raise ValueError(f"Prepared dependency input does not match the commit: {name}")
        modules = prepared / "node_modules"
        if not (modules / ".pnpm/lock.yaml").is_file():
            raise ValueError("A prepared pnpm installation is required")
        report["installedLockSha256"] = digest(modules / ".pnpm/lock.yaml")
        seed = inputs / "node_modules"
        seed.mkdir()
        entries = [path for path in modules.iterdir() if not path.name.startswith(".") or path.name in
                   {".bin", ".pnpm", ".modules.yaml", ".pnpm-workspace-state-v1.json"}]
        subprocess.run(["cp", "-a", "--reflink=auto", "--", *entries, seed], check=True)
        relocated = 0
        for path in seed.rglob("*"):
            if not path.is_symlink() or path.resolve().is_relative_to(seed):
                continue
            _, separator, suffix = os.readlink(path).rpartition("/node_modules/.pnpm/")
            local = (seed / ".pnpm" / suffix).resolve()
            if not separator or not local.is_relative_to(seed / ".pnpm") or not local.is_dir():
                raise ValueError(f"Unexpected external dependency link: {path}")
            path.unlink()
            path.symlink_to(os.path.relpath(local, path.parent))
            relocated += 1
        report["relocatedDependencyLinks"] = relocated
        report["dependencySnapshotDigests"] = {
            name: tree_digest(inputs / name) for name in [*sources, "node_modules"]
        }
        pnpm = args.pnpm_executable.resolve(strict=True)
        shutil.copy2(pnpm, inputs / "pnpm-executable")
        report["pnpmExecutableSha256"] = digest(inputs / "pnpm-executable")
        report["distributionSha256"] = digest(Path("/etc/os-release"))
        report["systemPackages"] = "system-packages.txt"
        with (root / report["systemPackages"]).open("xb") as file:
            subprocess.run(["dpkg-query", "-W", "-f", "${Package}\t${Version}\n"], stdout=file, check=True)
        report["tools"] = {tool: subprocess.check_output([tool, *options], cwd=repository, text=True).strip()
                           for tool, options in [
                               ("cc", ["--version"]), ("ld", ["--version"]), ("dpkg-deb", ["--version"]),
                               ("git", ["--version"]), ("task", ["--version"]), ("node", ["--version"]),
                               (str(inputs / "pnpm-executable"), ["--version"]), ("rustc", ["-vV"]), ("cargo", ["-vV"]),
                           ]}
        saved_report(report_path, report)
        # Separate roots, tools, HOME, Cargo and pnpm caches. The toolchain and
        # OS image stay fixed on this host. Execute in sequence, not a race.
        for label in ("first", "second"):
            try:
                result = build(root, label, archive, inputs, rustup, args.source_date_epoch)
                report["builds"].append(result)
                saved_report(report_path, report)
            finally:
                # The build runner has returned or terminated and reaped its
                # process group. Keep evidence, not copied compiler caches.
                if (root / label).is_dir():
                    shutil.rmtree(root / label)
        left, right = [manifest(root / item["package"]) for item in report["builds"]]
        comparison = {"builds": [left, right], "comparison": compare(left, right)}
        saved_report(root / "comparison.json", comparison)
        for name, expected in report["dependencySnapshotDigests"].items():
            if tree_digest(inputs / name) != expected:
                raise ValueError(f"The dependency seed changed between builds: {name}")
        system_after = subprocess.check_output(["dpkg-query", "-W", "-f", "${Package}\t${Version}\n"])
        if system_after != (root / report["systemPackages"]).read_bytes():
            raise ValueError("The host package inventory changed during the experiment")
        report["status"] = "passed"
        report["archiveIdentical"] = comparison["comparison"]["archivesIdentical"]
        saved_report(report_path, report)
        print(f"Debian reproducibility observations: {root / 'comparison.json'}")
    except BaseException as error:
        report["status"] = "failed"
        report["error"] = str(error)
        saved_report(report_path, report)
        raise
    finally:
        if (root / "inputs").is_dir():
            shutil.rmtree(root / "inputs")


if __name__ == "__main__":
    main()
