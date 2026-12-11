"""Interrupted reviewed hard reset against owned, extracted-app fixtures."""
import os
import shlex
import shutil
import time

from native_worktree_scenarios import checkout_footprint


def hard_reset_environment(fixtures):
    git = shutil.which("git", path=fixtures.env.get("PATH"))
    if not git:
        raise RuntimeError("Git is required for hard-reset acceptance")
    gate = fixtures.root / "hard-reset-gate"
    bin_dir = gate / "bin"
    bin_dir.mkdir(parents=True, mode=0o700)
    fixtures.hard_reset_gate = gate
    shim = bin_dir / "git"
    shim.write_text(f"""#!/bin/sh
set -eu
gate={shlex.quote(str(gate))}
real_git={shlex.quote(git)}
if [ "${{1-}}" = -C ] && [ -f "$gate/target" ] && [ "${{2-}}" = "$(cat "$gate/target")" ]; then
  phase=$(cat "$gate/phase")
  case "$phase:${{3-}}:${{4-}}:${{5-}}" in
    before-refs:update-ref:--no-deref:--stdin|before-reset:reset:--no-recurse-submodules:--hard)
      printf '%s\\n' "$phase" > "$gate/signal"
      kill -KILL "$$"
      ;;
    after-refs:update-ref:--no-deref:--stdin|after-reset:reset:--no-recurse-submodules:--hard)
      "$real_git" "$@"
      printf '%s\\n' "$phase" > "$gate/signal"
      kill -KILL "$$"
      ;;
  esac
fi
exec "$real_git" "$@"
""")
    shim.chmod(0o700)
    return {"PATH": str(bin_dir) + os.pathsep + fixtures.env.get("PATH", os.defpath)}


def hard_reset_recovery(driver, fixtures, report):
    from native_acceptance import open_ui

    gate = fixtures.hard_reset_gate
    proof = report["hardResetRecovery"] = {}
    file = "fixture.txt"

    for phase in ("before-refs", "after-refs", "before-reset", "after-reset"):
        repository = fixtures.repository("owned-hard-reset-" + phase, commits=3)
        original = fixtures.git(repository, "rev-parse", "HEAD")
        target = fixtures.git(repository, "rev-parse", "HEAD~2")
        payload = repository / file
        payload.write_text("staged before reset\n")
        fixtures.git(repository, "add", file)
        payload.write_text("unstaged over staged before reset\n")
        before = checkout_footprint(fixtures, repository, (file,))
        index_entry = fixtures.git(repository, "ls-files", "--stage", "--", file)
        repo_id = open_ui(driver, repository)
        driver.context_click(f'.commit-row[data-commit-oid="{target}"] .commit-main')
        driver.click_scrolled_text('.graph-action-menu [role="menuitem"]', "Reset to this commit…", wait_for_ready=True)
        dialog = '[aria-labelledby="history-confirmation-title"]'
        driver.click_visible(dialog + ' label.hard')
        driver.wait(f"return document.querySelector({dialog!r})?.querySelector('.confirm-action:not(:disabled)')?.textContent.trim() === 'Reset hard'")
        (gate / "phase").write_text(phase)
        (gate / "signal").unlink(missing_ok=True)
        (gate / "target").write_text(str(repository))
        try:
            driver.click_visible(dialog + ' .confirm-action', "Reset hard")
            driver.wait(f"""return !!document.querySelector({dialog!r})?.querySelector('[role=alert]')
              && !!document.querySelector({dialog!r})?.querySelector('button:not(:disabled)')""")
            assert (gate / "signal").read_text().strip() == phase
        finally:
            (gate / "target").unlink(missing_ok=True)

        observed = checkout_footprint(fixtures, repository, (file,))
        captures = driver.invoke("load_operation_recoveries", repoId=repo_id)
        if phase != "after-reset":
            for field in ("head", "branch", "status", "files", "configSha256"):
                assert observed[field] == before[field], (phase, field)
            assert fixtures.git(repository, "ls-files", "--stage", "--", file) == index_entry
        if phase == "before-refs":
            assert captures == []
            assert observed["references"] == before["references"]
            proof[phase] = {"head": original, "unchanged": True, "captures": 0}
            report["scenarios"].append("native-interrupted-reset-before-publication-does-not-change-checkout")
            driver.key("\ue00c")
            continue

        if phase == "after-refs":
            assert captures == [], "Unpublished metadata must not become a selectable recovery"
            refs_before = set(before["references"].splitlines())
            refs_after = set(observed["references"].splitlines())
            assert refs_before <= refs_after
            extra = sorted(line.split() for line in refs_after - refs_before)
            assert len(extra) == 2 and all(ref.startswith("refs/git-khronos/recovery/") for _, ref in extra)
            protected = {ref.rsplit("-", 1)[-1]: oid for oid, ref in extra}
            assert protected["head"] == original
            assert fixtures.git(repository, "show", f"{protected['changes']}^2:{file}") == "staged before reset"
            assert fixtures.git(repository, "show", f"{protected['changes']}:{file}") == "unstaged over staged before reset"
            assert driver.script(f"return document.querySelector({dialog!r})?.querySelector('.confirm-action')?.disabled")
            proof[phase] = {"head": original, "publishedRefs": extra, "captures": 0, "unchanged": True}
            report["scenarios"].append("native-interrupted-reset-with-refs-but-no-record-refuses-without-resetting")
            driver.key("\ue00c")
            continue

        assert len(captures) == 1, captures
        capture = captures[0]
        assert capture["headOid"] == original and capture["snapshotOid"]
        assert fixtures.git(repository, "rev-parse", capture["headReference"]) == original
        snapshot = capture["snapshotOid"]
        assert fixtures.git(repository, "show", f"{snapshot}^2:{file}") == "staged before reset"
        assert fixtures.git(repository, "show", f"{snapshot}:{file}") == "unstaged over staged before reset"
        if phase == "after-reset":
            assert observed["head"] == target
            assert fixtures.git(repository, "status", "--porcelain") == ""
        restart = driver.restart_application()
        repo_id = open_ui(driver, repository)
        driver.click_visible('[aria-label="Main menu"]')
        driver.click_visible('.app-menu-popover [role="menuitem"] strong', "Recovery History")
        card = f'.operation-capture[data-capture-id="{capture["id"]}"]'
        driver.wait(f"return document.querySelector({card!r})?.textContent.includes('History and tracked contents')")
        driver.click_text(card + ' [data-capture-action="restore"]', "Restore on new branch...")
        field = card + ' [name="recoveryCaptureBranch"]'
        driver.wait(f"return !!document.querySelector({field!r})")
        branch = "owned-reset-recovered"
        driver.script("""const input = document.querySelector(arguments[0]);
          input.value = arguments[1]; input.dispatchEvent(new Event('input', {bubbles:true}));""", field, branch)
        submit = card + ' button[type="submit"]'
        if phase == "before-reset":
            assert driver.script(f"""return document.querySelector({submit!r})?.disabled
              && document.querySelector({card!r})?.textContent.includes('Save current changes')""")
            assert checkout_footprint(fixtures, repository, (file,)) == observed
            proof[phase] = {"head": original, "capture": capture["id"], "restart": restart, "dirtyRestoreRefused": True}
            report["scenarios"].append("native-interrupted-reset-keeps-durable-capture-and-refuses-dirty-restore")
            driver.key("\ue00c")
            continue

        driver.click_text(submit, "Restore and switch")
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            if fixtures.git(repository, "branch", "--show-current") == branch and payload.read_text() == "unstaged over staged before reset\n":
                break
            time.sleep(.04)
        assert fixtures.git(repository, "branch", "--show-current") == branch
        assert fixtures.git(repository, "rev-parse", "HEAD") == original
        assert fixtures.git(repository, "rev-parse", "refs/heads/main") == target
        assert fixtures.git(repository, "ls-files", "--stage", "--", file) == index_entry
        assert payload.read_text() == "unstaged over staged before reset\n"
        assert fixtures.git(repository, "status", "--porcelain") == before["status"]
        proof[phase] = {"original": original, "resetTarget": target, "capture": capture["id"], "restart": restart,
                        "restoredIndexAndWorktree": True}
        report["scenarios"].append("native-interrupted-reset-after-git-success-restores-original-head-and-tracked-edits")

    return repository, repo_id
