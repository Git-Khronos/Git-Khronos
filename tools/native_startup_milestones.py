"""Align GTK map and renderer observation clocks for a pinned, owned cold restore."""
import re
import shlex
import subprocess
from pathlib import Path


def install_window_probe(root, env, *, diagnose_cpu=False, diagnose_assets=False):
    module = root / "startup-window-probe.so"
    flags = subprocess.check_output(["pkg-config", "--cflags", "--libs", "gtk+-3.0"], text=True)
    defines = ["-DGK_MAP_CPU"] if diagnose_cpu else []
    if diagnose_assets:
        defines.append("-DGK_MAP_ASSETS")
    subprocess.run(["cc", *defines, "-shared", "-fPIC", "-Wall", "-Wextra", "-Werror",
                    str(Path(__file__).with_name("native_startup_window_probe.c")), "-o", str(module),
                    *shlex.split(flags)], check=True)
    env["GTK_MODULES"] = ":".join(filter(None, [env.get("GTK_MODULES"), str(module)]))


def restore_inventory(report):
    """Use emitted asset names, not source attribution or chunk size guesses."""
    assets = [*report["assets"], *report["workspaceStartup"]["additionalAssets"],
              *report["savedRestore"]["additionalAssets"]]
    paths = {asset["path"] for asset in assets}
    if not paths or len(paths) != len(assets) or sum(a["bytes"] for a in assets) != report["savedRestore"]["totalBytes"]:
        raise ValueError("Invalid saved restore inventory")
    return paths


def check_graph_frames(observation, pid):
    # Saved-restore fixture at the two qualification sizes. Other display
    # sizes still require distinct commits and the current working tree.
    width, height, scale = observation["graphFrameViewport"]
    viewport = (width, height, round(scale, 3))  # WebKit reports 1.3 as 1.29999995…
    minimum = {(1632, 918, 1): 32, (1920, 1187, 1.3): 40}.get(viewport, 1)
    for key in ("graphViewportFrameRows", "graphFrameRows"):
        rows = observation.get(key)
        if (not rows or rows["commits"] < minimum or rows["distinct"] != rows["commits"]
                or rows["placeholders"] or rows["current"] != 1):
            raise ValueError(f"Incomplete {key} for restored PID {pid} at {viewport}: "
                             f"expected at least {minimum} distinct commits, no placeholders "
                             f"and one current worktree button; observed {rows}")


def milestones(phases, driver_log, *, expected_assets=None):
    pid = phases["restoredPid"]
    log = driver_log.read_text()
    matches = re.findall(rf"^GK_STARTUP_MAP {pid} (\d+) (\d+) (\w+)$", log, re.M)
    if len(matches) != 1:
        raise ValueError(f"Expected one mapped GTK application window for restored PID {pid}")
    mono, epoch, backend = matches[0]
    mapped = int(mono) / 1000 - phases["launchStartedMonotonic"] * 1000
    observation = phases["rendererGraphObservation"]
    # GTK sampled realtime and monotonic together. DOMHighResTimeStamp values
    # are relative to navigation, not process launch.
    navigation = mapped + (observation["timeOrigin"] - int(epoch) / 1000)
    if mapped < 0:
        raise ValueError("GTK map timestamp precedes process launch request")
    result = {"appPid": pid, "backend": backend, "windowMappedMs": mapped}
    if "startupProcessCpu" in phases:
        samples = re.findall(rf"^GK_STARTUP_CPU {pid} (.*)$", log, re.M)
        if len(samples) != 1 or not re.fullmatch(r"\d+ \d+ \d+", samples[0]):
            raise ValueError(f"Expected one GTK main thread CPU record for restored PID {pid}")
        init, cpu_init, cpu_map = map(int, samples[0].split())
        init_ms = init / 1000 - phases["launchStartedMonotonic"] * 1000
        if not 0 <= init_ms <= mapped or cpu_init > cpu_map:
            raise ValueError("GTK main thread measurements out of order")
        result["gtkModuleInitMs"] = init_ms
        result["mainThreadCpuAtGtkModuleInitMs"] = cpu_init / 1000
        result["mainThreadCpuAtMapMs"] = cpu_map / 1000
    for key, phase in [("graph", "firstGraphFrameMs"), ("firstFileRow", "firstFileFrameMs")]:
        stamp = observation.get(key + "AnimationFrameMs")
        if observation.get(key + "PresentAtInstall") or stamp is None:
            raise ValueError(f"First {key} frame was not observed for restored PID {pid}")
        result[phase] = navigation + stamp
    check_graph_frames(observation, pid)
    if expected_assets is not None:
        starts = re.findall(rf"^GK_STARTUP_ASSET {pid} (\d+) ([\w.-]+)$", log, re.M)
        if not starts or len(starts) >= 256:
            raise ValueError(f"Missing or incomplete asset trace for restored PID {pid}")
        requests = {}
        for stamp, name in starts:
            elapsed = int(stamp) / 1000 - phases["launchStartedMonotonic"] * 1000
            if 0 <= elapsed <= result["firstFileFrameMs"]:
                requests.setdefault(name, elapsed)
        missing = sorted(expected_assets - requests.keys())
        extra = sorted(requests.keys() - expected_assets)
        if missing or extra:
            raise ValueError(f"Saved restore asset mismatch for PID {pid}: missing={missing}, unexpected={extra}")
        result["assetRequestStartMs"] = requests
    result["renderer"] = observation
    status_ipc = status_ipc_timings(observation, log)
    if status_ipc is not None:
        result["statusIpcTimings"] = status_ipc
    open_ipc = repository_open_ipc_timings(observation, log, pid)
    if open_ipc is not None:
        result["repositoryOpenIpcTimings"] = open_ipc
    if phases.get("rendererDomCosts"):
        result["rendererDispatchWindows"] = dispatch_windows(observation, phases["rendererDomCosts"], status_ipc)
    return result


def status_ipc_timings(observation, log):
    """Split one unambiguous status request using matching native and renderer clocks."""
    origin = observation["timeOrigin"]
    names = ("status-ipc-dispatch", "status-ipc-ready")
    bounds = [(mark["phase"], mark["ms"]) for mark in observation.get("marks", []) if mark["phase"] in names]
    if [phase for phase, _ in bounds] != list(names):
        return None
    (_, dispatch), (_, ready) = bounds
    events = []
    for phase, stamp in re.findall(r"^gk:startup:native-status (command-start|command-ready) (\d+)$", log, re.M):
        relative = int(stamp) / 1000 - origin
        if dispatch <= relative <= ready:
            events.append((phase, relative))
    if [phase for phase, _ in events] != ["command-start", "command-ready"]:
        return None
    (_, native_start), (_, native_ready) = events
    if native_start > native_ready:
        return None
    return {
        "nativeReadyOnRendererClockMs": native_ready,
        "dispatchToNativeMs": native_start - dispatch,
        "nativeCommandMs": native_ready - native_start,
        "nativeReadyToRendererMs": ready - native_ready,
    }


def repository_open_ipc_timings(observation, log, pid):
    """Split one successful open using the restored process's native markers."""
    names = ("repository-open-start", "repository-open-ready")
    bounds = [(mark["phase"], mark["ms"]) for mark in observation.get("marks", []) if mark["phase"] in names]
    if [phase for phase, _ in bounds] != list(names):
        return None
    (_, dispatch), (_, ready) = bounds
    if dispatch > ready:
        return None
    origin = observation["timeOrigin"]
    # WebKit's renderer marks can be quantized. Permit a small discrepancy
    # at either outer edge without changing the exact native intervals.
    clock_edge_tolerance_ms = 2
    expected = ("command-start", "worker-start", "worker-ready", "command-ready")
    before, events = [], []
    for phase, stamp, marker_pid in re.findall(
        r"^gk:startup:native-open (command-start|worker-start|worker-ready|command-ready) (\d+) (\d+)$",
        log, re.M,
    ):
        if marker_pid != str(pid):
            continue
        relative = int(stamp) / 1000 - origin
        if relative < dispatch - clock_edge_tolerance_ms:
            before.append(phase)
        elif relative <= ready + clock_edge_tolerance_ms:
            events.append((phase, relative))
    # An unfinished earlier open from the same process could have supplied
    # one of these events. Do not assign markers to concurrent requests.
    if tuple(before) != expected * (len(before) // len(expected)):
        return None
    if tuple(phase for phase, _ in events) != expected:
        return None
    native_start, worker_start, worker_ready, native_ready = (stamp for _, stamp in events)
    if not native_start <= worker_start <= worker_ready <= native_ready:
        return None
    dispatch_to_native = native_start - dispatch
    native_ready_to_renderer = ready - native_ready
    return {
        "nativeStartOnRendererClockMs": native_start,
        "nativeReadyOnRendererClockMs": native_ready,
        "dispatchToNativeMs": max(0, dispatch_to_native),
        "nativeCommandMs": native_ready - native_start,
        "nativeWorkerQueueMs": worker_start - native_start,
        "nativeWorkerMs": worker_ready - worker_start,
        "nativeJoinToReadyMs": native_ready - worker_ready,
        "nativeReadyToRendererMs": max(0, native_ready_to_renderer),
        "clockEdgeAdjustmentMs": max(0, -dispatch_to_native) + max(0, -native_ready_to_renderer),
    }


def dispatch_windows(observation, costs, status_ipc=None):
    """Correlate optional diagnostic measurements on the renderer's own clock.

    Union overlaps separately per source: nested geometry reads must not double
    count, and a geometry read may itself occur inside a long timer gap.
    The metrics describe recorded overlap (bounded samples), not JS/CPU time.
    """
    ticks = costs.get("timerDispatch")
    if not ticks:
        return {}

    def overlap(start, end, intervals):
        covered, cursor = 0, start
        for left, right in sorted(intervals):
            if left >= end:
                break
            left, right = max(cursor, left), min(end, right)
            if right > left:
                covered += right - left
                cursor = right
        return covered

    # Marks may be missing, e.g. if another status read wins the race.
    marks = {entry["phase"]: entry["ms"] for entry in observation["marks"]}
    dom = None if observation["graphPresentAtInstall"] else observation.get("graphDomMs")
    frame = None if dom is None else observation.get("graphAnimationFrameMs")
    windows = {
        "activationToGraphDom": (marks.get("repository-active"), dom),
        "graphDomToFrameCallback": (dom, frame),
        "graphFrameCallbackToStatusDispatch": (frame, marks.get("status-ipc-dispatch")),
        "statusDispatchToReply": (marks.get("status-ipc-dispatch"), marks.get("status-ipc-ready")),
    }
    if status_ipc is not None:
        windows["nativeStatusReadyToRenderer"] = (
            status_ipc["nativeReadyOnRendererClockMs"], marks.get("status-ipc-ready")
        )
    gaps = [(row["start"], row["end"]) for row in ticks["gaps"]]
    reads = [(row["started"], row["started"] + row["elapsed"]) for row in costs["slow"]]
    results = {}
    for name, (start, end) in windows.items():
        # No zero-duration conclusion for missing or reversed phases. Do not
        # attribute a window when a probe was installed late or removed early.
        if start is None or end is None or not costs["installedMs"] <= start <= end <= costs["recordedMs"]:
            continue
        row = {"elapsedMs": end - start, "recordedSlowReadOverlapMs": overlap(start, end, reads)}
        if end <= ticks["lastTickMs"]:
            row["recordedLongTimerGapOverlapMs"] = overlap(start, end, gaps)
        results[name] = row
    return results
