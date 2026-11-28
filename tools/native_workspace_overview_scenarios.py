"""Check the workspace overview's bounded native read lanes on owned checkouts."""
import json
from pathlib import Path
import shlex
import shutil
import time

from native_worktree_scenarios import checkout_footprint


NAMES = tuple(f"overview-lane-{index}" for index in (1, 2, 3))
GATE = "overview-refresh-gate"


def overview_environment(fixtures):
    executable = shutil.which("git", path=fixtures.env["PATH"])
    if executable is None:
        raise RuntimeError("Workspace overview acceptance requires Git.")
    real_git = Path(executable).resolve(strict=True)
    gate = fixtures.root / GATE
    gate.mkdir(mode=0o700)
    wrapper = gate / "git"
    wrapper.write_text(f"""#!/bin/sh
set -eu
gate={shlex.quote(str(gate))}
case "${{2:-}}" in
  {shlex.quote(str(fixtures.root / NAMES[0]))}) lane=first ;;
  {shlex.quote(str(fixtures.root / NAMES[1]))}) lane=second ;;
  {shlex.quote(str(fixtures.root / NAMES[2]))}) lane=third ;;
  *) lane= ;;
esac
if [ -n "$lane" ] && [ "${{1:-}}" = -C ] && [ -f "$gate/arm" ]; then
  status=no porcelain=no complete=no
  for arg do
    case "$arg" in
      status) status=yes ;;
      --porcelain=v1) porcelain=yes ;;
      --untracked-files=normal|--untracked-files=all) complete=yes ;;
    esac
  done
  if [ "$status:$porcelain:$complete" = yes:yes:yes ]; then
    touch "$gate/started-$lane"
    count=0
    while [ ! -f "$gate/release-$lane" ] && [ "$count" -lt 200 ]; do
      sleep .05
      count=$((count + 1))
    done
    [ -f "$gate/release-$lane" ] || exit 1
  fi
fi
exec {shlex.quote(str(real_git))} "$@"
""")
    wrapper.chmod(0o700)
    return {"PATH": str(gate) + ":" + fixtures.env["PATH"]}


def workspace_overview_parallel(driver, fixtures, report):
    repos = [fixtures.repository(name, commits=3) for name in NAMES]
    paths = [str(repo) for repo in repos]
    files = ("fixture.txt", "new.txt")
    for repo in repos:
        (repo / files[1]).write_text("Owned untracked file.\n")
    before = [checkout_footprint(fixtures, repo, files) for repo in repos]
    driver.wait('return !!document.querySelector("gk-root")', 60)
    driver.script("""
      localStorage.clear();
      localStorage.setItem('git-khronos.open-repositories.v1', JSON.stringify(arguments[0]));
      localStorage.setItem('git-khronos.active-repository.v1', arguments[0][0]);
      localStorage.setItem('git-khronos.remote.auto-fetch-minutes', '0');
    """, paths)
    driver.reload()
    driver.wait('return document.querySelectorAll(".repo-tab-main[role=tab]").length === 3', 60)
    driver.wait(r'return /^1 changed files?$/.test(document.querySelector(".wip-nav small")?.textContent.trim() ?? "")')
    driver.click_visible(".workspace-toggle")
    driver.click_scrolled_text(".workspace-menu-actions [role=menuitem]", "Repository overview", wait_for_ready=True)
    overview = 'gk-workspace-center [aria-label="Workspace center"]'
    gate = fixtures.root / GATE

    def started(*lanes):
        end = time.monotonic() + 4
        while time.monotonic() < end and not all((gate / f"started-{lane}").exists() for lane in lanes):
            time.sleep(.025)
        assert all((gate / f"started-{lane}").exists() for lane in lanes), f"Expected the following owned reads to start: {lanes}"

    try:
        (gate / "arm").touch()
        driver.click_scrolled_text(overview + " button", "Refresh local state", wait_for_ready=True)
        started("first", "second")
        assert not (gate / "started-third").exists()
        (gate / "release-second").touch()
        started("third")
        assert not (gate / "release-first").exists()
    finally:
        for lane in ("first", "second", "third"):
            (gate / f"release-{lane}").touch()
        (gate / "arm").unlink(missing_ok=True)
    cards = overview + " article"
    driver.wait("return [...document.querySelectorAll(" + json.dumps(cards) + ")].filter(card => "
                "card.textContent.includes('Read locally at') && card.textContent.includes('1 untracked')).length === 3")
    assert [checkout_footprint(fixtures, repo, files) for repo in repos] == before
    report["scenarios"].append("workspace-overview-refreshes-two-owned-checkouts-and-keeps-a-third-queued")
    return repos[0], driver.invoke("open_repository", path=paths[0])["id"]
