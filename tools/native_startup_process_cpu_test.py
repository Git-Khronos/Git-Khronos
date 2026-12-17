import tempfile
import unittest
from pathlib import Path

from native_startup_process_cpu import StartupProcessCpu, renderer_cpu_windows, task_counters


class StartupProcessCpuTest(unittest.TestCase):
    def write_task(self, proc, pid, tid, *, children="", schedstat=True, start=19):
        task = proc / str(pid) / "task" / str(tid)
        task.mkdir(parents=True)
        fields = ["S", *map(str, range(1, 25))]
        fields[19] = str(start)
        stat = f"{tid} (process ) name) {' '.join(fields)}\n"
        (task / "stat").write_text(stat)
        (task / "children").write_text(children)
        if schedstat:
            (task / "schedstat").write_text("400 200 3\n")
        if pid == tid:
            (proc / str(pid) / "stat").write_text(stat)
        return task

    def test_proc_fields_and_optional_scheduler_counters(self):
        with tempfile.TemporaryDirectory() as directory:
            proc = Path(directory)
            task = self.write_task(proc, 100, 100)
            self.assertEqual(task_counters(task), {
                "comm": "process ) name", "state": "S", "cpuTicks": 23,
                "startTicks": 19, "runtimeNs": 400, "runqueueWaitNs": 200,
            })
            self.assertNotIn("runtimeNs", task_counters(proc / "100"))

    def test_renderer_windows_use_only_interior_main_thread_samples(self):
        renderer = {"timeOrigin": 1000, "graphDomMs": 50, "graphAnimationFrameMs": 120,
                    "firstFileRowAnimationFrameMs": 130, "marks": [{"phase": "repository-active", "ms": 42}]}
        cpu = {"error": None, "samples": [
            {"epochMs": 1000 + ms, "monotonicNs": ms * 1_000_000, "collectionMs": 2, "truncated": False,
             "tasks": [{"comm": "WebKitWebProces", "pid": 42, "tid": 42, "startTicks": 1,
                        "runtimeNs": ms * 800_000, "runqueueWaitNs": ms * 20_000},
                       {"comm": "WebKitWebProces", "pid": 42, "tid": 43}]}
            for ms in (49, 51, 76, 101, 119, 122)
        ]}
        self.assertEqual(renderer_cpu_windows(cpu, renderer), {
            "graphDomToFrameCallback": {"elapsedMs": 70, "sampleSpanMs": 50, "sampleCount": 3,
                                        "runtimeMs": 40, "runqueueWaitMs": 1},
        })
        middle = cpu["samples"][2]
        task = middle["tasks"][0]
        for change in ({"truncated": True}, {"tasks": []}, {"tasks": [task, task]},
                       {"tasks": [task | {"startTicks": 2}]}, {"tasks": [task | {"runtimeNs": 0}]}):
            with self.subTest(change=change):
                cpu["samples"][2] = middle | change
                self.assertEqual(renderer_cpu_windows(cpu, renderer), {})
        cpu["samples"][2] = middle
        del task["runqueueWaitNs"]
        self.assertEqual(renderer_cpu_windows(cpu, renderer), {})
        self.assertEqual(renderer_cpu_windows({"error": "process exited"}, renderer), {})

    def test_traverses_thread_spawned_children_and_respects_limits(self):
        with tempfile.TemporaryDirectory() as directory:
            proc = Path(directory)
            self.write_task(proc, 100, 100)
            self.write_task(proc, 100, 101, children="200 210")
            self.write_task(proc, 200, 200)
            self.write_task(proc, 999, 999)
            probe = StartupProcessCpu(proc)
            probe.root_pid, probe.root_start = 100, 19
            self.assertEqual({t["tid"] for t in probe.snapshot()["tasks"]}, {100, 101, 200})
            probe.max_processes = 1
            limited = probe.snapshot()
            self.assertTrue(limited["truncated"])
            self.assertEqual({t["pid"] for t in limited["tasks"]}, {100})
            probe.root_start = 20
            with self.assertRaisesRegex(RuntimeError, "changed identity"):
                probe.snapshot()


if __name__ == "__main__":
    unittest.main()
