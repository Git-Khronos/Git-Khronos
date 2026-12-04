"""Measure Repository Files filtering through the packaged WebView and real Git."""
import json
import time
from datetime import datetime


def listing_processes(trace, start):
    def epoch_ms(timestamp):
        return datetime.fromisoformat(timestamp.replace("Z", "+00:00")).timestamp() * 1000

    starts = {}
    processes = []
    with trace.open("rb") as stream:
        stream.seek(start)
        for line in stream:
            event = json.loads(line)
            sid = event["sid"]
            if event["event"] == "start":
                args = event["argv"]
                if "ls-files" in args and "-z" in args and ("--cached" in args or "--others" in args):
                    starts[sid] = ("tracked" if "--cached" in args else "ignored" if "--ignored" in args
                                   else "untracked", event["time"])
            elif event["event"] == "exit" and sid in starts:
                kind, timestamp = starts.pop(sid)
                processes.append((kind, epoch_ms(timestamp), epoch_ms(event["time"])))
    assert not starts, "Read listing timings before the underlying Git processes finished"
    return processes


def measure_file_filter(driver, fixtures, report):
    from native_acceptance import open_ui

    repository = fixtures.repository("repository-file-filter", commits=1)
    for folder in range(50):
        directory = repository / f"group-{folder:02d}"
        directory.mkdir()
        for entry in range(500):
            (directory / f"file-{entry:04d}").touch()
    (repository / ".gitignore").write_text("ignored/\n")
    (repository / "needle-one").touch()
    (repository / "needle-two").touch()
    fixtures.git(repository, "add", "--all")
    fixtures.git(repository, "commit", "-qm", "Populate file browser")
    ignored = repository / "ignored"
    ignored.mkdir()
    for index in range(5000):
        (ignored / str(index)).touch()
    (repository / "untracked.txt").touch()
    repo_id = open_ui(driver, repository)
    driver.click(".workspace-toggle")
    driver.click_scrolled_text(".workspace-menu-actions [role=menuitem]", "Repository files", wait_for_ready=True)
    full_page = "return document.querySelectorAll('gk-workspace-center .file-entry').length === 200"
    driver.wait(full_page)
    search = driver.wait("return document.querySelector('gk-workspace-center .file-tools input[type=search]')")
    element = search["element-6066-11e4-a52e-4f735466cecf"]
    driver.click_visible("gk-workspace-center .file-tools input[type=search]")
    driver.script("""const field = arguments[0], panel = field.closest('gk-workspace-center');
      const state = window.filterTiming = {inputs: [], ready: null};
      field.addEventListener('input', event => {
        if (event.isTrusted) state.inputs.push({value: field.value, at: performance.now(), epoch: Date.now()});
      });
      new MutationObserver(() => {
        if (state.ready !== null || field.value !== 'needle-two') return;
        const rows = panel.querySelectorAll('.file-entry code');
        if (rows.length === 1 && rows[0].textContent === field.value) state.ready = performance.now();
      }).observe(panel, {childList:true, subtree:true, characterData:true});""", search)
    trace = fixtures.root / "file-filter-git.jsonl"
    samples = report["repositoryFileFilter"] = []
    for paced in [False, True] * 5:
        start = trace.stat().st_size
        driver.script("window.filterTiming.inputs = []; window.filterTiming.ready = null")
        for text in (["needle-", "two"] if paced else ["needle-two"]):
            driver.request("POST", driver.path(f"element/{element}/value"), {"text": text})
            if text == "needle-":
                time.sleep(.18)  # Just beyond the 150 ms debounce.
        timing = driver.wait("return window.filterTiming.ready !== null && window.filterTiming")
        inputs = timing["inputs"]
        assert inputs and inputs[-1]["value"] == "needle-two"
        processes = listing_processes(trace, start)
        tracked = sorted(begin for kind, begin, _ in processes if kind == "tracked")
        ignored_exits = sorted(end for kind, _, end in processes if kind == "ignored")
        assert len(tracked) == len(ignored_exits) and len(tracked) in (1, 2), processes
        next_input = next((sample["epoch"] for sample in inputs if sample["value"].startswith("needle-t")), None)
        assert next_input is not None
        samples.append({
            "paced": paced, "lastInputToResultDomMs": round(timing["ready"] - inputs[-1]["at"], 1),
            "listings": len(tracked), "listingGitProcesses": len(processes),
            "gitWindowMs": round(max(ignored_exits) - min(tracked), 1),
            "oldListingActiveAtNextInput": len(tracked) == 2 and tracked[0] <= next_input < ignored_exits[0],
            "listingGitWindowsOverlap": len(tracked) == 2 and tracked[1] < ignored_exits[0],
        })
        driver.key("a", modifiers=("\ue009",))
        driver.key("\ue003")
        driver.wait(full_page)
    report["scenarios"].append("large-repository-file-filter-trusted-input-to-matching-result")
    return repository, repo_id
