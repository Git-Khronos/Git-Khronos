"""Observe a packaged checkout while Git's first complete file scan is held."""
from pathlib import Path
import shlex
import shutil
import time

from native_worktree_scenarios import checkout_footprint
from native_working_tree_recaps import wait_for_line_recaps


CHECKOUT = 'first-status-checkout'
GATE = 'first-status-gate'
RACE_CHECKOUT = 'first-status-head-race'
ANCHORED_RACE_CHECKOUT = 'first-status-anchored-head-race'


def first_status_environment(fixtures):
    from native_first_status_visit_scenarios import NAMES

    real_git = shutil.which('git', path=fixtures.env['PATH'])
    if real_git is None:
        raise RuntimeError('First-status acceptance requires Git')
    gate = fixtures.root / GATE
    gate.mkdir()
    bin_dir = gate / 'bin'
    bin_dir.mkdir()
    git = bin_dir / 'git'
    visit_cases = '\n'.join(f'{shlex.quote(str(fixtures.root / name))}) gate="$gate/{name}" ;;' for name in NAMES)
    git.write_text(f'''#!/bin/sh
set -eu
gate={shlex.quote(str(gate))}
case "${{2:-}}" in
  {shlex.quote(str(fixtures.root / CHECKOUT))}) ;;
  {shlex.quote(str(fixtures.root / RACE_CHECKOUT))}) gate="$gate/head-race" ;;
  {shlex.quote(str(fixtures.root / ANCHORED_RACE_CHECKOUT))}) gate="$gate/anchored-head-race" ;;
  {visit_cases}
  *) gate= ;;
esac
if [ "${{1:-}}" = -C ] && [ -n "$gate" ]; then
  case "${{3:-}}" in
    log|rev-list)
      for arg do
        if [ "$arg" = --no-walk ]; then
          touch "$gate/history-cursor-primed"
          break
        fi
      done
      ;;
  esac
  status=no porcelain=no complete=no tracked=no
  for arg do
    case "$arg" in
      status) status=yes ;;
      --porcelain=v1) porcelain=yes ;;
      --untracked-files=normal|--untracked-files=all) complete=yes ;;
      --untracked-files=no) tracked=yes ;;
    esac
  done
  if [ "$status:$porcelain:$tracked" = yes:yes:yes ]; then
    touch "$gate/tracked-only"
  fi
  if [ "$status:$porcelain:$complete" = yes:yes:yes ]; then
    # Hold the first command for each visit case only; returning sessions are
    # allowed to perform an independent read, including after a scripted error.
    case "$gate" in
      */first-status-visit-*)
        if ! mkdir "$gate/claimed" 2>/dev/null; then
          exec {shlex.quote(str(Path(real_git).resolve(strict=True)))} "$@"
        fi
        ;;
    esac
    # A full diagnostic pipe must not block the app before it can read status.
    if [ "$gate" = {shlex.quote(str(gate))} ]; then
      touch "$gate/diagnostics-started"
      head -c 2097152 /dev/zero >&2
    else
      printf 'started\n' >> "$gate/scans"
    fi
    touch "$gate/entered"
    attempts=0
    while [ ! -f "$gate/release" ] && [ "$attempts" -lt 300 ]; do
      sleep .05
      attempts=$((attempts + 1))
    done
    [ -f "$gate/release" ] || {{ echo 'Owned first-status gate was not released' >&2; exit 1; }}
    if [ -f "$gate/fail" ]; then
      echo 'Owned first-status visit error' >&2
      exit 1
    fi
  fi
fi
exec {shlex.quote(str(Path(real_git).resolve(strict=True)))} "$@"
''')
    git.chmod(0o700)
    return {'PATH': str(bin_dir) + ':' + fixtures.env['PATH']}


def first_status(driver, fixtures, report):
    from native_acceptance import restore_ui

    repo = fixtures.repository(CHECKOUT, commits=2)
    (repo / 'staged.txt').write_text('one staged line\n')
    fixtures.git(repo, 'add', '--', 'staged.txt')
    (repo / 'fixture.txt').write_text('one replacement line\n')
    (repo / 'untracked.txt').write_text('first new line\nsecond new line\n')
    files = ('fixture.txt', 'staged.txt', 'untracked.txt')
    before = checkout_footprint(fixtures, repo, files)
    gate = fixtures.root / GATE
    try:
        restore_ui(driver, repo)
        deadline = time.monotonic() + 10
        while not (gate / 'entered').is_file():
            if time.monotonic() >= deadline:
                if (gate / 'diagnostics-started').is_file():
                    raise TimeoutError('The first file scan stalled while writing owned Git diagnostics')
                raise TimeoutError('The packaged app did not start its first complete file scan')
            time.sleep(.05)
        assert not (gate / 'tracked-only').exists(), 'Startup repeated the file scan with a tracked-only snapshot'
        # Sample while the native Git process is still blocked. Do not inject
        # renderer state, release the read early, or wait for a false zero to disappear.
        pending = driver.script("""return {
          path: document.querySelector('.status-repository-path')?.textContent,
          sidebar: document.querySelector('.wip-nav small')?.textContent.trim(),
          badge: !!document.querySelector('.wip-nav b'),
          inspector: document.querySelector('[aria-label="Working directory status"] [role=status]')?.textContent.trim(),
          fileLists: !!document.querySelector('#unstaged-files-list, #staged-files-list')
        };""")
        report['workingTreeStatusWhileHeld'] = pending
        driver.screenshot(Path(report['artifactsDirectory']) / 'first-status-held.png')
        assert pending == {'path': str(repo), 'sidebar': 'Loading changes…', 'badge': False,
                           'inspector': 'Loading working directory changes…', 'fileLists': False}, pending
        assert checkout_footprint(fixtures, repo, files) == before
    finally:
        (gate / 'release').touch()
    report['scenarios'].append('native-first-file-scan-shows-loading-not-clean-while-history-is-usable')

    report['firstWorkingTreeRecaps'] = [
        {key: recap[key] for key in ('label', 'added', 'removed')}
        for recap in wait_for_line_recaps(driver, (3, 1), (1, 0), changed_files=3)
    ]
    assert checkout_footprint(fixtures, repo, files) == before
    driver.screenshot(Path(report['artifactsDirectory']) / 'first-status-loaded.png')
    report['scenarios'].append('native-first-file-scan-publishes-real-staged-and-unstaged-recaps-without-writes')
    report['scenarios'].append('native-first-file-scan-drains-large-diagnostics-without-blocking-status')
    reopened = driver.invoke('open_repository', path=str(repo))
    repo_id = reopened['id']
    assert len(reopened['commits']) == 2 and not reopened['historyTruncated'], reopened
    page = driver.invoke('load_more_commits', repoId=repo_id)
    assert page == {'commits': [], 'historyTruncated': False}, page
    assert not (gate / 'history-cursor-primed').exists(), 'Complete history unnecessarily primed pagination'
    report['scenarios'].append('native-complete-startup-history-does-not-prime-pagination')
    same_branch_head_race(driver, fixtures, report)
    same_branch_head_race(driver, fixtures, report, anchored=True)
    return repo, repo_id


def same_branch_head_race(driver, fixtures, report, *, anchored=False):
    # This repository is not a tab, so a watcher event cannot start a competing
    # renderer refresh. Only the explicit initial hydration owns this scan.
    repo = fixtures.repository(ANCHORED_RACE_CHECKOUT if anchored else RACE_CHECKOUT, commits=2)
    (repo / 'untracked.txt').write_text('owned untracked file\n')
    snapshot = driver.invoke('open_repository', path=str(repo))
    original = fixtures.git(repo, 'rev-parse', 'HEAD')
    assert snapshot['headOid'] == original and snapshot['status']['filesUnscanned'] is True
    branch = fixtures.git(repo, 'symbolic-ref', 'HEAD')
    tree = fixtures.git(repo, 'rev-parse', 'HEAD^{tree}')
    gate = fixtures.root / GATE / ('anchored-head-race' if anchored else 'head-race')
    gate.mkdir()
    request = ({"repoId": snapshot["id"], "startupCheckout": {
        "headOid": original, "branch": snapshot["status"]["branch"],
    }} if anchored else {"repoId": snapshot["id"], "includeInitialFileStatus": True})
    command = 'refresh_repository_status' if anchored else 'refresh_repository'
    driver.script("""window.__ownedInitialStatusRace = null;
      window.__TAURI_INTERNALS__.invoke(arguments[0], arguments[1])
        .then(value => { window.__ownedInitialStatusRace = {value}; },
        error => { window.__ownedInitialStatusRace = {error}; });""", command, request)
    try:
        deadline = time.monotonic() + 10
        while not (gate / 'entered').is_file() and time.monotonic() < deadline:
            time.sleep(.025)
        assert (gate / 'entered').is_file(), 'Initial status never reached the owned checkout gate'
        assert (gate / 'scans').read_text().splitlines() == ['started']
        moved = fixtures.git(repo, 'commit-tree', tree, '-p', original, '-m', 'Owned concurrent HEAD')
        fixtures.git(repo, 'update-ref', branch, moved, original)
        before = checkout_footprint(fixtures, repo, ('untracked.txt',))
    finally:
        (gate / 'release').touch()
    result = driver.wait('return window.__ownedInitialStatusRace', timeout=15)
    if anchored:
        error = result.get('error')
        assert 'value' not in result and isinstance(error, dict) and error.get('kind') == 'checkoutChangedDuringRead', result
        assert (gate / 'scans').read_text().splitlines() == ['started'], 'Anchored read must not retry on a new HEAD'
        assert checkout_footprint(fixtures, repo, ('untracked.txt',)) == before
        value = driver.invoke('refresh_repository', repoId=snapshot['id'], includeInitialFileStatus=True)
    else:
        assert 'value' in result, result
        value = result['value']
    assert value['headOid'] == moved and value['commits'][0]['oid'] == moved, value
    assert value['status']['branch'] == snapshot['status']['branch'], value['status']
    assert value['status']['untracked'] == 1 and not value['status'].get('filesUnscanned'), value['status']
    assert (gate / 'scans').read_text().splitlines() == ['started', 'started'], 'Expected exactly two complete scans'
    assert checkout_footprint(fixtures, repo, ('untracked.txt',)) == before
    if anchored:
        report['scenarios'].append('native-anchored-first-status-refuses-in-flight-head-change-then-unanchored-snapshot-can-recover')
    else:
        report['scenarios'].append('native-first-file-scan-retries-on-external-head-change-without-switching-branches')
