"""Qualify local attachment with the package, an owned TLS endpoint, and real Git."""
import json

from native_repository_navigation import open_gitlab_catalogue
from native_worktree_scenarios import checkout_footprint


def qualify_gitlab_fork_remote(driver, fixtures, report, output):
    from native_acceptance import open_ui

    gate, origin = fixtures.gitlab_gate, fixtures.gitlab_origin
    repository = fixtures.repository("owned-gitlab-fork-attachment", commits=1)
    source = "team/subgroup/owned-project"
    fork = "owned-reader/local-fork"
    source_url = f"{origin}/{source}.git"
    fetch_url = f"{origin}/{fork}.git"
    push_url = f"ssh://git@owned-ssh.example.test:2222/{fork}.git"
    git = lambda *args: fixtures.git(repository, *args)
    git("remote", "add", "origin", source_url)
    git("remote", "add", "fork-old", "https://owned-previous.example.test/old.git")
    git("config", "remote.fork-old.fetch", "+refs/heads/topic:refs/remotes/fork-old/topic")
    git("config", "branch.main.remote", "origin")
    config = repository / ".git/config"
    before = checkout_footprint(fixtures, repository)
    original_config = config.read_bytes()
    candidate = {
        "id": 202, "name": "Owned fork", "path_with_namespace": fork,
        "web_url": origin + "/" + fork, "description": None, "default_branch": "main",
        "visibility": "private", "archived": False, "empty_repo": False, "import_status": "finished",
        "namespace": {"id": 55, "name": "Owned reader", "path": "owned-reader", "kind": "user", "full_path": "owned-reader"},
        "forked_from_project": {"id": 101, "path_with_namespace": source},
        "http_url_to_repo": fetch_url, "ssh_url_to_repo": push_url,
    }
    routes = gate / "fork-resources.json"
    overrides = gate / "project-overrides.json"
    ledger = gate / "requests.jsonl"

    def set_provider(project):
        routes.write_text(json.dumps({
            "/api/v4/projects/101/forks?per_page=20&page=1&order_by=id&sort=asc": [candidate],
            "/api/v4/projects/202": project,
        }))

    set_provider(candidate)
    overrides.write_text(json.dumps({"http_url_to_repo": source_url}))

    def click(text, scope="gk-gitlab-projects"):
        driver.click_scrolled_text(scope + " button", text, wait_for_ready=True)

    def set_field(selector, value, event="input"):
        driver.wait(f"return !!document.querySelector({selector!r}) && !document.querySelector({selector!r}).matches(':disabled')")
        driver.script("""const e = document.querySelector(arguments[0]);
          e.value = arguments[1]; e.dispatchEvent(new Event(arguments[2], {bubbles:true}));""", selector, value, event)

    panel = "gk-gitlab-fork-remote"
    parent = "gk-gitlab-forks"

    def review(replacement=False):
        if replacement:
            set_field("#gk-gitlab-remote-change", "replace", "change")
            set_field("#gk-gitlab-remote-existing", "fork-old", "change")
        set_field("#gk-gitlab-push-transport", "ssh", "change")
        click("Prepare remote review", panel)
        driver.wait(f"""const review = document.querySelector('[data-gitlab-remote-review]');
          return review?.textContent.includes({json.dumps(fetch_url)}) && review.textContent.includes({json.dumps(push_url)});""")

    try:
        repo_id = open_ui(driver, repository)
        open_gitlab_catalogue(driver)
        set_field("#gitlab-origin", origin)
        set_field("#gitlab-token", "owned-api-fixture-token")
        click("Connect to GitLab")
        driver.wait("return !!document.querySelector('#gitlab-account')?.value")
        assert not driver.invoke("gitlab_connections")[0]["canCreateFork"]
        click("Load GitLab projects")
        click("Browse forks of " + source)
        click("Inspect fork " + fork, parent)
        click("Review attaching a local remote", parent)
        review()
        assert config.read_bytes() == original_config
        click("Apply reviewed remote", panel)
        driver.wait(f"return document.querySelector({panel!r})?.textContent.includes('Remote fork added.')")
        assert git("remote", "get-url", "fork") == fetch_url
        assert git("remote", "get-url", "--push", "fork") == push_url
        report["scenarios"].append("native-gitlab-owned-fork-adds-only-explicitly-reviewed-local-urls")

        click("Close remote attachment", panel)
        click("Review attaching a local remote", parent)
        review(replacement=True)
        before_drift = config.read_bytes()
        set_provider({**candidate, "ssh_url_to_repo": push_url.replace("owned-ssh", "changed-ssh")})
        click("Apply reviewed remote", panel)
        driver.wait(f"return document.querySelector({panel!r} + ' [role=alert]')?.textContent.includes('changed after review')")
        assert config.read_bytes() == before_drift
        report["scenarios"].append("native-gitlab-fork-provider-url-drift-does-not-write-local-config")

        set_provider(candidate)
        review(replacement=True)
        click("Apply reviewed remote", panel)
        driver.wait(f"return document.querySelector({panel!r})?.textContent.includes('Remote fork-old updated.')")
        assert git("remote", "get-url", "fork-old") == fetch_url
        assert git("remote", "get-url", "--push", "fork-old") == push_url
        assert git("remote", "get-url", "origin") == source_url
        assert git("config", "--get", "remote.fork-old.fetch") == "+refs/heads/topic:refs/remotes/fork-old/topic"
        assert git("config", "--get", "branch.main.remote") == "origin"
        after = checkout_footprint(fixtures, repository)
        assert before.pop("configSha256") != after.pop("configSha256") and before == after
        reads = [json.loads(row) for row in ledger.read_text().splitlines()]
        assert reads and all(row["method"] == "GET" and row["credentialMatched"] and not row["destination"] for row in reads)
        (output / "gitlab-fork-remote-http.json").write_text(json.dumps(reads, indent=2) + "\n")
        report["scenarios"].append("native-gitlab-fork-replaces-one-remote-without-fetch-push-or-other-config-changes")
        return repository, repo_id
    finally:
        routes.unlink(missing_ok=True)
        overrides.unlink(missing_ok=True)
