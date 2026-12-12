"""Read-only, two-revision external diff handoff using an owned recorder."""
import json
from pathlib import Path
import sys
import time
from uuid import uuid4

from native_worktree_scenarios import checkout_footprint


def historical_rename_diff(driver, fixtures, report):
    from native_acceptance import open_ui

    repo = fixtures.repository("rename-diff", commits=1)
    old, new = "old [literal] $1.txt", "new 'literal' [2].txt"
    shared = b"unchanged line\n" * 24
    blobs = [shared + b"before\x00\xfe\n", shared + b"after\x00\xff\n"]
    (repo / old).write_bytes(blobs[0])
    fixtures.git(repo, "--literal-pathspecs", "add", "--", old)
    fixtures.git(repo, "commit", "-qm", "Old literal path")
    base = fixtures.git(repo, "rev-parse", "HEAD")
    (repo / old).rename(repo / new)
    (repo / new).write_bytes(blobs[1])
    fixtures.git(repo, "add", "-A")
    fixtures.git(repo, "commit", "-qm", "Historical rename")
    target = fixtures.git(repo, "rev-parse", "HEAD")
    oids = [fixtures.git(repo, "rev-parse", f"{rev}:{name}") for rev, name in [(base, old), (target, new)]]
    (repo / new).write_text("newer unrelated version\n")
    fixtures.git(repo, "commit", "-qam", "Later change")
    (repo / new).write_text("unsaved working changes\n")
    before = checkout_footprint(fixtures, repo, (new,))
    repo_id = open_ui(driver, repo)
    files = driver.invoke("inspect_commit", repoId=repo_id, oid=target)["files"]
    assert len(files) == 1 and files[0]["path"] == new and files[0]["previousPath"] == old, files
    recorder = fixtures.root / "owned diff recorder.py"
    receipt = fixtures.root / "diff-record.json"
    recorder.write_text("""import json, os, pathlib, stat, sys, time
output, old, new, *paths = sys.argv[1:]
data = dict(paths=paths, names=[old, new], cwd=os.getcwd(),
            modes=[stat.S_IMODE(os.stat(p).st_mode) for p in paths],
            blobs=[pathlib.Path(p).read_bytes().hex() for p in paths])
tmp = pathlib.Path(output + '.partial')
tmp.write_text(json.dumps(data))
tmp.rename(output)
time.sleep(60)
""")
    profile = dict(version=1, id="historical-diff", role="diff", name="Owned history recorder",
                   executable=sys.executable,
                   arguments=["-I", str(recorder), str(receipt), old, new, "{before}", "{after}"])
    context = str(uuid4())

    def review():
        selection = dict(context=dict(kind="commit", oid=target), path=files[0]["path"],
                         previousPath=files[0]["previousPath"])
        prepared = driver.invoke("prepare_file_tool_launch", request=dict(
            repoId=repo_id, contextId=context, operationId=str(uuid4()), profile=profile,
            request=dict(kind="comparison", request=selection)))
        sides = prepared["review"]["sides"]
        assert [side["path"] for side in sides] == [old, new], sides
        assert [side["oid"] for side in sides] == oids, sides
        copies = [Path(p) for p in prepared["review"]["arguments"][-2:]]
        assert len(set(copies)) == 2 and copies[0].parent == copies[1].parent
        assert all(not p.resolve().is_relative_to(repo) for p in copies)
        assert [p.read_bytes() for p in copies] == blobs
        return prepared["token"], copies

    token, copies = review()
    driver.invoke("discard_file_tool_review", request=dict(contextId=context, token=token, purpose="launch"))
    assert not copies[0].parent.exists() and not receipt.exists()
    report["scenarios"].append("cancelled-historical-rename-review-removes-copies-without-launch")
    token, copies = review()
    session = driver.invoke("launch_reviewed_file_tool", request=dict(
        contextId=context, token=token, operationId=str(uuid4())))
    sid = session["id"]
    try:
        deadline = time.monotonic() + 10
        while not receipt.exists() and time.monotonic() < deadline:
            time.sleep(.025)
        actual = json.loads(receipt.read_text())
        assert actual == dict(names=[old, new], cwd=str(repo), paths=list(map(str, copies)),
                              modes=[0o400, 0o400], blobs=[b.hex() for b in blobs]), actual
    finally:
        driver.invoke("stop_file_tool_command", sessionId=sid)
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        session = next(row for row in driver.invoke("list_file_tool_sessions") if row["id"] == sid)
        if session["process"]["state"] == "exited":
            break
        time.sleep(.025)
    assert session["process"]["state"] == "exited" and session["process"]["cancellationRequested"]
    cleanup = driver.invoke("review_file_tool_cleanup", request=dict(
        contextId=context, operationId=str(uuid4()), sessionId=sid))
    assert Path(cleanup["review"]["copyDirectory"]) == copies[0].parent
    assert driver.invoke("discard_reviewed_file_tool_session", request=dict(
        contextId=context, token=cleanup["token"], finishedUsingFiles=True, operationId=str(uuid4())))
    assert not copies[0].parent.exists() and not driver.invoke("list_file_tool_sessions")
    assert checkout_footprint(fixtures, repo, (new,)) == before and not (repo / old).exists()
    report["historicalRename"] = dict(base=base, target=target, blobIds=oids, names=actual["names"],
                                      modes=actual["modes"], process=session["process"])
    report["scenarios"].append("historical-rename-exact-read-only-blobs-stop-and-reviewed-cleanup")
    return repo, repo_id
