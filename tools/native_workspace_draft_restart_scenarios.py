"""Qualify draft and view restoration across two owned workspaces."""
import json

from native_worktree_scenarios import checkout_footprint


def workspace_draft_restart(driver, fixtures, report):
    from native_acceptance import seed_commit_draft

    active, away = [
        fixtures.repository(name, commits=commits)
        for name, commits in (("primary-draft-checkout", 3), ("inactive-draft-checkout", 2))
    ]
    layout, expected, before = [], {}, {}
    workspaces = (("Primary draft", active), ("Inactive draft", away), ("Shared checkout draft", active))
    for key, repo in workspaces[:2]:
        branch = repo.name + "-branch"
        fixtures.git(repo, "switch", "-qc", branch)
        path = repo / "fixture.txt"
        path.write_text(f"{key} staged edit\n")
        fixtures.git(repo, "add", "--", path.name)
        path.write_text(f"{key} unstaged edit\n")
        before[key] = checkout_footprint(fixtures, repo)
    before["Shared checkout draft"] = before["Primary draft"]
    for key, repo in workspaces:
        layout.append({"id": key.lower().replace(" ", "-"), "name": key,
                       "repositoryPaths": [str(repo)], "activeRepositoryPath": str(repo)})
        expected[key] = [f"{key} summary", f"{key} body\nsecond paragraph"]

    driver.wait("return !!document.querySelector('gk-root')")
    driver.script("""localStorage.clear();
      localStorage.setItem('git-khronos.workspaces.v1', JSON.stringify(arguments[0]));
      localStorage.setItem('git-khronos.active-workspace.v1', arguments[0][0].id);""", layout)
    driver.reload()

    def wait_checkout(workspace, repo):
        key = workspace["name"]
        state = before[key]
        driver.wait(f"""return document.querySelector('.workspace-toggle')?.getAttribute('aria-label') === {json.dumps('Workspace: ' + key)}
          && document.querySelector('.status-repository-path')?.textContent.trim() === {json.dumps(str(repo))}
          && document.querySelector('.status-branch')?.getAttribute('title') === {json.dumps(f"View {state['branch']} at {state['head'][:8]}")}
          && !!document.querySelector('#commit-summary:not(:disabled)');""")

    def switch(workspace, repo):
        driver.click_visible(".workspace-toggle")
        item = '.workspace-list [role=menuitemradio][aria-label^=' + json.dumps(workspace["name"] + ",") + ']'
        driver.click_visible(item)
        wait_checkout(workspace, repo)

    def draft():
        return driver.script("""return ['#commit-summary', '#commit-description']
          .map(selector => document.querySelector(selector)?.value ?? null);""")

    def enter(workspace, repo):
        summary, body = expected[workspace["name"]]
        seed_commit_draft(driver, repo, summary)
        driver.script("""const field = document.querySelector('#commit-description');
          field.value = arguments[0]; field.dispatchEvent(new Event('input', { bubbles: true }));""", body)
        assert draft() == [summary, body]

    wait_checkout(layout[0], active)
    enter(layout[0], active)
    driver.click_visible('.commit-panel [data-file-view-mode="tree"]')
    switch(layout[1], away)
    enter(layout[1], away)
    switch(layout[2], active)
    assert draft() == ["", ""], "A second workspace visiting the same checkout must not inherit the first workspace's draft."
    enter(layout[2], active)
    switch(layout[0], active)
    assert draft() == expected[layout[0]["name"]]
    # The latest active edit must survive without another tab/workspace handoff.
    expected[layout[0]["name"]][0] += " edited after switching back"
    seed_commit_draft(driver, active, expected[layout[0]["name"]][0])
    assert draft() == expected[layout[0]["name"]]
    driver.click_visible('[aria-label="Push after committing"]')

    restart = driver.restart_application()
    wait_checkout(layout[0], active)
    assert driver.script("""return document.querySelector('.commit-panel [data-file-view-mode="tree"]')
      ?.getAttribute('aria-pressed') === 'true';""")
    assert driver.script("""return document.querySelector('[aria-label="Push after committing"]')?.checked === false;""")
    observed = {layout[0]["name"]: draft()}
    switch(layout[1], away)
    observed[layout[1]["name"]] = draft()
    switch(layout[2], active)
    observed[layout[2]["name"]] = draft()
    switch(layout[0], active)
    assert observed[layout[0]["name"]] == draft()

    for key, repo in workspaces:
        assert checkout_footprint(fixtures, repo) == before[key]
    report["draftRestart"] = {"restart": restart, "activePath": str(active), "treeViewRestored": True,
                               "readOnlyCheckoutState": True, "observed": observed}
    assert observed == expected, (observed, expected)
    report["scenarios"].append("native-workspace-restart-restores-independent-commit-drafts-and-view-without-writing")
    return active, driver.invoke("open_repository", path=str(active))["id"]
