"""Owned packaged Git am recovery against an independent Git oracle."""
import json
import subprocess

from native_worktree_scenarios import checkout_footprint


def mail_patch_restart(driver, fixtures, report):
    panel = "gk-mail-patch-panel"
    stopped = panel + ' [aria-label="Mail-patch application paused"]'
    am_policy = ("-c", "apply.ignoreWhitespace=false", "am", "-k", "--no-3way", "--no-scissors",
                 "--no-message-id", "--keep-cr", "--no-rerere-autoupdate", "--whitespace=nowarn")

    def initialize(name):
        repo = fixtures.repository(name, commits=2)
        original_base = fixtures.git(repo, "rev-parse", "HEAD")
        fixtures.git(repo, "switch", "-qc", "mail")
        (repo / "fixture.txt").write_text("incoming\n")
        fixtures.git(repo, "commit", "-qam", "Incoming conflict")
        (repo / "independent.txt").write_text("independent patch\n")
        fixtures.git(repo, "add", "--", "independent.txt")
        fixtures.git(repo, "commit", "-qm", "Independent patch")
        source = fixtures.git(repo, "rev-parse", "HEAD")
        series = subprocess.run(
            ["git", "-C", str(repo), "format-patch", "--stdout", original_base + "..mail"],
            env=fixtures.env, check=True, capture_output=True, timeout=10,
        ).stdout
        fixtures.git(repo, "switch", "-q", "main")
        (repo / "fixture.txt").write_text("receiving\n")
        fixtures.git(repo, "commit", "-qam", "Receiving tip")
        return repo, source, fixtures.git(repo, "rev-parse", "HEAD"), series

    output = report["mailPatchRestart"] = {}
    bystander = fixtures.repository("mail-restart-unrelated", commits=3)
    (bystander / "fixture.txt").write_text("unrelated working edit\n")
    unrelated = checkout_footprint(fixtures, bystander)

    def wait_checkout(repo):
        driver.wait(f"""return document.querySelector('.status-repository-path')?.textContent.trim()
          === {json.dumps(str(repo))};""")

    def select_checkout(repo):
        tab = '.repo-tab-main[title$=' + json.dumps(str(repo)) + ']'
        driver.click_visible(tab)
        wait_checkout(repo)

    def open_git_preferences():
        driver.click_visible('[aria-label="Preferences"]')
        driver.click_visible("#preferences-tab-git")
        driver.wait(f"return !!document.querySelector({panel!r})?.getClientRects().length;")

    for action, button in (("continue", "Continue"), ("skip", "Skip this patch"), ("abort", "Abort")):
        repo, source, original, series = initialize("mail-restart-app-" + action)
        oracle, other_source, other_original, other_series = initialize("mail-restart-git-" + action)
        assert (source, original, series) == (other_source, other_original, other_series)
        mbox = fixtures.root / ("restart-" + action + ".mbox")
        mbox.write_bytes(series)

        driver.script("""localStorage.clear();
          localStorage.setItem('git-khronos.open-repositories.v1', JSON.stringify(arguments[0]));
          localStorage.setItem('git-khronos.active-repository.v1', arguments[0][0]);""", [str(repo), str(bystander)])
        driver.reload()
        wait_checkout(repo)
        repo_id = driver.invoke("open_repository", path=str(repo))["id"]
        review = driver.invoke("review_mail_patch_import", repoId=repo_id, file=str(mbox))
        progress = driver.invoke("import_mail_patch", repoId=repo_id, request=review["request"])
        assert progress["stopped"] and (progress["current"], progress["total"]) == (1, 2)
        recovery = progress["recoveryRef"]
        assert recovery and fixtures.git(repo, "rev-parse", recovery) == original

        result = subprocess.run(["git", "-C", str(oracle), *am_policy, str(mbox)],
                                env=fixtures.env, capture_output=True, timeout=15)
        assert result.returncode != 0 and (oracle / ".git/rebase-apply/applying").is_file()
        assert fixtures.git(repo, "rev-parse", "ORIG_HEAD") == fixtures.git(oracle, "rev-parse", "ORIG_HEAD") == original
        snapshot = checkout_footprint(fixtures, repo)
        metadata = {name: (repo / ".git/rebase-apply" / name).read_bytes() for name in ("next", "last", "patch")}
        restart = driver.restart_application()
        driver.wait(f"""return document.querySelector('.status-repository-path')?.textContent.trim() === {json.dumps(str(repo))}
          && document.querySelector('.status-branch')?.getAttribute('title') === {json.dumps('View main at ' + original[:8])};""")
        open_git_preferences()
        driver.wait(f"""return !!document.querySelector({stopped!r})?.getClientRects().length;""")
        assert checkout_footprint(fixtures, repo) == snapshot
        assert {name: (repo / ".git/rebase-apply" / name).read_bytes() for name in metadata} == metadata
        assert fixtures.git(repo, "rev-parse", "ORIG_HEAD") == original
        driver.click_visible('[aria-label="Close preferences"]')
        select_checkout(bystander)
        open_git_preferences()
        assert not driver.script(f"return !!document.querySelector({stopped!r});")
        driver.click_visible('[aria-label="Close preferences"]')
        select_checkout(repo)
        open_git_preferences()
        driver.wait(f"return !!document.querySelector({stopped!r})?.getClientRects().length;")

        if action == "continue":
            for checkout in (repo, oracle):
                (checkout / "fixture.txt").write_text("reviewed resolution\n")
                fixtures.git(checkout, "add", "--", "fixture.txt")
        fixtures.git(oracle, "am", "--" + action)
        driver.click_scrolled_text(stopped + " button", button, wait_for_ready=True)
        driver.wait(f"""return !document.querySelector({stopped!r})
          && document.querySelector('.activity-status')?.textContent.includes('Mail-patch application finished');""")
        for checkout in (repo, oracle):
            assert not (checkout / ".git/rebase-apply").exists()
            assert fixtures.git(checkout, "branch", "--show-current") == "main"
            assert fixtures.git(checkout, "rev-parse", "refs/heads/mail") == source
            assert fixtures.git(checkout, "status", "--porcelain") == ""
        assert fixtures.git(repo, "rev-parse", recovery) == original
        assert checkout_footprint(fixtures, bystander) == unrelated
        assert fixtures.git(repo, "rev-parse", "HEAD^{tree}") == fixtures.git(oracle, "rev-parse", "HEAD^{tree}")
        subjects = fixtures.git(repo, "log", "--reverse", "--format=%s", original + "..HEAD")
        assert subjects == fixtures.git(oracle, "log", "--reverse", "--format=%s", original + "..HEAD")
        if action == "abort":
            assert fixtures.git(repo, "rev-parse", "HEAD") == original
        else:
            assert fixtures.git(repo, "rev-parse", "HEAD~" + str(len(subjects.splitlines()))) == original
        output[action] = {"restart": restart, "originalTip": original, "recoveryRef": recovery,
                          "subjects": subjects.splitlines(), "tree": fixtures.git(repo, "rev-parse", "HEAD^{tree}")}
        report["scenarios"].append(f"native-mail-patch-restart-{action}-matches-stock-git")
        driver.click_visible('[aria-label="Close preferences"]')
    return repo, repo_id
