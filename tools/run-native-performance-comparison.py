#!/usr/bin/env python3
"""Run interleaved packaged performance tests and keep all receipts."""
import argparse
import json
from pathlib import Path
import re
import subprocess
import sys


ROOT = Path(__file__).resolve().parent.parent


def sha256(value):
    if not re.fullmatch(r"[a-f0-9]{64}", value):
        raise argparse.ArgumentTypeError("expected a lowercase SHA-256 digest")
    return value


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--baseline-package", type=Path, required=True)
    parser.add_argument("--baseline-sha256", type=sha256, required=True)
    parser.add_argument("--candidate-package", type=Path, required=True)
    parser.add_argument("--candidate-sha256", type=sha256, required=True)
    parser.add_argument("--output", type=Path, required=True, help="new directory for logs and receipts")
    parser.add_argument("--diagnose-startup", action="store_true", help="trace Git and compare first-row DOM observations")
    parser.add_argument("--candidate-first", action="store_true", help="reverse the default ABBA run order")
    parser.add_argument("--headless-display-size", metavar="WIDTHxHEIGHT", help="use the same private display size for all attempts")
    parser.add_argument("--performance-largest-first", action="store_true", help="measure the 100,000-commit fixture before warm-up")
    parser.add_argument("--performance-dirty-files", metavar="COUNT", type=int,
                        help="use the same 2–1000 dirty paths in each fixture in both cohorts")
    args = parser.parse_args()
    if args.performance_dirty_files is not None and not 2 <= args.performance_dirty_files <= 1000:
        parser.error("--performance-dirty-files requires 2–1000")
    archives = {
        "baseline": (args.baseline_package.resolve(), args.baseline_sha256),
        "candidate": (args.candidate_package.resolve(), args.candidate_sha256),
    }
    # Equal digests are useful: compare the same package to estimate host noise.
    for path, _ in archives.values():
        if not path.is_file() or path.suffix != ".deb":
            parser.error(f"not a Debian archive: {path}")
    root = args.output.resolve()
    reports = {side: [] for side in archives}
    try:
        root.mkdir(parents=True, exist_ok=False)
        outer, inner = ("candidate", "baseline") if args.candidate_first else ("baseline", "candidate")
        for index, side in enumerate((outer, inner, inner, outer), 1):
            package, digest = archives[side]
            directory = root / f"{index:02d}-{side}"
            directory.mkdir()
            log = directory / "run.log"
            print(f"{index}/4: {side} ({log})", file=sys.stderr, flush=True)
            with log.open("x") as stream:
                try:
                    subprocess.run([
                        "pnpm", "nx", "run", "desktop:native-large-repo-performance", "--output-style=static", "--",
                        "--package", str(package), "--expect-package-sha256", digest, "--output", str(directory),
                        *(["--diagnose-startup"] if args.diagnose_startup else []),
                        *(["--performance-largest-first"] if args.performance_largest_first else []),
                        *(["--performance-dirty-files", str(args.performance_dirty_files)]
                          if args.performance_dirty_files is not None else []),
                        *(["--headless-display-size", args.headless_display_size] if args.headless_display_size else []),
                    ], cwd=ROOT, stdout=stream, stderr=subprocess.STDOUT, check=True)
                except subprocess.CalledProcessError as error:
                    raise ValueError(f"{side} run {index} exited {error.returncode}; see {log}") from error
            found = list(directory.glob("large-repo-performance-*/report.json"))
            if len(found) != 1:
                raise ValueError(f"expected exactly one performance receipt under {directory}")
            reports[side].append(str(found[0]))
        result = subprocess.check_output([
            sys.executable, str(ROOT / "tools/compare-native-performance.py"),
            "--baseline", *reports["baseline"], "--candidate", *reports["candidate"],
        ], text=True)
        comparison = root / "comparison.json"
        comparison.write_text(result, encoding="utf-8")
        print(json.dumps({"comparison": str(comparison), "receipts": reports}, indent=2))
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"Cannot complete comparison: {error}\n")


if __name__ == "__main__":
    main()
