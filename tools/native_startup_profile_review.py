"""Review a retained 100k WSLg profile without running or attaching to the app."""

import argparse
from dataclasses import dataclass
import json
import math
from pathlib import Path
import re
import statistics


PERF_SAMPLE = re.compile(r"^WebKitWebProces\s+(\d+)\s+(\d+\.\d+):\s+\d+\s+cpu-clock:u:\s*$")
STACK_FRAME = re.compile(r"^\s*[0-9a-f]+ .+ \(.+\)\s*$", re.I)
BUILD_ID = re.compile(r"^([0-9a-f]+)\s+(.*/libwebkit2gtk-4\.1\.so\.[\d.]+)$")


@dataclass(frozen=True)
class Sample:
    tid: int
    mono_ms: float
    stack: tuple[str, ...]


def perf_samples(profile):
    """Parse the default output of `perf script --no-inline --ns`."""
    result = []
    for block in re.split(r"\n[ \t]*\n", profile):
        lines = block.splitlines()
        if not lines or not (header := PERF_SAMPLE.fullmatch(lines[0])):
            continue
        tid, stamp = header.groups()
        result.append(Sample(int(tid), float(stamp) * 1000,
                             tuple(line for line in lines[1:] if STACK_FRAME.fullmatch(line))))
    if not result or len({s.tid for s in result}) != 1:
        raise ValueError("Expected cpu-clock samples from exactly one WebKit thread")
    return result


def numeric(value):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise ValueError("Expected a finite startup timestamp")
    return value


def app_pid(row):
    pid = row["appPid"]
    if type(pid) is not int or pid <= 0:
        raise ValueError("Invalid app PID in startup receipt")
    return pid


def report_windows(report, package_sha):
    if not re.fullmatch(r"[0-9a-f]{64}", package_sha) or report["packageSha256"] != package_sha:
        raise ValueError("Unexpected package SHA-256")
    if report["passed"] is not True or report["installedExecutable"] is not False:
        raise ValueError("Expected a passing extracted-package diagnostic receipt")
    rows = [r for r in report["startupMilestones"] if r["commits"] == 100000]
    if len(rows) != 1 or rows[0]["backend"] != "GdkWaylandDisplay":
        raise ValueError("Expected one 100k Wayland restore")
    row = rows[0]
    app_pid(row)
    renderer = row["renderer"]
    ipc = row["statusIpcTimings"]
    if renderer["firstFileRowPresentAtInstall"] is not False:
        raise ValueError("The first file DOM was not observed")
    origin = numeric(renderer["timeOrigin"])
    ready = numeric(ipc["nativeReadyOnRendererClockMs"])
    continuation = ready + numeric(ipc["nativeReadyToRendererMs"])
    dom, frame = (numeric(renderer[k]) for k in ("firstFileRowDomMs", "firstFileRowAnimationFrameMs"))
    if not 0 <= ready <= continuation <= dom <= frame:
        raise ValueError("Incomplete or out-of-order startup phases")
    return row, origin, {
        "nativeReadyToRendererContinuation": (ready, continuation),
        "rendererContinuationToFileDom": (continuation, dom),
        "fileDomToFirstFileFrameCallback": (dom, frame),
    }


def classify(report, package_sha):
    row, _, windows = report_windows(report, package_sha)
    elapsed = {key: end - start for key, (start, end) in windows.items()}
    stall = [key for key, ms in elapsed.items() if ms >= 1000]
    return {
        "packageSha256": package_sha, "appPid": row["appPid"],
        "diagnosticOnly": True, "durationMs": {key: round(ms, 3) for key, ms in elapsed.items()},
        "slowIntervals": stall, "inspectThisProfile": bool(stall),
    }


def review(report, cpu, profile, build_ids, package_sha, webkit_id, attach=None):
    row, origin, windows = report_windows(report, package_sha)
    ready = windows["nativeReadyToRendererContinuation"][0]
    if not re.fullmatch(r"[0-9a-f]{40}", webkit_id):
        raise ValueError("Expected an exact WebKit build ID")
    ids = {m[1] for line in build_ids.splitlines() if (m := BUILD_ID.fullmatch(line))}
    if ids != {webkit_id}:
        raise ValueError("WebKit build ID does not match the retained profile")
    pid = app_pid(row)
    if cpu["rootPid"] != pid or cpu["error"] or len(cpu["samples"]) < 2:
        raise ValueError("CPU probe does not belong to this restore")

    samples = perf_samples(profile)
    tid = samples[0].tid
    observations = []
    offsets = []
    for point in cpu["samples"]:
        mono_ms, epoch_ms = numeric(point["monotonicNs"]) / 1e6, numeric(point["epochMs"])
        offsets.append(mono_ms - (epoch_ms - origin))
        for task in point["tasks"]:
            if tid == task["pid"] == task["tid"] and task["comm"] == "WebKitWebProces":
                observations.append((mono_ms, task["startTicks"], task.get("runtimeNs")))
    identities = {t[1] for t in observations}
    if len(observations) < 2 or len(identities) != 1:
        raise ValueError("Perf thread is not one stable, owned WebKit main thread")
    offset = statistics.median(offsets)
    spread = max(offsets) - min(offsets)
    if spread > 5 or any(a[0] >= b[0] for a, b in zip(observations, observations[1:])):
        raise ValueError("Cannot align monotonic and renderer clocks")
    runtimes = [numeric(v[2]) for v in observations if v[2] is not None]
    if any(b < a for a, b in zip(runtimes, runtimes[1:])):
        raise ValueError("WebKit runtime counter moved backwards")

    cutoff = math.inf
    if attach is not None:
        thread = attach["thread"]
        if thread["pid"] != tid or thread["tid"] != tid or thread["startTicks"] not in identities:
            raise ValueError("Debugger attachment names a different thread")
        cutoff = numeric(attach["gdbRequestedMonotonicNs"]) / 1e6
        if (abs(numeric(attach["nativeReadyEpochMs"]) - (origin + ready)) >= 1
                or abs(cutoff - offset - (numeric(attach["gdbRequestedEpochMs"]) - origin)) > 5
                or cutoff < ready + offset):
            raise ValueError("Debugger attachment does not belong to this readiness interval")

    def interval(start, end):
        left = start + offset
        right = min(end + offset, cutoff)
        selected = [s for s in samples if left <= s.mono_ms < right]
        counters = [(stamp, runtime) for stamp, _, runtime in observations
                    if runtime is not None and left <= stamp < right]
        if len(counters) > 1:
            covered = counters[-1][0] - counters[0][0]
            elapsed_cpu = (counters[-1][1] - counters[0][1]) / 1e6
            counter_delta = {"durationMs": round(covered, 3), "cpuMs": round(elapsed_cpu, 3)}
        else:
            counter_delta = None
        return {
            "durationMs": round(end - start, 3),
            "preDebuggerSamples": len(selected),
            "preDebuggerStacks": sum(bool(s.stack) for s in selected),
            "preDebuggerCssFilterStacks": sum(any("CSSFilterRenderer::apply" in f for f in s.stack)
                                             for s in selected),
            "preDebuggerCpuObserved": counter_delta,
        }

    return {
        "packageSha256": package_sha,
        "webkitBuildId": webkit_id,
        "appPid": pid,
        "webKitThread": tid,
        "clockSpreadMs": round(spread, 3),
        "debuggerRequested": attach is not None,
        "diagnosticOnly": True,
        "intervals": {key: interval(*bounds) for key, bounds in windows.items()},
    }


def json_file(path):
    return json.loads(path.read_bytes())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--report", type=Path, required=True)
    parser.add_argument("--classify-only", action="store_true", help="identify slow phases without reading a profile")
    parser.add_argument("--symbols", type=Path, help="perf script --no-inline --ns output")
    parser.add_argument("--buildids", type=Path, help="perf buildid-list output for the same profile")
    parser.add_argument("--expect-package-sha256", required=True)
    parser.add_argument("--expect-webkit-build-id")
    parser.add_argument("--attach", type=Path, help="debugger request sidecar, if not beside the report directory")
    args = parser.parse_args()
    if not args.classify_only and not all((args.symbols, args.buildids, args.expect_webkit_build_id)):
        parser.error("profile review requires --symbols, --buildids and --expect-webkit-build-id")
    try:
        report = json_file(args.report)
        if args.classify_only:
            print(json.dumps(classify(report, args.expect_package_sha256), indent=2))
            return
        row, _, _ = report_windows(report, args.expect_package_sha256)
        cpu_name = row["startupProcessCpu"]["file"]
        if cpu_name != "startup-process-cpu-100000.json":
            raise ValueError("Unexpected 100k CPU probe filename")
        pid = app_pid(row)
        sidecar = args.report.parent.parent / f"renderer-{pid}.attach.json"
        attach_path = args.attach if args.attach is not None else sidecar
        debugger_log = sidecar.with_name(f"renderer-{pid}.gdb.log")
        if not attach_path.exists() and (args.attach is not None or debugger_log.exists()):
            raise ValueError("Debugger metadata is missing")
        result = review(report, json_file(args.report.with_name(cpu_name)), args.symbols.read_text(),
                        args.buildids.read_text(), args.expect_package_sha256, args.expect_webkit_build_id,
                        json_file(attach_path) if attach_path.exists() else None)
    except (OSError, KeyError, TypeError, ValueError) as error:
        parser.exit(2, f"{error}\n")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
