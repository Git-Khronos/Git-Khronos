"""Align GTK map and renderer observation clocks for a pinned, owned cold restore."""
import re
import shlex
import subprocess
from pathlib import Path


def install_window_probe(root, env):
    module = root / "startup-window-probe.so"
    flags = subprocess.check_output(["pkg-config", "--cflags", "--libs", "gtk+-3.0"], text=True)
    subprocess.run(["cc", "-shared", "-fPIC", "-Wall", "-Wextra", "-Werror",
                    str(Path(__file__).with_name("native_startup_window_probe.c")), "-o", str(module),
                    *shlex.split(flags)], check=True)
    env["GTK_MODULES"] = ":".join(filter(None, [env.get("GTK_MODULES"), str(module)]))


def milestones(phases, driver_log):
    pid = phases["restoredPid"]
    matches = re.findall(rf"^GK_STARTUP_MAP {pid} (\d+) (\d+) (\w+)$", driver_log.read_text(), re.M)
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
    for key, phase in [("graph", "firstGraphFrameMs"), ("firstFileRow", "firstFileFrameMs")]:
        stamp = observation.get(key + "AnimationFrameMs")
        if observation.get(key + "PresentAtInstall") or stamp is None:
            raise ValueError(f"First {key} frame was not observed for restored PID {pid}")
        result[phase] = navigation + stamp
    result["renderer"] = observation
    if phases.get("rendererDomCosts"):
        result["rendererDispatchWindows"] = dispatch_windows(observation, phases["rendererDomCosts"])
    return result


def dispatch_windows(observation, costs):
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
