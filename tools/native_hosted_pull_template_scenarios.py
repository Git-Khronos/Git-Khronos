"""Owned packaged GitHub template selection and exact reviewed submission."""
import base64
import hashlib
import json

from native_worktree_scenarios import checkout_footprint


def qualify_hosted_pull_templates(driver, fixtures, report, output):
    from native_acceptance import open_ui

    repository = fixtures.repository("hosted-pull-templates", commits=2)
    repo = "owned-fixture/template-destination"
    fork = "owned-fixture/template-fork"
    branch = "release/default"
    base = "main"
    head = fixtures.git(repository, "rev-parse", "HEAD")
    revision = fixtures.git(repository, "rev-parse", "HEAD~1")
    fixtures.git(repository, "branch", "feature")
    fixtures.git(repository, "remote", "add", "origin", f"https://github.com/{repo}.git")
    fixtures.git(repository, "remote", "add", "fork", f"git@github.com:{fork}.git")
    before = checkout_footprint(fixtures, repository, ("fixture.txt",))
    path = ".github/PULL_REQUEST_TEMPLATE/bugs.md"
    body = "## Report\n<img src=\"not-a-rendered-image\">\n"
    blob = body.encode()
    blob_oid = hashlib.sha1(f"blob {len(blob)}\0".encode() + blob, usedforsecurity=False).hexdigest()
    root, hidden, listing = "a" * 40, "b" * 40, "c" * 40
    prefix = f"repos/{repo}"

    def tree(oid, entries):
        return dict(sha=oid, truncated=False, tree=entries)

    def directory(name, oid):
        return dict(path=name, mode="040000", type="tree", sha=oid)

    routes = {
        prefix: dict(full_name=repo, id=9007199254740993, default_branch=branch),
        prefix + "/branches/release%2Fdefault": dict(name=branch, commit=dict(sha=revision, commit=dict(tree=dict(sha=root)))),
        prefix + f"/git/trees/{root}": tree(root, [directory(".github", hidden)]),
        prefix + f"/git/trees/{hidden}": tree(hidden, [directory("PULL_REQUEST_TEMPLATE", listing)]),
        prefix + f"/git/trees/{listing}": tree(listing, [dict(path="bugs.md", mode="100644", type="blob", sha=blob_oid, size=len(blob))]),
        prefix + f"/git/blobs/{blob_oid}": dict(sha=blob_oid, encoding="base64", size=len(blob), content=base64.b64encode(blob).decode()),
    }
    gate = fixtures.hosting_gate
    config_path = gate / "config.json"
    original_config = config_path.read_bytes()
    receipt = gate / "requests.jsonl"

    def requests():
        return [json.loads(row) for row in receipt.read_text().splitlines()] if receipt.exists() else []

    config_path.write_text(json.dumps({
        "repository": repo, "sourceRepository": fork, "allowWrites": True,
        "actor": "owned-author", "oid": head, "headBranch": "feature",
        "baseOid": revision, "baseBranch": base, "templateResponses": routes,
    }))
    try:
        repo_id = open_ui(driver, repository)
        driver.activate_visible_by_key(".workspace-toggle")
        driver.click_scrolled_text(".workspace-menu-actions button", "Reviews and checks", wait_for_ready=True)
        driver.activate_visible_by_key("gk-hosting-panel button", "Create pull request")
        write = "gk-hosted-write-panel"
        driver.wait("return !!document.querySelector('#hosted-head-remote')")
        initial = "My draft from the source fork."
        for selector, value, event in [
            ("#hosted-head-remote", "fork", "change"),
            ("#hosted-head-branch", "feature", "input"),
            ("#hosted-base-branch", base, "input"),
            ("#hosted-write-title", "Owned native template review", "input"),
            ("#hosted-write-body", initial, "input"),
        ]:
            driver.script("""const field=document.querySelector(arguments[0]);
              field.value=arguments[1]; field.dispatchEvent(new Event(arguments[2],{bubbles:true}));""",
                          selector, value, event)
        start = len(requests())
        driver.activate_visible_by_key(write + " button", "Find repository templates")
        selector = "#hosted-pull-template"
        driver.wait(f"""return [...(document.querySelector({selector!r})?.options ?? [])]
          .some(option => option.value === {path!r});""")
        assert driver.script("return document.querySelector('gk-hosted-pull-template-picker').textContent.includes(arguments[0])", branch)
        driver.script("const control = document.querySelector(arguments[0]); control.value = arguments[1]; control.dispatchEvent(new Event('change', {bubbles:true}));", selector, path)
        driver.wait(f"return document.querySelector('[data-template-preview]')?.textContent === {json.dumps(body)}")
        assert driver.script("return !document.querySelector('[data-template-preview] img')")
        assert driver.script("return document.querySelector('#hosted-write-body').value") == initial
        driver.activate_visible_by_key(write + " button", "Append template to description")
        exact = initial + "\n\n" + body
        assert driver.script("return document.querySelector('#hosted-write-body').value") == exact
        reads = requests()[start:]
        assert all(row["method"] == "GET" and row["endpoint"] in {"user", *routes} for row in reads)
        assert [row["endpoint"] for row in reads if "/git/blobs/" in row["endpoint"]] == [prefix + f"/git/blobs/{blob_oid}"]
        driver.activate_visible_by_key(write + " button", "Prepare submission preview")
        driver.wait(f"return document.querySelector('[data-write-preview] pre')?.textContent === {json.dumps(exact)}")
        assert not any(row["method"] == "POST" for row in requests()[start:])
        driver.activate_visible_by_key(write + " button", "Create draft pull request")
        driver.wait("return !!document.querySelector('[data-write-receipt]')")
        posts = [row for row in requests()[start:] if row["method"] == "POST"]
        assert len(posts) == 1 and posts[0]["endpoint"] == prefix + "/pulls"
        assert posts[0]["payload"]["body"] == exact and posts[0]["payload"]["base"] == base
        assert checkout_footprint(fixtures, repository, ("fixture.txt",)) == before
        (output / "template-provider-requests.json").write_text(json.dumps(requests()[start:], indent=2) + "\n")
        report["scenarios"].append("native-hosted-template-target-default-ref-and-exact-reviewed-description")
        return repository, repo_id
    finally:
        config_path.write_bytes(original_config)
