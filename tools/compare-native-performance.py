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
    return metrics


def status_observation(observation, file_list, first_file_row):
    intervals = {
        "rendererStatusTimerMs": ("status-timer-scheduled", "status-timer-fired"),
        "rendererStatusRefreshToIpcMs": ("status-refresh-begin", "status-ipc-dispatch"),
        "rendererStatusIpcMs": ("status-ipc-dispatch", "status-ipc-ready"),
        "rendererStatusReplyToPublishMs": ("status-ipc-ready", "status-snapshot-published"),
        "rendererStatusPublishToFileWindowMs": ("status-snapshot-published", "status-file-window-start"),
        "rendererFileWindowComputeMs": ("status-file-window-start", "status-file-window-ready"),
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


def cohort(paths):
    identity = None
    fixtures = {}
    if len(set(path.resolve() for path in paths)) != len(paths):
        raise ValueError("the same receipt was provided more than once")
    for path in paths:
        fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK)
        with os.fdopen(fd, "rb") as report:
            if not stat.S_ISREG(os.fstat(report.fileno()).st_mode):
                raise ValueError("receipt must be a regular file")
            raw = report.read(1_048_577)
        if len(raw) > 1_048_576:
            raise ValueError("receipt exceeds 1 MiB")
        data = json.loads(raw)
        if not isinstance(data, dict) or data.get("passed") is not True or data.get("suite") not in (
            "performance", "large-repo-performance",
        ):
            raise ValueError("expected a passed native performance receipt")
        digest = data.get("packageSha256")
        if not isinstance(digest, str) or not re.fullmatch("[a-f0-9]{64}", digest) or data.get("expectedPackageSha256") != digest:
            raise ValueError("receipt must have a matching reviewed package checksum")
        context = tuple(data.get(key) for key in ("platform", "linuxDistribution", "git", "performanceContext"))
        if any(value is None for value in context):
            raise ValueError("receipt lacks a complete performance context")
        current = (digest, (*context, "startupGitTrace" in data))
        if identity is None:
            identity = current
        elif identity != current:
            raise ValueError("each cohort must use one package checksum and performance context")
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


def compare(baseline, candidate):
    before, before_rows = cohort(baseline)
    after, after_rows = cohort(candidate)
    if set(path.resolve() for path in baseline) & set(path.resolve() for path in candidate):
        raise ValueError("baseline and candidate must use distinct receipts")
    if before[1] != after[1]:
        raise ValueError("cohorts do not share the same platform, Git, display or diagnostic context")
    def summarize(values):
        return {"median": round(median(values), 1), "min": round(min(values), 1), "max": round(max(values), 1)}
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
            first = summarize([row[name] for row in samples])
            second = summarize([row[name] for row in candidates])
            metrics[name] = {"baseline": first, "candidate": second,
                             "delta": round(second["median"] - first["median"], 1)}
        rows.append(dict(zip(("commits", "branches", "linkedWorktrees"), fixture)) | {"metrics": metrics})
    return {"unit": "ms", "baselineSha256": before[0], "candidateSha256": after[0],
            "baselineSamples": len(baseline), "candidateSamples": len(candidate), "fixtures": rows}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--baseline", type=Path, nargs="+", required=True)
    parser.add_argument("--candidate", type=Path, nargs="+", required=True)
    args = parser.parse_args()
    try:
        result = compare(args.baseline, args.candidate)
    except (OSError, ValueError) as error:
        parser.exit(2, f"Cannot compare performance: {error}\n")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
