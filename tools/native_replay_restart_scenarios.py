"""Check the real Git sequencer across a packaged app restart."""
import json
import subprocess
import time

from native_worktree_scenarios import checkout_footprint


def _write_commit(fixtures, repo, file, content, summary):
    (repo / file).write_text(content)
    fixtures.git(repo, "add", "--", file)
    fixtures.git(repo, "commit", "-qm", summary)
    return fixtures.git(repo, "rev-parse", "HEAD")


def replay_restart(driver, fixtures, report):
    from native_acceptance import open_ui

    evidence = report["replayRestart"] = {}
    progress = '.history-operation-progress[aria-label="Git cherry-pick in progress"]'
    for action in ("continue", "abort"):
        repo = fixtures.repository("replay-restart-" + action, commits=2)
        base = fixtures.git(repo, "rev-parse", "HEAD")
        fixtures.git(repo, "checkout", "-qb", "source")
        first = _write_commit(fixtures, repo, "first.txt", "first replay\n", "Apply first step")
        second = _write_commit(fixtures, repo, "fixture.txt", "incoming replay\n", "Apply conflicting step")
        third = _write_commit(fixtures, repo, "third.txt", "third replay\n", "Apply final step")
        fixtures.git(repo, "checkout", "-q", "main")
        start = _write_commit(fixtures, repo, "fixture.txt", "receiving replay\n", "Receiving tip")
        draft = "Owned replay message draft: " + action
        repo_id = open_ui(driver, repo)
        # Set up an interrupted native sequencer exactly as command-line Git
        # can, then exercise the two separate actions through the packaged UI.
        command = subprocess.run(["git", "-C", str(repo), "cherry-pick", first, second, third],
                                 capture_output=True, env=fixtures.env, timeout=15)
        assert command.returncode == 1, (command.stdout, command.stderr)
        state = checkout_footprint(fixtures, repo)
        assert state["head"] != base and state["head"] != start
        assert fixtures.git(repo, "rev-parse", "HEAD^") == start
        assert fixtures.git(repo, "rev-parse", "CHERRY_PICK_HEAD") == second
        todo = (repo / ".git/sequencer/todo").read_text()
        assert [fixtures.git(repo, "rev-parse", line.split()[1]) for line in todo.splitlines()] == [second, third]
        stages = fixtures.git(repo, "ls-files", "--unmerged", "--", "fixture.txt")
        assert len(stages.splitlines()) == 3
        message_file = repo / ".git/MERGE_MSG"
        with message_file.open("ab") as stream:
            stream.write(("\n" + draft + "\n").encode())
        message = message_file.read_bytes()
        driver.wait(f"return !!document.querySelector({progress!r})", 60)
        restart = driver.restart_application()
        driver.wait(f"""return !!document.querySelector({progress!r})
          && document.querySelector({progress!r})?.querySelector('button.continue')?.disabled
          && document.querySelector('.status-repository-path')?.textContent.trim() === {json.dumps(str(repo))}""", 60)
        assert checkout_footprint(fixtures, repo) == state
        assert (repo / ".git/sequencer/todo").read_text() == todo
        assert (repo / ".git/MERGE_MSG").read_bytes() == message
        assert fixtures.git(repo, "ls-files", "--unmerged", "--", "fixture.txt") == stages
        assert fixtures.git(repo, "rev-parse", "CHERRY_PICK_HEAD") == second

        if action == "continue":
            driver.click_scrolled_text(".conflict-navigation button", "Show conflicted files", wait_for_ready=True)
            driver.click_scrolled_text('[title="Open Merge Tool for fixture.txt"]', "fixture.txt", wait_for_ready=True)
            driver.click_scrolled_text("gk-conflict-editor footer button", "Take Incoming", wait_for_ready=True)
            driver.wait(f"return document.querySelector({progress!r})?.querySelector('button.continue')?.disabled === false")
            driver.click_scrolled_text(progress + ' button.continue', "Continue", wait_for_ready=True)
        else:
            driver.click_scrolled_text(progress + ' button', "Abort", wait_for_ready=True)

        deadline = time.monotonic() + 10
        while (repo / ".git/sequencer").exists() and time.monotonic() < deadline:
            time.sleep(.04)
        assert not (repo / ".git/sequencer").exists()
        assert not (repo / ".git/CHERRY_PICK_HEAD").exists()
        driver.wait(f"return !document.querySelector({progress!r})")
        assert fixtures.git(repo, "status", "--porcelain") == ""
        assert fixtures.git(repo, "rev-parse", "refs/heads/source") == third
        head = fixtures.git(repo, "rev-parse", "HEAD")
        if action == "continue":
            subjects = fixtures.git(repo, "log", "--reverse", "--format=%s", f"{start}..HEAD").splitlines()
            assert subjects == ["Apply first step", "Apply conflicting step", "Apply final step"]
            assert (repo / "fixture.txt").read_text() == "incoming replay\n"
            assert (repo / "first.txt").read_text() == "first replay\n"
            assert (repo / "third.txt").read_text() == "third replay\n"
            assert draft in fixtures.git(repo, "log", "--format=%B", f"{start}..HEAD")
        else:
            assert head == start, (head, start)
            assert not (repo / "first.txt").exists()
            assert not (repo / "third.txt").exists()
            assert (repo / "fixture.txt").read_text() == "receiving replay\n"
        evidence[action] = {"restart": restart, "start": start, "head": head, "pending": todo.splitlines(),
                            "indexStagesPreserved": True, "gitMessageDraftPreserved": True}
        report["scenarios"].append("native-restarted-cherry-pick-" + action + "-preserves-sequence-and-draft")
    return repo, repo_id
