"""Exact, account-bound pull-request filtering in the packaged desktop."""
import json

from native_worktree_scenarios import checkout_footprint


def qualify_hosted_pull_filters(driver, fixtures, report, output):
    from native_acceptance import open_ui

    repository = fixtures.repository("hosted-pull-filters", commits=1)
    target = "owned-fixture/filter-destination"
    fixtures.git(repository, "remote", "add", "origin", f"https://github.com/{target}.git")
    before = checkout_footprint(fixtures, repository, ("fixture.txt",))
    oid = fixtures.git(repository, "rev-parse", "HEAD")
    repo_identity = 9007199254740993

    def row(number, head, *, state="closed", author="owned-Bot[bot]", base="main", body="A fixed keyword"):
        return dict(
            number=number, head={"ref": head, "sha": oid}, state=state,
            user={"login": author}, base={"ref": base, "repo": {"id": repo_identity, "full_name": target}},
            title=f"Owned pull {number}", body=body,
        )

    config = dict(
        repository=target, repositoryId=repo_identity, oid=oid, allowWrites=True, actor="owned-reader",
        actorIds={"owned-reader": 501},
        pullFilterResponses={
            "1": [row(number, "owned/exact") for number in range(1, 26)],
            "2": [
                row(26, "owned/exact-followup"), row(27, "owned/exact"),
                row(28, "owned/exact-followup", state="open"),
                row(29, "owned/exact-followup", author="unrelated"),
                row(30, "owned/exact-followup", base="Main"),
                row(31, "owned/exact-followup", body="Missing the text"),
            ],
        },
    )
    gate = fixtures.hosting_gate
    config_path = gate / "config.json"
    old = config_path.read_bytes()
    ledger = gate / "requests.jsonl"

    def requests():
        return [json.loads(row) for row in ledger.read_text().splitlines()] if ledger.exists() else []

    config_path.write_text(json.dumps(config))
    try:
        repo_id = open_ui(driver, repository)
        driver.activate_visible_by_key(".workspace-toggle")
        driver.click_scrolled_text(".workspace-menu-actions button", "Reviews and checks", wait_for_ready=True)
        panel = "gk-hosting-panel"
        driver.click_scrolled_text(panel + " .pull-filters summary", "Filter pull requests across pages", wait_for_ready=True)
        for selector, value, event in [
            ("#hosting-state", "closed", "change"),
            ("#hosting-pull-text", "KEYWORD", "input"),
            ("#hosting-pull-author", "Owned-Bot[bot]", "input"),
            ("#hosting-pull-head", "owned/exact", "input"),
            ("#hosting-pull-base", "main", "input"),
        ]:
            driver.script("""const control = document.querySelector(arguments[0]);
              control.value = arguments[1]; control.dispatchEvent(new Event(arguments[2], {bubbles:true}));""",
                          selector, value, event)
        driver.click_visible(panel + " #hosting-pull-head + label input[type=checkbox]")
        start = len(requests())
        driver.activate_visible_by_key(panel + " button", "Load from GitHub")
        driver.wait("return document.querySelector('gk-hosting-panel').textContent.includes('No pull requests match on this page.')")
        driver.activate_visible_by_key(panel + " button", "Next hosted records page")
        driver.wait("return document.querySelector('gk-hosting-panel article h4')?.textContent.includes('#26')")
        assert driver.script("return [...document.querySelectorAll('gk-hosting-panel article h4')].map(node => node.textContent.trim())") == ["#26 Owned pull 26"]
        all_reads = requests()[start:]
        base_route = f"repos/{target}"
        query = base_route + "/pulls?state=closed&sort=created&direction=desc&per_page=25&page="
        assert [(item["method"], item["endpoint"]) for item in all_reads] == [
            ("GET", "user"), ("GET", base_route), ("GET", query + "1"),
            ("GET", "user"), ("GET", base_route), ("GET", query + "2"),
        ]
        config["actorIds"]["owned-reader"] = 777
        config_path.write_text(json.dumps(config))
        driver.activate_visible_by_key(panel + " button", "Previous hosted records page")
        driver.wait("return document.querySelector('gk-hosting-panel [role=alert]')?.textContent.includes('different GitHub account')")
        assert driver.script("return document.querySelectorAll('gk-hosting-panel article').length") == 0
        assert [(item["method"], item["endpoint"]) for item in requests()[start + len(all_reads):]] == [("GET", "user")]
        assert checkout_footprint(fixtures, repository, ("fixture.txt",)) == before
        (output / "filter-provider-requests.json").write_text(json.dumps(requests()[start:], indent=2) + "\n")
        report["scenarios"].append("native-hosted-exact-filters-page-through-no-match-and-refuse-account-change")
        return repository, repo_id
    finally:
        config_path.write_bytes(old)
