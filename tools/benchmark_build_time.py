#!/usr/bin/env python3
"""Measure required builds and unchanged verification in a disposable local clone."""

import argparse
from datetime import datetime, timezone
import fcntl
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import shutil
import signal
import statistics
import subprocess
import sys
import time
import uuid


ROOT = Path(__file__).resolve().parents[1]
INDEX = Path("apps/desktop/src/index.html")
MAIN = Path("apps/desktop/src-tauri/src/main.rs")
DIST_INDEX = Path("dist/apps/desktop/browser/index.html")
RECEIPT = Path("target/release/.git-khronos-package-build.v1.json")
RENDERER = ["pnpm", "nx", "run", "desktop:build", "--output-style=static"]
DEBIAN = ["task", "package:deb"]


def sha(path):
    with path.open("rb") as src:
        return hashlib.file_digest(src, "sha256").hexdigest()


def save(path, obj):
    temp = path.with_suffix(".new")
    temp.write_text(json.dumps(obj, indent=2) + "\n")
    temp.replace(path)


def require(condition, message):
    if not condition:
        raise ValueError(message)


def environment(work):
    # Do not inherit redirected build/cache paths, compiler wrappers, signing
    # keys, Task flags, Git worktree settings, or CI-specific shortcuts.
    env = {k: os.environ[k] for k in ("HOME", "PATH", "PNPM_HOME", "CARGO_HOME", "RUSTUP_HOME")
           if k in os.environ}
    env.update(LANG="C.UTF-8", LC_ALL="C.UTF-8", TMPDIR=str(work / "target/tmp"),
               XDG_CACHE_HOME=str(work / "target/xdg-cache"), NX_DAEMON="false",
               NX_NO_CLOUD="true", NX_DISABLE_REMOTE_CACHE="true", NX_TUI="false",
               CARGO_TARGET_DIR=str(work / "target"), CARGO_BUILD_BUILD_DIR=str(work / "target"),
               GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_NOSYSTEM="1",
               NG_CLI_ANALYTICS="false", CARGO_NET_OFFLINE="true", NO_COLOR="1",
               npm_config_verify_deps_before_run="false")
    return env


def run(command, cwd, env, log):
    start = time.monotonic_ns()
    with log.open("wb") as stream:
        proc = subprocess.Popen(command, cwd=cwd, env=env, stdout=stream,
                                stderr=subprocess.STDOUT, start_new_session=True)
        try:
            code = proc.wait()
        except BaseException:
            try:
                os.killpg(proc.pid, signal.SIGTERM)
                proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                os.killpg(proc.pid, signal.SIGKILL)
                proc.wait()
            except ProcessLookupError:
                pass
            raise
    return code, (time.monotonic_ns() - start) / 1e9


def classify_renderer(log):
    if "Nx read the output from the cache instead of running the command for 1 out of 1 tasks" in log:
        return "nx-reuse"
    require("Application bundle generation complete" in log and "Successfully ran" in log,
            "No positive evidence of renderer execution or Nx reuse")
    return "renderer-executed"


def classify_package(log, receipt, previous):
    require("Verified Debian package:" in log, "No final Debian verification in log")
    if "Recorded completed Debian package build receipt." in log:
        require(receipt != previous, "Build reported but receipt did not change")
        return "package-built"
    require(receipt == previous and previous is not None, "No evidence for unchanged receipt reuse")
    return "verified-reuse"


def plan(mode, samples):
    yield "empty-build-cache", None, 0
    # Tauri's first icon generation creates platform resources. Task may see
    # a new input digest even though no tracked source was edited.
    if mode == "deb":
        yield "post-cold-check", None, 0
    for n in range(1, samples + 1):
        yield "unchanged", None, n
        yield "renderer-edit", INDEX, n
        if mode == "deb":
            yield "native-edit", MAIN, n


def summarize(samples):
    groups = {}
    for sample in samples:
        groups.setdefault(sample["case"], []).append(sample["commandSeconds"])
    return {case: dict(count=len(times), min=min(times), median=statistics.median(times), max=max(times))
            for case, times in groups.items()}


def benchmark(args, root, out):
    work = out / "source"
    env = environment(work)
    report = {"schema": 1, "mode": args.mode, "warmCycles": args.samples, "invocation": sys.argv,
              "host": platform.platform(), "logicalCpus": os.cpu_count(),
              "startUtc": datetime.now(timezone.utc).isoformat(),
              "setupCommands": [], "samples": [], "status": "running"}
    manifest = out / "report.json"
    save(manifest, report)

    def setup(cmd, cwd=root):
        idx = len(report["setupCommands"])
        log = out / f"setup-{idx:02d}.log"
        code, elapsed = run(cmd, cwd, env, log)
        report["setupCommands"].append(dict(argv=cmd, cwd=str(cwd), seconds=elapsed,
                                            exitCode=code, log=log.name))
        require(code == 0, f"Setup failed: see {log}")
        return log

    try:
        started = time.monotonic()
        shutil.copyfile(__file__, out / "driver.py")
        report["driverSha256"] = sha(out / "driver.py")
        require(shutil.disk_usage(out).free >= (16 if args.mode == "deb" else 2) * 1024**3,
                "Insufficient free space for private build outputs")
        # Clone only committed HEAD, never register a worktree or copy untracked source.
        if args.commit:
            setup(["git", "init", "--quiet", str(work)])
            setup(["git", "fetch", "--quiet", "--depth=1", "--no-tags", root.as_uri(), args.commit], work)
            setup(["git", "checkout", "--quiet", "--detach", "FETCH_HEAD"], work)
        else:
            setup(["git", "clone", "--quiet", "--depth=1", "--no-tags", root.as_uri(), str(work)])
        (work / "target/tmp").mkdir(parents=True)
        report["commit"] = setup(["git", "rev-parse", "HEAD"], work).read_text().strip()
        require(not args.commit or report["commit"] == args.commit, "Fetched unexpected commit")
        setup(["git", "archive", "--format=tar.gz", f"--output={out / 'source.tar.gz'}", "HEAD"], work)
        hashing = time.monotonic()
        report["sourceArchiveSha256"] = sha(out / "source.tar.gz")
        report["sourceArchiveHashSeconds"] = time.monotonic() - hashing
        for name in ("pnpm-lock.yaml", "pnpm-workspace.yaml", "package.json"):
            require(sha(root / name) == sha(work / name), f"Uncommitted dependency input: {name}")
        modules = root / "node_modules"
        require((modules / ".pnpm/lock.yaml").is_file(), "Prepared local pnpm dependencies required")
        report["installedLockSha256"] = sha(modules / ".pnpm/lock.yaml")
        (work / "node_modules").mkdir()
        packages = sorted(p for p in modules.iterdir() if not p.name.startswith(".")
                          or p.name in {".bin", ".pnpm", ".modules.yaml", ".pnpm-workspace-state-v1.json"})
        setup(["cp", "-a", "--reflink=auto", "--", *map(str, packages), str(work / "node_modules")])
        # A symlink to an external virtual store or the shared checkout would
        # compromise isolation. The copied pnpm layout must be self-contained.
        relocated = 0
        for directory, dirs, files in os.walk(work / "node_modules"):
            for name in dirs + files:
                p = Path(directory, name)
                if p.is_symlink() and not p.resolve().is_relative_to(work / "node_modules"):
                    # A moved pnpm installation can retain hoist links to its
                    # old root. Only remap an exact package/store-relative path.
                    _, sep, suffix = os.readlink(p).rpartition("/node_modules/.pnpm/")
                    local = work / "node_modules/.pnpm" / suffix
                    require(sep and local.resolve().is_relative_to(work / "node_modules/.pnpm")
                            and local.is_dir(), f"External dependency link: {p}")
                    p.unlink()
                    p.symlink_to(os.path.relpath(local, p.parent))
                    relocated += 1
        report["relocatedDependencyLinks"] = relocated
        tools = ["node", "pnpm", "git"] + (["rustc", "cargo", "task"] if args.mode == "deb" else [])
        report["versions"] = {t: setup([t, "--version"], work).read_text().strip() for t in tools}
        report["buildEnvironment"] = {k: v for k, v in env.items() if k not in ("HOME", "PATH")}
        report["setupSeconds"] = time.monotonic() - started
        previous = None
        expected_marker = {}
        for case, edit, n in plan(args.mode, args.samples):
            preparation = time.monotonic()
            prefix = f"{len(report['samples']):02d}-{case}"
            if edit:
                before = subprocess.check_output(["git", "show", f"HEAD:{edit}"], cwd=work, env=env).decode()
                marker = f"gk-build-time-{edit.stem}-{n:02d}"
                anchor, insert = (("</head>", f'<meta name="gk-build-time" content="{marker}" />\n  </head>')
                                  if edit == INDEX else ("fn main() {", f'fn main() {{\n    std::hint::black_box("{marker}");'))
                require(before.count(anchor) == 1, f"Missing unique probe insertion point in {edit}")
                (work / edit).write_text(before.replace(anchor, insert))
                expected_marker[edit] = marker
            patch = out / f"{prefix}.patch"
            changed = subprocess.check_output(["git", "diff", "--name-only", "HEAD"], cwd=work, env=env).decode()
            require(set(changed.splitlines()) == {str(p) for p in expected_marker},
                    "Unexpected tracked source changes in private clone")
            patch.write_bytes(subprocess.check_output(["git", "diff", "--binary", "HEAD"],
                                                       cwd=work, env=env))
            cmd = DEBIAN if args.mode == "deb" else RENDERER
            log = out / f"{prefix}.log"
            sample = dict(case=case, cycle=n, patch=patch.name, patchSha256=sha(patch),
                          loadAverage=os.getloadavg(), argv=cmd, cwd=str(work), log=log.name,
                          inputPreparationSeconds=time.monotonic() - preparation)
            report["samples"].append(sample)
            save(manifest, report)
            print(f"{prefix}: {' '.join(cmd)}", flush=True)
            code, seconds = run(cmd, work, env, log)
            sample.update(commandSeconds=seconds, exitCode=code)
            require(code == 0, f"Build failed: see {log}")
            started = time.monotonic()
            text = log.read_text(errors="replace")
            if INDEX in expected_marker:
                require(expected_marker[INDEX] in (work / DIST_INDEX).read_text(), "Stale renderer output")
            def evidence_digest(path):
                start = time.monotonic()
                digest = sha(path)
                sample["outputHashSeconds"] = sample.get("outputHashSeconds", 0) + time.monotonic() - start
                return digest

            sample["indexSha256"] = evidence_digest(work / DIST_INDEX)
            if case == "unchanged":
                require(sample["indexSha256"] == report["samples"][-2]["indexSha256"],
                        "Unchanged renderer output digest differs")
            if args.mode == "renderer":
                result = classify_renderer(text)
                expected = "nx-reuse" if case == "unchanged" else "renderer-executed"
            else:
                receipt_path = out / f"{prefix}.receipt.json"
                shutil.copyfile(work / RECEIPT, receipt_path)
                receipt = json.loads(receipt_path.read_text())
                result = classify_package(text, receipt, previous)
                expected = "verified-reuse" if case == "unchanged" else "package-built"
                if case == "post-cold-check":
                    if result == "package-built":
                        require(previous["checksum"] != receipt["checksum"],
                                "Unexpected rebuild with unchanged post-cold input checksum")
                    expected = result
                if edit:
                    require(previous["checksum"] != receipt["checksum"], "Task source checksum unchanged")
                    require((previous["backendInput"] == receipt["backendInput"]) == (edit == INDEX),
                            "Unexpected backend input transition")
                if MAIN in expected_marker:
                    require(expected_marker[MAIN].encode() in (work / "target/release/git-khronos").read_bytes(),
                            "Stale native output")
                item = receipt["outputs"]["package"]
                archive = Path(item["path"])
                require(archive.resolve().parent == work / "target/release/bundle/deb" and archive.suffix == ".deb",
                        "Unexpected package path in receipt")
                digest = evidence_digest(archive)
                require(item["sha256"] == digest, "Receipt/package SHA-256 mismatch")
                retained = out / f"{digest}.deb"
                if not retained.exists():
                    shutil.copyfile(archive, retained)
                require(evidence_digest(retained) == digest, "Retained package differs from verified bytes")
                sample.update(receipt=receipt_path.name, receiptSha256=evidence_digest(receipt_path),
                              package=retained.name, packageSha256=digest)
                if case == "unchanged":
                    require(sample["receiptSha256"] == report["samples"][-2]["receiptSha256"],
                            "Verified reuse changed the receipt bytes")
                previous = receipt
            sample.update(observed=result, evidenceSeconds=time.monotonic() - started)
            require(result == expected, f"Expected {expected}, observed {result}")
            save(manifest, report)
        report.update(status="passed", commandSecondsByCase=summarize(report["samples"]))
    except BaseException as exc:
        report.update(status="failed", error=f"{type(exc).__name__}: {exc}")
        raise
    finally:
        save(manifest, report)
        if work.exists():
            shutil.rmtree(work)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=["renderer", "deb"])
    parser.add_argument("--commit", help="local full source commit ID (default: committed HEAD)")
    parser.add_argument("--samples", type=int, choices=range(1, 6), default=1, metavar="1..5")
    parser.add_argument("--run-id", default=uuid.uuid4().hex[:12])
    args = parser.parse_args()
    require(not args.commit or re.fullmatch(r"(?:[0-9a-f]{40}|[0-9a-f]{64})", args.commit),
            "Expected a full lowercase Git commit ID")
    require(re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]{0,79}", args.run_id), "Invalid run ID")
    base = ROOT / "target/build-time-benchmark"
    require(base.resolve() == base, "Redirected benchmark root")
    base.mkdir(parents=True, exist_ok=True)
    with (base / ".lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        out = base / args.run_id
        out.mkdir(mode=0o700)
        print(out, flush=True)
        benchmark(args, ROOT, out)


if __name__ == "__main__":
    def interrupted(_signum, _frame):
        raise KeyboardInterrupt

    signal.signal(signal.SIGTERM, interrupted)
    try:
        main()
    except (ValueError, OSError, subprocess.CalledProcessError) as error:
        sys.exit(str(error))
