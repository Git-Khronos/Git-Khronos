#!/usr/bin/env python3
"""Compare checksum-pinned native performance receipts (milliseconds)."""
import argparse
import json
import math
import os
from pathlib import Path
import re
import stat
from statistics import median


METRICS = ("firstGraphMs", "firstFileListMs", "workingTreeReadyMs", "repeatOpenIpcMs",
           "statusRefreshIpcMs", "lineRecapIpcMs", "historyPageIpcMs", "maxHeartbeatGapMs")
AFTER_SEED_METRICS = {
    "graphAfterSeedMs": "firstGraphMs",
    "fileListAfterSeedMs": "firstFileListMs",
    "lineTotalsAfterSeedMs": "workingTreeReadyMs",
}
FIXTURES = {(20_000, 64, 36), (100_000, 64, 36)}
EARLY_STATUS_LIMITS = {"firstFileFrameMs": 75, "firstGraphFrameMs": 105}
STARTUP_ANCHOR = ["symbolic-ref", "--quiet", "--no-recurse", "HEAD"]
STARTUP_STATUS = ["status", "--porcelain=v1", "-z", "--branch", "--untracked-files=normal"]
INTERACTION_ACTIONS = {
    "typeFileFilter", "graphArrow", "switchTab", "switchToHistoryTab",
    "switchWorkspaceUncached", "switchWorkspaceCached", "stage", "unstage", "openWorkingFile",
}


def milliseconds(value):
    if type(value) not in (int, float) or not 0 <= value <= 600_000 or not math.isfinite(value):
        raise ValueError("invalid timing value")
    return value


def startup_marks(observation, phases, label):
    marks = observation.get("marks", [])
    if not isinstance(marks, list):
        raise ValueError("invalid renderer startup marks")
    selected = {}
    for mark in marks:
        if not isinstance(mark, dict):
            raise ValueError("invalid renderer startup mark")
        phase = mark.get("phase")
        if phase not in phases:
            continue
        if phase in selected:
            raise ValueError(f"duplicate {label} startup mark")
        selected[phase] = milliseconds(mark.get("ms"))
    return selected


def graph_module_observation(observation, viewport):
    selected = startup_marks(observation, ("graph-module-start", "graph-module-ready"), "graph module")
    started = selected.get("graph-module-start")
    ready = selected.get("graph-module-ready")
    if started is None or ready is None:
        return {}
    metrics = {"rendererGraphModuleLoadMs": milliseconds(ready - started)}
    if viewport is not None and ready <= viewport:
        metrics["rendererGraphModuleReadyToViewportMs"] = viewport - ready
    return metrics


def renderer_dispatch_observation(observation, phase, dom):
    """Frame callbacks and zero-delay timers requested from the same DOM observation."""
    label = "renderer" + phase[0].upper() + phase[1:]
    metrics = {}
    for field, name in (("AnimationFrameMs", "NextFrameCallbackMs"), ("TimerMs", "NextTimerMs")):
        value = observation.get(phase + field)
        if value is not None:
            observed = milliseconds(value)
            metrics[label + name] = observed
            metrics[label + "DomTo" + name] = milliseconds(observed - dom)
    return metrics


def worktree_observation(observation, installed):
    metrics = {}
    for phase, metric in (("fileList", "rendererFileListDomMs"), ("firstFileRow", "rendererFirstFileRowDomMs"),
                          ("lineRecaps", "rendererLineRecapsDomMs")):
        timestamp = observation.get(phase + "DomMs")
        if timestamp is None:
            continue
        present = observation.get(phase + "PresentAtInstall")
        if type(present) is not bool:
            raise ValueError(f"invalid {phase} observation")
        if not present:
            timestamp = milliseconds(timestamp)
            if timestamp < installed:
                raise ValueError(f"{phase} observation precedes observer installation")
            metrics[metric] = timestamp
            metrics.update(renderer_dispatch_observation(observation, phase, timestamp))
    return metrics


def status_observation(observation, file_list, first_file_row):
    intervals = {
        "rendererStatusTimerMs": ("status-timer-scheduled", "status-timer-fired"),
        "rendererActivationToStatusDispatchMs": ("repository-active", "status-ipc-dispatch"),
        "rendererActivationToStatusPublishMs": ("repository-active", "status-snapshot-published"),
        "rendererStatusRefreshToIpcMs": ("status-refresh-begin", "status-ipc-dispatch"),
        "rendererStatusIpcMs": ("status-ipc-dispatch", "status-ipc-ready"),
        "rendererStatusReplyToPublishMs": ("status-ipc-ready", "status-snapshot-published"),
        "rendererStatusPublishToFileWindowMs": ("status-snapshot-published", "status-file-window-start"),
        "rendererFileWindowComputeMs": ("status-file-window-start", "status-file-window-ready"),
        "rendererStatusPublishToAfterRenderMs": ("status-snapshot-published", "status-file-row-after-render"),
        "rendererFileWindowToAfterRenderMs": ("status-file-window-ready", "status-file-row-after-render"),
        "rendererAfterRenderToNextFrameCallbackMs": ("status-file-row-after-render", "status-file-row-next-frame"),
    }
    selected = startup_marks(observation, {phase for pair in intervals.values() for phase in pair}, "status")
    metrics = {}
    for metric, (start, end) in intervals.items():
        if start in selected and end in selected:
            metrics[metric] = milliseconds(selected[end] - selected[start])
    reply = selected.get("status-ipc-ready")
    if reply is not None and file_list is not None and reply <= file_list:
        metrics["rendererStatusReplyToFileListDomMs"] = file_list - reply
    published = selected.get("status-snapshot-published")
    if published is not None and first_file_row is not None and published <= first_file_row:
        metrics["rendererStatusPublishToFirstFileRowDomMs"] = first_file_row - published
    window_ready = selected.get("status-file-window-ready")
    if window_ready is not None and first_file_row is not None and window_ready <= first_file_row:
        metrics["rendererFileWindowReadyToFirstFileRowDomMs"] = first_file_row - window_ready
    # A watcher may start refresh before the deferred timer fires. Report
    # independent intervals rather than attributing every IPC to this timer.
    return metrics


def graph_observation(phases):
    observation = phases.get("rendererGraphObservation")
    if observation is None:
        return {}
    if not isinstance(observation, dict) or type(observation.get("graphPresentAtInstall")) is not bool:
        raise ValueError("invalid renderer graph observation")
    installed = milliseconds(observation.get("observerInstalledMs"))
    metrics = worktree_observation(observation, installed)
    metrics.update(status_observation(observation, metrics.get("rendererFileListDomMs"),
                                      metrics.get("rendererFirstFileRowDomMs")))
    # A late observer tells us only that rows existed, not when they appeared.
    if observation["graphPresentAtInstall"] or observation.get("graphDomMs") is None:
        return metrics
    dom = milliseconds(observation["graphDomMs"])
    if dom < installed:
        raise ValueError("graph observation precedes observer installation")
    metrics["rendererGraphDomMs"] = dom
    # These independent readiness milestones can occur in either order. The
    # remaining wait is zero if all of that content was ready before the graph.
    # An observer that missed either appearance cannot produce a sample.
    for phase in ("FileList", "LineRecaps"):
        ready = metrics.get("renderer" + phase + "DomMs")
        if ready is not None:
            metrics["rendererWaitAfterGraphFor" + phase + "DomMs"] = max(0, ready - dom)
    active = startup_marks(observation, ("repository-active",), "repository").get("repository-active")
    if active is not None and active <= dom:
        metrics["rendererActivationToGraphDomMs"] = dom - active
    metrics.update(renderer_dispatch_observation(observation, "graph", dom))
    for phase in ("historyPanel", "graphViewport"):
        name = phase + "DomMs"
        timestamp = observation.get(name)
        if timestamp is None:
            continue
        present = observation.get(phase + "PresentAtInstall")
        if type(present) is not bool:
            raise ValueError(f"invalid {phase} observation")
        if present:
            continue
        timestamp = milliseconds(timestamp)
        if not installed <= timestamp <= dom:
            raise ValueError(f"{phase} observation is outside the first-row interval")
        metrics["renderer" + name[0].upper() + name[1:]] = timestamp
    if "rendererHistoryPanelDomMs" in metrics and "rendererGraphViewportDomMs" in metrics:
        metrics["rendererHistoryPanelToGraphViewportMs"] = milliseconds(
            metrics["rendererGraphViewportDomMs"] - metrics["rendererHistoryPanelDomMs"]
        )
    if "rendererGraphViewportDomMs" in metrics:
        metrics["rendererGraphViewportToFirstRowMs"] = dom - metrics["rendererGraphViewportDomMs"]
    metrics.update(graph_module_observation(observation, metrics.get("rendererGraphViewportDomMs")))
    return metrics


def diff_measurements(data):
    result = data.get("largeDiffPerformance")
    if not isinstance(result, dict) or type(result.get("patchBytes")) is not int:
        raise ValueError("receipt is missing the large-diff fixture")
    fixture = (result["patchBytes"],)
    if not 0 < fixture[0] < 256_000:
        raise ValueError("invalid large-diff patch size")
    jumps = result.get("scrollMs")
    steady = result.get("steadyScrollMs")
    if not isinstance(jumps, dict) or not isinstance(steady, list) or len(steady) != 6:
        raise ValueError("receipt is missing the large-diff scroll samples")
    metrics = {}
    for phase, readings, event in [
        ("open", result.get("openMs"), "row"),
        ("firstPageDown", result.get("firstPageDownMs"), "scrollEvent"),
        *((mode + "EdgeJump", jumps.get(mode), "delivery")
          for mode in ("hunk", "inline", "split")),
    ]:
        if not isinstance(readings, dict):
            raise ValueError(f"receipt is missing the {phase} observation")
        observed = milliseconds(readings.get(event))
        frame = milliseconds(readings.get("nextFrame"))
        if observed > frame:
            raise ValueError(f"{phase} was observed after the next-frame callback")
        metrics[f"{phase}{event[0].upper()}{event[1:]}Ms"] = observed
        metrics[f"{phase}NextFrameCallbackMs"] = frame
        if phase == "open" and readings.get("worktreeToFrame") is not None:
            entry_to_frame = milliseconds(readings["worktreeToFrame"])
            if entry_to_frame < frame:
                raise ValueError("worktree entry cannot follow the diff click")
            metrics["worktreeEntryToDiffFrameCallbackMs"] = entry_to_frame
        if phase == "firstPageDown":
            for name in ("inputDelivery", "sourceInViewport", "webdriverRoundTrip", "keyFrame", "keyTimer", "offsetWrite", "pageFrame"):
                if readings.get(name) is not None:
                    metrics[f"{phase}{name[0].upper()}{name[1:]}Ms"] = milliseconds(readings[name])
    offsets = []
    for reading in steady:
        if not isinstance(reading, dict):
            raise ValueError("invalid steady scroll sample")
        frame = milliseconds(reading.get("nextFrame"))
        if milliseconds(reading.get("delivery")) > frame:
            raise ValueError("steady scroll event was observed after the callback")
        offsets.append(frame)
    metrics["steadyScrollRunMedianFrameCallbackMs"] = median(offsets)
    return fixture, metrics


def preview_measurements(data):
    result = data.get("commitPreviewPerformance")
    if not isinstance(result, dict) or not re.fullmatch("[0-9a-f]{40}|[0-9a-f]{64}", str(result.get("commit"))):
        raise ValueError("missing commit-preview fixture identity")
    metrics = {}
    for phase, file in (("firstFile", "first.ts"), ("nextFile", "second.ts")):
        row = result.get(phase)
        if not isinstance(row, dict) or row.get("path") != file:
            raise ValueError(f"missing commit-preview observation for {file}")
        reply = milliseconds(row.get("clickToReplyMs"))
        dom = milliseconds(row.get("clickToHighlightMs"))
        metrics.update({phase + "ClickToReplyMs": reply, phase + "ClickToHighlightMs": dom,
                        phase + "ReplyToHighlightMs": milliseconds(dom - reply)})
        if data.get("performanceContext", {}).get("probeVersion") == 2:
            text = milliseconds(row.get("clickToTextMs"))
            metrics.update({phase + "ClickToTextMs": text, phase + "ReplyToTextMs": milliseconds(text - reply),
                            phase + "TextToHighlightMs": milliseconds(dom - text)})
    return (result["commit"],), metrics


def wrapped_measurements(data):
    result = data.get("wrappedDiffPerformance")
    if not isinstance(result, dict) or type(result.get("patchBytes")) is not int or not 0 < result["patchBytes"] <= 256 * 1024:
        raise ValueError("invalid wrapped diff fixture")
    return (result["patchBytes"],), {
        key: milliseconds(result.get(key)) for key in ("resizeToVerifiedFrameMs", "pageDownToVerifiedFrameMs")
    }


def cold_start_measurements(data):
    result = data.get("coldStartPerformance")
    if not isinstance(result, dict) or result.get("profile") != "fresh-empty" or type(result.get("appPid")) is not int or result["appPid"] <= 1:
        raise ValueError("missing owned fresh-profile launch")
    session = milliseconds(result.get("launchToSessionMs"))
    observed = milliseconds(result.get("launchToOpenActionMs"))
    return ("fresh-empty",), {"launchToSessionMs": session, "launchToOpenActionMs": observed,
                              "sessionToOpenActionMs": milliseconds(observed - session)}


INTERACTION_PROBES = {
    "cold-start-performance": ("profile", cold_start_measurements),
    "commit-preview-performance": ("commit", preview_measurements),
    "wrapped-diff-performance": ("patchBytes", wrapped_measurements),
}


def restored_startup_records(data, context):
    rows = data.get("startupMilestones")
    if (context.get("coldProcessRestore") is not True or not data.get("startupGitTrace")
            or not isinstance(rows, list) or not all(isinstance(row, dict) for row in rows)):
        raise ValueError("expected cold-process startup diagnostic measurements")
    counts = [row.get("commits") for row in rows]
    if (counts != context.get("fixtureOrder") or not all(type(count) is int for count in counts)
            or sorted(counts) != sorted(fixture[0] for fixture in FIXTURES)):
        raise ValueError("unexpected startup fixture order or counts")
    return {(row["commits"],): {key: milliseconds(row.get(key)) for key in
            ("windowMappedMs", "firstGraphFrameMs", "firstFileFrameMs")} for row in rows}


def bounded_receipt(path, limit, label):
    fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW)
    with os.fdopen(fd, "rb") as stream:
        if not stat.S_ISREG(os.fstat(stream.fileno()).st_mode):
            raise ValueError(f"{label} must be a regular file")
        raw = stream.read(limit + 1)
    if len(raw) > limit:
        raise ValueError(f"{label} exceeds {limit // 1048576} MiB")
    return raw


def startup_viewport(value):
    if (not isinstance(value, list) or len(value) != 3
            or any(type(size) is not int or size <= 0 for size in value[:2])
            or type(value[2]) not in (int, float) or not 0 < value[2] <= 100):
        raise ValueError("WSLg qualification requires measured frame viewport and scale")
    return tuple(value)


def verify_early_status_receipt(path, data, candidate, *, experiment_requested):
    context = data.get("performanceContext", {})
    if (not isinstance(context, dict) or data.get("passed") is not True
            or data.get("suite") != "large-repo-performance" or data.get("installedExecutable") is not False
            or not isinstance(data.get("platform"), str) or "microsoft" not in data["platform"].casefold()
            or context.get("startupOnly") is not True or context.get("display") != "existing-session"
            or context.get("backend") != "wayland"
            or context.get("earlyStatusExperimentRequested") is not experiment_requested
            or not isinstance(data.get("sessionBus"), dict) or data["sessionBus"].get("private") is not True):
        raise ValueError("expected an extracted-archive WSLg Wayland startup receipt"
                         f" with the experiment {'requested' if experiment_requested else 'not requested'}")
    restored_startup_records(data, context)
    viewports = set()
    for row in data["startupMilestones"]:
        observation = row.get("renderer")
        if row.get("backend") != "GdkWaylandDisplay" or not isinstance(observation, dict):
            raise ValueError("WSLg qualification requires observed GTK Wayland windows")
        for field in ("graphFrameViewport", "firstFileRowFrameViewport"):
            viewports.add(startup_viewport(observation.get(field)))
    if len(viewports) != 1:
        raise ValueError("viewport or scale changed between measured startup frames")

    if data.get("startupGitTrace") != "startup-git-trace.jsonl":
        raise ValueError("expected the native startup Trace2 artifact")
    verify_early_status_trace(path.with_name(data["startupGitTrace"]), context["fixtureOrder"], candidate)
    return viewports.pop()


def verify_early_status_trace(path, fixture_counts, candidate):
    traces = {f"history-{count}": [] for count in fixture_counts}
    starts, exits, fixture_roots = set(), set(), set()
    for record in bounded_receipt(path, 8 * 1048576, "Trace2").splitlines():
        event = json.loads(record)
        if not isinstance(event, dict):
            raise ValueError("invalid Git event in Trace2")
        sid = event.get("sid")
        if event.get("event") == "exit" and isinstance(sid, str) and event.get("code") == 0:
            exits.add(sid)
        if event.get("event") != "start":
            continue
        argv = event.get("argv")
        if not isinstance(argv, list) or not all(isinstance(arg, str) for arg in argv):
            raise ValueError("invalid Git start event in Trace2")
        if len(argv) < 4 or argv[:2] != ["git", "-C"]:
            continue
        cwd = Path(argv[2])
        fixture = traces.get(cwd.name)
        command = argv[3:]
        if fixture is not None and command in (STARTUP_ANCHOR, STARTUP_STATUS):
            if not cwd.is_absolute() or not isinstance(sid, str) or not sid or sid in starts:
                raise ValueError("invalid fixture command identity in Trace2")
            starts.add(sid)
            fixture_roots.add(cwd.parent)
            fixture.append((command, sid))
    if len(fixture_roots) != 1:
        raise ValueError("Git Trace2 must use one owned fixture root")
    for entries in traces.values():
        commands = [command for command, _ in entries]
        if candidate and commands[:3] != [STARTUP_ANCHOR, STARTUP_STATUS, STARTUP_ANCHOR]:
            raise ValueError("candidate Trace2 does not bracket the first status read with checkout anchors")
        if not candidate and (STARTUP_STATUS not in commands or STARTUP_ANCHOR in commands):
            raise ValueError("baseline Trace2 lacks ordinary status or unexpectedly used a checkout anchor")
        if not all(sid in exits for _, sid in entries[:3 if candidate else 1]):
            raise ValueError("Git Trace2 lacks successful exits for the first status read and its probes")


STARTUP_TARGETS = {"windowMappedMs": 100, "firstGraphFrameMs": 500, "firstFileFrameMs": 650}


def budget_viewport(data):
    from native_startup_milestones import check_graph_frames
    context = data["performanceContext"]
    display = context.get("display")
    if display == "private-xvfb":
        backend, gtk, expected = "x11", "GdkX11Display", (1632, 918, 1)
    elif display == "existing-session" and "microsoft" in data["platform"].casefold():
        backend, gtk, expected = "wayland", "GdkWaylandDisplay", (1920, 1187, 1.3)
    else:
        raise ValueError("unrecognized startup qualification display")
    if (context.get("backend") not in (None, backend) or context.get("startupOnly") is not True
            or data.get("installedExecutable") is not False or data.get("sessionBus", {}).get("private") is not True
            or context.get("earlyStatusExperimentRequested") is not False
            or any(value for key, value in context.items() if key.endswith("Probe"))):
        raise ValueError("expected an uninstrumented pinned startup-only run")
    for row in data["startupMilestones"]:
        renderer = row.get("renderer", {})
        viewport = startup_viewport(renderer.get("graphFrameViewport"))
        if (row.get("backend") != gtk or viewport != startup_viewport(renderer.get("firstFileRowFrameViewport"))
                or (*viewport[:2], round(viewport[2], 3)) != expected):
            raise ValueError("unexpected startup budget viewport or backend")
        check_graph_frames(renderer, row.get("appPid"))
    return expected


def budget_metrics(before, after):
    base, new = median(before), median(after)
    if min(before + after) <= 0:
        raise ValueError("startup budget requires positive timings")
    result = {"pairedWins": sum(b < a for a, b in zip(before, after)),
              "medianPercent": round(100 * (new - base) / base, 3)}
    breaches = []
    if new * 100 > base * 110:
        breaches.append("median")
    if len(before) >= 30:
        tail, new_tail = nearest_p95(before), nearest_p95(after)
        result["p95Percent"] = round(100 * (new_tail - tail) / tail, 3)
        if new_tail * 100 > tail * 115:
            breaches.append("p95")
    return result | {"breaches": breaches, "review": bool(breaches) or new * 100 > base * 105}


def verify_interleaving(baseline, candidate, *, budget=False):
    count = len(baseline)
    screen = budget and count in (3, 10)
    if count != len(candidate) or not (screen or (30 <= count <= 100 and count % 2 == 0)):
        raise ValueError("qualification requires balanced, even cohorts of 30–100 receipts each")
    indexes = {}
    roots = set()
    for side, paths in (("baseline", baseline), ("candidate", candidate)):
        last = 0
        for path in paths:
            match = re.fullmatch(rf"(\d{{2,3}})-{side}", path.parent.parent.name)
            if not match or int(match[1]) in indexes:
                raise ValueError("qualification requires distinct interleaved runner receipts")
            if budget and int(match[1]) <= last:
                raise ValueError("budget receipts must be in runner order")
            last = int(match[1])
            indexes[last] = side
            roots.add(path.parent.parent.parent.resolve())
    if len(roots) != 1:
        raise ValueError("qualification requires all interleaved receipts from one runner output")
    if budget:
        root, = roots
        if {path.resolve() for path in root.glob("*-*/large-repo-performance-*/report.json")} != {
                path.resolve() for path in baseline + candidate}:
            raise ValueError("budget must include every runner receipt")
    order = [indexes.get(index) for index in range(1, count * 2 + 1)]
    for outer, inner in (("baseline", "candidate"), ("candidate", "baseline")):
        if order == ([outer, inner, inner, outer] * ((count + 1) // 2))[:2 * count]:
            return
    raise ValueError("qualification requires the interleaved ABBA or BAAB runner order")


def cohort(paths, *, large_diff=False, interaction_suite=None, wslg_candidate=None, experiment_requested=True, budget=False):
    identity = None
    fixtures = {}
    if len(set(path.resolve() for path in paths)) != len(paths):
        raise ValueError("the same receipt was provided more than once")
    for path in paths:
        data = json.loads(bounded_receipt(path, 1_048_576, "receipt"))
        if not isinstance(data, dict) or data.get("passed") is not True or data.get("suite") not in (
            (interaction_suite,) if interaction_suite else
            ("large-diff-performance",) if large_diff else ("performance", "large-repo-performance")
        ):
            raise ValueError("expected a passed native performance receipt")
        digest = data.get("packageSha256")
        if not isinstance(digest, str) or not re.fullmatch("[a-f0-9]{64}", digest) or data.get("expectedPackageSha256") != digest:
            raise ValueError("receipt must have a matching reviewed package checksum")
        context = tuple(data.get(key) for key in ("platform", "linuxDistribution", "git", "performanceContext"))
        if any(value is None for value in context):
            raise ValueError("receipt lacks a complete performance context")
        viewport = () if wslg_candidate is None else (
            verify_early_status_receipt(path, data, wslg_candidate, experiment_requested=experiment_requested),
        )
        if budget:
            if not isinstance(context[3], dict) or data["suite"] != "large-repo-performance":
                raise ValueError("startup budget requires large-repo-performance")
            restored_startup_records(data, context[3])
            viewport = (budget_viewport(data),)
        current = (digest, (*context, "startupGitTrace" in data, *viewport))
        if identity is None:
            identity = current
        elif identity != current:
            raise ValueError("each cohort must use one package checksum and performance context")
        if large_diff or interaction_suite:
            measure = INTERACTION_PROBES[interaction_suite][1] if interaction_suite else diff_measurements
            fixture, metrics = measure(data)
            fixtures.setdefault(fixture, []).append(metrics)
            if len(fixtures) != 1:
                raise ValueError("each cohort must share the same fixture")
            continue
        context = data["performanceContext"]
        if isinstance(context, dict) and context.get("startupOnly") is True:
            for fixture, values in restored_startup_records(data, context).items():
                fixtures.setdefault(fixture, []).append(values)
            continue
        records = {}
        if not isinstance(data.get("performance"), list):
            raise ValueError("receipt is missing fixture measurements")
        for row in data["performance"]:
            if not isinstance(row, dict):
                raise ValueError("invalid fixture")
            fixture = tuple(row.get(key) for key in ("commits", "branches", "linkedWorktrees"))
            if any(type(value) is not int for value in fixture) or fixture not in FIXTURES or fixture in records:
                raise ValueError("unexpected or duplicated performance fixture")
            numbers = {key: milliseconds(row.get(key)) for key in METRICS}
            if "restoreObservationPhases" in row:
                phases = row["restoreObservationPhases"]
                if not isinstance(phases, dict):
                    raise ValueError("invalid restore observation phases")
                numbers.update(graph_observation(phases))
                seed = milliseconds(phases.get("seedPersistedTabsMs"))
                numbers["seedPersistedTabsMs"] = seed
                for name, total in AFTER_SEED_METRICS.items():
                    numbers[name] = milliseconds(numbers[total] - seed)
                if "relaunchPreparationMs" in phases:
                    preparation = milliseconds(phases["relaunchPreparationMs"])
                    numbers["relaunchPreparationMs"] = preparation
                    numbers["newProcessCommandMs"] = milliseconds(phases.get("newProcessCommandMs"))
                    for name, total in (("graphAfterProcessLaunchMs", "firstGraphMs"),
                                        ("fileListAfterProcessLaunchMs", "firstFileListMs"),
                                        ("lineTotalsAfterProcessLaunchMs", "workingTreeReadyMs")):
                        numbers[name] = milliseconds(numbers[total] - seed - preparation)
            interactions = row.get("interactions", {})
            if not isinstance(interactions, dict):
                raise ValueError("invalid interaction measurements")
            for action, measurement in interactions.items():
                if action not in INTERACTION_ACTIONS or not isinstance(measurement, dict):
                    raise ValueError("invalid interaction measurement")
                for phase in ("deliveryMs", "feedbackMs", "feedbackFromEventMs", "progressDomMs",
                              "confirmedResultDomMs"):
                    if measurement.get(phase) is not None:
                        numbers[f"{action}{phase[0].upper()}{phase[1:]}"] = milliseconds(measurement[phase])
            jumps = row.get("graphScrollFrameMs")
            if not isinstance(jumps, list) or len(jumps) != 6:
                raise ValueError("expected six scroll jump measurements")
            jumps = [milliseconds(jump) for jump in jumps]
            numbers.update(firstScrollMs=jumps[0], laterScrollMedianMs=median(jumps[1:]))
            records[fixture] = numbers
        if records.keys() != FIXTURES:
            raise ValueError("receipt is missing a required fixture")
        perf_context = data["performanceContext"]
        if not isinstance(perf_context, dict):
            raise ValueError("invalid performance context")
        if "fixtureOrder" in perf_context and perf_context["fixtureOrder"] != [key[0] for key in records]:
            raise ValueError("receipt fixture order does not match the measurements")
        for fixture, values in records.items():
            fixtures.setdefault(fixture, []).append(values)
    return identity, fixtures


def nearest_p95(values):
    return sorted(values)[math.ceil(len(values) * .95) - 1]


def compare(baseline, candidate, *, large_diff=False, interaction_suite=None, graphics_compatibility=False,
            qualify_early_status_wslg=False, compare_early_status_wslg=False, startup_budget=False):
    if qualify_early_status_wslg and compare_early_status_wslg:
        raise ValueError("WSLg startup qualification and the same-archive comparison are separate modes")
    wslg = qualify_early_status_wslg or compare_early_status_wslg
    if startup_budget:
        if wslg or large_diff or interaction_suite or graphics_compatibility:
            raise ValueError("startup budget cannot be combined with another comparison mode")
        verify_interleaving(baseline, candidate, budget=True)
    if wslg:
        if large_diff or interaction_suite or graphics_compatibility:
            raise ValueError("WSLg startup comparisons cannot be combined with another comparison mode")
        verify_interleaving(baseline, candidate)
    before, before_rows = cohort(baseline, budget=startup_budget, large_diff=large_diff, interaction_suite=interaction_suite,
                                 wslg_candidate=False if wslg else None,
                                 experiment_requested=not compare_early_status_wslg)
    after, after_rows = cohort(candidate, budget=startup_budget, large_diff=large_diff, interaction_suite=interaction_suite,
                               wslg_candidate=True if wslg else None)
    if qualify_early_status_wslg and before[0] == after[0]:
        raise ValueError("WSLg startup qualification requires distinct package checksums")
    if compare_early_status_wslg and before[0] != after[0]:
        raise ValueError("WSLg early-status comparison requires the same package checksum")
    if set(path.resolve() for path in baseline) & set(path.resolve() for path in candidate):
        raise ValueError("baseline and candidate must use distinct receipts")
    before_context, after_context = before[1], after[1]
    comparison_axis = {}

    def without_context_key(context, key):
        return (*context[:3], {k: v for k, v in context[3].items() if k != key}, *context[4:])

    if graphics_compatibility:
        control, changed = before_context[3], after_context[3]
        if (before[0] != after[0] or not isinstance(control, dict) or not isinstance(changed, dict)
                or control.get("display") != "private-xvfb" or changed.get("display") != "private-xvfb"
                or control.get("webkitCompositingDisabled") is not None
                or changed.get("webkitCompositingDisabled") != "1"):
            raise ValueError("graphics comparison requires one package, private Xvfb and only the candidate override")
        before_context = without_context_key(before_context, "webkitCompositingDisabled")
        after_context = without_context_key(after_context, "webkitCompositingDisabled")
        comparison_axis = {"comparisonAxis": "WEBKIT_DISABLE_COMPOSITING_MODE"}
    if compare_early_status_wslg:
        before_context = without_context_key(before_context, "earlyStatusExperimentRequested")
        after_context = without_context_key(after_context, "earlyStatusExperimentRequested")
        comparison_axis = {"comparisonAxis": "GIT_KHRONOS_EXPERIMENT_EARLY_STATUS"}
    if before_context != after_context:
        raise ValueError("cohorts do not share the same platform, Git, display or diagnostic context"
                         + (" (including measured viewport)" if wslg else ""))
    if qualify_early_status_wslg:
        workload = before_context[3]
        if workload.get("dirtyFiles") != 1000 or workload.get("fixtureOrder") != [20_000, 100_000]:
            raise ValueError("WSLg qualification requires 1000 dirty files and the 20k then 100k order")
    if before_rows.keys() != after_rows.keys():
        raise ValueError("cohorts do not share the same fixture")
    def summarize(values):
        result = {"median": round(median(values), 1), "min": round(min(values), 1), "max": round(max(values), 1)}
        if len(values) >= 30:
            result["p95"] = round(nearest_p95(values), 1)
        return result
    rows = []
    for fixture, samples in sorted(before_rows.items()):
        metrics = {}
        candidates = after_rows[fixture]
        # Compare optional metrics only when every run in both cohorts has
        # a usable observation for this fixture.
        common = set.intersection(*(set(row) for row in [*samples, *candidates]))
        for name in samples[0]:
            if name not in common:
                continue
            baseline_values = [row[name] for row in samples]
            candidate_values = [row[name] for row in candidates]
            first = summarize(baseline_values)
            second = summarize(candidate_values)
            metrics[name] = {"baseline": first, "candidate": second,
                             "delta": round(second["median"] - first["median"], 1)}
            if startup_budget:
                metrics[name]["budget"] = budget_metrics(baseline_values, candidate_values)
                metrics[name]["targetMs"] = STARTUP_TARGETS[name]
                metrics[name]["underTarget"] = median(candidate_values) < STARTUP_TARGETS[name]
            if qualify_early_status_wslg and name in EARLY_STATUS_LIMITS:
                ceiling = EARLY_STATUS_LIMITS[name]
                baseline_p95, candidate_p95 = nearest_p95(baseline_values), nearest_p95(candidate_values)
                if baseline_p95 <= 0 or candidate_p95 <= 0:
                    raise ValueError("qualification requires positive frame timings")
                metrics[name]["p95Gate"] = {
                    "maxCandidatePercent": ceiling,
                    "baselineMs": baseline_p95, "candidateMs": candidate_p95,
                    "passed": candidate_p95 * 100 <= baseline_p95 * ceiling,
                }
        keys = ((INTERACTION_PROBES[interaction_suite][0],) if interaction_suite else
                ("patchBytes",) if large_diff else ("commits",) if len(fixture) == 1 else ("commits", "branches", "linkedWorktrees"))
        rows.append(dict(zip(keys, fixture)) | {"metrics": metrics})
    qualification = {}
    if startup_budget:
        checks = [metric for row in rows for metric in row["metrics"].values()]
        qualification["startupBudget"] = {
            "context": before_context, "review": any(m["budget"]["review"] for m in checks),
            "allMediansUnderTarget": all(m["underTarget"] for m in checks),
            "p95Evaluated": len(baseline) >= 30, "confirmedRegressions": [],
        }
    if qualify_early_status_wslg:
        qualification["qualification"] = {
            "kind": "early-status-wslg", "frameViewport": before_context[-1],
            "passed": all(row["metrics"][key]["p95Gate"]["passed"] for row in rows for key in EARLY_STATUS_LIMITS),
        }
    return qualification | comparison_axis | {
            "unit": "ms", "baselineSha256": before[0], "candidateSha256": after[0],
            "baselineSamples": len(baseline), "candidateSamples": len(candidate), "fixtures": rows}


def confirm_budget(result, baseline, candidate, root):
    """Recompute a second independent comparison instead of trusting a prior verdict."""
    def receipts(side):
        return sorted(root.glob(f"*-{side}/large-repo-performance-*/report.json"),
                      key=lambda path: int(path.parent.parent.name.split("-")[0]))

    left, right = receipts("baseline"), receipts("candidate")
    if len(left) < 10 or len(baseline) < 10:
        raise ValueError("confirmation requires at least ten paired launches per cohort")
    if baseline[0].parent.parent.parent.resolve() == root.resolve():
        raise ValueError("confirmation must use independent receipts")
    other = compare(left, right, startup_budget=True)
    policy = result["startupBudget"]
    if (policy["context"] != other["startupBudget"]["context"]
            or any(result[k] != other[k] for k in ("baselineSha256", "candidateSha256"))):
        raise ValueError("confirmation does not match package pair or context")
    policy["confirmation"] = other
    for first, second in zip(result["fixtures"], other["fixtures"]):
        for name, metric in first["metrics"].items():
            for kind in metric["budget"]["breaches"]:
                if kind in second["metrics"][name]["budget"]["breaches"]:
                    policy["confirmedRegressions"].append(
                        {"commits": first["commits"], "metric": name, "statistic": kind})
    policy["review"] |= other["startupBudget"]["review"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    suites = parser.add_mutually_exclusive_group()
    suites.add_argument("--large-diff", action="store_true", help="compare large-diff receipts with the first-input probe")
    suites.add_argument("--interaction-suite", choices=tuple(INTERACTION_PROBES))
    parser.add_argument("--compare-graphics-compatibility", action="store_true",
                        help="permit only the candidate compositing override with the same package and context")
    startup = parser.add_mutually_exclusive_group()
    startup.add_argument("--qualify-early-status-wslg", action="store_true",
                         help="evaluate the interleaved WSLg p95 gates and verify measured viewports and Git Trace2")
    startup.add_argument("--compare-early-status-wslg", action="store_true",
                         help="compare early status off/on on the same extracted WSLg archive without qualification")
    startup.add_argument("--startup-budget", action="store_true", help="evaluate paired cold startup regressions")
    parser.add_argument("--confirm-root", type=Path, help="independent runner output to confirm startup regressions")
    parser.add_argument("--baseline", type=Path, nargs="+", required=True)
    parser.add_argument("--candidate", type=Path, nargs="+", required=True)
    args = parser.parse_args()
    if args.confirm_root and not args.startup_budget:
        parser.error("--confirm-root requires --startup-budget")
    try:
        result = compare(args.baseline, args.candidate, large_diff=args.large_diff, interaction_suite=args.interaction_suite,
                         graphics_compatibility=args.compare_graphics_compatibility,
                         qualify_early_status_wslg=args.qualify_early_status_wslg,
                         compare_early_status_wslg=args.compare_early_status_wslg, startup_budget=args.startup_budget)
        if args.confirm_root:
            confirm_budget(result, args.baseline, args.candidate, args.confirm_root)
    except (OSError, ValueError, KeyError, TypeError) as error:
        parser.exit(2, f"Cannot compare performance: {error}\n")
    print(json.dumps(result, indent=2))
    if args.startup_budget and result["startupBudget"]["review"]:
        raise SystemExit(3 if result["startupBudget"]["confirmedRegressions"] else 4)


if __name__ == "__main__":
    main()
