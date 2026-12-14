"""Prove exact PR commit paging and link dispatch without visiting GitHub."""
import json
from pathlib import Path
import os

from native_desktop_launcher_fixture import desktop_launcher_paths
from native_worktree_scenarios import checkout_footprint


def qualify_hosted_pull_commits(driver, fixtures, report, output):
    from native_acceptance import open_ui

    # On WSL the native opener prefers Windows, even with an owned xdg-open.
    windows_dirs = [Path("/mnt/c/Windows/System32/WindowsPowerShell/v1.0")]
    windows_dirs.extend(Path(entry) for entry in os.get_exec_path()
                        if entry.rstrip("/").lower().endswith("/windows/system32/windowspowershell/v1.0"))
    if any((directory / "powershell.exe").is_file() for directory in windows_dirs):
        raise RuntimeError("Run this suite with Windows host launchers isolated before testing links.")
    repository = fixtures.repository("hosted-pull-commits", commits=3)
    slug = "owned-fixture/pull-commits"
    fixtures.git(repository, "remote", "add", "origin", f"https://github.com/{slug}.git")
    head = fixtures.git(repository, "rev-parse", "HEAD")
    first = fixtures.git(repository, "rev-parse", "HEAD~1")
    base = fixtures.git(repository, "rev-parse", "HEAD~2")
    before = checkout_footprint(fixtures, repository, ("fixture.txt",))
    gate = fixtures.hosting_gate
    config_path = gate / "config.json"
    initial = config_path.read_bytes()
    receipt = gate / "requests.jsonl"
    launch, _ = desktop_launcher_paths(fixtures)
    config = {"repository": slug, "oid": head, "firstCommit": first, "baseOid": base, "allowPullCommitLists": True}
    config_path.write_text(json.dumps(config))

    def requests():
        return [json.loads(row) for row in receipt.read_text().splitlines()] if receipt.exists() else []

    def graph():
        return [row for row in requests() if row["endpoint"] == "graphql"]

    try:
        repo_id = open_ui(driver, repository)
        driver.activate_visible_by_key(".workspace-toggle")
        driver.click_scrolled_text(".workspace-menu-actions button", "Reviews and checks", wait_for_ready=True)
        driver.activate_visible_by_key("gk-hosting-panel button", "Load from GitHub")
        driver.activate_visible_by_key("gk-hosting-panel button", "Inspect #1")
        panel = "gk-hosted-pull-commits"
        driver.activate_visible_by_key(f"{panel} summary", "Commits in this pull request")
        assert not graph()
        driver.activate_visible_by_key(f"{panel} button", "Load pull request commits")
        driver.activate_visible_by_key(f"{panel} li button", "Owned first commit")
        driver.wait("return !!document.querySelector('[data-git-operation-status]')?.textContent.includes('Browser launch requested')")
        assert launch.read_bytes().split(b"\0")[:-1] == [f"https://github.com/{slug}/commit/{first}".encode()]
        driver.activate_visible_by_key(f"{panel} button", "Next commits page")
        driver.wait(f"return document.querySelector('{panel} li')?.textContent.includes('{head}')")
        assert [row["payload"]["variables"]["after"] for row in graph()] == [None, "owned-commit-cursor"]
        report["scenarios"].append("native-hosted-pr-commit-pages-and-exact-oid-link")
        config_path.write_text(json.dumps(config | {"movedHead": "f" * 40}))
        driver.activate_visible_by_key(f"{panel} button", "Previous commits page")
        driver.wait(f"return document.querySelector('gk-hosting-panel [data-hosted-error]')?.textContent.includes('pull request head changed')")
        assert driver.script(f"return !document.querySelector('[data-hosted-review-status], gk-hosted-pull-commits')")
        assert len(graph()) == 3 and all(row["method"] == "POST" and row["payload"]["query"].lstrip().startswith("query ") for row in graph())
        assert checkout_footprint(fixtures, repository, ("fixture.txt",)) == before
        (output / "hosted-pr-commit-requests.json").write_text(json.dumps(graph(), indent=2) + "\n")
        report["scenarios"].append("native-hosted-pr-head-change-clears-old-page-without-writing")
        return repository, repo_id
    finally:
        config_path.write_bytes(initial)
