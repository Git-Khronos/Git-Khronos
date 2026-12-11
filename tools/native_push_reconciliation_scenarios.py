"""Exercise lost push responses against real Git servers on owned local paths."""
import json
import os
import shlex
import shutil
import sys
import time

from native_worktree_scenarios import checkout_footprint


# Git's local receive-pack writes its advertisement first. Relay it, then drop
# the connection before accepting the pack, or accept it and suppress the
# status response. Never intercept a transport outside the owned fixture.
_RECEIVE = r"""
import json
from pathlib import Path
import subprocess
import sys

config = json.loads(Path(sys.argv[1]).read_text())
target = str(Path(sys.argv[2]).resolve())
if target != config["destination"]:
    sys.exit("refusing a receive-pack call outside the owned fixture")
with open(config["calls"], "a") as calls:
    calls.write(config["phase"] + "\n")

with subprocess.Popen([config["git"], "receive-pack", target], stdin=sys.stdin.buffer,
                      stdout=subprocess.PIPE, stderr=subprocess.DEVNULL) as git:
    while True:
        length = git.stdout.read(4)
        if len(length) != 4:
            git.kill()
            sys.exit("missing Git advertisement")
        count = int(length, 16)
        if count == 0:
            sys.stdout.buffer.write(length)
            sys.stdout.buffer.flush()
            break
        if count < 4:
            git.kill()
            sys.exit("unexpected Git advertisement packet")
        packet = git.stdout.read(count - 4)
        if len(packet) != count - 4:
            git.kill()
            sys.exit("incomplete Git advertisement packet")
        sys.stdout.buffer.write(length + packet)
    if config["phase"] == "before-ref":
        git.terminate()
        git.wait()
    else:
        git.stdout.read()  # Drain the child but do not deliver its status.
        if git.wait():
            sys.exit("owned receive-pack did not complete successfully")
        Path(config["committed"]).touch()
sys.exit(1)
"""


def push_reconciliation_environment(fixtures):
    gate = fixtures.root / "push-reconciliation"
    bin_dir = gate / "bin"
    bin_dir.mkdir(parents=True, mode=0o700)
    real_git = shutil.which("git", path=fixtures.env.get("PATH"))
    if not real_git:
        raise RuntimeError("Git is required for lost push response acceptance")
    fixtures.push_reconciliation_gate = gate
    fixtures.push_reconciliation_git = real_git
    (gate / "receive.py").write_text(_RECEIVE)
    wrapper = bin_dir / "git"
    wrapper.write_text(f"""#!/bin/sh
set -eu
gate={shlex.quote(str(gate))}
if [ "${{1-}}" = -C ] && [ -f "$gate/checkout" ] && [ "${{2-}}" = "$(cat "$gate/checkout")" ]; then
  for arg in "$@"; do
    case "$arg" in
      push|ls-remote)
        printf '%s\\n' "$@" >> "$gate/git-commands"
        printf '%s\\n' --command-end-- >> "$gate/git-commands"
        if [ "$arg" = ls-remote ] && [ -f "$gate/readback-unavailable" ]; then
          for option in "$@"; do
            if [ "$option" = --refs ]; then
              printf '%s\\n' 'fatal: the remote end hung up unexpectedly' >&2
              exit 1
            fi
          done
        fi
        break
        ;;
    esac
  done
fi
exec {shlex.quote(real_git)} "$@"
""")
    wrapper.chmod(0o700)
    return {"PATH": str(bin_dir) + os.pathsep + fixtures.env.get("PATH", os.defpath)}


def push_reconciliation(driver, fixtures, report):
    from native_acceptance import open_ui

    gate = fixtures.push_reconciliation_gate
    config_path = gate / "receive.json"
    call_path, committed, commands_path = (gate / name for name in ("receive-calls", "committed", "git-commands"))
    ref = "refs/heads/reviewed"
    report["pushReconciliation"] = results = {}
    repository = repo_id = None

    for phase in ("before-ref", "after-ref", "after-ref-no-readback"):
        repository = fixtures.repository("push-response-" + phase, commits=2)
        old = fixtures.git(repository, "rev-parse", "HEAD^")
        reviewed = fixtures.git(repository, "rev-parse", "HEAD")
        fetch_url, push_url = (gate / (phase + "-" + suffix + ".git") for suffix in ("fetch", "push"))
        for path in (fetch_url, push_url):
            fixtures.git(repository, "clone", "--bare", "--", str(repository), str(path))
            fixtures.git(path, "update-ref", ref, old)
        fixtures.git(repository, "remote", "add", "origin", str(fetch_url))
        fixtures.git(repository, "remote", "set-url", "--push", "origin", str(push_url))
        fixtures.git(repository, "config", "branch.main.remote", "origin")
        fixtures.git(repository, "config", "branch.main.merge", ref)
        fixtures.git(repository, "update-ref", "refs/remotes/origin/reviewed", old)
        receive = shlex.join([sys.executable, str(gate / "receive.py"), str(config_path)])
        fixtures.git(repository, "config", "remote.origin.receivepack", receive)
        real_git = fixtures.push_reconciliation_git
        config_path.write_text(json.dumps({"phase": phase, "git": real_git, "destination": str(push_url),
                                           "calls": str(call_path), "committed": str(committed)}))
        for marker in (call_path, committed, commands_path):
            marker.unlink(missing_ok=True)
        unavailable = gate / "readback-unavailable"
        unavailable.unlink(missing_ok=True)
        if phase == "after-ref-no-readback":
            unavailable.touch()
        repo_id = open_ui(driver, repository)
        (gate / "checkout").write_text(str(repository))
        before = checkout_footprint(fixtures, repository)
        try:
            driver.click_visible('button.split-main[aria-label^="Push"]')
            feedback = driver.wait("""const error = document.querySelector('.error-toast p');
              const detail = error?.textContent.replace('Git needs attention', '').trim();
              if (error?.getClientRects().length && detail) return detail;
              const status = document.querySelector('.activity-status')?.textContent.trim();
              return status?.includes('Push complete') && status;""")
            # Allow the command to settle before independently inspecting refs.
            deadline = time.monotonic() + 8
            while not call_path.exists() and time.monotonic() < deadline:
                time.sleep(.02)
            actual = fixtures.git(push_url, "rev-parse", ref)
            assert call_path.read_text().splitlines() == [phase]
            assert committed.exists() == (phase != "before-ref")
            assert actual == (old if phase == "before-ref" else reviewed)
            assert fixtures.git(fetch_url, "rev-parse", ref) == old
            after = checkout_footprint(fixtures, repository)
            for field in ("head", "branch", "status", "files", "configSha256"):
                assert after[field] == before[field], field
            commands = commands_path.read_text()
            observed_reads = [args for args in commands.split("--command-end--\n") if "\nls-remote\n" in args]
            results[phase] = {"old": old, "reviewed": reviewed, "pushDestinationRef": actual,
                              "fetchDestinationRef": old, "appFeedback": feedback, "exactReadback": [
                                  args for args in observed_reads if ref in args.splitlines()
                                  and str(push_url) in args.splitlines() and str(fetch_url) not in args.splitlines()
                              ],
                              "pushCommands": commands.count("\npush\n")}
        finally:
            (gate / "checkout").unlink(missing_ok=True)

    for phase, observed in results.items():
        assert observed["pushCommands"] == 1, (phase, observed)
    report["scenarios"].append("native-receive-pack-response-withheld-before-and-after-exact-ref-update")
    # The retained observations are deliberately independent of the app's
    # claims. An ordinary Git error and no ref read must not pass qualification.
    for phase, observed in results.items():
        assert "Push complete" not in observed["appFeedback"], (phase, observed)
        assert len(observed["exactReadback"]) == 1, (phase, observed)
        if phase == "after-ref-no-readback":
            assert "Push outcome unknown" in observed["appFeedback"], observed
            assert observed["pushDestinationRef"] not in observed["appFeedback"], observed
        else:
            assert observed["pushDestinationRef"] in observed["appFeedback"], (phase, observed)
            assert "Push was not acknowledged" in observed["appFeedback"], (phase, observed)
        assert "No push was retried" in observed["appFeedback"], (phase, observed)
    report["scenarios"].append("native-uncertain-push-reads-the-exact-push-ref-and-does-not-replay")
    return repository, repo_id
