"""Compare packaged parent-specific merge replay with independent stock Git."""
import json
from pathlib import Path
import subprocess

from native_worktree_scenarios import checkout_footprint


DIALOG = 'gk-history-review-dialog [role=alertdialog]'
PARENT = DIALOG + ' #history-mainline'
CONFIRM = DIALOG + ' .confirm-action'
CANCEL = DIALOG + ' [data-history-dialog-cancel]'
FILES = ("joint.txt", "untouched.txt")
TITLE = "Owned two-parent merge"


def git_oracle(fixtures, repo, *args):
    return subprocess.run(
        ["git", "-C", str(repo), *args], env=fixtures.env,
        capture_output=True, timeout=15,
    )


def seed(fixtures):
    repo = fixtures.repository("owned-mainline-source", commits=1)
    (repo / FILES[0]).write_text("shared base\n")
    (repo / FILES[1]).write_text("must not change\n")
    fixtures.git(repo, "add", "--", *FILES)
    fixtures.git(repo, "commit", "-qm", "Shared base")
    base = fixtures.git(repo, "rev-parse", "HEAD")
    parents = []
    for side in ("left", "right"):
        fixtures.git(repo, "switch", "-qc", side, base)
        (repo / FILES[0]).write_text(side + " parent\n")
        fixtures.git(repo, "commit", "-qam", side + " change")
        parents.append(fixtures.git(repo, "rev-parse", "HEAD"))
    (repo / FILES[0]).write_text("merge resolution\n")
    fixtures.git(repo, "add", "--", FILES[0])
    tree = fixtures.git(repo, "write-tree")
    merge = fixtures.git(repo, "commit-tree", tree, "-p", parents[0], "-p", parents[1], "-m", TITLE)
    fixtures.git(repo, "update-ref", "refs/heads/owned-merge", merge)
    return repo, merge, parents


def receiving(fixtures, source, name, start, conflict=False):
    repo = fixtures.root / name
    fixtures.git(source, "clone", "-q", "--no-local", str(source), str(repo))
    fixtures.git(repo, "switch", "-qc", "receiving", start)
    if conflict:
        (repo / FILES[0]).write_text("receiving divergence\n")
        fixtures.git(repo, "commit", "-qam", "Receiving divergence")
    return repo


def open_review(driver, merge, parents, operation, parent):
    row = f'.commit-row[data-commit-oid="{merge}"]'
    driver.wait(f"return !!document.querySelector({row!r})")
    driver.activate_visible_by_key(row + ' button[aria-label^="Commit actions for"]')
    label = "Cherry-pick commit" if operation == "cherry-pick" else "Revert commit"
    driver.activate_visible_by_key(".graph-action-menu button", label)
    titles = driver.wait(f"""const select = document.querySelector({PARENT!r});
      return select && Array.from(select.options).slice(1).map(option => option.title);""")
    assert titles == parents
    assert driver.script(f"""return document.querySelector({PARENT!r}).selectedIndex === 0
      && document.querySelector({CONFIRM!r}).disabled""")
    driver.script(f"document.querySelector({PARENT!r}).focus()")
    for _ in range(parent):
        driver.key('\ue015')  # ArrowDown
    driver.key('\ue007')      # Enter accepts the focused native select option.
    driver.wait(f"""return document.querySelector({PARENT!r})?.selectedIndex === {parent}
        && document.querySelector({CONFIRM!r})?.disabled === false;""")


def ref_map(fixtures, repo):
    return dict(row.split(" ", 1) for row in fixtures.git(
        repo, "for-each-ref", "--format=%(refname) %(objectname)",
    ).splitlines())


def assert_refs(fixtures, repo, initial, pre_head, head):
    expected = initial | {"refs/heads/receiving": head}
    refs = ref_map(fixtures, repo)
    recovery = {ref: oid for ref, oid in refs.items() if ref.startswith("refs/git-khronos/recovery/")}
    assert len(recovery) == 1 and set(recovery.values()) == {pre_head}, recovery
    assert {ref: oid for ref, oid in refs.items() if ref not in recovery} == expected


def stage_output(fixtures, repo):
    return fixtures.git(repo, "ls-files", "--stage")


def statuses(fixtures, repo):
    return fixtures.git(repo, "status", "--porcelain=v1")


def mainline_case(driver, fixtures, report, source, merge, parents, operation, parent, conflict):
    from native_acceptance import open_ui

    start = parents[parent - 1] if operation == "cherry-pick" else merge
    name = f"{operation}-parent-{parent}-{'conflict' if conflict else 'clean'}"
    repo = receiving(fixtures, source, name + "-app", start, conflict)
    oracle = receiving(fixtures, source, name + "-oracle", start, conflict)
    orig = fixtures.git(repo, "rev-parse", "HEAD")
    assert fixtures.git(oracle, "rev-parse", "HEAD") == orig
    expected = git_oracle(fixtures, oracle, operation, "--no-edit", "-m", str(parent), merge)
    assert (expected.returncode == 0) == (not conflict), expected.stderr
    repo_id = open_ui(driver, repo)
    before = checkout_footprint(fixtures, repo, FILES)
    initial = ref_map(fixtures, repo)
    open_review(driver, merge, parents, operation, parent)
    driver.activate_visible_by_key(CONFIRM)
    progress = f'.history-operation-progress[aria-label="Git {operation} in progress"]'
    if conflict:
        driver.wait(f"""return document.querySelector({DIALOG!r})?.querySelector('.recovery-error')
          && document.querySelector({progress!r})?.textContent.includes('1 conflicted file');""")
        assert fixtures.git(repo, "rev-parse", "HEAD") == orig
        assert statuses(fixtures, repo) == statuses(fixtures, oracle)
        stages = stage_output(fixtures, repo)
        assert stages == stage_output(fixtures, oracle)
        assert fixtures.git(repo, "ls-files", "--unmerged")
        assert_refs(fixtures, repo, initial, orig, orig)
        # Compare actual stage content with stock Git and retain it as evidence.
        sides = [fixtures.git(repo, "show", f":{stage}:{FILES[0]}") for stage in (1, 2, 3)]
        assert sides == [fixtures.git(oracle, "show", f":{stage}:{FILES[0]}") for stage in (1, 2, 3)]
        driver.activate_visible_by_key(CANCEL)
        driver.activate_visible_by_key(progress + ' button', 'Abort')
        driver.wait(f"return !document.querySelector({progress!r})")
        fixtures.git(oracle, operation, "--abort")
        assert fixtures.git(repo, "rev-parse", "HEAD") == orig
        assert stage_output(fixtures, repo) == stage_output(fixtures, oracle)
        assert statuses(fixtures, repo) == statuses(fixtures, oracle) == ""
        assert all((repo / file).read_bytes() == (oracle / file).read_bytes() for file in FILES)
        assert_refs(fixtures, repo, initial, orig, orig)
        evidence = {"stages": stages.splitlines(), "stageContents": sides, "restoredHead": orig}
    else:
        driver.wait(f"return !document.querySelector({DIALOG!r})")
        head = fixtures.git(repo, "rev-parse", "HEAD")
        assert head != orig and fixtures.git(repo, "rev-parse", "HEAD^") == orig
        tree = fixtures.git(repo, "rev-parse", "HEAD^{tree}")
        assert tree == fixtures.git(oracle, "rev-parse", "HEAD^{tree}")
        assert statuses(fixtures, repo) == statuses(fixtures, oracle) == ""
        assert_refs(fixtures, repo, initial, orig, head)
        evidence = {"tree": tree, "receivingHead": orig, "resultHead": head}
    assert checkout_footprint(fixtures, repo, FILES)["configSha256"] == before["configSha256"]
    assert before["files"][FILES[1]] == checkout_footprint(fixtures, repo, FILES)["files"][FILES[1]]
    report["mainlineReplay"]["cases"][name] = evidence
    report["scenarios"].append("native-mainline-" + name + "-matches-stock-git")
    return repo, repo_id


def guarded_case(driver, fixtures, report, source, merge, parents, operation, stale):
    from native_acceptance import open_ui

    name = f"{operation}-{'stale-commit' if stale else 'unrelated-staged'}"
    start = parents[0] if operation == "cherry-pick" else merge
    repo = receiving(fixtures, source, name, start)
    if stale:
        tree = fixtures.git(repo, "rev-parse", merge + "^{tree}")
        # A separate, loose object with no dependency from receiving HEAD.
        selected = fixtures.git(repo, "commit-tree", tree, "-p", parents[0], "-p", parents[1],
                                "-m", "Owned stale selection")
        fixtures.git(repo, "update-ref", "refs/heads/owned-doomed", selected)
    else:
        selected = merge
        (repo / FILES[1]).write_text("unrelated staged work must survive\n")
        fixtures.git(repo, "add", "--", FILES[1])
    repo_id = open_ui(driver, repo)
    open_review(driver, selected, parents, operation, 1)
    if stale:
        fixtures.git(repo, "update-ref", "-d", "refs/heads/owned-doomed", selected)
        fixtures.git(repo, "prune", "--expire=now")
        assert git_oracle(fixtures, repo, "cat-file", "-e", selected).returncode
    before = checkout_footprint(fixtures, repo, FILES)
    driver.activate_visible_by_key(CONFIRM)
    refusal = driver.wait(f"""return document.querySelector({DIALOG!r})
      ?.querySelector('.recovery-error')?.textContent.trim();""")
    assert checkout_footprint(fixtures, repo, FILES) == before
    for marker in ("CHERRY_PICK_HEAD", "REVERT_HEAD", "sequencer"):
        assert not (Path(repo) / ".git" / marker).exists()
    if stale:
        assert selected in refusal and "bad object" in refusal.lower(), refusal
    else:
        assert "stage" in refusal.lower() or "local changes" in refusal.lower(), refusal
    driver.activate_visible_by_key(CANCEL)
    report["mainlineReplay"]["cases"][name] = {"refusal": refusal, "unchanged": before, "selected": selected}
    report["scenarios"].append("native-mainline-" + name + "-refuses-without-mutation")
    return repo, repo_id


def mainline_replay(driver, fixtures, report):
    source, merge, parents = seed(fixtures)
    report["mainlineReplay"] = {"merge": merge, "parents": parents, "cases": {}}
    for operation in ("cherry-pick", "revert"):
        for parent in (1, 2):
            for conflict in (False, True):
                mainline_case(driver, fixtures, report, source, merge, parents, operation, parent, conflict)
        for stale in (False, True):
            repo, repo_id = guarded_case(driver, fixtures, report, source, merge, parents, operation, stale)
    return repo, repo_id
