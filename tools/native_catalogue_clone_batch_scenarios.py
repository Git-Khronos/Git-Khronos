"""Check both catalogue queues with real Git and owned provider metadata."""
import json
from pathlib import Path

from native_repository_navigation import open_gitlab_catalogue
from native_worktree_scenarios import checkout_footprint


def qualify_catalogue_clone_batch(driver, fixtures, report, output):
    from native_acceptance import open_ui

    current = fixtures.repository("catalogue-keep-open", commits=1)
    sources = [fixtures.repository("catalogue-batch-source-" + str(i), commits=i + 2) for i in range(2)]
    before = checkout_footprint(fixtures, current)
    source_states = [checkout_footprint(fixtures, repo) for repo in sources]
    github_names = ["owned-first/shared", "owned-other/shared"]
    gitlab_names = ["team/first/shared", "team/other/shared"]
    origin = fixtures.gitlab_origin
    destinations = [fixtures.root / "github-destinations", fixtures.root / "gitlab-destinations"]
    for folder in destinations:
        folder.mkdir()

    config = fixtures.hosting_gate / "config.json"
    old_config = config.read_bytes()
    config.write_text(json.dumps({
        "repository": github_names[0], "oid": source_states[0]["head"],
        "actor": "owned-author", "allowDiscovery": True,
        "batchRepositories": [{"repository": name, "repositoryId": 9007199254740993 + index}
                              for index, name in enumerate(github_names)],
    }))
    gate = fixtures.gitlab_gate
    resources = gate / "fork-resources.json"
    projects = [{
        "id": 101 + i, "name": "Owned group repository " + str(i), "path_with_namespace": name,
        "web_url": origin + "/" + name, "description": None, "default_branch": "main",
        "visibility": "private", "archived": False,
        "http_url_to_repo": origin + "/" + name + ".git",
    } for i, name in enumerate(gitlab_names)]
    resources.write_text(json.dumps({
        "/api/v4/projects?per_page=20&page=1&order_by=id&sort=asc&membership=true&archived=false": projects,
        **{"/api/v4/projects/" + str(row["id"]): row for row in projects},
    }))
    global_config = Path(fixtures.env["GIT_CONFIG_GLOBAL"])
    original_global = global_config.read_bytes()
    global_config.write_bytes(original_global + (
        '\n[protocol "https"]\nallow = never\n[protocol "ssh"]\nallow = never\n'
        + "".join(f'[url "{source.as_uri()}"]\ninsteadOf = https://github.com/{gh}.git\ninsteadOf = {origin}/{gl}.git\n'
                  for source, gh, gl in zip(sources, github_names, gitlab_names))
    ).encode())
    batch = "gk-hosted-catalogue-clone-batch"

    def click(selector, text=None):
        driver.click_scrolled_text(selector, text, wait_for_ready=True)

    def set_value(selector, value):
        driver.wait(f"return !!document.querySelector({selector!r}) && !document.querySelector({selector!r}).matches(':disabled')")
        driver.script("""const field = document.querySelector(arguments[0]);
          field.value = arguments[1]; field.dispatchEvent(new Event('input',{bubbles:true}));""", selector, str(value))

    def review(browser, names, parent):
        click(browser + " button", "Queue " + names[0])
        click(browser + " button", "Queue " + names[1])
        set_value("#catalogue-clone-parent", parent)
        assert driver.script("return document.querySelector('#catalogue-clone-folder-1').value") == "shared-2"
        click(batch + " button", "Review queued clones")
        driver.wait(f"""return [...document.querySelectorAll({(batch + ' li code')!r})]
          .some(node => node.textContent === {json.dumps(str(parent / 'shared-2'))})""")
        driver.wait(f"""return [...document.querySelectorAll({(batch + ' button')!r})]
          .some(node => !node.disabled && node.textContent.trim() === 'Clone 2 reviewed repositories')""")
        assert not any(parent.iterdir())

    def assert_checkout(path, index):
        assert fixtures.git(path, "rev-parse", "HEAD") == source_states[index]["head"]
        assert (path / "fixture.txt").read_bytes() == (sources[index] / "fixture.txt").read_bytes()

    try:
        repo_id = open_ui(driver, current)
        click('[aria-label="New repository tab"]')
        click('gk-repository-dialog [role=tab]', 'Clone')
        click('gk-repository-dialog button', 'Browse repositories on GitHub')
        github = "gk-hosted-repository-browser"
        click(github + " button", "Load repositories")
        review(github, github_names, destinations[0])

        collision = destinations[0] / "shared"
        fixtures.git(destinations[0], "clone", "--", str(sources[0]), str(collision))
        (collision / "keep").write_text("protected preexisting bytes")
        collision_before = checkout_footprint(fixtures, collision, ("fixture.txt", "keep"))
        click(batch + " button", "Clone 2 reviewed repositories")
        driver.wait(f"return document.querySelector({batch!r})?.textContent.includes('Clone queue finished.')", 60)
        assert checkout_footprint(fixtures, collision, ("fixture.txt", "keep")) == collision_before
        assert_checkout(destinations[0] / "shared-2", 1)
        assert driver.script(f"return document.querySelector({batch!r}).textContent.includes('Could not clone')")
        assert driver.script("return document.querySelector('.status-repository-path').textContent.trim()") == str(current)
        report["scenarios"].append("native-github-catalogue-batch-keeps-original-tab-and-protects-late-collision")
        click('[aria-label="Close repository management"]')

        open_gitlab_catalogue(driver)
        gitlab = "gk-gitlab-projects"
        set_value("#gitlab-origin", origin)
        set_value("#gitlab-token", "owned-api-fixture-token")
        click(gitlab + " button", "Connect to GitLab")
        driver.wait("return !!document.querySelector('#gitlab-account')?.value")
        click(gitlab + " button", "Load GitLab projects")
        review(gitlab, gitlab_names, destinations[1])
        click(batch + " button", "Clone 2 reviewed repositories")
        driver.wait(f"return document.querySelector({batch!r})?.textContent.includes('Clone queue finished.')", 60)
        assert_checkout(destinations[1] / "shared", 0)
        assert_checkout(destinations[1] / "shared-2", 1)
        assert driver.script("return document.querySelector('.status-repository-path').textContent.trim()") == str(current)
        assert checkout_footprint(fixtures, current) == before
        assert [checkout_footprint(fixtures, repo) for repo in sources] == source_states
        for label, ledger in [("github", fixtures.hosting_gate / "requests.jsonl"), ("gitlab", gate / "requests.jsonl")]:
            reads = [json.loads(row) for row in ledger.read_text().splitlines()]
            assert reads and all(row["method"] == "GET" for row in reads)
            (output / (label + "-requests.json")).write_text(json.dumps(reads, indent=2) + "\n")
        report["scenarios"].append("native-gitlab-catalogue-batch-clones-two-owned-distinct-projects-without-changing-active-repository")
        return current, repo_id
    finally:
        global_config.write_bytes(original_global)
        config.write_bytes(old_config)
        resources.unlink(missing_ok=True)
