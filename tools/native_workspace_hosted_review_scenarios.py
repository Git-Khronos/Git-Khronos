"""Opt-in workspace reads with a bounded offline provider and a failed reload."""
import json

from native_worktree_scenarios import checkout_footprint


def workspace_hosted_reviews(driver, fixtures, report, output):
    from native_acceptance import open_ui

    repo = fixtures.repository("workspace-hosted", commits=3)
    slug = "owned-fixture/overview"
    fixtures.git(repo, "remote", "add", "origin", f"https://github.com/{slug}.git")
    before = checkout_footprint(fixtures, repo, ("fixture.txt",))
    gate = fixtures.hosting_gate
    config_path = gate / "config.json"
    initial = config_path.read_bytes()
    receipt = gate / "requests.jsonl"
    config = {"repository": slug, "allowDiscovery": True, "workspaceReviews": True}
    config_path.write_text(json.dumps(config))

    def requests():
        return [json.loads(row) for row in receipt.read_text().splitlines()] if receipt.exists() else []

    try:
        repo_id = open_ui(driver, repo)
        driver.activate_visible_by_key(".workspace-toggle")
        driver.click_scrolled_text(".workspace-menu-actions [role=menuitem]", "Repository overview", wait_for_ready=True)
        driver.click_scrolled_text('gk-workspace-center article input[type=checkbox]', wait_for_ready=True)
        driver.activate_visible_by_key("gk-workspace-center summary", "Hosted review summary")
        panel = "gk-workspace-hosted-reviews"
        driver.wait(f"return !!document.querySelector('{panel} select')")
        assert not requests()
        driver.activate_visible_by_key(panel + " button", "Identify current GitHub CLI account")
        driver.wait(f"return document.querySelectorAll('{panel} select')[1]?.options.length === 2")
        for index in (0, 1):
            assert driver.script(f"""const item = document.querySelectorAll('{panel} select')[arguments[0]];
                item.focus(); return document.activeElement === item && item.options.length === 2;""", index)
            driver.key("\ue015")  # Arrow down to the only configured choice.
            driver.wait(f"return document.querySelectorAll('{panel} select')[{index}].selectedIndex === 1")
        assert [row["endpoint"] for row in requests()] == ["user"]
        load = "Load selected hosted reviews (1)"
        driver.activate_visible_by_key(panel + " button", load)
        driver.wait(f"""return [...document.querySelectorAll('{panel} li button')].some(item =>
            item.textContent.trim() === '#17 Owned overview review' && item.parentElement.textContent.includes('Draft'))""")
        report["scenarios"].append("workspace-review-explicit-account-and-selected-fetch-remote")
        config_path.write_text(json.dumps(config | {"unavailable": True}))
        driver.activate_visible_by_key(panel + " button", load)
        driver.wait(f"return !!document.querySelector('{panel} [role=alert]')")
        assert driver.script(f"""return !document.querySelector('{panel} li button')
            && !!document.querySelector('gk-workspace-center article input:checked:not(:disabled)')""")
        for mode, guidance in (("sso", "single sign-on"), ("limit", "120 s")):
            config_path.write_text(json.dumps(config | {"readFailure": mode}))
            driver.activate_visible_by_key(panel + " button", load)
            driver.wait(f"""return document.querySelector('{panel} [role=alert]')?.textContent.includes({json.dumps(guidance)})""")
            assert driver.script(f"""return !document.querySelector('{panel}').textContent.includes('owned-private')
                && !document.querySelector('{panel} li button')""")
        report["scenarios"].append("workspace-github-sso-and-rate-limit-guidance-without-private-details")
        driver.activate_visible_by_key("gk-workspace-center button", "Refresh local state")
        driver.wait("return document.querySelector('gk-workspace-center article')?.textContent.includes('Read locally at')")
        prefix = "repos/" + slug
        page = prefix + "/pulls?state=open&sort=updated&direction=desc&per_page=6&page=1"
        rows = requests()
        (output / "workspace-review-reads.json").write_text(json.dumps(rows, indent=2) + "\n")
        assert all(row["method"] == "GET" for row in rows)
        assert [row["endpoint"] for row in rows] == ["user", "user", prefix, page, prefix, "user", prefix, page,
                                                      "user", prefix, "user", prefix]
        assert checkout_footprint(fixtures, repo, ("fixture.txt",)) == before
        report["scenarios"].append("workspace-review-provider-failure-keeps-local-refresh-usable")
        return repo, repo_id
    finally:
        config_path.write_bytes(initial)
