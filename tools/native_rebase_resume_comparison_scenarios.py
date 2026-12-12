"""Check an app-reviewed linear rebase that stops and then continues."""
import json

from native_worktree_scenarios import checkout_footprint


def rebase_resume_comparison(driver, fixtures, report):
    from native_acceptance import open_ui

    repo = fixtures.repository("rebase-resume-comparison", commits=4)
    base, first, _, before = fixtures.git(repo, "rev-list", "--reverse", "main").splitlines()
    repo_id = open_ui(driver, repo)
    driver.click_visible('[aria-label="Commit actions for Native commit 000001"]')
    driver.click_scrolled_text('.context-menu [role="menuitem"]', "Edit history from this commit…",
                               wait_for_ready=True)
    driver.wait("return document.querySelectorAll('.interactive-rebase [data-rebase-oid]').length === 3;")
    script = """const row = document.querySelector('.interactive-rebase [data-rebase-oid="' + arguments[0] + '"]');
      const action = row.querySelector('select');
      action.value = arguments[1];
      action.dispatchEvent(new Event('change', {bubbles: true}));"""
    driver.script(script, first, "edit")
    driver.script(script, before, "reword")
    message = "Reworded after the Edit stop"
    driver.wait("return !!document.querySelector('.interactive-rebase textarea');")
    driver.script("""const editor = document.querySelector('.interactive-rebase textarea');
      editor.value = arguments[0]; editor.dispatchEvent(new Event('input', {bubbles: true}));""", message)
    driver.click_scrolled_text(".interactive-rebase button.primary", "Start Rebase", wait_for_ready=True)
    paused = """return document.querySelector('.rebase-progress strong')?.textContent.includes('PAUSED FOR EDIT')
      && document.querySelector('.rebase-progress .continue:not(:disabled)');"""
    driver.wait(paused)
    assert fixtures.git(repo, "rev-parse", "refs/heads/main") == before
    assert (repo / ".git/rebase-merge/onto").read_text().strip() == base
    stopped = checkout_footprint(fixtures, repo)
    restart = driver.restart_application()
    driver.wait(paused)
    assert checkout_footprint(fixtures, repo) == stopped

    driver.click_scrolled_text(".rebase-progress button.continue", "Continue", wait_for_ready=True)
    driver.wait("""return !document.querySelector('.rebase-progress')
      && document.querySelector('.activity-status')?.textContent.includes('Rebase complete');""")
    after = fixtures.git(repo, "rev-parse", "HEAD")
    assert after != before and fixtures.git(repo, "show", "-s", "--format=%s", after) == message
    assert fixtures.git(repo, "diff", "--name-only", before, after) == ""
    expected = fixtures.git(repo, "--no-replace-objects", "range-diff", "--no-color", "--no-dual-color",
                            "--no-notes", "--no-ext-diff", "--no-textconv", "--creation-factor=60",
                            f"{base}..{before}", f"{base}..{after}", "--")
    assert message in expected
    state = checkout_footprint(fixtures, repo)
    report["resumedRebase"] = {"base": base, "beforeTip": before, "afterTip": after,
                               "expected": expected, "restart": restart}

    driver.click_visible(".activity-status")
    driver.click_visible("#activity-tab-repository")
    driver.wait("""return [...document.querySelectorAll('#activity-log-panel .activity-line strong')]
      .some(entry => entry.textContent === 'Rebase complete');""")
    buttons = driver.script("""return [...document.querySelectorAll('#activity-log-panel .rebase-comparison-toggle')]
      .map(button => button.closest('.activity-line').querySelector('strong').textContent);""")
    report["resumedRebase"]["comparisonEntries"] = buttons
    assert buttons == ["Rebase complete"], f"The completed continuation should own the only comparison: {buttons}"
    driver.click_scrolled_text("#activity-log-panel .rebase-comparison-toggle",
                               "Compare before and after rebase", wait_for_ready=True)
    result = driver.wait("""return document.querySelector('pre[aria-label="Rebase range diff"]')?.textContent;""")
    assert result.strip() == expected, json.dumps({"expected": expected, "actual": result})
    assert checkout_footprint(fixtures, repo) == state
    driver.click_visible('[aria-label="Close Activity Logs"]')
    report["scenarios"].append("native-reviewed-rebase-continuation-compares-only-its-captured-git-revisions")
    return repo, repo_id
