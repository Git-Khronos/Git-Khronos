import tempfile
import unittest
from pathlib import Path

from native_startup_process_cpu import StartupProcessCpu, task_counters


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
