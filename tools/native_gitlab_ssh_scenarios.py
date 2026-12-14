"""Ordinary desktop clone controls with real pinned loopback SSH transport."""
import json
import os
from pathlib import Path

from native_repository_navigation import open_gitlab_catalogue


def wait_for_ssh_clone_outcome(driver, journal):
    outcome = driver.wait("""
      const dialog = document.querySelector('gk-repository-dialog');
      if (!dialog) return { kind: 'closed' };
      const error = dialog.querySelector('gk-gitlab-clone [role="alert"]');
      const message = error?.getClientRects().length ? error.textContent.trim() : '';
      return message ? { kind: 'error', message: message.slice(0, 1024) } : null;
    """, 60)
    if outcome["kind"] == "closed":
        return
    note = ""
    try:
        with (journal.parent / "server.log").open("rb") as log:
            tail = log.seek(0, os.SEEK_END)
            log.seek(max(0, tail - 8192))
            recent = log.read(8192)
            if b"not allowed because account is locked" in recent:
                note = " The private SSH fixture refused the locked login; run it with an unlocked disposable account."
            elif b"error while loading shared libraries:" in recent:
                note = " A private OpenSSH fixture executable could not load its shared libraries; use a prepared test image."
            elif b"Accepted publickey" in recent and not journal.exists():
                note = " The private SSH fixture accepted a key, but the owned Git command did not reach its journal."
            elif b"Accepted publickey" not in recent and not journal.exists():
                note = " No accepted key or owned Git operation was recorded by the private SSH fixture."
    except OSError:
        pass
    message = outcome["message"].rstrip(".")
    raise AssertionError(f"Reviewed GitLab SSH clone reported: {message}.{note}")


def gitlab_ssh_clone(driver, fixtures, original_repository, report, connection,
                     head, expected_file, source, button, fill, open_ui, profile):
    gate = fixtures.gitlab_gate
    url = fixtures.gitlab_ssh_url
    config = Path(fixtures.env["GIT_CONFIG_GLOBAL"])
    previous = config.read_bytes()
    journal = fixtures.gitlab_ssh_journal
    assert not journal.exists(), "No SSH Git operation is allowed before explicit clone"
    https_records = (gate / "git-requests.jsonl").read_bytes()
    config.write_bytes(profile + b'[protocol "ssh"]\nallow = always\n')
    (gate / "project-overrides.json").write_text(json.dumps({"ssh_url_to_repo": url}))
    try:
        open_ui(driver, original_repository)
        open_gitlab_catalogue(driver)
        driver.wait("return !!document.querySelector('#gitlab-account') && !document.querySelector('#gitlab-account').matches(':disabled') && [...document.querySelector('#gitlab-account').options].some(option => option.value === " + json.dumps(connection["connectionId"]) + ")")
        driver.script("""const select=document.querySelector('#gitlab-account');
          select.value=arguments[0];select.dispatchEvent(new Event('change',{bubbles:true}));""", connection["connectionId"])
        button("Load GitLab projects")
        button("Inspect and clone team/subgroup/owned-project")
        driver.wait("return !!document.querySelector('#gitlab-clone-parent')")
        driver.script("""const select=document.querySelector('#gitlab-clone-transport');
          select.value='ssh';select.dispatchEvent(new Event('change',{bubbles:true}));""")
        fill("#gitlab-clone-parent", str(fixtures.root))
        fill("#gitlab-clone-folder", "gitlab-native-real-ssh")
        fill("#gitlab-clone-branch", "topic/reviewed")
        driver.click("gk-gitlab-clone label.check input")
        driver.wait("return !!document.querySelector('#gitlab-clone-depth')")
        fill("#gitlab-clone-depth", "1")
        button("Review GitLab clone", "gk-gitlab-clone button")
        driver.wait("return !!document.querySelector('gk-gitlab-clone [aria-label=\"Review GitLab clone\"]')")
        checkout = fixtures.root / "gitlab-native-real-ssh"
        assert not checkout.exists() and not journal.exists()
        review = driver.script("return document.querySelector('gk-gitlab-clone [aria-label=\"Review GitLab clone\"]').textContent")
        assert url in review and str(checkout) in review and "Depth 1" in review
        assert "owned-api-fixture-token" not in review
        driver.screenshot(Path(report["artifactsDirectory"]) / "gitlab-clone-native-ssh-review.png")
        button("Clone reviewed GitLab project", "gk-gitlab-clone button")
        wait_for_ssh_clone_outcome(driver, journal)
        assert fixtures.git(checkout, "rev-parse", "HEAD") == head
        assert fixtures.git(checkout, "symbolic-ref", "--short", "HEAD") == "topic/reviewed"
        assert fixtures.git(checkout, "rev-parse", "--is-shallow-repository") == "true"
        assert fixtures.git(checkout, "rev-list", "--count", "HEAD") == "1"
        assert fixtures.git(checkout, "config", "--get", "remote.origin.url") == url
        assert fixtures.git(checkout, "status", "--porcelain") == ""
        assert (checkout / "fixture.txt").read_bytes() == expected_file
        assert "owned-api-fixture-token" not in (checkout / ".git/config").read_text()
        uploads = [json.loads(line) for line in journal.read_text().splitlines()]
        assert uploads == [{"uploadPack": True}], uploads
        assert (gate / "git-requests.jsonl").read_bytes() == https_records
        report["gitlabSshUploads"] = uploads
        driver.screenshot(Path(report["artifactsDirectory"]) / "gitlab-clone-native-ssh-completed.png")
        fixtures.git(checkout, "remote", "set-url", "origin", source.as_uri())
        report["scenarios"].append("native-ui-gitlab-real-pinned-ssh-reviewed-url-literal-branch-shallow-clone-with-no-api-credential-or-https-git-request")
    finally:
        config.write_bytes(previous)
        (gate / "project-overrides.json").unlink(missing_ok=True)


def ssh_host_trust(driver, fixtures, report):
    """Refuse an unknown or mismatched server before a credential prompt."""
    import uuid
    from native_acceptance import open_ui
    from native_worktree_scenarios import checkout_footprint

    repo = fixtures.repository("ssh-host-trust", commits=2)
    fixtures.git(repo, "remote", "add", "origin", fixtures.gitlab_ssh_url)
    journal = fixtures.gitlab_ssh_journal
    hosts = journal.parent / "known_hosts"
    pinned = hosts.read_text()
    # Use a second, unrelated fixture public key for the mismatched entry.
    other = " ".join((journal.parent / "client.pub").read_text().split()[:2])
    changed = pinned.split()[0] + " " + other + "\n"
    assert changed != pinned
    hosts.write_text("")
    before = checkout_footprint(fixtures, repo)
    repo_id = open_ui(driver, repo)
    event = "git-authentication-prompt"
    callback = driver.script("""
        window.__trustPrompts = 0;
        return window.__TAURI_INTERNALS__.transformCallback(() => window.__trustPrompts++);
    """)
    listener = driver.invoke("plugin:event|listen", event=event, target={"kind": "Any"}, handler=callback)
    try:
        for case, entry in (("unknown", ""), ("changed", changed)):
            hosts.write_text(entry)
            try:
                driver.invoke("fetch_repository", repoId=repo_id, remote="origin", operationId=str(uuid.uuid4()))
            except RuntimeError as error:
                assert json.loads(str(error))["kind"] == "sshHostTrustRequired"
            else:
                raise AssertionError("Untrusted SSH fetch unexpectedly succeeded")
            assert driver.invoke("pending_authentication") == []
            assert driver.script("return window.__trustPrompts") == 0
            assert hosts.read_text() == entry and not journal.exists()
            assert checkout_footprint(fixtures, repo) == before
            report["scenarios"].append(f"native-ssh-{case}-host-refused-before-authentication")
        driver.click_visible('button[aria-label="Fetch all remotes"]')
        driver.wait("return document.querySelector('.error-toast')?.textContent.includes('SSH host verification failed')")
        assert driver.invoke("pending_authentication") == []
        assert driver.script("return window.__trustPrompts") == 0
        assert hosts.read_text() == changed and not journal.exists()
        assert checkout_footprint(fixtures, repo) == before
        report["scenarios"].append("native-ssh-fetch-shows-host-trust-guidance")
    finally:
        driver.invoke("plugin:event|unlisten", event=event, eventId=listener)
        driver.script("window.__TAURI_INTERNALS__.unregisterCallback(arguments[0])", callback)
    return repo, repo_id
