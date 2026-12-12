"""Exact local branch creation through the packaged provider issue view."""
import json

from native_worktree_scenarios import checkout_footprint


def qualify_issue_branch(driver, fixtures, report, output):
    from native_acceptance import open_ui

    repository = fixtures.repository("owned-hosted-issue-branch", commits=2)
    repo_name = "owned-fixture/issue-branch"
    git = lambda *args: fixtures.git(repository, *args)
    base = git("rev-parse", "HEAD~1")
    git("branch", "release/topic", base)
    git("remote", "add", "origin", f"https://github.com/{repo_name}.git")
    (repository / "fixture.txt").write_text("dirty owned checkout retained\n")
    before = checkout_footprint(fixtures, repository)
    gate = fixtures.hosting_gate
    config_path = gate / "config.json"
    old = config_path.read_bytes()
    config_path.write_text(json.dumps({"repository": repo_name, "oid": git("rev-parse", "HEAD")}))
    panel = "gk-hosted-issue-branch"
    try:
        repo_id = open_ui(driver, repository)
        driver.activate_visible_by_key(".workspace-toggle")
        driver.click_scrolled_text(".workspace-menu-actions button", "Reviews and checks", wait_for_ready=True)
        driver.wait("return !!document.querySelector('#hosting-section')")
        driver.script("""const field = document.querySelector('#hosting-section');
          field.value = 'issues'; field.dispatchEvent(new Event('change', {bubbles:true}));""")
        driver.activate_visible_by_key("gk-hosting-panel button", "Load from GitHub")
        driver.activate_visible_by_key("gk-hosting-panel button", "Review local branch for issue #1")
        driver.wait(f"""return document.querySelector({panel!r})?.textContent.includes({json.dumps(f"https://github.com/{repo_name}/issues/1")});""")
        for selector, value, event in [
            ("#issue-branch-name", "fix/owned-issue-1", "input"),
            ("#issue-branch-base", "release/topic", "change"),
        ]:
            driver.script("""const field = document.querySelector(arguments[0]);
              field.value = arguments[1]; field.dispatchEvent(new Event(arguments[2], {bubbles:true}));""",
                          selector, value, event)
        driver.activate_visible_by_key(panel + " button", "Review local branch")
        driver.wait(f"return document.querySelector('[data-issue-branch-review]')?.textContent.includes({json.dumps(base)})")
        assert checkout_footprint(fixtures, repository) == before
        driver.activate_visible_by_key(panel + " button", "Create reviewed local branch")
        driver.wait(f"return document.querySelector({panel!r} + ' [role=status]')?.textContent.includes('Created local branch')")
        after = checkout_footprint(fixtures, repository)
        assert sorted(after.pop("references").splitlines()) == sorted(
            before.pop("references").splitlines() + [base + " refs/heads/fix/owned-issue-1"])
        assert after == before
        reads = [json.loads(row) for row in (gate / "requests.jsonl").read_text().splitlines()]
        assert reads and all(row["method"] == "GET" and row["endpoint"].startswith("repos/" + repo_name + "/issues?") for row in reads)
        (output / "issue-branch-provider-reads.json").write_text(json.dumps(reads, indent=2) + "\n")
        report["scenarios"].append("native-github-issue-review-creates-one-pinned-local-ref-without-checkout-or-provider-write")
        return repository, repo_id
    finally:
        config_path.write_bytes(old)
