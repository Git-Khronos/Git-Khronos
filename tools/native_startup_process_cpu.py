"""Bounded Linux CPU sampling of an owned packaged app and its children."""
import os
from pathlib import Path
from threading import Event, Thread
import time


def task_counters(path):
    # The comm field is parenthesized and can itself contain spaces and ')'s.
    comm, _, tail = (path / "stat").read_text().rpartition(")")
    command = comm.split("(", 1)[1]
    fields = tail.split()
    counters = {
        "comm": command,
        "state": fields[0],
        "cpuTicks": int(fields[11]) + int(fields[12]),
        "startTicks": int(fields[19]),
    }
    try:
        runtime, wait, _ = (path / "schedstat").read_text().split()
        counters.update(runtimeNs=int(runtime), runqueueWaitNs=int(wait))
    except OSError:
        pass
    return counters


def renderer_cpu_windows(cpu, renderer):
    """Report only observed WebKit main-thread deltas inside renderer milestones."""
    if cpu["error"]:
        return {}
    origin = renderer["timeOrigin"]
    activations = [m["ms"] for m in renderer["marks"] if m["phase"] == "repository-active"]
    dom, frame = renderer["graphDomMs"], renderer["graphAnimationFrameMs"]
    windows = {"graphDomToFrameCallback": (dom, frame),
               "graphToFileCallback": (frame, renderer["firstFileRowAnimationFrameMs"])}
    if len(activations) == 1:
        windows["activationToGraphDom"] = (activations[0], dom)
    result = {}
    for name, (start, end) in windows.items():
        if start is None or end is None or end <= start:
            continue
        # A sample is timestamped before walking /proc. Exclude collections
        # straddling a boundary instead of attributing CPU to the wrong phase.
        samples = [s for s in cpu["samples"] if origin + start <= s["epochMs"]
                   and s["epochMs"] + s["collectionMs"] <= origin + end]
        if len(samples) < 2 or any(s["truncated"] for s in samples):
            continue
        threads = [[t for t in s["tasks"] if t["comm"] == "WebKitWebProces" and t["pid"] == t["tid"]]
                   for s in samples]
        if any(len(group) != 1 for group in threads):
            continue
        tasks = [group[0] for group in threads]
        if len({(t["pid"], t["startTicks"]) for t in tasks}) != 1:
            continue
        counters = ("runtimeNs", "runqueueWaitNs")
        if any(key not in t for t in tasks for key in counters):
            continue
        if any(b[key] < a[key] for a, b in zip(tasks, tasks[1:]) for key in counters):
            continue
        sampled_ms = (samples[-1]["monotonicNs"] - samples[0]["monotonicNs"]) / 1e6
        if sampled_ms <= 0 or abs(samples[-1]["epochMs"] - samples[0]["epochMs"] - sampled_ms) > 1:
            continue
        result[name] = {
            "elapsedMs": end - start, "sampleSpanMs": sampled_ms, "sampleCount": len(samples),
            "runtimeMs": (tasks[-1]["runtimeNs"] - tasks[0]["runtimeNs"]) / 1e6,
            "runqueueWaitMs": (tasks[-1]["runqueueWaitNs"] - tasks[0]["runqueueWaitNs"]) / 1e6,
        }
    return result


class StartupProcessCpu:
    interval = .025
    max_processes = 16
    max_threads = 256

    def __init__(self, proc=Path("/proc"), *, max_samples=200):
        self.proc = proc
        self.max_samples = max_samples
        self.samples = []
        self.stopped = Event()
        self.thread = None
        self.root_pid = None
        self.root_start = None
        self.error = None

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.stopped.set()
        if self.thread is not None:
            self.thread.join()

    def start(self, pid):
        self.root_pid = pid
        self.root_start = task_counters(self.proc / str(pid))["startTicks"]
        self.thread = Thread(target=self._run, name="owned-startup-cpu", daemon=True)
        self.thread.start()

    def snapshot(self):
        began = time.monotonic_ns()
        stamp = time.time_ns()
        root = self.proc / str(self.root_pid)
        if task_counters(root)["startTicks"] != self.root_start:
            raise RuntimeError("Owned app PID changed identity")
        pending = [self.root_pid]
        visited = set()
        tasks = []
        truncated = False
        for _ in range(self.max_processes):
            if not pending:
                break
            pid = pending.pop(0)
            visited.add(pid)
            try:
                for thread in (self.proc / str(pid) / "task").iterdir():
                    if len(tasks) >= self.max_threads:
                        truncated = True
                        break
                    try:
                        counters = task_counters(thread)
                    except OSError:
                        continue
                    tasks.append(dict(counters, pid=pid, tid=int(thread.name)))
                    try:
                        for child in (thread / "children").read_text().split():
                            child = int(child)
                            if child not in visited and child not in pending:
                                if len(pending) + len(visited) < self.max_processes:
                                    pending.append(child)
                                else:
                                    truncated = True
                    except OSError:
                        pass
            except OSError:
                continue
        return {
            "epochMs": stamp / 1e6,
            "monotonicNs": began,
            "collectionMs": (time.monotonic_ns() - began) / 1e6,
            "truncated": truncated,
            "tasks": tasks,
        }

    def _run(self):
        try:
            while not self.stopped.is_set() and len(self.samples) < self.max_samples:
                began = time.monotonic()
                self.samples.append(self.snapshot())
                self.stopped.wait(max(0, self.interval - (time.monotonic() - began)))
        except (OSError, ValueError, IndexError, RuntimeError) as error:
            self.error = str(error)

    def result(self):
        return {
            "rootPid": self.root_pid,
            "clockTicksPerSecond": os.sysconf("SC_CLK_TCK"),
            "nominalIntervalMs": self.interval * 1000,
            "limitReached": len(self.samples) == self.max_samples,
            "error": self.error,
            "samples": self.samples,
        }
