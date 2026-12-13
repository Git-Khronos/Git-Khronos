"""Owned GitHub reviewer scope and reconciliation; no real API requests."""
import json

from native_worktree_scenarios import checkout_footprint


def qualify_hosted_reviewers(driver, fixtures, report, output):
    from native_acceptance import open_ui

    repository = fixtures.repository("hosted-reviewers", commits=2)
    repo = "owned-fixture/reviewer-test"
    fixtures.git(repository, "remote", "add", "origin", f"https://github.com/{repo}.git")
    head = fixtures.git(repository, "rev-parse", "HEAD")
    before = checkout_footprint(fixtures, repository, ("fixture.txt",))
    gate = fixtures.hosting_gate
    config_path = gate / "config.json"
    initial = config_path.read_bytes()
    receipt = gate / "requests.jsonl"
    endpoint = f"repos/{repo}/pulls/1/requested_reviewers"
    config_path.write_text(json.dumps({
        "repository": repo, "repositoryId": 9007199254740993, "oid": head,
        "actor": "owned-author", "allowWrites": True, "allowReviewerRequests": True,
        "uncertainAfterWrite": True,
    }))

    def requests():
        return [json.loads(row) for row in receipt.read_text().splitlines()] if receipt.exists() else []

    def posts():
        return [row for row in requests() if row["method"] == "POST"]

    try:
        repo_id = open_ui(driver, repository)
        driver.activate_visible_by_key(".workspace-toggle")
        driver.click_scrolled_text(".workspace-menu-actions button", "Reviews and checks", wait_for_ready=True)
        driver.activate_visible_by_key("gk-hosting-panel button", "Load from GitHub")
        driver.activate_visible_by_key("gk-hosting-panel button", "Inspect #1")
        driver.activate_visible_by_key("gk-hosting-panel button", "Request reviewers")
        write = "gk-hosted-write-panel"
        assert not any(row["endpoint"].endswith(("/collaborators", "/teams"))
                       or "/collaborators?" in row["endpoint"] or "/teams?" in row["endpoint"] for row in requests())
        driver.activate_visible_by_key(write + " button", "List eligible collaborators")
        driver.activate_visible_by_key(write + " button", "@owned-reviewer")
        assert "owned-reader" not in driver.script("return document.querySelector(arguments[0]).textContent", write)
        # The inspected head moves between user and team discovery.
        original = config_path.read_bytes()
        moved = json.loads(original)
        moved["oid"] = fixtures.git(repository, "rev-parse", "HEAD~1")
        config_path.write_text(json.dumps(moved))
        driver.activate_visible_by_key(write + " button", "List eligible teams")
        driver.wait("""return document.querySelector('gk-hosted-write-panel [role=alert]')?.textContent.includes('changed')
            && !document.querySelector('[data-hosted-review-status], [aria-label="Selected reviewers"], [aria-label="Eligible reviewers"]')
            && [...document.querySelectorAll('gk-hosted-write-panel button')].some(b =>
                b.textContent.trim() === 'Prepare submission preview' && b.matches(':disabled'))""")
        assert not posts()
        report["scenarios"].append("reviewer-discovery-head-change-retires-inspection-and-selection")
        driver.activate_visible_by_key(write + " button", "Close submission")
        config_path.write_bytes(original)
        driver.activate_visible_by_key("gk-hosting-panel button", "Load from GitHub")
        driver.activate_visible_by_key("gk-hosting-panel button", "Inspect #1")
        driver.activate_visible_by_key("gk-hosting-panel button", "Request reviewers")
        driver.activate_visible_by_key(write + " button", "List eligible collaborators")
        driver.activate_visible_by_key(write + " button", "@owned-reviewer")
        driver.activate_visible_by_key(write + " button", "List eligible teams")
        driver.activate_visible_by_key(write + " button", "Team owned-team")
        driver.activate_visible_by_key(write + " button", "Prepare submission preview")
        texts = driver.wait("""return [...document.querySelectorAll(
            '[data-write-preview] ul[aria-label="Reviewers to request"] li')].map(node => node.textContent)""")
        assert texts == ["@owned-reviewer", "Team owned-team"]
        assert not posts()
        driver.activate_visible_by_key(write + " button", "Request reviewed recipients on #1")
        driver.wait("""return document.querySelector('[data-write-receipt]')?.textContent.includes('Not confirmed: Team owned-team')""")
        result = driver.script("return document.querySelector('[data-write-receipt]').textContent")
        assert "Now requested: @owned-reviewer" in result and "did not acknowledge" in result
        assert [(row["endpoint"], row["actor"], row["payload"]) for row in posts()] == [
            (endpoint, "owned-author", {"reviewers": ["owned-reviewer"], "team_reviewers": ["owned-team"]})]
        assert checkout_footprint(fixtures, repository, ("fixture.txt",)) == before
        (output / "reviewer-provider-requests.json").write_text(json.dumps(requests(), indent=2) + "\n")
        report["scenarios"].append("native-hosted-exact-reviewer-submit-reconciles-partial-effect-without-replay")
        return repository, repo_id
    finally:
        config_path.write_bytes(initial)
