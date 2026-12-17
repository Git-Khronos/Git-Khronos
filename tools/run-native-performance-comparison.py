#!/usr/bin/env python3
"""Run interleaved packaged performance tests and keep all receipts."""
import argparse
import json
import os
from pathlib import Path
import platform
import re
import subprocess
import sys


ROOT = Path(__file__).resolve().parent.parent


def sha256(value):
    if not re.fullmatch(r"[a-f0-9]{64}", value):
        raise argparse.ArgumentTypeError("expected a lowercase SHA-256 digest")
    return value


def wslg_environment(display):
    if "microsoft" not in platform.release().casefold():
        raise ValueError("the WSLg qualification must run on WSL")
    if not display.is_absolute():
        raise ValueError("specify the absolute Wayland socket of the isolated WSLg session")
    socket = display.resolve(strict=True)
    if not socket.is_relative_to("/mnt/wslg") or not socket.is_socket():
        raise ValueError("the Wayland socket does not belong to WSLg")
    env = dict(os.environ, WAYLAND_DISPLAY=str(socket), GDK_BACKEND="wayland",
               GIT_KHRONOS_EXPERIMENT_EARLY_STATUS="1")
    for key in ("DISPLAY", "WAYLAND_SOCKET"):
        env.pop(key, None)
    return env


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--baseline-package", type=Path, required=True)
    parser.add_argument("--baseline-sha256", type=sha256, required=True)
    parser.add_argument("--candidate-package", type=Path, required=True)
    parser.add_argument("--candidate-sha256", type=sha256, required=True)
    parser.add_argument("--output", type=Path, required=True, help="new directory for logs and receipts")
    parser.add_argument("--suite", choices=("large-repo-performance", "large-diff-performance",
                                            "commit-preview-performance", "wrapped-diff-performance", "cold-start-performance"),
                        default="large-repo-performance")
    parser.add_argument("--samples-per-variant", type=int, default=2,
                        help="even sample count from 2 to 100; use 10+ for a median decision, 30+ for p95")
    parser.add_argument("--performance-interactions", action="store_true")
    parser.add_argument("--commit-preview-additions", action="store_true")
    parser.add_argument("--performance-cold-process", action="store_true")
    parser.add_argument("--startup-only", action="store_true",
                        help="compare only restored window, graph and file startup milestones; enables cold diagnostics")
    wslg_modes = parser.add_mutually_exclusive_group()
    wslg_modes.add_argument("--qualify-early-status-wslg", type=Path, metavar="ISOLATED_WAYLAND_SOCKET",
                            help="run the cold startup p95 gate on this dedicated WSLg display; opens visible windows")
    wslg_modes.add_argument("--compare-early-status-wslg", type=Path, metavar="ISOLATED_WAYLAND_SOCKET",
                            help="compare early status off/on in one package on a dedicated WSLg display (diagnostic, not qualification)")
    wslg_modes.add_argument("--startup-budget", choices=("xvfb", "main-wslg"),
                            help="compare complete startup frames; main-wslg opens visible windows")
    parser.add_argument("--confirm-root", type=Path, help="independent startup-budget run for confirmation")
    parser.add_argument("--diagnose-startup", action="store_true", help="trace Git and compare first-row DOM observations")
    parser.add_argument("--performance-diff-settled-entry", action="store_true",
                        help="Use the separate settled Changed Files control in both diff cohorts")
    parser.add_argument("--compare-graphics-compatibility", action="store_true",
                        help="Use one pinned package; change only WEBKIT_DISABLE_COMPOSITING_MODE for the candidate")
    parser.add_argument("--candidate-first", action="store_true", help="reverse the default ABBA run order")
    parser.add_argument("--headless-display-size", metavar="WIDTHxHEIGHT", help="use the same private display size for all attempts")
    parser.add_argument("--performance-largest-first", action="store_true", help="measure the 100,000-commit fixture before warm-up")
    parser.add_argument("--performance-dirty-files", metavar="COUNT", type=int,
                        help="use the same 2–1000 dirty paths in each fixture in both cohorts")
    args = parser.parse_args()
    if args.performance_dirty_files is not None and not 2 <= args.performance_dirty_files <= 1000:
        parser.error("--performance-dirty-files requires 2–1000")
    if args.confirm_root and not args.startup_budget:
        parser.error("--confirm-root requires --startup-budget")
    if args.startup_budget:
        args.startup_only = True
        if args.compare_graphics_compatibility or args.headless_display_size:
            parser.error("startup budgets require default graphics and viewport")
        if args.samples_per_variant not in (3, 10) and not (
                30 <= args.samples_per_variant <= 100 and args.samples_per_variant % 2 == 0):
            parser.error("startup budgets require 3, 10 or an even 30–100 samples per variant")
        if args.startup_budget == "main-wslg" and (
                "microsoft" not in platform.release().casefold() or not os.environ.get("WAYLAND_DISPLAY")):
            parser.error("main-wslg requires the WSLg Wayland session")
    elif not 2 <= args.samples_per_variant <= 100 or args.samples_per_variant % 2:
        parser.error("--samples-per-variant must be even and between 2 and 100")
    wslg_socket = args.qualify_early_status_wslg or args.compare_early_status_wslg
    same_package = args.baseline_sha256 == args.candidate_sha256
    if wslg_socket:
        mode = "--qualify-early-status-wslg" if args.qualify_early_status_wslg else "--compare-early-status-wslg"
        if args.samples_per_variant < 30:
            parser.error(f"{mode} requires at least 30 samples per variant")
        if args.headless_display_size or args.compare_graphics_compatibility:
            parser.error(f"{mode} cannot be combined with headless or graphics comparison options")
        if same_package and args.qualify_early_status_wslg:
            parser.error(f"{mode} requires distinct package checksums")
        if args.qualify_early_status_wslg and (args.performance_largest_first or args.performance_dirty_files != 1000):
            parser.error(f"{mode} requires --performance-dirty-files 1000 and the default 20k then 100k order")
        if not same_package and args.compare_early_status_wslg:
            parser.error(f"{mode} requires the same package checksum in both cohorts")
        args.startup_only = True
    if args.startup_only:
        if args.performance_interactions or args.suite != "large-repo-performance":
            parser.error("--startup-only requires large-repo-performance without interactions")
        args.performance_cold_process = args.diagnose_startup = True
    diff = args.suite == "large-diff-performance"
    if args.commit_preview_additions and args.suite != "commit-preview-performance":
        parser.error("--commit-preview-additions requires commit-preview-performance")
    if args.suite != "large-repo-performance" and (args.performance_cold_process or args.performance_interactions or args.diagnose_startup or args.performance_largest_first or args.performance_dirty_files is not None):
        parser.error("startup and dirty-file options require large-repo-performance")
    if not diff and args.performance_diff_settled_entry:
        parser.error("--performance-diff-settled-entry requires large-diff-performance")
    archives = {
        "baseline": (args.baseline_package.resolve(), args.baseline_sha256),
        "candidate": (args.candidate_package.resolve(), args.candidate_sha256),
    }
    if args.compare_graphics_compatibility and args.baseline_sha256 != args.candidate_sha256:
        parser.error("--compare-graphics-compatibility requires the same pinned package in both cohorts")
    # Equal digests are useful: compare the same package to estimate host noise.
    for path, _ in archives.values():
        if not path.is_file() or path.suffix != ".deb":
            parser.error(f"not a Debian archive: {path}")
    shared_options = [
        flag for flag, enabled in (
            ("--performance-diff-first-input", diff),
            ("--commit-preview-additions", args.commit_preview_additions),
            ("--performance-diff-settled-entry", args.performance_diff_settled_entry),
            ("--performance-interactions", args.performance_interactions),
            ("--performance-cold-process", args.performance_cold_process),
            ("--startup-only", args.startup_only),
            ("--diagnose-startup", args.diagnose_startup),
            ("--performance-largest-first", args.performance_largest_first),
        ) if enabled
    ]
    if args.performance_dirty_files is not None:
        shared_options.extend(("--performance-dirty-files", str(args.performance_dirty_files)))
    if args.headless_display_size:
        shared_options.extend(("--headless-display-size", args.headless_display_size))
    root = args.output.resolve()
    reports = {side: [] for side in archives}
    try:
        wslg = wslg_environment(wslg_socket) if wslg_socket else None
        root.mkdir(parents=True, exist_ok=False)
        outer, inner = ("candidate", "baseline") if args.candidate_first else ("baseline", "candidate")
        order = ((outer, inner, inner, outer) * ((args.samples_per_variant + 1) // 2))[:2 * args.samples_per_variant]
        for index, side in enumerate(order, 1):
            package, digest = archives[side]
            directory = root / f"{index:02d}-{side}"
            directory.mkdir()
            log = directory / "run.log"
            print(f"{index}/{len(order)}: {side} ({log})", file=sys.stderr, flush=True)
            launch = {}
            if args.compare_graphics_compatibility:
                env = dict(os.environ)
                env.pop("WEBKIT_DISABLE_COMPOSITING_MODE", None)
                if side == "candidate":
                    env["WEBKIT_DISABLE_COMPOSITING_MODE"] = "1"
                launch["env"] = env
            if args.startup_budget == "main-wslg":
                launch["env"] = dict(os.environ, GDK_BACKEND="wayland")
                runner = [sys.executable, str(ROOT / "tools/native_acceptance.py"), "--suite", args.suite]
            elif wslg:
                env = dict(wslg)
                if args.compare_early_status_wslg and side == "baseline":
                    env.pop("GIT_KHRONOS_EXPERIMENT_EARLY_STATUS", None)
                launch["env"] = env
                runner = [sys.executable, str(ROOT / "tools/native_acceptance.py"), "--suite", args.suite]
            else:
                runner = ["pnpm", "nx", "run", f"desktop:native-{args.suite}", "--output-style=static", "--"]
            with log.open("x") as stream:
                try:
                    subprocess.run([
                        *runner,
                        "--package", str(package), "--expect-package-sha256", digest, "--output", str(directory),
                        *shared_options,
                    ], cwd=ROOT, stdout=stream, stderr=subprocess.STDOUT, check=True, **launch)
                except subprocess.CalledProcessError as error:
                    raise ValueError(f"{side} run {index} exited {error.returncode}; see {log}") from error
            found = list(directory.glob(f"{args.suite}-*/report.json"))
            if len(found) != 1:
                raise ValueError(f"expected exactly one performance receipt under {directory}")
            reports[side].append(str(found[0]))
        command = [
            sys.executable, str(ROOT / "tools/compare-native-performance.py"),
            *(["--large-diff"] if diff else []),
            *(["--interaction-suite", args.suite] if args.suite not in ("large-repo-performance", "large-diff-performance") else []),
            *(["--compare-graphics-compatibility"] if args.compare_graphics_compatibility else []),
            *(["--qualify-early-status-wslg"] if args.qualify_early_status_wslg else []),
            *(["--compare-early-status-wslg"] if args.compare_early_status_wslg else []),
            *(["--startup-budget"] if args.startup_budget else []),
            *(["--confirm-root", str(args.confirm_root)] if args.confirm_root else []),
            "--baseline", *reports["baseline"], "--candidate", *reports["candidate"],
        ]
        comparison = root / "comparison.json"
        try:
            result = subprocess.check_output(command, text=True)
        except subprocess.CalledProcessError as error:
            if args.startup_budget and error.returncode in (3, 4):
                comparison.write_text(error.output, encoding="utf-8")
                reason = "confirmed regression" if error.returncode == 3 else "review required"
                parser.exit(error.returncode, f"Startup budget: {reason}; see {comparison}\n")
            raise
        comparison.write_text(result, encoding="utf-8")
        print(json.dumps({"comparison": str(comparison), "receipts": reports}, indent=2))
        if args.qualify_early_status_wslg and json.loads(result)["qualification"]["passed"] is not True:
            parser.exit(3, f"WSLg startup p95 gates not met; see {comparison}\n")
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"Cannot complete comparison: {error}\n")


if __name__ == "__main__":
    main()
