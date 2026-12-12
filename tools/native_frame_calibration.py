"""Opt-in calibration of Xvfb-visible pixels, not WSLg or physical presentation."""
import csv
import hashlib
import json
import math
import os
from pathlib import Path
import re
import select
import shlex
import subprocess
import time
from statistics import median

TRANSITIONS = 12
FRAMES = TRANSITIONS * 8 + 5
ORDER = ("control", "observe", "observe", "control") * 3
CLOCK_ALLOWANCE_NS = 1_000_000  # Explicit allowance for renderer timer granularity.
MS = 1_000_000

MARKER = """
const marker = document.createElement('div');
marker.id = 'owned-presentation-calibration';
marker.setAttribute('aria-hidden', 'true');
marker.style.cssText = 'position:fixed;top:80px;left:80px;display:flex;z-index:2147483647;pointer-events:none';
for (const color of ['cyan', 'black', 'white']) {
  const cell = document.createElement('div');
  cell.style.cssText = 'width:32px;height:24px;background:' + color;
  marker.append(cell);
}
document.body.append(marker);
return [devicePixelRatio, ...[innerWidth, innerHeight], navigator.userAgent];
"""

TRIAL = """
const done = arguments[arguments.length - 1];
const limit = arguments[0], count = arguments[1], frames = [], transitions = [];
const marker = document.getElementById('owned-presentation-calibration');
let state = 0;
function sample(stamp) {
  const now = performance.now();
  frames.push({stamp, now});
  if (frames.length % 8 === 0 && transitions.length < count) {
    state ^= 1;
    marker.children[1].style.background = state ? 'white' : 'black';
    marker.children[2].style.background = state ? 'black' : 'white';
    transitions.push({state, now, styled: performance.now(), stamp});
  }
  if (frames.length < limit) requestAnimationFrame(sample);
  else done({frames, transitions, visibility: document.visibilityState});
}
requestAnimationFrame(sample);
"""


def p95(values):
    ordered = sorted(values)
    if not ordered:
        raise ValueError("no measurements")
    return ordered[math.ceil(.95 * len(ordered)) - 1]


def clock_samples(driver):
    samples = []
    for _ in range(8):
        before = time.monotonic_ns()
        browser = driver.script("return performance.now()")
        after = time.monotonic_ns()
        samples.append([before, browser, after])
    return samples


def align_clock(samples, allowance=CLOCK_ALLOWANCE_NS):
    low = max(send - round(browser * MS) - allowance for send, browser, _ in samples)
    high = min(recv - round(browser * MS) + allowance for _, browser, recv in samples)
    if low > high:
        raise ValueError("clock probe intervals have no intersection")
    return low, high


def pixel_transitions(samples):
    if not samples or samples[0]["state"] != 0:
        raise ValueError("the first owned pixel sample was not the reset marker")
    if any(row["state"] not in (0, 1) or row["end_ns"] < row["begin_ns"] for row in samples):
        raise ValueError("marker was unreadable or a probe timestamp ran backwards")
    edges = []
    for prev, current in zip(samples, samples[1:]):
        if current["begin_ns"] < prev["end_ns"]:
            raise ValueError("readback samples are not serial")
        if prev["state"] != current["state"]:
            # The X server read occurs somewhere inside a request/response.
            # Use the start of the last old request and end of the first new
            # one, rather than assuming either read happened at its midpoint.
            edges.append({
                "state": current["state"], "earliestNs": prev["begin_ns"],
                "latestNs": current["end_ns"],
            })
    return edges


def match_edges(harness, samples, offset):
    expected = harness["transitions"]
    actual = pixel_transitions(samples)
    if len(actual) != TRANSITIONS or len(expected) != TRANSITIONS:
        raise ValueError(f"unmatched marker transitions: {len(expected)} callbacks, {len(actual)} pixels")
    result = []
    for i, (recorded, observed) in enumerate(zip(expected, actual, strict=True)):
        if observed["state"] != recorded["state"]:
            raise ValueError("pixel sequence did not follow the callback sequence")
        earliest, latest = observed["earliestNs"], observed["latestNs"]
        callback_low = round(recorded["now"] * MS) + offset[0] - CLOCK_ALLOWANCE_NS
        callback_high = round(recorded["now"] * MS) + offset[1] + CLOCK_ALLOWANCE_NS
        until = (latest - callback_low) / MS
        if until < 0:
            raise ValueError("marker readback predates its causal callback even after clock allowance")
        if i + 1 < len(expected):
            next_high = round(expected[i + 1]["now"] * MS) + offset[1] + CLOCK_ALLOWANCE_NS
            if earliest > next_high:
                raise ValueError("a transition could not be matched before the next callback")
        result.append({
            **observed, "bracketMs": (latest - earliest) / MS,
            "callbackToPixelMinMs": (earliest - callback_high) / MS,
            "callbackToPixelMaxMs": until,
        })
    return result


def proc_ticks(pid):
    fields = Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()
    return int(fields[11]) + int(fields[12])


def unix_listener_inodes(name):
    expected = f"/tmp/.X11-unix/X{name}"
    rows = (line.split(maxsplit=7) for line in Path("/proc/net/unix").read_text().splitlines()[1:])
    return {
        int(row[6]) for row in rows
        if len(row) == 8 and row[7] in (expected, "@" + expected) and int(row[3], 16) & 0x10000
    }


def owned_listener_inodes(pid, name):
    inodes = set()
    for fd in Path(f"/proc/{pid}/fd").iterdir():
        try:
            target = os.readlink(fd)
        except FileNotFoundError:
            continue
        match = re.fullmatch(r"socket:\[(\d+)\]", target)
        if match:
            inodes.add(int(match[1]))
    listeners = unix_listener_inodes(name)
    if not listeners or not listeners <= inodes:
        raise RuntimeError("the private X11 listeners do not belong exclusively to the owned Xvfb process")
    return sorted(listeners)


def trial(driver, out, which, reader, display_name, coordinates, env, server_pid):
    out.mkdir()
    driver.script("""
        const cells = document.getElementById('owned-presentation-calibration').children;
        cells[1].style.background='black'; cells[2].style.background='white';
    """)
    before = clock_samples(driver)
    process = None
    wall_begin = time.monotonic_ns()
    ticks_begin = proc_ticks(server_pid)
    with (out / "pixels.csv").open("w") as pixels, (out / "reader.log").open("w") as reader_log:
        try:
            if which == "observe":
                process = subprocess.Popen(
                    [str(reader), display_name, *coordinates], env=env, stdout=pixels, stderr=subprocess.PIPE,
                )
                if not select.select([process.stderr], [], [], 3)[0]:
                    raise TimeoutError("owned frame observer did not become ready")
                ready = process.stderr.readline()
                reader_log.write(ready.decode(errors="replace"))
                if ready != b"ready 0\n":
                    raise RuntimeError(f"unexpected observer ready state: {ready!r}")
            payload = driver.request(
                "POST", driver.path("execute/async"), {"script": TRIAL, "args": [FRAMES, TRANSITIONS]},
                timeout=8,
            )
        finally:
            if process is not None:
                if process.poll() is None:
                    process.terminate()
                log = b""
                try:
                    _, log = process.communicate(timeout=3)
                except subprocess.TimeoutExpired:
                    process.kill()
                    _, log = process.communicate()
                    raise
                finally:
                    if log:
                        reader_log.write(log.decode(errors="replace"))
                if process.returncode:
                    raise RuntimeError(f"owned X11 frame observer exited {process.returncode}")
    elapsed = time.monotonic_ns() - wall_begin
    server = proc_ticks(server_pid) - ticks_begin
    after = clock_samples(driver)
    (out / "callbacks.json").write_text(json.dumps(payload, indent=2))
    (out / "clock.json").write_text(json.dumps({"before": before, "after": after}, indent=2))
    if payload["visibility"] != "visible" or len(payload["frames"]) != FRAMES:
        raise ValueError("trial was not a complete visible session")
    offset = align_clock(before + after)
    stamps = [item["stamp"] for item in payload["frames"]]
    intervals = [b - a for a, b in zip(stamps, stamps[1:])]
    crossings = [item["now"] - item["stamp"] for item in payload["frames"]]
    result = {
        "arm": which, "clockUncertaintyMs": (offset[1] - offset[0]) / MS,
        "clockOffsetBoundsNs": offset, "callbackIntervalsMs": intervals,
        "callbackEntryMinusTimestampMs": crossings,
        "callbackMedianMs": median(intervals), "callbackP95Ms": p95(intervals),
        "entryDelayP95Ms": p95(crossings), "xvfbCpuTicks": server, "trialNs": elapsed,
    }
    if process is not None:
        with (out / "pixels.csv").open() as stream:
            _, cpu = stream.readline().strip().split(",")
            samples = [{key: int(value) for key, value in row.items()} for row in csv.DictReader(stream)]
        result |= {
            "sampleCount": len(samples),
            "observerCpuFraction": int(cpu) / (samples[-1]["end_ns"] - samples[0]["begin_ns"]),
            "readbackMs": [(row["end_ns"] - row["begin_ns"]) / MS for row in samples],
            "matched": match_edges(payload, samples, offset),
        }
    (out / "trial.json").write_text(json.dumps(result, indent=2))
    return result


def evaluate(rows):
    a = [r for r in rows if r["arm"] == "control"]
    b = [r for r in rows if r["arm"] == "observe"]
    intervals = lambda rows: [x for row in rows for x in row["callbackIntervalsMs"]]
    entry = lambda rows: [x for row in rows for x in row["callbackEntryMinusTimestampMs"]]
    matches = [item for row in b for item in row["matched"]]
    median_delta = median(intervals(b)) - median(intervals(a))
    p95_delta = p95(intervals(b)) - p95(intervals(a))
    entry_delta = p95(entry(b)) - p95(entry(a))
    cpu_peak = max(row["observerCpuFraction"] for row in b)
    bracket_p95 = p95([item["bracketMs"] for item in matches])
    uncertainty = max(row["clockUncertaintyMs"] for row in rows)
    paired_p95 = []
    for first, second in zip(rows[::2], rows[1::2], strict=True):
        on, off = (first, second) if first["arm"] == "observe" else (second, first)
        paired_p95.append(on["callbackP95Ms"] - off["callbackP95Ms"])
    ticks_per_second = os.sysconf("SC_CLK_TCK")
    xvfb_fraction = lambda row: row["xvfbCpuTicks"] / ticks_per_second * 1e9 / row["trialNs"]
    # Limits apply to this deterministic calibration workload, not startup.
    criteria = {
        "callbackMedianAbsoluteDeltaAtMost0_5Ms": abs(median_delta) <= .5,
        "callbackP95AbsoluteDeltaAtMost2Ms": abs(p95_delta) <= 2,
        "eachPairedCallbackP95AbsoluteDeltaAtMost2Ms": max(map(abs, paired_p95)) <= 2,
        "callbackEntryP95AbsoluteDeltaAtMost2Ms": abs(entry_delta) <= 2,
        "observerUsesAtMost8PercentOfOneCore": cpu_peak <= .08,
        "observedXvfbUsesAtMost10PercentOfOneCore": max(map(xvfb_fraction, b)) <= .1,
        "pixelBracketP95AtMost5Ms": bracket_p95 <= 5,
        "clockAlignmentMaxWidthAtMost4Ms": uncertainty <= 4,
    }
    return {
        "controlWindows": len(a), "observedWindows": len(b), "matchedTransitions": len(matches),
        "callbackMedianMs": {"control": median(intervals(a)), "observe": median(intervals(b))},
        "callbackP95Ms": {"control": p95(intervals(a)), "observe": p95(intervals(b))},
        "callbackEntryP95Ms": {"control": p95(entry(a)), "observe": p95(entry(b))},
        "callbackP95DeltaMs": p95_delta, "observerCpuMaxFraction": cpu_peak,
        "pairedWindowCallbackP95DeltasMs": paired_p95,
        "xvfbCpuTicksByArm": {"control": [r["xvfbCpuTicks"] for r in a], "observe": [r["xvfbCpuTicks"] for r in b]},
        "hostClockTicksPerSecond": ticks_per_second,
        "readbackP95Ms": p95([value for row in b for value in row["readbackMs"]]),
        "bracketP95Ms": bracket_p95, "bracketMaxMs": max(item["bracketMs"] for item in matches),
        "clockUncertaintyMaxMs": uncertainty,
        "callbackToPixelMedianBoundsMs": [
            median(item["callbackToPixelMinMs"] for item in matches),
            median(item["callbackToPixelMaxMs"] for item in matches),
        ],
        "callbackToPixelOuterRangeMs": [
            min(item["callbackToPixelMinMs"] for item in matches),
            max(item["callbackToPixelMaxMs"] for item in matches),
        ],
        "criteria": criteria, "accepted": all(criteria.values()),
    }


def calibrate(driver, fixtures, report):
    if not driver.owned_display or report["installedExecutable"] or not report.get("expectedPackageSha256"):
        raise RuntimeError("frame calibration needs an owned private display and an exact extracted archive")
    display_name, server = driver.owned_display
    if not re.fullmatch(r":\d+", display_name) or server.poll() is not None or server.args[0] != "Xvfb":
        raise RuntimeError("frame calibration cannot use an inherited display")
    socket = Path(f"/tmp/.X11-unix/X{display_name[1:]}")
    identity = socket.stat() if socket.is_socket() else None
    inherited_display = os.environ.get("DISPLAY", "")
    if inherited_display.split(".")[0] == display_name:
        raise RuntimeError("refusing to sample the caller's display")
    owned_listeners = owned_listener_inodes(server.pid, display_name[1:])
    caller_match = re.fullmatch(r":(\d+)(?:\.\d+)?", inherited_display)
    caller_listeners = sorted(unix_listener_inodes(caller_match[1])) if caller_match else []
    if set(owned_listeners) & set(caller_listeners):
        raise RuntimeError("owned and caller X11 socket identities match")
    out = Path(report["artifactsDirectory"]) / "virtual-frames"
    out.mkdir()
    reader = out / "reader"
    source = Path(__file__).with_name("native_x11_frame_reader.c")
    flags = shlex.split(subprocess.check_output(["pkg-config", "--cflags", "--libs", "x11"], text=True))
    subprocess.run(["cc", "-O2", "-Wall", "-Wextra", "-Werror", "-o", str(reader), str(source), *flags], check=True)
    env = fixtures.env | {"DISPLAY": display_name}
    driver.wait("return !!document.querySelector('gk-welcome-launcher') && document.visibilityState === 'visible'")
    viewport = driver.script(MARKER)
    if viewport[0] != 1:
        raise ValueError(f"the owned marker calibration requires DPR=1, got {viewport[0]}")
    for _ in range(25):
        locator = subprocess.run([str(reader), display_name], env=env, capture_output=True, timeout=3)
        if locator.returncode == 0:
            break
        if locator.returncode != 3:
            locator.check_returncode()
        time.sleep(.04)
    coordinates = locator.stdout.decode().split()
    if len(coordinates) != 2:
        raise ValueError("the marker never appeared in the private Xvfb root framebuffer")
    metadata = {
        "display": display_name, "serverPid": server.pid, "backend": "private-xvfb-root",
        "socket": [identity.st_dev, identity.st_ino] if identity else None,
        "ownedListenerInodes": owned_listeners, "callerListenerInodes": caller_listeners,
        "harnessSourceSha256": hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
        "readerSha256": hashlib.sha256(reader.read_bytes()).hexdigest(),
        "readerSourceSha256": hashlib.sha256(source.read_bytes()).hexdigest(),
        "ownedAppPid": driver.owned_session_application_pid(), "viewport": viewport,
        "coordinates": list(map(int, coordinates)), "sequence": ORDER,
        "framesPerWindow": FRAMES, "transitionsPerWindow": TRANSITIONS,
        "rendererTimerAllowanceNs": CLOCK_ALLOWANCE_NS,
    }
    (out / "metadata.json").write_text(json.dumps(metadata, indent=2))
    rows = [trial(driver, out / f"{i:02}-{which}", which, reader, display_name, coordinates, env, server.pid)
            for i, which in enumerate(ORDER)]
    results = evaluate(rows)
    report["virtualFrameCalibration"] = metadata | results
    (out / "summary.json").write_text(json.dumps(report["virtualFrameCalibration"], indent=2))
    if not results["accepted"]:
        raise RuntimeError("frame calibration exceeded its resolution or disturbance bound; see summary.json")
    report["scenarios"].append("owned-xvfb-pixel-transitions-calibrated-separately-from-frame-callbacks")
