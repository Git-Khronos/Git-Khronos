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
