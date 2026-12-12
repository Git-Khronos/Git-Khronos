"""Packaged commits must preserve drafts and index data through hook cancellation and refusal."""

import json
from pathlib import Path
import shlex
import time

from native_worktree_scenarios import checkout_footprint


FORM = ".commit-form"
SUBMIT = FORM + " button[type=submit]"
SUMMARY = "Verify real hooks before saving"
BODY = "Keep the original draft and its staged bytes.\n\nSecond paragraph of the reviewed message."


def wait_owned_file(path, timeout=10):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if path.is_file() and (content := path.read_text().strip()):
            return content
        time.sleep(.025)
    raise TimeoutError(f"Owned commit hook did not signal {path.name}")


def process_identity(pid):
    try:
        # Fields following the command begin at field 3 (state).
        fields = Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()
    except (FileNotFoundError, ProcessLookupError):
        return None
    return None if fields[0] == "Z" else fields[19]


def hook_acceptance(driver, fixtures, report):
    from native_acceptance import seed_commit_draft

    repository = fixtures.repository("owned-commit-hook", commits=3)
    other = fixtures.repository("unrelated-draft-tab", commits=2)
    tracked = repository / "fixture.txt"
    tracked.write_text("index bytes to commit\n")
    (repository / "staged.txt").write_text("new staged file\n")
    fixtures.git(repository, "add", "--", tracked.name, "staged.txt")
    tracked.write_text("unstaged bytes to preserve\n")
    (repository / "local-note.txt").write_text("untracked note to preserve\n")

    gate = fixtures.root / "owned-hook-gate"
    gate.mkdir()
    hooks = gate / "hooks"
    hooks.mkdir()
    fixtures.git(repository, "config", "core.hooksPath", str(hooks))
    pre_commit = hooks / "pre-commit"
    commit_msg = hooks / "commit-msg"
    mode = gate / "mode"
    events = gate / "events"
    marker = gate / "entered"
    trace = f"gate={shlex.quote(str(gate))}\n"
    pre_commit.write_text("#!/bin/sh\nset -eu\n" + trace + r"""
mode=$(cat "$gate/mode")
printf 'pre-commit:%s\n' "$mode" >> "$gate/events"
if [ "$mode" = hold ]; then
  printf '%s\n' "$$" > "$gate/entered"
  steps=0
  while [ ! -f "$gate/release" ] && [ "$steps" -lt 240 ]; do
    sleep .05
    steps=$((steps + 1))
  done
  printf 'hold-continued\n' >> "$gate/events"
  exit 1
fi
""")
    commit_msg.write_text("#!/bin/sh\nset -eu\n" + trace + r"""
mode=$(cat "$gate/mode")
printf 'commit-msg:%s\n' "$mode" >> "$gate/events"
if [ "$mode" = reject ]; then
  echo 'Owned commit-msg rejected the draft' >&2
  exit 1
fi
""")
    for hook in [pre_commit, commit_msg]:
        hook.chmod(0o700)

    driver.script("""
      localStorage.clear();
      localStorage.setItem('git-khronos.open-repositories.v1', JSON.stringify(arguments[0]));
      localStorage.setItem('git-khronos.active-repository.v1', arguments[0][0]);
    """, [str(repository), str(other)])
    driver.reload()
    seed_commit_draft(driver, repository, SUMMARY)
    driver.script("""
      const field = document.querySelector('#commit-description');
      field.value = arguments[0]; field.dispatchEvent(new Event('input', {bubbles:true}));
    """, BODY)
    files = ("fixture.txt", "staged.txt", "local-note.txt")
    footprint = checkout_footprint(fixtures, repository, files)
    other_footprint = checkout_footprint(fixtures, other)
    index_tree = fixtures.git(repository, "write-tree")
    parent = footprint["head"]
    # write-tree may refresh the cache-tree extension, so capture the final bytes
    # after calculating the expected tree. All later oracles are read-only.
    footprint = checkout_footprint(fixtures, repository, files)

    def form_ready():
        driver.wait("return !!document.querySelector(" + json.dumps(SUBMIT + ':not(:disabled)') + ")")

    def expected_draft(summary=SUMMARY, body=BODY):
        return {"summary": summary, "description": body, "skipHooks": False}

    def assert_draft(summary=SUMMARY, body=BODY):
        reading = driver.script("""
          return {summary: document.querySelector('#commit-summary')?.value,
            description: document.querySelector('#commit-description')?.value,
            skipHooks: document.querySelector('.commit-form input[name=skipHooks]')?.checked};
        """)
        assert reading == expected_draft(summary, body), reading
        return reading

    def unchanged():
        assert checkout_footprint(fixtures, repository, files) == footprint
        assert checkout_footprint(fixtures, other) == other_footprint
        assert not (repository / '.git/index.lock').exists()

    mode.write_text("hold\n")
    form_ready()
    assert_draft()
    driver.click_visible(SUBMIT)
    try:
        pid = int(wait_owned_file(marker))
        owned_start = process_identity(pid)
        assert owned_start is not None, "The cancel test must start on a live owned hook"
        driver.click_visible('.cancel-operation[aria-label="Cancel Creating commit"]')
        driver.wait("return document.querySelector('.activity-status')?.textContent.includes('Operation canceled')", 10)
        form_ready()
        assert process_identity(pid) != owned_start, "The canceled hook process survived the operation"
        assert events.read_text().splitlines() == ['pre-commit:hold']
        assert_draft()
        unchanged()
    finally:
        (gate / "release").touch()
    report["scenarios"].append("native-cancel-held-pre-commit-stops-hook-and-keeps-index-and-draft")

    mode.write_text("reject\n")
    driver.click_visible(SUBMIT)
    driver.wait("return document.querySelector('.error-toast')?.textContent.includes('Owned commit-msg rejected the draft')")
    form_ready()
    assert events.read_text().splitlines() == ['pre-commit:hold', 'pre-commit:reject', 'commit-msg:reject']
    assert_draft()
    unchanged()
    report["scenarios"].append("native-rejecting-commit-msg-does-not-commit-or-silently-skip-native-hooks")

    def select(checkout):
        item = '.repo-tab-main[role=tab][aria-label^=' + json.dumps(checkout.name) + ']'
        driver.click_visible(item)
        driver.wait('return document.querySelector(".status-repository-path")?.textContent.trim() === ' + json.dumps(str(checkout)))

    select(other)
    seed_commit_draft(driver, other, "Independent draft")
    assert_draft("Independent draft", "")
    select(repository)
    recovered = assert_draft()
    form_ready()
    unchanged()
    report["scenarios"].append("native-commit-draft-recovers-on-tab-return-with-hooks-still-required")

    mode.write_text("pass\n")
    exact_events = ['pre-commit:hold', 'pre-commit:reject', 'commit-msg:reject']
    assert events.read_text().splitlines() == exact_events
    driver.click_visible(SUBMIT)
    driver.wait("return document.querySelector('.activity-status')?.textContent.includes('Commit created')", 20)
    driver.wait("return document.querySelector('#commit-summary')?.value === ''")
    assert events.read_text().splitlines() == exact_events + ['pre-commit:pass', 'commit-msg:pass']
    created = fixtures.git(repository, "rev-parse", "HEAD")
    assert created != parent and fixtures.git(repository, "rev-parse", "HEAD^") == parent
    assert fixtures.git(repository, "rev-list", "--count", parent + "..HEAD") == "1"
    assert fixtures.git(repository, "show", "-s", "--format=%B", "HEAD") == SUMMARY + "\n\n" + BODY
    assert fixtures.git(repository, "rev-parse", "HEAD^{tree}") == index_tree
    assert fixtures.git(repository, "diff", "--cached", "--name-only") == ""
    assert fixtures.git(repository, "diff", "--name-only") == "fixture.txt"
    assert fixtures.git(repository, "ls-files", "--others", "--exclude-standard") == "local-note.txt"
    after = checkout_footprint(fixtures, repository, files)
    assert all(after[key] == footprint[key] for key in ("files", "branch", "configSha256"))
    assert checkout_footprint(fixtures, other) == other_footprint
    select(other)
    assert_draft("Independent draft", "")
    report["scenarios"].append("native-explicit-retry-runs-both-hooks-and-commits-only-the-original-staged-tree")
    select(repository)
    delayed = hooks / "post-commit"
    delayed.write_text("#!/bin/sh\nset -eu\n" + trace + r"""
printf '%s\n' "$$" > "$gate/post-entered"
steps=0
while [ ! -f "$gate/post-release" ] && [ "$steps" -lt 240 ]; do
  sleep .05
  steps=$((steps + 1))
done
""")
    delayed.chmod(0o700)
    fixtures.git(repository, "add", "--", tracked.name)
    late_draft = "Reviewed change with a held post-commit hook"
    seed_commit_draft(driver, repository, late_draft)
    form_ready()
    driver.click_visible(SUBMIT)
    try:
        late_pid = int(wait_owned_file(gate / "post-entered"))
        late_start = process_identity(late_pid)
        assert late_start is not None, "The late cancellation must start on a live post-commit hook"
        published = fixtures.git(repository, "rev-parse", "HEAD")
        assert published != created and fixtures.git(repository, "rev-parse", "HEAD^") == created
        driver.click_visible('.cancel-operation[aria-label="Cancel Creating commit"]')
        driver.wait("""return document.querySelector('.error-toast')?.textContent.includes(
            'the commit state needs review')""", 10)
        assert process_identity(late_pid) != late_start
        assert fixtures.git(repository, "rev-parse", "HEAD") == published
        assert fixtures.git(repository, "show", "-s", "--format=%s", published) == late_draft
        assert fixtures.git(repository, "rev-list", "--count", created + "..HEAD") == "1"
        assert fixtures.git(repository, "diff", "--cached", "--name-only") == ""
        assert_draft(late_draft, "")
    finally:
        (gate / "post-release").touch()
    report["scenarios"].append("native-cancel-post-commit-preserves-the-published-commit-and-warns-before-retry")
    report["commitHookAcceptance"] = {
        "originalHead": parent, "createdHead": created, "stagedTree": index_tree, "restoredDraft": recovered,
        "ownedHookStopped": True, "hookEvents": events.read_text().splitlines(), "publishedBeforeLateCancel": published,
    }
    return repository, driver.invoke("open_repository", path=str(repository))["id"]
